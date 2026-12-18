"""Safe, read-only discovery of public product data sources for Qaren stores."""
from __future__ import annotations

import json
import re
import socket
import ipaddress
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse, urlunparse
from urllib.robotparser import RobotFileParser
from xml.etree import ElementTree

import httpx

MAX_BYTES = 2_000_000
USER_AGENT = "QarenPriceDiscovery/1.0 (+https://qaren.mzaiabot.bid/bot)"


def validate_public_https_url(value: str, allowed_host: str | None = None) -> str:
    parsed = urlparse(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("يجب أن يكون الرابط HTTPS عاماً ومن دون بيانات دخول.")
    host = parsed.hostname.rstrip(".").lower()
    if host in {"localhost"} or host.endswith((".localhost", ".local", ".internal")):
        raise ValueError("النطاقات المحلية غير مسموحة.")
    if allowed_host and host != allowed_host:
        raise ValueError("يسمح بالاكتشاف داخل نطاق المتجر فقط.")
    try:
        addresses = {ipaddress.ip_address(item[4][0]) for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    except OSError as exc:
        raise ValueError("تعذر التحقق من عنوان نطاق المتجر.") from exc
    if not addresses or any(not address.is_global for address in addresses):
        raise ValueError("النطاق يحل إلى عنوان شبكة خاصة أو غير عامة.")
    return value


class DiscoveryHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links: list[dict] = []
        self.meta: dict[str, str] = {}
        self.jsonld: list[str] = []
        self._in_jsonld = False
        self._script_parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "link" and a.get("href"):
            self.links.append({"rel": (a.get("rel") or "").lower(), "type": (a.get("type") or "").lower(), "href": a["href"]})
        if tag == "meta":
            key = (a.get("name") or a.get("property") or "").lower()
            if key and a.get("content"):
                self.meta[key] = a["content"][:500]
        if tag == "script" and "ld+json" in (a.get("type") or "").lower():
            self._in_jsonld = True
            self._script_parts = []

    def handle_data(self, data):
        if self._in_jsonld:
            self._script_parts.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._in_jsonld:
            raw = "".join(self._script_parts).strip()
            if raw and len(raw) <= 500_000:
                self.jsonld.append(raw)
            self._in_jsonld = False
            self._script_parts = []


def _walk_json(value):
    if isinstance(value, list):
        for item in value:
            yield from _walk_json(item)
    elif isinstance(value, dict):
        yield value
        graph = value.get("@graph")
        if graph is not None:
            yield from _walk_json(graph)
        for key in ("itemListElement", "mainEntity", "mainEntityOfPage"):
            if key in value:
                yield from _walk_json(value[key])


def _robots_parser(status: int, robots_text: str) -> RobotFileParser:
    """Fail closed unless robots.txt is readable and non-empty."""
    if status != 200 or not robots_text.strip():
        raise ValueError("robots.txt غير متاح أو فارغ.")
    parser = RobotFileParser()
    parser.parse(robots_text.splitlines())
    return parser


def _product_offers(jsonld_scripts: list[str]) -> list[dict]:
    found = []
    for raw in jsonld_scripts:
        try:
            data = json.loads(raw)
        except (ValueError, TypeError):
            continue
        for node in _walk_json(data):
            types = node.get("@type", [])
            if isinstance(types, str):
                types = [types]
            if not any(str(t).lower().endswith("product") for t in types):
                continue
            offers = node.get("offers", [])
            if isinstance(offers, dict):
                offers = [offers]
            if not isinstance(offers, list):
                continue
            for offer in offers:
                if isinstance(offer, dict) and offer.get("price") is not None:
                    price = str(offer.get("price", ""))[:40]
                    currency = str(offer.get("priceCurrency", "SAR"))[:8]
                    availability = str(offer.get("availability", ""))[:100]
                    found.append({
                        "name": str(node.get("name", ""))[:250],
                        "sku": str(node.get("sku", ""))[:100],
                        "gtin": str(node.get("gtin13") or node.get("gtin") or node.get("gtin14") or "")[:32],
                        "price": price,
                        "currency": currency,
                        "availability": availability,
                    })
    return found[:20]


def _read_limited(client: httpx.Client, url: str, allowed_host: str) -> tuple[int, str, str]:
    validate_public_https_url(url, allowed_host=allowed_host)
    with client.stream("GET", url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/json,application/xml,text/plain,*/*"}) as response:
        if response.status_code >= 300:
            return response.status_code, "", response.headers.get("content-type", "")
        chunks = []
        total = 0
        for chunk in response.iter_bytes():
            total += len(chunk)
            if total > MAX_BYTES:
                raise ValueError("تجاوز المصدر الحد الأقصى لحجم الاستجابة (2MB).")
            chunks.append(chunk)
        return response.status_code, b"".join(chunks).decode(response.encoding or "utf-8", errors="replace"), response.headers.get("content-type", "")


def discover_store_sources(website_url: str) -> dict:
    parsed = urlparse(website_url)
    host = parsed.hostname.rstrip(".").lower() if parsed.hostname else ""
    validate_public_https_url(website_url)
    origin = urlunparse((parsed.scheme, parsed.netloc, "", "", "", ""))
    diagnostics = []
    candidates = []
    product_samples = []
    with httpx.Client(timeout=httpx.Timeout(12.0, connect=5.0), follow_redirects=False, trust_env=False) as client:
        robots_url = urljoin(origin + "/", "robots.txt")
        robots_text = ""
        robots_status = None
        try:
            robots_status, robots_text, _ = _read_limited(client, robots_url, host)
            diagnostics.append({"check": "robots_txt", "status": robots_status})
        except Exception as exc:
            diagnostics.append({"check": "robots_txt", "status": "unavailable", "detail": str(exc)[:180]})

        try:
            parser = _robots_parser(robots_status, robots_text)
            parser.set_url(robots_url)
        except ValueError:
            return {
                "website_url": origin,
                "host": host,
                "candidates": [],
                "product_samples": [],
                "sitemap_url_count": 0,
                "diagnostics": diagnostics,
                "notes": [
                    "توقف الاكتشاف لأن robots.txt غير متاح أو غير قابل للقراءة؛ لم تتم زيارة صفحات أخرى.",
                    "وجود مصدر مكتشف لا يعني الإذن بإعادة استخدام بياناته تجارياً؛ يلزم التحقق من شروط المتجر أو موافقته."
                ]
            }

        sitemap_urls = re.findall(r"(?im)^\s*sitemap:\s*(\S+)", robots_text)
        if not sitemap_urls:
            sitemap_urls = [urljoin(origin + "/", "sitemap.xml")]
        sitemap_seen = []
        for sitemap in sitemap_urls[:5]:
            if not parser.can_fetch(USER_AGENT, sitemap):
                diagnostics.append({"check": "sitemap", "url": sitemap, "status": "blocked_by_robots"})
                continue
            try:
                status, xml_text, content_type = _read_limited(client, sitemap, host)
                if status == 200 and ("xml" in content_type or xml_text.lstrip().startswith("<?xml") or "<urlset" in xml_text[:500]):
                    root = ElementTree.fromstring(xml_text)
                    for element in root.iter():
                        if element.tag.rsplit("}", 1)[-1] == "loc" and element.text:
                            loc = element.text.strip()
                            if urlparse(loc).hostname == host:
                                sitemap_seen.append(loc)
                diagnostics.append({"check": "sitemap", "url": sitemap, "status": status})
            except Exception as exc:
                diagnostics.append({"check": "sitemap", "url": sitemap, "status": "unavailable", "detail": str(exc)[:180]})

        home_url = origin + "/"
        homepage_html = ""
        try:
            if not parser.can_fetch(USER_AGENT, home_url):
                diagnostics.append({"check": "homepage", "status": "blocked_by_robots"})
            else:
                status, homepage_html, content_type = _read_limited(client, home_url, host)
                diagnostics.append({"check": "homepage", "status": status, "content_type": content_type[:100]})
        except Exception as exc:
            diagnostics.append({"check": "homepage", "status": "unavailable", "detail": str(exc)[:180]})

        if homepage_html:
            html = DiscoveryHTMLParser()
            html.feed(homepage_html)
            generator = html.meta.get("generator", "")
            if generator:
                candidates.append({"kind": "platform_hint", "url": home_url, "label": generator, "confidence": "low"})
            for link in html.links:
                rel = link["rel"].split()
                link_url = urljoin(home_url, link["href"])
                if urlparse(link_url).hostname != host:
                    continue
                if "alternate" in rel and any(t in link["type"] for t in ("json", "rss", "atom", "xml")):
                    candidates.append({"kind": "feed", "url": link_url, "label": link["type"] or "alternate feed", "confidence": "medium"})
            offers = _product_offers(html.jsonld)
            if offers:
                candidates.append({"kind": "schema_product_offers", "url": home_url, "label": "Schema.org Product/Offer JSON-LD", "confidence": "high", "sample_count": len(offers)})
                product_samples.extend(offers)

        # Inspect only a few same-host sitemap URLs; obey robots rules and never crawl the whole catalogue here.
        product_paths = [u for u in sitemap_seen if re.search(r"/(product|products|p|item|items)/", urlparse(u).path, re.I)]
        for sample_url in product_paths[:3]:
            if not parser.can_fetch(USER_AGENT, sample_url):
                continue
            try:
                status, sample_html, _ = _read_limited(client, sample_url, host)
                if status != 200:
                    continue
                sample_parser = DiscoveryHTMLParser()
                sample_parser.feed(sample_html)
                offers = _product_offers(sample_parser.jsonld)
                if offers:
                    product_samples.extend(offers)
                    candidates.append({"kind": "schema_product_offers", "url": sample_url, "label": "Product page JSON-LD", "confidence": "high", "sample_count": len(offers)})
            except Exception as exc:
                diagnostics.append({"check": "product_sample", "status": "unavailable", "detail": str(exc)[:180]})

    # Deduplicate by kind + URL and avoid returning any secrets or page contents.
    unique = {}
    for item in candidates:
        unique[(item["kind"], item["url"])] = item
    return {
        "website_url": origin,
        "host": host,
        "candidates": list(unique.values())[:30],
        "product_samples": product_samples[:20],
        "sitemap_url_count": len(sitemap_seen),
        "diagnostics": diagnostics,
        "notes": [
            "الاكتشاف قراءة عامة محدودة ولا يتجاوز تسجيل الدخول أو CAPTCHA أو الحماية التقنية.",
            "وجود مصدر مكتشف لا يعني الإذن بإعادة استخدام بياناته تجارياً؛ يلزم التحقق من شروط المتجر أو موافقته.",
            "لم تُنشأ موصلات ولم تُنشر أسعار تلقائياً؛ يجب اعتماد المصدر ثم إعداد موصل واختباره."
        ]
    }

"""Local, conservative crawler for public store search and product pages.

It only visits same-host HTTPS URLs allowed by robots.txt. It does not solve
CAPTCHAs, evade access controls, rotate identities, or follow cross-host redirects.
"""
from __future__ import annotations

import json
import re
import socket
import ipaddress
import time
from html.parser import HTMLParser
from urllib.robotparser import RobotFileParser
from urllib.parse import quote, urljoin, urlparse, urlunparse
from xml.etree import ElementTree

import httpx
from food_filter import is_food_product

USER_AGENT = "QarenPriceCollector/1.0 (+https://qaren.mzaiabot.bid/bot)"
MAX_PAGE_BYTES = 1_500_000
PRODUCT_PATH_RE = re.compile(r"/(?:product|products|item|items|p)/|/p\\d+(?:/|$)", re.I)


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []
        self.meta: dict[str, str] = {}
        self.jsonld: list[str] = []
        self._jsonld_active = False
        self._jsonld_parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a" and attrs.get("href"):
            self.links.append(attrs["href"])
        if tag == "meta":
            key = (attrs.get("property") or attrs.get("name") or attrs.get("itemprop") or "").lower()
            if key and attrs.get("content"):
                self.meta[key] = attrs["content"][:1000]
        if tag == "script" and "ld+json" in (attrs.get("type") or "").lower():
            self._jsonld_active = True
            self._jsonld_parts = []

    def handle_data(self, data):
        if self._jsonld_active:
            self._jsonld_parts.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._jsonld_active:
            value = "".join(self._jsonld_parts).strip()
            if value and len(value) <= 500_000:
                self.jsonld.append(value)
            self._jsonld_active = False
            self._jsonld_parts = []


def _host(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("رابط المتجر أو المنتج يجب أن يكون HTTPS عاماً ومن دون بيانات دخول.")
    host = parsed.hostname.rstrip(".").lower()
    if host in {"localhost"} or host.endswith((".localhost", ".local", ".internal")):
        raise ValueError("النطاقات المحلية غير مسموحة.")
    try:
        addresses = {ipaddress.ip_address(x[4][0]) for x in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    except OSError as exc:
        raise ValueError("تعذر التحقق من عنوان نطاق المتجر.") from exc
    if not addresses or any(not x.is_global for x in addresses):
        raise ValueError("نطاق المتجر يحل إلى عنوان شبكة خاصة أو غير عامة.")
    return host


def _same_host_url(url: str, host: str) -> str:
    if _host(url) != host:
        raise ValueError("تم رفض رابط خارج نطاق المتجر.")
    return url


def _read(client: httpx.Client, url: str, host: str) -> tuple[int, str, str]:
    _same_host_url(url, host)
    with client.stream("GET", url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,application/xml,text/xml,*/*"}) as response:
        if response.status_code in (401, 403, 407, 429):
            raise PermissionError(f"المتجر رفض الوصول أو حدّ الطلبات (HTTP {response.status_code}). أوقفنا الجمع لهذا المصدر.")
        if response.status_code >= 300:
            return response.status_code, "", response.headers.get("content-type", "")
        chunks = []
        size = 0
        for chunk in response.iter_bytes():
            size += len(chunk)
            if size > MAX_PAGE_BYTES:
                raise ValueError("تجاوزت الصفحة الحد المسموح لحجم الاستجابة.")
            chunks.append(chunk)
        return response.status_code, b"".join(chunks).decode(response.encoding or "utf-8", errors="replace"), response.headers.get("content-type", "")


def _robots_parser(status: int, robots_text: str) -> RobotFileParser:
    """Fail closed unless a readable, non-empty robots.txt was returned."""
    if status != 200 or not robots_text.strip():
        raise ValueError("robots.txt غير متاح أو فارغ.")
    parser = RobotFileParser()
    parser.parse(robots_text.splitlines())
    return parser


def _nodes(value):
    if isinstance(value, list):
        for item in value:
            yield from _nodes(item)
    elif isinstance(value, dict):
        yield value
        for key in ("@graph", "itemListElement", "mainEntity"):
            if key in value:
                yield from _nodes(value[key])


def _products(parser: PageParser, page_url: str) -> list[dict]:
    found = []
    for raw in parser.jsonld:
        try:
            root = json.loads(raw)
        except (ValueError, TypeError):
            continue
        for node in _nodes(root):
            types = node.get("@type", [])
            if isinstance(types, str):
                types = [types]
            if not any(str(t).lower().endswith("product") for t in types):
                continue
            offers = node.get("offers") or []
            if isinstance(offers, dict):
                offers = [offers]
            if not isinstance(offers, list):
                continue
            for offer in offers:
                if not isinstance(offer, dict):
                    continue
                raw_price = offer.get("price") or (offer.get("priceSpecification") or {}).get("price")
                try:
                    price = float(str(raw_price).replace(",", ""))
                except (TypeError, ValueError):
                    continue
                if price <= 0:
                    continue
                availability = str(offer.get("availability") or "").lower()
                stock = "out_of_stock" if "outofstock" in availability else ("in_stock" if "instock" in availability else "unknown")
                image = node.get("image")
                if isinstance(image, list):
                    image = image[0] if image else None
                if isinstance(image, dict):
                    image = image.get("url")
                product_url = offer.get("url") or node.get("url") or page_url
                product_url = urljoin(page_url, str(product_url))
                if urlparse(product_url).scheme != "https" or urlparse(product_url).hostname != urlparse(page_url).hostname:
                    continue
                found.append({
                    "external_id": str(node.get("sku") or node.get("productID") or node.get("gtin13") or node.get("gtin") or product_url)[:250],
                    "title": str(node.get("name") or "")[:250],
                    "product_url": product_url,
                    "price": price,
                    "original_price": None,
                    "barcode": str(node.get("gtin13") or node.get("gtin14") or node.get("gtin") or node.get("gtin8") or "") or None,
                    "brand": (node.get("brand") or {}).get("name") if isinstance(node.get("brand"), dict) else node.get("brand"),
                    "model": node.get("model"),
                    "image_url": image if isinstance(image, str) else None,
                    "currency": str(offer.get("priceCurrency") or "SAR")[:8],
                    "availability": stock,
                    "stale": False,
                })
    if not found:
        meta = parser.meta
        title = meta.get("og:title") or meta.get("twitter:title") or meta.get("title")
        raw_price = meta.get("product:price:amount") or meta.get("og:price:amount") or meta.get("price")
        try:
            price = float(str(raw_price).replace(",", "")) if raw_price else 0
        except (TypeError, ValueError):
            price = 0
        if title and price > 0:
            availability = str(meta.get("product:availability") or meta.get("availability") or "").lower()
            stock = "out_of_stock" if "outofstock" in availability or "out of stock" in availability else ("in_stock" if "instock" in availability or "in stock" in availability else "unknown")
            found.append({
                "external_id": str(meta.get("product:retailer_item_id") or meta.get("sku") or page_url)[:250],
                "title": title[:250],
                "product_url": page_url,
                "price": price,
                "original_price": None,
                "barcode": meta.get("product:gtin") or meta.get("gtin") or meta.get("gtin13") or None,
                "brand": meta.get("product:brand") or meta.get("brand"),
                "model": meta.get("product:model") or None,
                "image_url": meta.get("og:image") or meta.get("twitter:image"),
                "currency": str(meta.get("product:price:currency") or meta.get("og:price:currency") or "SAR")[:8],
                "availability": stock,
                "stale": False,
            })
    return found[:10]


def _product_links(parser: PageParser, base_url: str, host: str, patterns: list[str]) -> list[str]:
    found = []
    regexes = [re.compile(p, re.I) for p in patterns] if patterns else [PRODUCT_PATH_RE]
    for href in parser.links:
        url = urljoin(base_url, href)
        parsed = urlparse(url)
        if parsed.hostname != host or parsed.scheme != "https":
            continue
        if any(pattern.search(parsed.path) for pattern in regexes):
            clean = urlunparse((parsed.scheme, parsed.netloc, parsed.path, "", parsed.query, ""))
            if clean not in found:
                found.append(clean)
    return found



def _sitemap_entries(xml_text: str) -> tuple[bool, list[str]]:
    """Return (is_sitemap_index, loc URLs) from a sitemap XML document."""
    root = ElementTree.fromstring(xml_text)
    root_kind = root.tag.rsplit("}", 1)[-1].lower()
    is_index = root_kind == "sitemapindex"
    entries = []
    for element in root.iter():
        if element.tag.rsplit("}", 1)[-1].lower() == "loc" and element.text:
            value = element.text.strip()
            if value:
                entries.append(value)
    return is_index, entries


def crawl_store_catalog(store_url: str, config: dict) -> dict:
    """Read a bounded slice of all public product URLs exposed by permitted sitemaps."""
    host = _host(store_url)
    parsed = urlparse(store_url)
    origin = urlunparse((parsed.scheme, parsed.netloc, "", "", "", ""))
    robots_url = origin + "/robots.txt"
    max_pages = max(1, min(int(config.get("max_product_pages", 50)), 100))
    max_sitemaps = max(1, min(int(config.get("max_sitemaps", 10)), 20))
    max_discovered = max(100, min(int(config.get("max_discovered_pages", 20000)), 50000))
    delay = max(2.0, min(float(config.get("request_delay_seconds", 3)), 30.0))
    offset = max(0, int(config.get("catalog_offset", 0)))
    product_patterns = config.get("product_url_patterns") or []
    product_regexes = [re.compile(p, re.I) for p in product_patterns] if product_patterns else [PRODUCT_PATH_RE]

    with httpx.Client(timeout=httpx.Timeout(18.0, connect=6.0), follow_redirects=False, trust_env=False) as client:
        status, robots_text, _ = _read(client, robots_url, host)
        parser = _robots_parser(status, robots_text)
        parser.set_url(robots_url)

        declared = re.findall(r"(?im)^\s*sitemap:\s*(\S+)", robots_text)
        pending = declared[:max_sitemaps] if declared else [origin + "/sitemap.xml"]
        visited_sitemaps: set[str] = set()
        product_urls: list[str] = []
        while pending and len(visited_sitemaps) < max_sitemaps and len(product_urls) < max_discovered:
            sitemap_url = pending.pop(0)
            if sitemap_url in visited_sitemaps:
                continue
            if urlparse(sitemap_url).scheme != "https" or urlparse(sitemap_url).hostname != host:
                continue
            if not parser.can_fetch(USER_AGENT, sitemap_url):
                continue
            visited_sitemaps.add(sitemap_url)
            status, xml_text, _ = _read(client, sitemap_url, host)
            if status != 200 or not xml_text.strip():
                continue
            try:
                is_index, entries = _sitemap_entries(xml_text)
            except ElementTree.ParseError:
                continue
            for entry in entries:
                if urlparse(entry).scheme != "https" or urlparse(entry).hostname != host:
                    continue
                if is_index:
                    if entry not in visited_sitemaps and entry not in pending and len(visited_sitemaps) + len(pending) < max_sitemaps:
                        pending.append(entry)
                else:
                    path = urlparse(entry).path
                    if any(rx.search(path) for rx in product_regexes) and parser.can_fetch(USER_AGENT, entry):
                        product_urls.append(entry)
                if len(product_urls) >= max_discovered:
                    break

        product_urls = list(dict.fromkeys(product_urls))
        if not product_urls:
            raise ValueError("لم يعثر جامع قارن على روابط منتجات غذائية في خرائط الموقع المسموح بها.")
        if len(product_urls) >= max_discovered:
            raise ValueError("بلغت خرائط الموقع حد الاكتشاف الآمن؛ يلزم تقسيم المصدر إلى خرائط أصغر قبل إكمال الجرد.")
        page_urls = product_urls[offset:offset + max_pages]
        items_by_url: dict[str, dict] = {}
        for page_url in page_urls:
            if not parser.can_fetch(USER_AGENT, page_url):
                continue
            status, html, _ = _read(client, page_url, host)
            if status == 200:
                page_parser = PageParser()
                page_parser.feed(html)
                for item in _products(page_parser, page_url):
                    if item.get("title") and is_food_product(item["title"], item.get("category")):
                        items_by_url[item["product_url"]] = item
            time.sleep(delay)

    next_offset = offset + len(page_urls)
    done = next_offset >= len(product_urls)
    return {
        "items": list(items_by_url.values()),
        "next_offset": None if done else next_offset,
        "done": done,
        "product_urls_discovered": len(product_urls),
        "product_pages_checked": len(page_urls),
    }

def crawl_store_products(store_url: str, config: dict, products: list[dict]) -> list[dict]:
    """Search a store for known Qaren products, then parse permitted product pages."""
    host = _host(store_url)
    origin = urlunparse((urlparse(store_url).scheme, urlparse(store_url).netloc, "", "", "", ""))
    robots_url = origin + "/robots.txt"
    parser = RobotFileParser()
    parser.set_url(robots_url)
    results: dict[str, dict] = {}
    max_queries = max(1, min(int(config.get("max_search_queries", 10)), 30))
    max_pages = max(1, min(int(config.get("max_product_pages", 30)), 100))
    delay = max(2.0, min(float(config.get("request_delay_seconds", 3)), 30.0))
    patterns = config.get("product_url_patterns") or []
    search_template = str(config.get("search_url_template") or "").strip()
    if "{query}" not in search_template and "{barcode}" not in search_template:
        raise ValueError("أضف search_url_template إلى إعدادات الموصل مع {query} أو {barcode}.")

    with httpx.Client(timeout=httpx.Timeout(18.0, connect=6.0), follow_redirects=False, trust_env=False) as client:
        try:
            status, robots_text, _ = _read(client, robots_url, host)
            parser = _robots_parser(status, robots_text)
            parser.set_url(robots_url)
        except PermissionError:
            raise
        except Exception as exc:
            # Fail closed: an unavailable or unreadable robots.txt is not permission.
            raise ValueError("تعذر قراءة robots.txt؛ لم يبدأ جامع الأسعار.") from exc

        if not parser.can_fetch(USER_AGENT, origin + "/"):
            raise PermissionError("سياسة robots.txt تمنع جامع قارن من زيارة المتجر.")

        search_pages = []
        for product in products[:max_queries]:
            query = str(product.get("barcode") or product.get("name_ar") or "").strip()
            if not query:
                continue
            search_url = search_template.replace("{query}", quote(query)).replace("{barcode}", quote(str(product.get("barcode") or "")))
            search_url = urljoin(origin + "/", search_url)
            _same_host_url(search_url, host)
            if not parser.can_fetch(USER_AGENT, search_url):
                continue
            status, html, _ = _read(client, search_url, host)
            if status == 200:
                page_parser = PageParser()
                page_parser.feed(html)
                search_pages.extend(_product_links(page_parser, search_url, host, patterns))
                time.sleep(delay)

        # A small sitemap sample supplements search results; it never becomes an unrestricted crawl.
        sitemap_urls = [origin + "/sitemap.xml"]
        try:
            status, robots_text, _ = _read(client, robots_url, host)
            import re as _re
            declared = _re.findall(r"(?im)^\s*sitemap:\s*(\S+)", robots_text)
            if declared:
                sitemap_urls = declared[:3]
        except Exception:
            pass
        for sitemap_url in sitemap_urls:
            if not parser.can_fetch(USER_AGENT, sitemap_url):
                continue
            try:
                status, xml_text, _ = _read(client, sitemap_url, host)
                if status != 200:
                    continue
                root = ElementTree.fromstring(xml_text)
                for element in root.iter():
                    if element.tag.rsplit("}", 1)[-1] == "loc" and element.text:
                        candidate = element.text.strip()
                        if urlparse(candidate).hostname == host and PRODUCT_PATH_RE.search(urlparse(candidate).path):
                            if parser.can_fetch(USER_AGENT, candidate):
                                search_pages.append(candidate)
                        if len(search_pages) >= max_pages:
                            break
            except (ValueError, ElementTree.ParseError, httpx.HTTPError):
                continue

        unique_urls = list(dict.fromkeys(search_pages))[:max_pages]
        for page_url in unique_urls:
            if not parser.can_fetch(USER_AGENT, page_url):
                continue
            status, html, _ = _read(client, page_url, host)
            if status != 200:
                continue
            page_parser = PageParser()
            page_parser.feed(html)
            for item in _products(page_parser, page_url):
                _same_host_url(item["product_url"], host)
                if item["title"] and is_food_product(item["title"], item.get("category")):
                    results[item["product_url"]] = item
            time.sleep(delay)

    return list(results.values())

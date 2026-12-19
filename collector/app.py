import os
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlparse
from ipaddress import ip_address
import socket
import logging
import time
from pathlib import Path
from contextlib import asynccontextmanager

from dotenv import load_dotenv
import httpx
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException
from muwazin import extract_browse_products, normalize_barcode_result
from store_crawler import crawl_store_products, crawl_store_catalog
from food_filter import is_food_product
from product_matcher import find_name_match
from kanbkam_authorized_feed import kanbkam_authorized_feed

load_dotenv(Path(__file__).resolve().parent.parent / ".env.collector")

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("qaren.collector")

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
WORKER_TOKEN = os.environ["WORKER_TOKEN"]
REST = f"{SUPABASE_URL}/rest/v1"

scheduler = AsyncIOScheduler(timezone="Asia/Riyadh")

@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        recovered = recover_stale_jobs()
        if recovered:
            log.warning("Recovered %s stale collection jobs", recovered)
    except Exception:
        log.exception("Could not recover stale collection jobs during startup")
    scheduler.add_job(
        collect_due,
        "interval",
        seconds=60,
        id="collect-active-connectors",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    scheduler.start()
    log.info("Price collection scheduler started")
    try:
        yield
    finally:
        if scheduler.running:
            scheduler.shutdown(wait=False)
            log.info("Price collection scheduler stopped")

app = FastAPI(title="Qaren Price Collector", version="0.2.0", lifespan=lifespan)

def headers(prefer: str | None = None):
    h = {"apikey": SUPABASE_SERVICE_ROLE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}", "Content-Type": "application/json"}
    if prefer:
        h["Prefer"] = prefer
    return h

def api_get(client, table, params):
    r = client.get(f"{REST}/{table}", params=params, headers=headers())
    r.raise_for_status()
    return r.json()

def api_post(client, table, payload, prefer="return=representation", params=None):
    r = client.post(f"{REST}/{table}", params=params, json=payload, headers=headers(prefer))
    r.raise_for_status()
    return r.json()

def api_patch(client, table, params, payload):
    r = client.patch(f"{REST}/{table}", params=params, json=payload, headers=headers("return=minimal"))
    r.raise_for_status()

def safe_feed_url(url: str):
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise ValueError("مصدر البيانات يجب أن يكون رابط HTTPS صالحاً.")
    if parsed.username or parsed.password:
        raise ValueError("لا تضع بيانات اعتماد داخل رابط المصدر؛ استخدم متغيرات البيئة.")
    try:
        ip = ip_address(parsed.hostname)
        if not ip.is_global:
            raise ValueError("عنوان مصدر البيانات غير مسموح.")
    except ValueError as e:
        if "not permitted" in str(e) or "غير مسموح" in str(e):
            raise
        # Hostnames are resolved and checked to reduce SSRF exposure.
        try:
            addresses = {ip_address(item[4][0]) for item in socket.getaddrinfo(parsed.hostname, 443, type=socket.SOCK_STREAM)}
        except OSError as resolve_error:
            raise ValueError("تعذر التحقق من نطاق مصدر البيانات.") from resolve_error
        if not addresses or any(not address.is_global for address in addresses):
            raise ValueError("نطاق مصدر البيانات يحل إلى عنوان غير عام.")
    return url

def get_path(data, path):
    value = data
    for part in path.split(".") if path else []:
        if isinstance(value, dict):
            value = value.get(part)
        else:
            return None
    return value

def mapped(item, mapping, field):
    return item.get(mapping.get(field, field)) if isinstance(item, dict) else None

def log_sync(client, job_id, store_id, level, message, details=None):
    api_post(client, "sync_logs", {"job_id": job_id, "store_id": store_id, "level": level, "message": message, "details": details or {}})

def listing_is_verified(confidence, match_method, canonical_status, existing_listing=None):
    """Only publish a listing after a strong match to an already-published product or manual approval."""
    if existing_listing and existing_listing.get("is_verified_match") is True:
        return True
    return match_method == "attribute_similarity" and canonical_status == "active" and float(confidence or 0) >= 0.90


def recover_stale_jobs(max_age_minutes=60):
    """Close jobs left running by a previous collector process after an unclean shutdown."""
    cutoff = (datetime.now(timezone.utc) - timedelta(minutes=max_age_minutes)).isoformat()
    recovered = 0
    with httpx.Client(timeout=20) as client:
        jobs = api_get(client, "scraping_jobs", {
            "status": "eq.running", "created_at": f"lt.{cutoff}",
            "select": "id,store_id", "limit": "100"
        })
        for job in jobs:
            finished_at = datetime.now(timezone.utc).isoformat()
            try:
                api_patch(client, "scraping_jobs", {"id": f"eq.{job['id']}"}, {
                    "status": "failed", "error_count": 1,
                    "error_summary": "توقفت عملية الجمع قبل تسجيل اكتمالها؛ أُغلقت المهمة القديمة عند إعادة تشغيل الخدمة.",
                    "finished_at": finished_at
                })
                log_sync(client, job["id"], job.get("store_id"), "warning", "أُغلقت مهمة جمع قديمة متروكة بعد توقف سابق للخدمة")
                recovered += 1
            except Exception:
                log.exception("Could not recover stale collection job %s", job.get("id"))
    return recovered


def store_allows_collection(status: str):
    """Draft stores may sync privately before being activated for public display."""
    return status in {"draft", "active"}


def get_or_create_muwazin_product(client, provider_product):
    barcode = str(provider_product.get("barcode") or "").strip()
    if not barcode:
        return None
    existing = api_get(client, "products", {"barcode": f"eq.{barcode}", "select": "id,name_ar,barcode,brand,model,status", "limit": "2"})
    if len(existing) > 1:
        log.warning("Duplicate local barcode skipped: %s", barcode)
        return None
    if existing:
        return existing[0]
    name = provider_product.get("name") or {}
    name_ar = name.get("ar") if isinstance(name, dict) else str(name or "")
    name_en = name.get("en") if isinstance(name, dict) else None
    name_ar = name_ar or name_en
    if not name_ar:
        return None
    try:
        confidence = float(provider_product.get("matchConfidence") or 0)
    except (TypeError, ValueError):
        confidence = 0
    price_basis = provider_product.get("priceBasis") or "item"
    status = "active" if confidence >= 0.95 and price_basis == "item" else "draft"
    attributes = {
        "source": "muwazin",
        "provider_product_id": provider_product.get("id"),
        "size": provider_product.get("size"),
        "price_basis": price_basis,
        "match_confidence": confidence,
        "category": provider_product.get("category"),
    }
    created = api_post(client, "products", {
        "name_ar": str(name_ar)[:250],
        "name_en": str(name_en)[:250] if name_en else None,
        "barcode": barcode,
        "brand": provider_product.get("brand"),
        "image_url": provider_product.get("image"),
        "normalized_name": str(name_ar).strip().lower(),
        "attributes": attributes,
        "status": status,
    })
    return created[0]


def hide_muwazin_listings(client, product_id, barcode):
    api_patch(client, "store_products", {
        "product_id": f"eq.{product_id}",
        "external_id": f"like.muwazin:{barcode}:*",
    }, {"status": "draft"})


def fetch_muwazin_items(client, connector, max_products=20):
    token = os.getenv("MUWAZIN_API_KEY")
    if not token:
        raise ValueError("MUWAZIN_API_KEY غير مضبوط في ملف .env.collector.")
    config = dict(connector.get("config") or {})
    local_stores = api_get(client, "stores", {"select": "id,slug,status", "limit": "200"})
    local_stores = [store for store in local_stores if store.get("status") in ("active", "draft")]
    output = []
    processed_barcodes = set()
    headers_provider = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    with httpx.Client(timeout=httpx.Timeout(30.0, connect=8.0), follow_redirects=False, trust_env=False) as provider:
        if config.get("catalog_import", True):
            params = {"limit": str(min(max(int(config.get("catalog_page_size", 200)), 1), 200))}
            if config.get("catalog_cursor"):
                params["cursor"] = config["catalog_cursor"]
            page_response = provider.get("https://api.muwazin.me/v1/products", params=params, headers=headers_provider)
            if page_response.status_code == 403:
                body = page_response.json()
                error = body.get("error") or {}
                if error.get("code") == "browse_capped":
                    config["catalog_import"] = False
                    api_patch(client, "store_connectors", {"id": f"eq.{connector['id']}"}, {"config": config})
                else:
                    page_response.raise_for_status()
            else:
                page_response.raise_for_status()
                page, next_cursor = extract_browse_products(page_response.json())
                if not page and next_cursor:
                    raise ValueError("أعاد Muwazin صفحة كتالوج فارغة مع مؤشر متابعة؛ أوقفنا الاستيراد لتجنب حلقة لا نهائية.")
                for provider_product in page:
                    provider_name = provider_product.get("name") or {}
                    provider_title = provider_name.get("ar") or provider_name.get("en") if isinstance(provider_name, dict) else str(provider_name or "")
                    if not is_food_product(provider_title, provider_product.get("category")):
                        continue
                    barcode = str(provider_product.get("barcode") or "").strip()
                    if not barcode:
                        continue
                    local_product = get_or_create_muwazin_product(client, provider_product)
                    if not local_product:
                        continue
                    processed_barcodes.add(barcode)
                    hide_muwazin_listings(client, local_product["id"], barcode)
                    output.extend(normalize_barcode_result(provider_product, local_stores, local_product))
                config["catalog_cursor"] = next_cursor
                if not next_cursor:
                    config["catalog_import"] = False
                api_patch(client, "store_connectors", {"id": f"eq.{connector['id']}"}, {"config": config})

        products = api_get(client, "products", {
            "status": "eq.active", "barcode": "not.is.null",
            "select": "id,name_ar,barcode,brand,model,status,updated_at",
            "order": "updated_at.asc", "limit": str(max_products)
        })
        for index, product in enumerate(products):
            barcode = str(product.get("barcode") or "").strip()
            if not barcode or barcode in processed_barcodes:
                continue
            response = provider.get(
                f"https://api.muwazin.me/v1/barcodes/{quote(barcode, safe='')}",
                headers=headers_provider,
            )
            if response.status_code == 404:
                hide_muwazin_listings(client, product["id"], barcode)
            elif response.status_code == 429:
                retry_after = min(int(response.headers.get("Retry-After", "30")), 60)
                raise ValueError(f"تجاوز حد طلبات Muwazin؛ أعد المحاولة بعد {retry_after} ثانية.")
            else:
                response.raise_for_status()
                hide_muwazin_listings(client, product["id"], barcode)
                output.extend(normalize_barcode_result(response.json(), local_stores, product))
            api_patch(client, "products", {"id": f"eq.{product['id']}"}, {"updated_at": datetime.now(timezone.utc).isoformat()})
            if index < len(products) - 1:
                time.sleep(2.1)
    return output


def collect_one(connector_id: str):
    with httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0), follow_redirects=False) as client:
        rows = api_get(client, "store_connectors", {"id": f"eq.{connector_id}", "select": "*", "limit": "1"})
        if not rows:
            raise ValueError("الموصل غير موجود.")
        connector = rows[0]
        if connector["status"] != "active":
            return {"skipped": True, "reason": "connector_not_active"}
        store_rows = api_get(client, "stores", {"id": f"eq.{connector['store_id']}", "select": "id,name_ar,status", "limit": "1"})
        if not store_rows or not store_allows_collection(store_rows[0]["status"]):
            raise ValueError("المتجر مؤرشف أو غير موجود.")
        config = connector.get("config") or {}
        api_patch(client, "store_connectors", {"id": f"eq.{connector_id}"}, {"last_attempt_at": datetime.now(timezone.utc).isoformat()})
        secret_name = "CONNECTOR_" + "".join(ch if ch.isalnum() else "_" for ch in connector["connector_key"].upper()) + "_TOKEN"
        token = os.getenv(secret_name)
        request_headers = {"Accept": "application/json"}
        if token:
            request_headers["Authorization"] = f"Bearer {token}"
        job = api_post(client, "scraping_jobs", {"store_id": connector["store_id"], "connector_id": connector_id, "job_type": "price_sync", "status": "running", "started_at": datetime.now(timezone.utc).isoformat()})
        job_id = job[0]["id"]
        try:
            if config.get("provider") == "kanbkam_authorized_api":
                items, mapping = kanbkam_authorized_feed(config)
            elif config.get("provider") == "muwazin":
                items = fetch_muwazin_items(client, connector, max_products=int(config.get("max_products_per_run", 20)))
                mapping = {}
            elif config.get("provider") == "store_catalog_crawler":
                store_url = safe_feed_url(config.get("store_url", ""))
                catalog_result = crawl_store_catalog(store_url, config)
                items = catalog_result["items"]
                if catalog_result["done"]:
                    config["catalog_complete"] = True
                    config.pop("catalog_offset", None)
                else:
                    config["catalog_complete"] = False
                    config["catalog_offset"] = catalog_result["next_offset"]
                api_patch(client, "store_connectors", {"id": f"eq.{connector_id}"}, {"config": config})
                mapping = {}
            elif config.get("provider") == "store_crawler":
                store_url = safe_feed_url(config.get("store_url", ""))
                page_size = max(1, min(int(config.get("max_search_queries", 10)), 30))
                catalog_params = {
                    "status": "eq.active",
                    "select": "id,name_ar,barcode,brand,model,status",
                    "order": "id.asc",
                    "limit": str(page_size)
                }
                last_product_id = config.get("last_product_id")
                if last_product_id:
                    catalog_params["id"] = f"gt.{last_product_id}"
                catalog = api_get(client, "products", catalog_params)
                if not catalog and last_product_id:
                    config.pop("last_product_id", None)
                    catalog_params.pop("id", None)
                    catalog = api_get(client, "products", catalog_params)
                items = crawl_store_products(store_url, config, catalog)
                if catalog:
                    config["last_product_id"] = catalog[-1]["id"]
                    api_patch(client, "store_connectors", {"id": f"eq.{connector_id}"}, {"config": config})
                mapping = {}
            else:
                feed_url = safe_feed_url(config.get("feed_url", ""))
                response = client.get(feed_url, headers=request_headers)
                response.raise_for_status()
                data = response.json()
                items = get_path(data, config.get("items_path", "products"))
                if not isinstance(items, list):
                    raise ValueError("يجب أن يحتوي JSON على مصفوفة منتجات في المسار المحدد.")
                mapping = config.get("field_mapping") or {}
            food_categories = api_get(client, "categories", {"slug": "eq.food-beverages", "select": "id", "limit": "1"})
            if not food_categories:
                raise ValueError("تصنيف الأغذية والمشروبات غير موجود في قاعدة البيانات.")
            food_category_id = food_categories[0]["id"]
            seen = changed = errors = 0
            synced_store_ids = set()
            for item in items:
                try:
                    external_id = mapped(item, mapping, "external_id")
                    title = mapped(item, mapping, "title")
                    category = mapped(item, mapping, "category")
                    if not is_food_product(title, category):
                        continue
                    product_url = mapped(item, mapping, "product_url")
                    price = mapped(item, mapping, "price")
                    barcode = mapped(item, mapping, "barcode")
                    item_store_id = mapped(item, mapping, "store_id") or connector["store_id"]
                    if not external_id or not title or not product_url or price is None:
                        raise ValueError("سجل المنتج ينقصه external_id أو title أو product_url أو price.")
                    price = float(price)
                    if price <= 0:
                        raise ValueError("السعر يجب أن يكون أكبر من صفر.")
                    safe_feed_url(product_url)
                    # Stable source identity first; cross-store identity is resolved by product name.
                    existing_listing = api_get(client, "store_products", {"store_id": f"eq.{item_store_id}", "external_id": f"eq.{external_id}", "select": "product_id,is_verified_match,status,match_confidence", "limit": "1"})
                    canonical = None
                    confidence = 1.0
                    match_method = None
                    candidates = api_get(client, "products", {
                        "select": "id,name_ar,name_en,brand,model,image_url,status",
                        "order": "created_at.asc",
                        "limit": "1000"
                    })
                    if existing_listing:
                        current_id = existing_listing[0]["product_id"]
                        current_rows = [row for row in candidates if row["id"] == current_id]
                        current_product = current_rows[0] if current_rows else None
                        alternatives = [row for row in candidates if row["id"] != current_id]
                        alternative, alternative_score = find_name_match(str(title), alternatives)
                        if alternative:
                            # Reconcile previously imported per-store drafts with the shared canonical product.
                            canonical = alternative
                            product_id = canonical["id"]
                            confidence = alternative_score
                            match_method = "attribute_similarity"
                        else:
                            canonical = current_product
                            product_id = current_id
                            confidence = 1.0
                            match_method = None
                    else:
                        canonical, confidence = find_name_match(str(title), candidates)
                        if canonical:
                            product_id = canonical["id"]
                            match_method = "attribute_similarity"
                        else:
                            created = api_post(client, "products", {
                                "name_ar": str(title)[:250],
                                "brand": mapped(item, mapping, "brand"),
                                "model": mapped(item, mapping, "model"),
                                "image_url": mapped(item, mapping, "image_url"),
                                "category_id": food_category_id,
                                "status": "active",
                                "normalized_name": str(title).strip().lower()
                            })
                            product_id = created[0]["id"]
                            canonical = {"id": product_id, "image_url": mapped(item, mapping, "image_url")}
                            match_method = None
                            confidence = 1.0
                    verified = listing_is_verified(confidence, match_method, (canonical or {}).get("status"), existing_listing[0] if existing_listing else None)
                    if canonical:
                        api_patch(client, "products", {"id": f"eq.{product_id}"}, {
                            "status": "active" if verified else (canonical.get("status") or "draft"),
                            "category_id": food_category_id,
                            "image_url": canonical.get("image_url") or mapped(item, mapping, "image_url"),
                            "updated_at": datetime.now(timezone.utc).isoformat()
                        })
                    canonical_image = (canonical or {}).get("image_url") or mapped(item, mapping, "image_url")
                    if canonical_image and not (canonical or {}).get("image_url"):
                        api_patch(client, "products", {"id": f"eq.{product_id}"}, {"image_url": canonical_image})
                    if canonical_image:
                        # Every store offer for this canonical product displays the same image.
                        api_patch(client, "store_products", {"product_id": f"eq.{product_id}"}, {"image_url": canonical_image})
                    stale = mapped(item, mapping, "stale") is True
                    currency = mapped(item, mapping, "currency") or "SAR"
                    availability = "unknown" if stale else (mapped(item, mapping, "availability") or "unknown")
                    listing = api_post(client, "store_products", {
                        "store_id": item_store_id, "product_id": product_id, "external_id": str(external_id),
                        "title_at_store": str(title)[:250], "product_url": product_url, "image_url": canonical_image,
                        "currency": currency, "availability": str(availability), "is_verified_match": verified,
                        "match_method": match_method, "match_confidence": confidence,
                        "last_seen_at": datetime.now(timezone.utc).isoformat(), "last_price_at": mapped(item, mapping, "observed_at") or datetime.now(timezone.utc).isoformat(),
                        "status": "active" if verified and not stale else "draft"
                    }, prefer="resolution=merge-duplicates,return=representation", params={"on_conflict": "store_id,external_id"})
                    listing_id = listing[0]["id"]
                    latest = api_get(client, "price_history", {"store_product_id": f"eq.{listing_id}", "select": "price", "order": "observed_at.desc", "limit": "1"})
                    if not stale and (not latest or float(latest[0]["price"]) != price):
                        api_post(client, "price_history", {"store_product_id": listing_id, "price": price, "original_price": mapped(item, mapping, "original_price"), "currency": currency, "availability": str(availability), "observed_at": mapped(item, mapping, "observed_at") or datetime.now(timezone.utc).isoformat(), "source_reference": mapped(item, mapping, "source_reference")})
                        changed += 1
                    seen += 1
                    synced_store_ids.add(item_store_id)
                except Exception as item_error:
                    errors += 1
                    log_sync(client, job_id, connector["store_id"], "warning", "تم تجاوز سجل منتج غير صالح", {"error": str(item_error)[:500]})
            status = "succeeded" if errors == 0 else ("partial" if seen else "failed")
            api_patch(client, "scraping_jobs", {"id": f"eq.{job_id}"}, {"status": status, "products_seen": seen, "prices_changed": changed, "error_count": errors, "finished_at": datetime.now(timezone.utc).isoformat()})
            api_patch(client, "store_connectors", {"id": f"eq.{connector_id}"}, {"last_attempt_at": datetime.now(timezone.utc).isoformat(), "last_success_at": datetime.now(timezone.utc).isoformat() if seen else connector.get("last_success_at"), "last_error": None if errors == 0 else f"{errors} invalid feed records"})
            for synced_store_id in synced_store_ids:
                api_patch(client, "stores", {"id": f"eq.{synced_store_id}"}, {"last_successful_sync_at": datetime.now(timezone.utc).isoformat()})
            log_sync(client, job_id, connector["store_id"], "info", "انتهت مزامنة مصدر الأسعار", {"products_seen": seen, "prices_changed": changed, "errors": errors})
            return {"job_id": job_id, "products_seen": seen, "prices_changed": changed, "errors": errors, "status": status}
        except Exception as exc:
            api_patch(client, "scraping_jobs", {"id": f"eq.{job_id}"}, {"status": "failed", "error_count": 1, "error_summary": str(exc)[:1000], "finished_at": datetime.now(timezone.utc).isoformat()})
            api_patch(client, "store_connectors", {"id": f"eq.{connector_id}"}, {"status": "error", "last_attempt_at": datetime.now(timezone.utc).isoformat(), "last_error": str(exc)[:1000]})
            log_sync(client, job_id, connector["store_id"], "error", "فشلت مزامنة مصدر الأسعار", {"error": str(exc)[:1000]})
            raise

def connector_min_interval_minutes(item):
    """Use a shorter cadence while a bounded catalog import is still in progress."""
    config = item.get("config") or {}
    if config.get("provider") == "store_catalog_crawler" and not config.get("catalog_complete", False):
        return max(15, min(int(config.get("initial_import_interval_minutes", 15)), 60))
    return max(15, int(item["min_interval_minutes"]))


def connector_is_due(item, now=None):
    now = now or datetime.now(timezone.utc)
    last = item.get("last_attempt_at") or item.get("last_success_at")
    if not last:
        return True
    last_at = datetime.fromisoformat(last.replace("Z", "+00:00"))
    return now - last_at >= timedelta(minutes=connector_min_interval_minutes(item))


def collect_due():
    now = datetime.now(timezone.utc)
    with httpx.Client(timeout=20) as client:
        connectors = api_get(client, "store_connectors", {"status": "eq.active", "select": "id,min_interval_minutes,last_attempt_at,last_success_at,config", "limit": "200"})
    attempted = succeeded = failed = 0
    for item in connectors:
        if connector_is_due(item, now):
            attempted += 1
            try:
                result = collect_one(item["id"])
                if result.get("status") in ("succeeded", "partial"):
                    succeeded += 1
                elif result.get("skipped"):
                    continue
                else:
                    failed += 1
            except Exception:
                failed += 1
                log.exception("Scheduled collection failed for connector %s", item["id"])
    return {"attempted": attempted, "succeeded": succeeded, "failed": failed}

@app.get("/health")
def health():
    return {"status": "ok", "service": "qaren-collector", "scheduler_running": scheduler.running}

@app.post("/collect/{connector_id}", status_code=202)
def manual_collect(connector_id: str, background_tasks: BackgroundTasks, x_worker_token: str | None = Header(default=None)):
    if not x_worker_token or x_worker_token != WORKER_TOKEN:
        raise HTTPException(status_code=401, detail="Unauthorized")
    background_tasks.add_task(collect_one, connector_id)
    return {"queued": True, "connector_id": connector_id}

from pydantic import BaseModel, Field
from discovery import discover_store_sources

class DiscoveryRequest(BaseModel):
    website_url: str = Field(min_length=12, max_length=2048)

@app.post("/discover")
def discover_sources(payload: DiscoveryRequest, x_worker_token: str | None = Header(default=None)):
    if not x_worker_token or x_worker_token != WORKER_TOKEN:
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        return discover_store_sources(payload.website_url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

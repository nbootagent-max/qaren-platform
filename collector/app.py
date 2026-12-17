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
from muwazin import normalize_barcode_result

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

def store_allows_collection(status: str):
    """Draft stores may sync privately before being activated for public display."""
    return status in {"draft", "active"}


def fetch_muwazin_items(client, max_products=20):
    token = os.getenv("MUWAZIN_API_KEY")
    if not token:
        raise ValueError("MUWAZIN_API_KEY غير مضبوط في ملف .env.collector.")
    products = api_get(client, "products", {
        "status": "eq.active", "barcode": "not.is.null",
        "select": "id,name_ar,barcode,brand,model", "limit": str(max_products)
    })
    local_stores = api_get(client, "stores", {"select": "id,slug,status", "limit": "200"})
    local_stores = [store for store in local_stores if store.get("status") in ("active", "draft")]
    output = []
    with httpx.Client(timeout=httpx.Timeout(20.0, connect=8.0), follow_redirects=False, trust_env=False) as provider:
        for index, product in enumerate(products):
            barcode = str(product.get("barcode") or "").strip()
            if not barcode:
                continue
            response = provider.get(
                f"https://api.muwazin.me/v1/barcodes/{quote(barcode, safe='')}",
                headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
            )
            if response.status_code == 404:
                api_patch(client, "store_products", {"product_id": f"eq.{product['id']}", "external_id": f"like.muwazin:{barcode}:*"}, {"status": "draft"})
                continue
            if response.status_code == 429:
                retry_after = min(int(response.headers.get("Retry-After", "30")), 60)
                raise ValueError(f"تجاوز حد طلبات Muwazin؛ أعد المحاولة بعد {retry_after} ثانية.")
            response.raise_for_status()
            # Hide this barcode's previous provider listings first; only fresh returned offers are reactivated.
            api_patch(client, "store_products", {"product_id": f"eq.{product['id']}", "external_id": f"like.muwazin:{barcode}:*"}, {"status": "draft"})
            output.extend(normalize_barcode_result(response.json(), local_stores, product))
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
            if config.get("provider") == "muwazin":
                items = fetch_muwazin_items(client, max_products=int(config.get("max_products_per_run", 20)))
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
            seen = changed = errors = 0
            synced_store_ids = set()
            for item in items:
                try:
                    external_id = mapped(item, mapping, "external_id")
                    title = mapped(item, mapping, "title")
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
                    product_rows = []
                    if barcode:
                        product_rows = api_get(client, "products", {"barcode": f"eq.{barcode}", "select": "id,status", "limit": "2"}) if barcode else []
                    if len(product_rows) > 1:
                        raise ValueError("الباركود مرتبط بأكثر من منتج؛ يلزم تدقيق المطابقة يدوياً.")
                    verified = len(product_rows) == 1 and product_rows[0]["status"] == "active"
                    if product_rows:
                        product_id = product_rows[0]["id"]
                    else:
                        existing_listing = api_get(client, "store_products", {"store_id": f"eq.{item_store_id}", "external_id": f"eq.{external_id}", "select": "product_id", "limit": "1"})
                        if existing_listing:
                            product_id = existing_listing[0]["product_id"]
                        else:
                            draft = api_post(client, "products", {"name_ar": str(title)[:250], "barcode": str(barcode) if barcode else None, "brand": mapped(item, mapping, "brand"), "model": mapped(item, mapping, "model"), "status": "draft", "normalized_name": str(title).strip().lower()})
                            product_id = draft[0]["id"]
                    stale = mapped(item, mapping, "stale") is True
                    currency = mapped(item, mapping, "currency") or "SAR"
                    availability = "unknown" if stale else (mapped(item, mapping, "availability") or "unknown")
                    listing = api_post(client, "store_products", {
                        "store_id": item_store_id, "product_id": product_id, "external_id": str(external_id),
                        "title_at_store": str(title)[:250], "product_url": product_url, "image_url": mapped(item, mapping, "image_url"),
                        "currency": currency, "availability": str(availability), "is_verified_match": verified,
                        "match_method": "barcode" if verified else None, "match_confidence": 1 if verified else 0,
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

def connector_is_due(item, now=None):
    now = now or datetime.now(timezone.utc)
    last = item.get("last_attempt_at") or item.get("last_success_at")
    if not last:
        return True
    last_at = datetime.fromisoformat(last.replace("Z", "+00:00"))
    return now - last_at >= timedelta(minutes=int(item["min_interval_minutes"]))


def collect_due():
    now = datetime.now(timezone.utc)
    with httpx.Client(timeout=20) as client:
        connectors = api_get(client, "store_connectors", {"status": "eq.active", "select": "id,min_interval_minutes,last_attempt_at,last_success_at", "limit": "200"})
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

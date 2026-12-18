"""Licensed Kanbkam API/feed adapter for Qaren.

This adapter intentionally does not crawl Kanbkam pages. It only consumes a
partner-approved API/feed after an explicit local license gate is enabled.
"""
from __future__ import annotations

import os
from urllib.parse import urlparse

import httpx


def kanbkam_authorized_feed(config: dict) -> tuple[list, dict]:
    if os.getenv("KANBKAM_LICENSE_CONFIRMED", "").strip().lower() != "true":
        raise ValueError("جامع كان بكام متوقف: يلزم تأكيد الترخيص كتابياً أولاً.")
    endpoint = os.getenv("KANBKAM_API_URL", "").strip()
    approved_host = os.getenv("KANBKAM_API_HOST", "").strip().lower()
    if not endpoint or not approved_host:
        raise ValueError("يلزم ضبط KANBKAM_API_URL وKANBKAM_API_HOST بعد استلام وثائق الوصول الرسمية.")
    parsed = urlparse(endpoint)
    if parsed.scheme != "https" or not parsed.hostname or parsed.hostname.lower() != approved_host:
        raise ValueError("نطاق واجهة كان بكام لا يطابق النطاق المعتمد في KANBKAM_API_HOST.")
    if parsed.username or parsed.password:
        raise ValueError("لا تضع بيانات الاعتماد داخل رابط API.")
    token = os.getenv("KANBKAM_API_TOKEN", "").strip()
    if not token:
        raise ValueError("مفتاح KANBKAM_API_TOKEN غير مضبوط.")
    headers = {"Accept": "application/json", "Authorization": f"Bearer {token}"}
    params = dict(config.get("query_params") or {})
    timeout = httpx.Timeout(30.0, connect=8.0)
    with httpx.Client(timeout=timeout, follow_redirects=False, trust_env=False) as client:
        response = client.get(endpoint, params=params, headers=headers)
        if response.status_code in (401, 403, 407, 429):
            raise ValueError(f"أوقِف جامع كان بكام بسبب رفض الوصول أو حد الطلبات (HTTP {response.status_code}).")
        response.raise_for_status()
        payload = response.json()
    path = config.get("items_path", "data.items")
    value = payload
    for key in path.split(".") if path else []:
        value = value.get(key) if isinstance(value, dict) else None
    if not isinstance(value, list):
        raise ValueError("استجابة كان بكام لا تحتوي قائمة منتجات في items_path المحدد.")
    mapping = config.get("field_mapping") or {
        "external_id": "id",
        "title": "name",
        "category": "category",
        "product_url": "url",
        "price": "price",
        "original_price": "original_price",
        "image_url": "image",
        "brand": "brand",
        "barcode": "barcode",
        "currency": "currency",
        "availability": "availability",
        "observed_at": "updated_at",
    }
    return value, mapping

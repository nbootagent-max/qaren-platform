"""Muwazin Data API normalization. API calls are made by the collector only."""
from __future__ import annotations

from urllib.parse import urlparse


def normalize_barcode_result(data: dict, local_stores: list[dict], product: dict) -> list[dict]:
    root = data.get("product") if isinstance(data.get("product"), dict) else data
    prices = (data.get("prices") or root.get("prices", [])) if isinstance(root, dict) else []
    if not isinstance(prices, list):
        return []
    stores_by_slug = {str(store.get("slug", "")).lower(): store for store in local_stores}
    name = root.get("name") or {}
    title = name.get("ar") if isinstance(name, dict) else str(name or "")
    title = title or product.get("name_ar") or ""
    image = root.get("image")
    output = []
    for offer in prices:
        if not isinstance(offer, dict):
            continue
        retailer = str(offer.get("retailer", "")).lower()
        store = stores_by_slug.get(retailer)
        if not store:
            continue
        # Qaren's current schema has no explicit price-basis column. Only compare pack/item prices.
        if offer.get("priceBasis") != "item":
            continue
        try:
            price = float(offer.get("price"))
        except (TypeError, ValueError):
            continue
        if price <= 0:
            continue
        product_url = str(offer.get("url") or "")
        parsed = urlparse(product_url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            continue
        stale = offer.get("stale") is True
        availability = "unknown" if stale else (
            "in_stock" if offer.get("inStock") is True else (
                "out_of_stock" if offer.get("inStock") is False else "unknown"
            )
        )
        scraped_at = offer.get("scrapedAt") or root.get("updatedAt")
        output.append({
            "store_id": store["id"],
            "external_id": f"muwazin:{product.get('barcode')}:{retailer}",
            "title": str(title)[:250],
            "product_url": product_url,
            "image_url": image if isinstance(image, str) else None,
            "price": price,
            "original_price": offer.get("originalPrice"),
            "currency": str(offer.get("currency") or "SAR")[:8],
            "availability": availability,
            "stale": stale,
            "barcode": product.get("barcode"),
            "brand": root.get("brand") or product.get("brand"),
            "model": root.get("model") or product.get("model"),
            "observed_at": scraped_at,
            "source_reference": f"muwazin:{retailer}",
            "match_confidence": 1.0,
        })
    return output


def extract_browse_products(data: dict) -> tuple[list[dict], str | None]:
    """Accept documented cursor pages and tolerate common collection wrappers."""
    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)], None
    if not isinstance(data, dict):
        return [], None
    for key in ("items", "results", "products"):
        value = data.get(key)
        if isinstance(value, list):
            return [item for item in value if isinstance(item, dict)], data.get("nextCursor")
    value = data.get("data")
    if isinstance(value, list):
        return [item for item in value if isinstance(item, dict)], data.get("nextCursor")
    if isinstance(value, dict):
        for key in ("items", "results", "products"):
            nested = value.get(key)
            if isinstance(nested, list):
                return [item for item in nested if isinstance(item, dict)], data.get("nextCursor") or value.get("nextCursor")
    return [], data.get("nextCursor")

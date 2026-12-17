# Qaren price-source strategy

Last reviewed: 2026-12-17

## Source priority

1. Retailer-owned product/price API or merchant feed, with written permission for comparison-site display.
2. Partner/affiliate product feed whose contract permits storing and displaying prices.
3. Public product pages only when the retailer's terms and applicable rules permit the intended automated use. Respect robots.txt, request limits and site availability.
4. Licensed third-party price-data API for coverage gaps.

Do not treat a successful HTTP request, a public page, or a discovered endpoint as permission to republish its data. Never bypass login walls, CAPTCHAs, bot protections or technical access controls.

## Saudi grocery data providers investigated

### Muwazin Data API — preferred evaluation candidate

- Published coverage: 22 grocery chains, more than 92,000 products, branch-level pricing in dozens of cities, daily refresh, product matching, promotions, stock and history.
- Barcode lookup: `GET /v1/barcodes/{barcode}`; name search: `GET /v1/products?q=...`; retailer coverage: `GET /v1/retailers`.
- The published examples include Panda and Othaim. Verify exact coverage for each Qaren store against `/v1/retailers` before mapping it.
- Evaluation: free, 14 days, 200 products of browse and 500 units; evaluation access is for proof of concept, not commercial operation.
- Developer: SAR 299/month, 50,000 units/month and 10,000 products of browse. Paid plans allow building a price-comparison app and showing prices to end users. Reselling the underlying data as a feed, file or API requires separate written permission.
- API key must remain server-side. Every price includes retailer, source product URL, collection time and a stale indicator. Preserve source attribution and freshness in Qaren.

Official pages:
- https://muwazin.me/data/
- https://muwazin.me/developers/docs/
- https://muwazin.me/developers/terms/

### Wafrio — do not integrate without a separate written licence

- Its developer API advertises 500 free requests/day, search by barcode/name, product details, offers, stores and city data.
- Its published terms require attribution and prohibit reselling the data or building a competing reference service. Since Qaren is a price-comparison service, this is a direct conflict unless Wafrio grants a separate written licence.

Official page:
- https://www.wafrio.com/developers

## Qaren connector contract

Every connector must retain:
- retailer/store identity and original product URL;
- source/provider identifier and collection timestamp;
- numeric price, currency, original price when available;
- availability and stale state;
- product barcode, brand, model and pack size/unit;
- match method and confidence.

Never compare unlike price bases (for example, per-item against per-kilogram) or different pack sizes as though they were the same item. Barcode is the preferred key; fallback matching requires brand + model/name + exact pack size/unit and must remain reviewable. Low-confidence matches stay draft and are not public.

## Operational policy

- Discovery is read-only and creates candidates only.
- A human approves the source and connector configuration before collection is activated.
- A failed or stale source must be marked stale; never silently carry an old price as current.
- Keep per-source rate limits, retries with backoff, bounded response sizes, timeouts and structured sync logs.
- Prefer daily collection where the source refreshes daily. Do not increase polling frequency beyond the source contract or its published freshness.

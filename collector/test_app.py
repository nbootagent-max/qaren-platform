import os
import unittest
from datetime import datetime, timedelta, timezone

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-only-placeholder")
os.environ.setdefault("WORKER_TOKEN", "test-only-placeholder")

from app import connector_is_due, connector_min_interval_minutes, get_path, mapped, safe_feed_url, store_allows_collection
from discovery import DiscoveryHTMLParser, _product_offers, validate_public_https_url
from muwazin import extract_browse_products, normalize_barcode_result
from food_filter import is_food_product


class CollectorHelpersTest(unittest.TestCase):
    def test_nested_items_path(self):
        self.assertEqual(get_path({"data": {"items": [1, 2]}}, "data.items"), [1, 2])

    def test_missing_items_path(self):
        self.assertIsNone(get_path({"data": []}, "data.products"))

    def test_field_mapping(self):
        self.assertEqual(mapped({"gtin": "123"}, {"barcode": "gtin"}, "barcode"), "123")

    def test_rejects_http_feed(self):
        with self.assertRaises(ValueError):
            safe_feed_url("http://merchant.example/feed.json")

    def test_rejects_localhost_feed(self):
        with self.assertRaises(ValueError):
            safe_feed_url("https://127.0.0.1/feed.json")

    def test_draft_store_can_sync_before_public_activation(self):
        self.assertTrue(store_allows_collection("draft"))
        self.assertTrue(store_allows_collection("active"))

    def test_archived_store_cannot_sync(self):
        self.assertFalse(store_allows_collection("archived"))

    def test_food_filter_accepts_grocery_products(self):
        self.assertTrue(is_food_product("جالكسي شوكولاتة بالحليب 30 جم"))
        self.assertTrue(is_food_product("Lay’s Chili Potato Chips 155g"))

    def test_food_filter_rejects_sanitary_products(self):
        self.assertFalse(is_food_product("أولويز فوط صحية نسائية 50 فوطة"))
        self.assertFalse(is_food_product("Always Sanitary Pads 50 count"))

    def test_connector_without_previous_run_is_due(self):
        self.assertTrue(connector_is_due({"min_interval_minutes": 60}))

    def test_connector_respects_minimum_interval(self):
        now = datetime.now(timezone.utc)
        item = {
            "min_interval_minutes": 60,
            "last_attempt_at": (now - timedelta(minutes=59)).isoformat(),
        }
        self.assertFalse(connector_is_due(item, now))
        item["last_attempt_at"] = (now - timedelta(minutes=61)).isoformat()
        self.assertTrue(connector_is_due(item, now))

    def test_catalog_import_uses_fifteen_minute_cadence(self):
        item = {
            "min_interval_minutes": 720,
            "config": {"provider": "store_catalog_crawler", "catalog_complete": False},
        }
        self.assertEqual(connector_min_interval_minutes(item), 15)

    def test_completed_catalog_returns_to_normal_refresh_cadence(self):
        item = {
            "min_interval_minutes": 720,
            "config": {"provider": "store_catalog_crawler", "catalog_complete": True},
        }
        self.assertEqual(connector_min_interval_minutes(item), 720)

    def test_catalog_import_interval_is_bounded(self):
        item = {
            "min_interval_minutes": 720,
            "config": {"provider": "store_catalog_crawler", "initial_import_interval_minutes": 1},
        }
        self.assertEqual(connector_min_interval_minutes(item), 15)


if __name__ == "__main__":
    unittest.main()

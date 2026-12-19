import os
import unittest
from datetime import datetime, timedelta, timezone

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-only-placeholder")
os.environ.setdefault("WORKER_TOKEN", "test-only-placeholder")

from app import connector_is_due, connector_min_interval_minutes, get_path, listing_is_verified, mapped, safe_feed_url, store_allows_collection
from discovery import DiscoveryHTMLParser, _product_offers, validate_public_https_url
from muwazin import extract_browse_products, normalize_barcode_result
from product_matcher import find_name_match, name_similarity, size_signature


class CollectorHelpersTest(unittest.TestCase):
    def test_arabic_name_matching_ignores_diacritics_and_spacing(self):
        self.assertGreaterEqual(name_similarity("حليب نستله 450 جرام", "حليب نستله 450 جم"), 0.90)

    def test_size_difference_prevents_match(self):
        self.assertEqual(name_similarity("تونة ريو ماري 4x80 جم", "تونة ريو ماري 6x80 جم"), 0.0)

    def test_name_match_returns_best_unique_candidate(self):
        candidate = {"id": "1", "name_ar": "أرز الوليمة بسمتي 10 كجم"}
        match, score = find_name_match("أرز الوليمة بسمتي 10 كجم", [candidate])
        self.assertEqual(match["id"], "1")
        self.assertEqual(score, 1.0)

    def test_ambiguous_name_match_is_not_auto_merged(self):
        candidates = [
            {"id": "1", "name_ar": "حليب كامل الدسم 1 لتر"},
            {"id": "2", "name_ar": "حليب كامل الدسم 1 لتر"}
        ]
        match, _ = find_name_match("حليب كامل الدسم 1 لتر", candidates)
        self.assertIsNone(match)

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

    def test_new_unmatched_product_stays_unverified(self):
        self.assertFalse(listing_is_verified(1.0, None, "draft"))

    def test_high_confidence_match_to_published_product_can_be_verified(self):
        self.assertTrue(listing_is_verified(0.95, "attribute_similarity", "active"))

    def test_high_confidence_match_to_draft_product_stays_unverified(self):
        self.assertFalse(listing_is_verified(0.99, "attribute_similarity", "draft"))

    def test_manual_approval_is_preserved(self):
        self.assertTrue(listing_is_verified(0.0, None, "draft", {"is_verified_match": True}))

    def test_draft_store_can_sync_before_public_activation(self):
        self.assertTrue(store_allows_collection("draft"))
        self.assertTrue(store_allows_collection("active"))

    def test_archived_store_cannot_sync(self):
        self.assertFalse(store_allows_collection("archived"))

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

import os
import unittest

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-only-placeholder")
os.environ.setdefault("WORKER_TOKEN", "test-only-placeholder")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")

from app import get_path, mapped, safe_feed_url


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


if __name__ == "__main__":
    unittest.main()

import unittest

from discovery import _robots_parser


class DiscoveryRobotsTests(unittest.TestCase):
    def test_rejects_unavailable_or_empty_robots(self):
        for status, body in ((None, ""), (404, ""), (503, "temporary error"), (200, "")):
            with self.subTest(status=status, body=body):
                with self.assertRaises(ValueError):
                    _robots_parser(status, body)

    def test_obeys_disallow_rules(self):
        parser = _robots_parser(
            200,
            "User-agent: QarenPriceDiscovery\nDisallow: /private/\nAllow: /products/",
        )
        self.assertTrue(parser.can_fetch("QarenPriceDiscovery", "https://shop.example/products/item"))
        self.assertFalse(parser.can_fetch("QarenPriceDiscovery", "https://shop.example/private/item"))


if __name__ == "__main__":
    unittest.main()

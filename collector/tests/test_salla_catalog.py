import unittest

from food_filter import is_food_product
from store_crawler import PRODUCT_PATH_RE, PageParser, _product_links, _products


class SallaCatalogTests(unittest.TestCase):
    def test_salla_product_urls_are_detected(self):
        self.assertIsNotNone(PRODUCT_PATH_RE.search("/ar/soft-sugar-family/p544968054"))
        self.assertIsNotNone(PRODUCT_PATH_RE.search("/en/family-rice/p971839449"))
        self.assertIsNone(PRODUCT_PATH_RE.search("/ar/offers"))

    def test_salla_product_link_is_discovered_from_catalog_page(self):
        parser = PageParser()
        parser.feed('<a href="/ar/soft-sugar-family/p544968054">سكر</a>')
        links = _product_links(parser, "https://jomlah.app/ar", "jomlah.app", ["/products/", "/product/", "/p/"])
        self.assertEqual(links, ["https://jomlah.app/ar/soft-sugar-family/p544968054"])

    def test_salla_jsonld_product_offer_is_parsed(self):
        parser = PageParser()
        parser.feed('''
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "Product",
          "name": "سكر ناعم الأسرة 1 كيلو - عبوة 20 حبة",
          "sku": "789345",
          "image": "https://jomlah.app/images/sugar.jpg",
          "offers": {
            "@type": "Offer",
            "url": "https://jomlah.app/ar/soft-sugar-family/p544968054",
            "price": "89.70",
            "priceCurrency": "SAR",
            "availability": "https://schema.org/InStock"
          }
        }
        </script>
        ''')
        items = _products(parser, "https://jomlah.app/ar/soft-sugar-family/p544968054")
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["external_id"], "789345")
        self.assertEqual(items[0]["price"], 89.70)
        self.assertEqual(items[0]["currency"], "SAR")
        self.assertEqual(items[0]["availability"], "in_stock")
        self.assertTrue(is_food_product(items[0]["title"]))


if __name__ == "__main__":
    unittest.main()

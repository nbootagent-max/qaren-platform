import unittest

from store_crawler import PageParser, _products, _product_links


class StoreCrawlerTests(unittest.TestCase):
    def test_extracts_product_offer_jsonld(self):
        parser = PageParser()
        parser.feed("""
        <script type="application/ld+json">
        {"@type":"Product","name":"حليب طويل الأجل","sku":"SKU-1",
         "gtin13":"6281000000000","brand":{"@type":"Brand","name":"Test"},
         "offers":{"@type":"Offer","price":"8.50","priceCurrency":"SAR",
         "availability":"https://schema.org/InStock"}}
        </script>
        """)
        items = _products(parser, "https://shop.example/products/milk")
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["title"], "حليب طويل الأجل")
        self.assertEqual(items[0]["price"], 8.5)
        self.assertEqual(items[0]["barcode"], "6281000000000")
        self.assertEqual(items[0]["availability"], "in_stock")

    def test_only_same_host_product_links_are_returned(self):
        parser = PageParser()
        parser.feed('<a href="/products/a">A</a><a href="https://other.example/products/b">B</a><a href="/about">About</a>')
        links = _product_links(parser, "https://shop.example/search?q=a", "shop.example", [])
        self.assertEqual(links, ["https://shop.example/products/a"])

    def test_ignores_external_product_offer_url(self):
        parser = PageParser()
        parser.feed("""
        <script type="application/ld+json">
        {"@type":"Product","name":"External","sku":"SKU-2",
         "offers":{"@type":"Offer","price":"5.00","priceCurrency":"SAR",
         "url":"https://other.example/products/item"}}
        </script>
        """)
        items = _products(parser, "https://shop.example/products/item")
        self.assertEqual(items, [])


if __name__ == "__main__":
    unittest.main()

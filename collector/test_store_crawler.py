import unittest

from store_crawler import PageParser, _products, _product_links, _robots_parser


class StoreCrawlerTests(unittest.TestCase):
    def test_robots_parser_rejects_missing_or_empty_file(self):
        for status, body in ((404, ""), (503, "temporarily unavailable"), (200, "")):
            with self.subTest(status=status, body=body):
                with self.assertRaises(ValueError):
                    _robots_parser(status, body)

    def test_robots_parser_reads_explicit_allow_rules(self):
        parser = _robots_parser(200, "User-agent: QarenPriceCollector\nDisallow: /private/")
        self.assertTrue(parser.can_fetch("QarenPriceCollector", "https://shop.example/products/milk"))
        self.assertFalse(parser.can_fetch("QarenPriceCollector", "https://shop.example/private/item"))


    def test_sitemap_entries_reads_urlset(self):
        from store_crawler import _sitemap_entries
        is_index, urls = _sitemap_entries("""<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://shop.example/products/rice</loc></url>
        </urlset>""")
        self.assertFalse(is_index)
        self.assertEqual(urls, ["https://shop.example/products/rice"])

    def test_sitemap_entries_reads_sitemap_index(self):
        from store_crawler import _sitemap_entries
        is_index, urls = _sitemap_entries("""<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <sitemap><loc>https://shop.example/sitemap-products.xml</loc></sitemap>
        </sitemapindex>""")
        self.assertTrue(is_index)
        self.assertEqual(urls, ["https://shop.example/sitemap-products.xml"])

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

    def test_extracts_price_from_product_meta_tags(self):
        parser = PageParser()
        parser.feed("""
        <meta property="og:title" content="عصير برتقال 1 لتر">
        <meta property="product:price:amount" content="7.25">
        <meta property="product:price:currency" content="SAR">
        <meta property="product:retailer_item_id" content="P-101">
        <meta property="og:image" content="https://shop.example/images/juice.jpg">
        """)
        items = _products(parser, "https://shop.example/p/juice")
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["title"], "عصير برتقال 1 لتر")
        self.assertEqual(items[0]["price"], 7.25)
        self.assertEqual(items[0]["external_id"], "P-101")


if __name__ == "__main__":
    unittest.main()

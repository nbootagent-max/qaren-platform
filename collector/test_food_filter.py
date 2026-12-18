import unittest

from food_filter import is_food_product


class FoodFilterTests(unittest.TestCase):
    def test_accepts_arabic_food_names(self):
        self.assertTrue(is_food_product("حليب طويل الأجل 1 لتر"))
        self.assertTrue(is_food_product("أرز بسمتي 5 كجم"))
        self.assertTrue(is_food_product("دجاج طازج"))

    def test_accepts_english_food_names(self):
        self.assertTrue(is_food_product("Fresh Milk 1L"))
        self.assertTrue(is_food_product("Olive Oil"))

    def test_rejects_non_food_even_with_food_word(self):
        self.assertFalse(is_food_product("منظف أرضيات برائحة الليمون"))
        self.assertFalse(is_food_product("Kitchen appliance for cooking rice"))

    def test_rejects_unknown_products_by_default(self):
        self.assertFalse(is_food_product("Premium household item"))
        self.assertFalse(is_food_product("Price tag holder"))


if __name__ == "__main__":
    unittest.main()

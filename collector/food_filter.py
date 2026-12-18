"""Conservative food-only classification for Qaren's price collector.

Unknown products are excluded by default. The classifier is intentionally
keyword-based and should be reviewed against each merchant's taxonomy.
"""
from __future__ import annotations

import re
import unicodedata

FOOD_TERMS = (
    # Arabic food groups and common product names
    "ارز", "رز", "قمح", "برغل", "شوفان", "حبوب", "عدس", "فول", "حمص", "فاصوليا",
    "مكرونه", "معكرونه", "دقيق", "طحين", "خبز", "توست", "كعك", "بسكويت",
    "حليب", "لبن", "زبادي", "روب", "جبن", "جبنه", "قشطه", "كريمه", "زبد", "زبدة",
    "بيض", "دجاج", "دواجن", "لحم", "لحوم", "مفروم", "سمك", "اسماك", "تونه", "سردين",
    "روبيان", "جمبري", "سلمون", "خضار", "فواكه", "فاكهه", "طماطم", "بطاطس",
    "بصل", "خيار", "جزر", "تفاح", "موز", "برتقال", "عنب", "تمر", "ليمون",
    "زيت", "زيتون", "سكر", "ملح", "عسل", "مربى", "صلصه", "كاتشب", "مايونيز",
    "بهارات", "توابل", "قهوه", "شاي", "كاكاو", "شوكولاته", "عصير", "مشروب",
    "مياه", "ماء", "مياه معدنيه", "مخبوزات", "مجمدات", "ايس كريم", "مثلجات",
    "معلبات", "شوربه", "شيبس", "مقرمشات", "مكسرات", "لوز", "فستق", "كاجو",
    "طحينيه", "خل", "دبس", "حلاوه", "حلويات", "كيك", "بيتزا", "برجر", "نقانق",
    # English labels often present in structured product data
    "rice", "wheat", "oats", "cereal", "lentil", "beans", "chickpea", "pasta",
    "flour", "bread", "biscuit", "milk", "yogurt", "cheese", "cream", "butter",
    "egg", "chicken", "meat", "beef", "lamb", "fish", "seafood", "tuna", "salmon",
    "shrimp", "vegetable", "fruit", "tomato", "potato", "onion", "apple", "banana",
    "orange", "date fruit", "olive oil", "cooking oil", "sugar", "honey", "jam",
    "sauce", "ketchup", "mayonnaise", "spice", "seasoning", "coffee", "tea",
    "juice", "water", "beverage", "frozen food", "canned food", "snack", "nuts",
    "chocolate", "ice cream", "bakery", "pizza", "burger", "sausage",
)

NON_FOOD_TERMS = (
    "منظف", "منظفات", "صابون", "شامبو", "معطر", "مطهر", "حفاض", "حفائظ",
    "فوط صحية", "فوط نسائية", "فوط يومية", "سراويل نسائية", "مستلزمات نسائية",
    "مناديل", "ورق تواليت", "ادوات مطبخ", "اجهزه", "الكترونيات", "بطاريه",
    "detergent", "cleaner", "soap", "shampoo", "disinfectant", "diaper",
    "sanitary pad", "sanitary pads", "feminine hygiene", "pantyliner", "tampon", "pads",
    "tissue", "toilet paper", "electronics", "battery", "appliance",
)

def _normalize(value: object) -> str:
    text = unicodedata.normalize("NFKD", str(value or "")).lower()
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"[ـ\u064b-\u065f\u0670]", "", text)
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()

def _contains_term(value: str, term: str) -> bool:
    # Arabic terms are matched as normalized substrings; English terms use
    # word boundaries so e.g. "price" does not accidentally match "rice".
    if re.search(r"[a-z]", term):
        return re.search(r"(?<![a-z])" + re.escape(term) + r"(?![a-z])", value) is not None
    return term in value

def is_food_product(title: object, category: object = "") -> bool:
    """Return True only when food evidence exists and no non-food marker exists."""
    value = _normalize(f"{title or ''} {category or ''}")
    if not value:
        return False
    if any(_contains_term(value, term) for term in NON_FOOD_TERMS):
        return False
    return any(_contains_term(value, term) for term in FOOD_TERMS)

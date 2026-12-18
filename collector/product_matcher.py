"""Conservative Arabic/English product-name matching without barcode dependency."""
from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher


def normalize_product_name(value: object) -> str:
    text = unicodedata.normalize("NFKD", str(value or "")).lower()
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"[ـ\u064b-\u065f\u0670]", "", text)
    text = text.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
    text = text.replace("×", "x").replace("كيلوجرام", "كجم").replace("كيلو جرام", "كجم")
    text = text.replace("جرامات", "جم").replace("جرام", "جم").replace("غرام", "جم")
    text = re.sub(r"[^a-z0-9\u0600-\u06ff]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def size_signature(value: object) -> tuple[str, ...]:
    text = normalize_product_name(value)
    # Preserve both pack counts and unit quantities: 4x80g must not match 6x80g.
    pattern = r"\d+(?:\.\d+)?\s*(?:x\s*\d+(?:\.\d+)?\s*)?(?:كجم|جم|مل|لتر|kg|g|mg|ml|l|عبوه|حبه|كيس|قطعه)"
    return tuple(re.findall(pattern, text))


def name_similarity(left: object, right: object) -> float:
    a, b = normalize_product_name(left), normalize_product_name(right)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    size_a, size_b = size_signature(a), size_signature(b)
    if size_a != size_b and (size_a or size_b):
        return 0.0
    seq = SequenceMatcher(None, a, b).ratio()
    tokens_a, tokens_b = set(a.split()), set(b.split())
    overlap = len(tokens_a & tokens_b) / max(1, len(tokens_a | tokens_b))
    return 0.65 * seq + 0.35 * overlap


def find_name_match(title: str, candidates: list[dict], threshold: float = 0.90, margin: float = 0.07):
    ranked = []
    for candidate in candidates:
        score = name_similarity(title, candidate.get("name_ar") or candidate.get("name_en") or "")
        if score >= threshold:
            ranked.append((score, candidate))
    ranked.sort(key=lambda row: row[0], reverse=True)
    if not ranked:
        return None, 0.0
    if len(ranked) > 1 and ranked[0][0] - ranked[1][0] < margin:
        return None, ranked[0][0]
    return ranked[0][1], ranked[0][0]

"""Accent- and punctuation-insensitive matching."""

import re
import unicodedata


def normalise(text: str) -> str:
    text = text.lower().replace("œ", "oe").replace("æ", "ae")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def singular(text: str) -> str:
    """Crude plural folding, enough for French and English food words."""
    return " ".join(re.sub(r"[sx]$", "", w) if len(w) > 3 else w for w in text.split())


def contains(haystack: str, needle: str) -> bool:
    """Whole-word search. Both sides must already be normalised."""
    return bool(needle) and f" {needle} " in f" {haystack} "

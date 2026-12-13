"""Turn the catalogue's date strings into integer year ranges.

Records carry EDTF-like text ("1702", "1637?", "16XX", "1600/1650") and some
free text ("12th century", "c. 1500 BCE"). The index keeps ``(start, end)`` as
integers, BCE negative, so a period filter is a range overlap. The display
string stays on the record untouched.
"""

from __future__ import annotations

import re

APPROX_PAD = 5  # years added on each side of "c.", "~" and "?" dates

_CENTURY = re.compile(r"(\d{1,2})(?:st|nd|rd|th)\s+century", re.I)
_BCE = re.compile(r"\b(bce|bc|b\.c\.e?\.?)\b", re.I)
_YEAR = re.compile(r"(-?)(\d{1,4})")
_MASKED = re.compile(r"^(-?)(\d{0,3})(X{1,4})$", re.I)
_APPROX = re.compile(r"[?~]|\bc\.|\bcirca\b|\bca\.", re.I)
_MAX_YEAR = 3000


def _year_range(token: str) -> tuple[int, int] | None:
    token = token.strip()
    masked = _MASKED.match(token)
    if masked:
        sign = -1 if masked.group(1) else 1
        digits, xs = masked.group(2), len(masked.group(3))
        if len(digits) + xs > 4:
            return None
        low = int(digits + "0" * xs) if digits else 0
        high = int(digits + "9" * xs) if digits else 10**xs - 1
        pair = (sign * low, sign * high)
        return (min(pair), max(pair))
    # A bare year, optionally with month and day: 1702, 1702-04, 1702-04-09.
    m = re.match(r"^(-?)(\d{1,4})(?:-\d{2}){0,2}$", token)
    if not m:
        return None
    year = int(m.group(2)) * (-1 if m.group(1) else 1)
    return (year, year)


def parse_years(text: str | None) -> tuple[int, int] | None:
    """``(start, end)`` for a date string, or None when it cannot be read."""
    raw = (text or "").strip()
    if not raw or len(raw) > 60:
        return None
    bce = bool(_BCE.search(raw))
    approx = bool(_APPROX.search(raw))

    century = _CENTURY.search(raw)
    if century:
        n = int(century.group(1))
        if not 1 <= n <= 30:
            return None
        low, high = (n - 1) * 100 + 1, n * 100
        return (-high, -low) if bce else (low, high)

    body = _BCE.sub("", raw)
    body = re.sub(r"\bc\.|\bcirca\b|\bca\.|[?~]", "", body, flags=re.I).strip()
    body = re.sub(r"\b(ce|ad)\b\.?", "", body, flags=re.I).strip()

    parts = [
        p
        for p in re.split(r"/|\s+to\s+|\s+[-–]\s+|(?<=\d{3})-(?=\d{3,4}$)", body)
        if p.strip()
    ]
    if not parts or len(parts) > 2:
        return None
    ranges = [_year_range(p) for p in parts]
    if any(r is None for r in ranges):
        return None
    start = min(r[0] for r in ranges)  # type: ignore[index]
    end = max(r[1] for r in ranges)  # type: ignore[index]
    if bce:
        start, end = -abs(end), -abs(start)
    if approx:
        start, end = start - APPROX_PAD, end + APPROX_PAD
    if not (-_MAX_YEAR <= start <= end <= _MAX_YEAR):
        return None
    return (start, end)


def combine(ranges: list[tuple[int, int]]) -> tuple[int, int] | None:
    """The span covering several dated facts (a person's birth and death)."""
    if not ranges:
        return None
    return (min(r[0] for r in ranges), max(r[1] for r in ranges))


# Fixed period buckets for the facet. Boundaries are calendar years.
PERIODS: tuple[tuple[str, int, int], ...] = (
    ("before-1000", -_MAX_YEAR, 999),
    ("1000-1500", 1000, 1499),
    ("1500-1768", 1500, 1767),
    ("1768-1950", 1768, 1949),
    ("after-1950", 1950, _MAX_YEAR),
)
PERIOD_BY_KEY = {key: (lo, hi) for key, lo, hi in PERIODS}

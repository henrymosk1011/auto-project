"""US ZIP code locations for distance search. Uses the bundled zipcodes dataset, no network calls."""

import math
from functools import lru_cache

import zipcodes


@lru_cache(maxsize=4096)
def zip_point(zipcode: str | None) -> tuple[float, float] | None:
    """Latitude and longitude of a 5 digit US ZIP code, or None when unknown."""
    z = (zipcode or "").strip()[:5]
    if len(z) != 5 or not z.isdigit():
        return None
    try:
        found = zipcodes.matching(z)
    except (TypeError, ValueError):
        return None
    if not found:
        return None
    try:
        return float(found[0]["lat"]), float(found[0]["long"])
    except (KeyError, TypeError, ValueError):
        return None


def zip_place(zipcode: str | None) -> dict | None:
    """City and state for a ZIP code, used to label the search area."""
    z = (zipcode or "").strip()[:5]
    if not zip_point(z):
        return None
    found = zipcodes.matching(z)[0]
    return {"zipcode": z, "city": found.get("city", ""), "state": found.get("state", "")}


def miles_between(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great circle distance in miles."""
    lat1, lon1, lat2, lon2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 3958.8 * 2 * math.asin(min(1.0, math.sqrt(h)))

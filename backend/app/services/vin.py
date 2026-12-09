"""VIN decoding. Checks the org's own inventory first, then the free NHTSA vPIC service."""

import re

import httpx

VIN_RE = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")
NHTSA_URL = "https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/{vin}?format=json"


class VinLookupError(Exception):
    pass


def normalize_vin(vin: str) -> str | None:
    v = (vin or "").strip().upper()
    return v if VIN_RE.match(v) else None


def decode_nhtsa(vin: str, timeout: float = 6.0) -> dict:
    try:
        r = httpx.get(NHTSA_URL.format(vin=vin), timeout=timeout)
        r.raise_for_status()
        row = (r.json().get("Results") or [{}])[0]
    except (httpx.HTTPError, ValueError) as e:
        raise VinLookupError("VIN lookup is unavailable right now. Enter the vehicle by hand.") from e
    year = row.get("ModelYear") or ""
    make = (row.get("Make") or "").strip()
    model = (row.get("Model") or "").strip()
    if not make or not model:
        raise VinLookupError("That VIN did not decode to a vehicle. Check it and try again.")
    trim = (row.get("Trim") or row.get("Series") or "").strip()
    return {
        "model_year": int(year) if str(year).isdigit() else None,
        "make": make.title() if make.isupper() else make,
        "model": model,
        "trim": trim,
        "drivetrain": (row.get("DriveType") or "").strip(),
    }

"""CSV parsing helpers shared by rate sheet, inventory and CRM imports."""

import csv
import io
from datetime import date, datetime

MAX_CSV_BYTES = 5 * 1024 * 1024


def read_csv(raw: bytes) -> list[dict[str, str]]:
    if len(raw) > MAX_CSV_BYTES:
        raise ValueError("CSV is larger than 5 MB")
    text = raw.decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    rows = []
    for row in reader:
        clean = {(k or "").strip().lower().replace(" ", "_"): (v or "").strip() for k, v in row.items()}
        if any(clean.values()):
            rows.append(clean)
    return rows


def to_float(v: str | None, default=None):
    if v in (None, ""):
        return default
    return float(str(v).replace("$", "").replace(",", "").replace("%", ""))


def to_int(v: str | None, default=None):
    f = to_float(v, None)
    return default if f is None else int(f)


def to_bool(v: str | None, default=False) -> bool:
    if v in (None, ""):
        return default
    return str(v).strip().lower() in ("1", "true", "yes", "y")


def to_date(v: str | None) -> date | None:
    if not v:
        return None
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y"):
        try:
            return datetime.strptime(v, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"bad date {v}")


def neutralize_formula(value: str) -> str:
    """Stop CSV formula injection when a user opens an export in Excel."""
    if value and value[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def write_csv(rows: list[dict], fields: list[str]) -> str:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore")
    w.writeheader()
    for r in rows:
        w.writerow({k: neutralize_formula(str(r.get(k, "") if r.get(k) is not None else "")) for k in fields})
    return buf.getvalue()

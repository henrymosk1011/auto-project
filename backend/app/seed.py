"""Load demo data for local development: python -m app.seed

Every number here is SAMPLE data for trying the app. Replace it with real lender rate
sheets, real pricing and real tax rates before quoting a customer.
"""

import os
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal
from .migrate import run_migrations
from .models import (
    Activity,
    CustomerVehicle,
    Dealership,
    FinanceProgram,
    LeaseProgram,
    Lender,
    Listing,
    Opportunity,
    Organization,
    Person,
    PipelineStage,
    Rebate,
    TaxLocation,
    User,
    VehiclePricing,
)
from .routers.auth import DEFAULT_STAGES
from .security import hash_password
from .services.geo import zip_point

DEMO_EMAIL = "demo@example.com"
DEMO_PASSWORD = os.getenv("DEMO_PASSWORD", "demo-password-123")

VEHICLES = [
    # year, make, model, trim, msrp, invoice, target
    (2026, "Toyota", "RAV4", "XLE", 34500, 32100, 32900),
    (2026, "Toyota", "Camry", "SE", 31200, 29300, 29900),
    (2026, "Honda", "CR-V", "EX", 35400, 33000, 33600),
    (2026, "Honda", "Civic", "Sport", 27900, 26200, 26700),
    (2026, "BMW", "X3", "30 xDrive", 52900, 49200, 49900),
]


# Bump when top_up() gains new sample records; each demo org gets them once
DEMO_VERSION = 2

# name, city, state, zip, saved
DEALERS = [
    ("Sample Toyota of Glendale", "Glendale", "CA", "91203", True),
    ("Sample Honda Pasadena", "Pasadena", "CA", "91101", True),
    ("Sample BMW Burbank", "Burbank", "CA", "91502", True),
    ("Sample Lexus Santa Monica", "Santa Monica", "CA", "90401", False),
    ("Sample Kia Torrance", "Torrance", "CA", "90503", False),
    ("Sample Ford Irvine", "Irvine", "CA", "92618", False),
]

# dealer index, year, make, model, trim, drivetrain, seats, msrp, availability, condition, exterior, interior, miles
STOCK = [
    (0, 2026, "Toyota", "RAV4", "XLE Premium", "AWD", 5, 36420, "on_lot", "new", "Blue", "Black", 0),
    (0, 2026, "Toyota", "RAV4", "XLE", "FWD", 5, 34500, "in_transit", "new", "White", "Gray", 0),
    (0, 2026, "Toyota", "Camry", "XSE", "FWD", 5, 33950, "on_lot", "new", "Gray", "Black", 0),
    (0, 2026, "Toyota", "Camry", "SE", "FWD", 5, 31200, "on_lot", "new", "Black", "Black", 0),
    (0, 2026, "Toyota", "Highlander", "XLE", "AWD", 8, 48650, "build", "new", "Silver", "Black", 0),
    (0, 2025, "Toyota", "Tacoma", "TRD Sport", "4WD", 5, 42100, "on_lot", "used", "Gray", "Black", 11240),
    (1, 2026, "Honda", "CR-V", "EX", "AWD", 5, 35400, "on_lot", "new", "Blue", "Black", 0),
    (1, 2026, "Honda", "CR-V", "EX-L", "AWD", 5, 38150, "in_transit", "new", "White", "Beige", 0),
    (1, 2026, "Honda", "Civic", "Sport", "FWD", 5, 27900, "on_lot", "new", "Red", "Black", 0),
    (1, 2026, "Honda", "Accord", "Sport Hybrid", "FWD", 5, 34695, "on_lot", "new", "Black", "Black", 0),
    (1, 2026, "Honda", "Pilot", "Touring", "AWD", 8, 49880, "build", "new", "Gray", "Brown", 0),
    (1, 2024, "Honda", "Civic", "EX", "FWD", 5, 26450, "on_lot", "certified", "Silver", "Black", 18950),
    (2, 2026, "BMW", "X3", "30 xDrive", "AWD", 5, 52900, "on_lot", "new", "White", "Brown", 0),
    (2, 2026, "BMW", "X5", "xDrive40i", "AWD", 5, 70150, "in_transit", "new", "Blue", "Black", 0),
    (2, 2026, "BMW", "330i", "Sedan", "RWD", 5, 47375, "on_lot", "new", "Gray", "Black", 0),
    (2, 2026, "BMW", "X1", "xDrive28i", "AWD", 5, 44700, "on_lot", "new", "Black", "Beige", 0),
    (2, 2025, "BMW", "X3", "30 xDrive", "AWD", 5, 49900, "on_lot", "certified", "Silver", "Black", 9300),
    (3, 2026, "Lexus", "RX", "350 Premium", "AWD", 5, 54320, "on_lot", "new", "Black", "Black", 0),
    (3, 2026, "Lexus", "NX", "350h", "AWD", 5, 49870, "in_transit", "new", "White", "Brown", 0),
    (3, 2026, "Lexus", "ES", "350", "FWD", 5, 44190, "on_lot", "new", "Gray", "Black", 0),
    (3, 2026, "Lexus", "TX", "350", "AWD", 7, 57250, "build", "new", "Silver", "Black", 0),
    (4, 2026, "Kia", "Telluride", "EX", "AWD", 8, 46990, "on_lot", "new", "Green", "Black", 0),
    (4, 2026, "Kia", "Sportage", "X-Line", "AWD", 5, 35690, "on_lot", "new", "Gray", "Black", 0),
    (4, 2026, "Kia", "K5", "GT-Line", "FWD", 5, 29890, "in_transit", "new", "White", "Black", 0),
    (4, 2023, "Kia", "Sorento", "SX", "AWD", 7, 34200, "on_lot", "used", "Black", "Brown", 28400),
    (5, 2026, "Ford", "Bronco Sport", "Big Bend", "4WD", 5, 34990, "on_lot", "new", "Blue", "Black", 0),
    (5, 2026, "Ford", "Explorer", "ST-Line", "RWD", 7, 46250, "in_transit", "new", "White", "Black", 0),
    (5, 2026, "Ford", "F-150", "XLT", "4WD", 6, 56480, "build", "new", "Silver", "Gray", 0),
]

# first, last, source, stage index, vehicle, days ago, follow up (task due in days, None for no task)
LEADS = [
    ("Jordan", "Reyes", "Website", 0, "", 2, 1),
    ("Taylor", "Brooks", "Instagram", 0, "2026 Toyota RAV4 XLE", 3, None),
    ("Casey", "Nguyen", "Referral", 0, "", 4, -1),
    ("Riley", "Johnson", "Website", 0, "2026 Honda CR-V EX-L", 5, 0),
    ("Morgan", "Ellis", "Google", 1, "2026 BMW X3 30 xDrive", 6, 2),
    ("Drew", "Walker", "Repeat", 1, "2026 Lexus RX 350 Premium", 9, -2),
    ("Quinn", "Foster", "Referral", 1, "", 12, None),
    ("Sky", "Park", "Website", 2, "2026 Toyota Camry XSE", 5, 1),
    ("Avery", "Martin", "Instagram", 2, "2026 Lexus NX 350h", 8, -3),
    ("Reese", "Coleman", "Google", 2, "2026 Honda Accord Sport Hybrid", 10, None),
    ("Hayden", "Price", "Referral", 3, "2026 BMW X5 xDrive40i", 7, 0),
    ("Emerson", "Gray", "Website", 3, "2026 Toyota Highlander XLE", 11, 3),
    ("Logan", "Bennett", "Repeat", 4, "2026 Lexus ES 350", 14, None),
    ("Rowan", "Fisher", "Referral", 4, "2026 Honda Pilot Touring", 16, None),
    ("Parker", "Hayes", "Website", 5, "2026 Kia Telluride EX", 20, None),
]


def _sample_vin(n: int) -> str:
    # 17 characters without I, O or Q, clearly not a real VIN
    return f"SMPLX{n:012d}"


def top_up(db, org: Organization, owner: User) -> int:
    """Add the newer sample records to a demo org once. Never deletes or edits what a user changed."""
    settings = dict(org.settings or {})
    if settings.get("demo_seed_version", 1) >= DEMO_VERSION:
        return 0
    added = 0
    dealers: list[Dealership] = []
    for name, city, state, zipcode, saved in DEALERS:
        d = db.scalar(select(Dealership).where(Dealership.org_id == org.id, Dealership.name == name))
        if not d:
            d = Dealership(org_id=org.id, name=name, city=city, state=state, zipcode=zipcode, is_saved=saved)
            db.add(d)
            added += 1
        d.is_saved = d.is_saved or saved
        point = zip_point(d.zipcode)
        if point and d.latitude is None:
            d.latitude, d.longitude = point
        dealers.append(d)
    db.flush()
    now = datetime.now(timezone.utc)
    for n, (di, year, make, model, trim, drive, seats, msrp, avail, cond, ext, inter, miles) in enumerate(STOCK):
        vin = _sample_vin(n)
        if db.scalar(select(Listing.id).where(Listing.org_id == org.id, Listing.vin == vin)):
            continue
        price = round(msrp * (0.97 if cond == "new" else 0.86), -1)
        db.add(Listing(
            org_id=org.id, dealership_id=dealers[di].id, vin=vin, stock_number=f"S{2000 + n}", condition=cond, availability=avail,
            model_year=year, make=make, model=model, trim=trim, drivetrain=drive, seats=seats, exterior_color=ext, interior_color=inter,
            miles=miles, msrp=msrp, price=price, created_at=now - timedelta(hours=n * 7),
        ))
        added += 1
    stages = list(db.scalars(select(PipelineStage).where(PipelineStage.org_id == org.id).order_by(PipelineStage.position)))
    for i, (first, last, source, si, vehicle, days, task_in) in enumerate(LEADS):
        email = f"{first.lower()}.{last.lower()}@example.com"
        if db.scalar(select(Person.id).where(Person.org_id == org.id, Person.email == email)) or si >= len(stages):
            continue
        created = now - timedelta(days=days)
        p = Person(org_id=org.id, owner_id=owner.id, first_name=first, last_name=last, email=email, phone=f"31055501{10 + i:02d}", source=source, created_at=created)
        db.add(p)
        db.flush()
        stage = stages[si]
        o = Opportunity(
            org_id=org.id, person_id=p.id, stage_id=stage.id, assigned_user_id=owner.id, title=vehicle, source=source, position=i,
            created_at=created, updated_at=created,
        )
        if stage.kind == "won":
            o.sold_on = (created + timedelta(days=3)).date()
            o.deal_type = "lease"
            o.lender = "Sample Captive"
            o.broker_fee = 795
        db.add(o)
        db.flush()
        db.add(Activity(org_id=org.id, person_id=p.id, opportunity_id=o.id, user_id=owner.id, kind="note", body="Sample note: first contact.", created_at=created))
        if task_in is not None:
            db.add(Activity(
                org_id=org.id, person_id=p.id, opportunity_id=o.id, user_id=owner.id, kind="task", body="Sample task: follow up",
                due_at=now + timedelta(days=task_in, hours=2 if task_in == 0 else 0), created_at=created,
            ))
        added += 1
    settings["demo_seed_version"] = DEMO_VERSION
    org.settings = settings
    db.commit()
    return added


def run() -> None:
    run_migrations()
    db = SessionLocal()
    existing = db.scalar(select(User).where(User.email == DEMO_EMAIL))
    if existing:
        org = db.get(Organization, existing.org_id)
        added = top_up(db, org, existing)
        print(f"Demo data already loaded{f', added {added} newer sample records' if added else ''}")
        db.close()
        return
    if get_settings().is_production and (not os.getenv("DEMO_PASSWORD") or len(DEMO_PASSWORD) < 12):
        db.close()
        raise SystemExit("Demo data not loaded: set DEMO_PASSWORD to 12 or more characters on a public server")
    org = Organization(name="Demo Brokers")
    db.add(org)
    db.flush()
    owner = User(org_id=org.id, email=DEMO_EMAIL, full_name="Demo Owner", role="owner", password_hash=hash_password(DEMO_PASSWORD))
    db.add(owner)
    stages = []
    for i, (name, kind, color) in enumerate(DEFAULT_STAGES):
        s = PipelineStage(org_id=org.id, name=name, kind=kind, color=color, position=i)
        db.add(s)
        stages.append(s)
    db.add(TaxLocation(org_id=org.id, name="Sample CA location", zipcode="91203", state="CA", tax_rate=10.25, lease_tax_method="monthly", doc_fee=85, registration_fee=650, is_default=True))
    db.add(TaxLocation(org_id=org.id, name="Sample upfront tax state", zipcode="10001", state="NY", tax_rate=8.875, lease_tax_method="upfront_payments", doc_fee=175, registration_fee=400))

    lenders = {name: Lender(org_id=org.id, name=name, acquisition_fee=fee) for name, fee in (("Sample Captive", 650), ("Sample Bank", 795), ("Sample Credit Union", 595))}
    db.add_all(lenders.values())
    db.flush()

    for year, make, model, trim, msrp, invoice, target in VEHICLES:
        db.add(VehiclePricing(org_id=org.id, model_year=year, make=make, model=model, trim=trim, msrp=msrp, invoice=invoice, target_price=target, broker_fee=495))
        for li, (lname, lender) in enumerate(lenders.items()):
            for term, base_res in ((24, 66), (36, 60), (39, 58), (48, 52)):
                for miles, adj in ((7500, 1), (10000, 0), (12000, -1), (15000, -3)):
                    db.add(
                        LeaseProgram(
                            org_id=org.id, lender_id=lender.id, make=make, model=model, model_year=year, term_months=term, annual_miles=miles,
                            residual_pct=base_res + adj - li, money_factor=round(0.00125 + li * 0.00018 + (0.0001 if make == "BMW" else 0), 5),
                            program_code=f"SAMPLE-{lname[:3].upper()}-{term}", valid_from=date.today() - timedelta(days=10),
                            valid_to=date.today() + timedelta(days=60),
                        )
                    )
            for term, apr in ((36, 3.9), (48, 4.4), (60, 4.9), (72, 5.9)):
                db.add(FinanceProgram(org_id=org.id, lender_id=lender.id, make=make, model=model, model_year=year, term_months=term, apr=apr + li * 0.6))
        db.add(Rebate(org_id=org.id, name=f"{make} {model} lease cash (sample)", make=make, model=model, model_year=year, amount=750, applies_to="lease"))
    db.add(Rebate(org_id=org.id, name="Military rebate (sample)", make="Toyota", amount=500, auto_apply=False, requires_proof="Military ID"))
    db.add(Rebate(org_id=org.id, name="Loyalty (sample)", make="Honda", amount=1000, exclusive_group="loyalty_conquest", auto_apply=False, requires_proof="Current Honda registration"))
    db.add(Rebate(org_id=org.id, name="Conquest (sample)", make="Honda", amount=750, exclusive_group="loyalty_conquest", auto_apply=False, requires_proof="Competitor registration"))

    dealer = Dealership(org_id=org.id, name="Sample Toyota of Glendale", city="Glendale", state="CA", zipcode="91203")
    db.add(dealer)
    db.flush()
    for n, (year, make, model, trim, msrp, _inv, target) in enumerate(VEHICLES):
        db.add(Listing(org_id=org.id, dealership_id=dealer.id, vin=f"SAMPLEVIN{n:08d}", stock_number=f"S{1000 + n}", model_year=year, make=make, model=model, trim=trim, msrp=msrp, price=target + 400, exterior_color="White"))

    people = [("Ana", "Lopez", "Website"), ("Ben", "Carter", "Referral"), ("Cara", "Nguyen", "Instagram"), ("Dev", "Patel", "Website"), ("Eli", "Moore", "Repeat")]
    for i, (first, last, source) in enumerate(people):
        p = Person(org_id=org.id, owner_id=owner.id, first_name=first, last_name=last, email=f"{first.lower()}@example.com", phone=f"818555010{i}", source=source)
        db.add(p)
        db.flush()
        o = Opportunity(org_id=org.id, person_id=p.id, stage_id=stages[i % 4].id, assigned_user_id=owner.id, title=f"{first} wants a {VEHICLES[i][2]}", source=source, position=0)
        db.add(o)
        db.flush()
        db.add(Activity(org_id=org.id, person_id=p.id, opportunity_id=o.id, user_id=owner.id, kind="note", body="Sample note: prefers low drive off."))
    eli = db.scalar(select(Person).where(Person.org_id == org.id, Person.first_name == "Eli"))
    db.add(CustomerVehicle(org_id=org.id, person_id=eli.id, status="purchased", model_year=2023, make="Honda", model="Accord", deal_type="lease", term_months=36, lease_end_date=date.today() + timedelta(days=120)))
    db.commit()
    top_up(db, org, owner)
    print(f"Loaded demo data. Sign in as {DEMO_EMAIL} / {DEMO_PASSWORD}")


if __name__ == "__main__":
    run()

"""Load demo data for local development: python -m app.seed

Every number here is SAMPLE data for trying the app. Replace it with real lender rate
sheets, real pricing and real tax rates before quoting a customer.
"""

import os
from datetime import date, timedelta

from sqlalchemy import select

from .config import get_settings
from .db import Base, SessionLocal, engine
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


def run() -> None:
    Base.metadata.create_all(engine)
    db = SessionLocal()
    if db.scalar(select(User).where(User.email == DEMO_EMAIL)):
        print("Demo data already loaded")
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
    print(f"Loaded demo data. Sign in as {DEMO_EMAIL} / {DEMO_PASSWORD}")


if __name__ == "__main__":
    run()

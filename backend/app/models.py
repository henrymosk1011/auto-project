"""Database models. Every business record carries org_id and must be queried with it."""

from datetime import date, datetime, timezone

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy import false as sa_false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


DEFAULT_ORG_SETTINGS = {
    "default_terms": [24, 36, 39, 48],
    "finance_terms": [36, 48, 60, 72],
    "default_mileage": 10000,
    "default_doc_fee": 85.0,
    "default_broker_fee": 0.0,
    "show_profit": True,
    "quote_disclaimer": "Payments are estimates, subject to credit approval and lender program changes.",
    "renewal_window_months": 6,
}


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


# Accounts


class Organization(TimestampMixin, Base):
    __tablename__ = "organizations"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    settings: Mapped[dict] = mapped_column(JSON, default=lambda: dict(DEFAULT_ORG_SETTINGS))
    logo_url: Mapped[str | None] = mapped_column(String(500))

    users: Mapped[list["User"]] = relationship(back_populates="org")


class User(TimestampMixin, Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200), default="")
    password_hash: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(20), default="member")  # owner, manager, member
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    token_version: Mapped[int] = mapped_column(Integer, default=0)  # bump to revoke refresh tokens

    org: Mapped[Organization] = relationship(back_populates="users")


class ApiToken(TimestampMixin, Base):
    """Personal access tokens for the MCP server and integrations. Only a hash is stored."""

    __tablename__ = "api_tokens"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    prefix: Mapped[str] = mapped_column(String(16))
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)

    user: Mapped[User] = relationship()


class TaxLocation(TimestampMixin, Base):
    __tablename__ = "tax_locations"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    zipcode: Mapped[str] = mapped_column(String(10), index=True)
    state: Mapped[str] = mapped_column(String(2))
    tax_rate: Mapped[float] = mapped_column(Float)  # percent, 9.5 means 9.5%
    lease_tax_method: Mapped[str] = mapped_column(String(20), default="monthly")  # monthly, upfront_payments, upfront_price
    tax_rebates: Mapped[bool] = mapped_column(Boolean, default=True)
    trade_tax_credit: Mapped[bool] = mapped_column(Boolean, default=False)
    doc_fee: Mapped[float] = mapped_column(Float, default=0)
    registration_fee: Mapped[float] = mapped_column(Float, default=0)
    other_fees: Mapped[float] = mapped_column(Float, default=0)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)


# Rate sheets


class Lender(TimestampMixin, Base):
    __tablename__ = "lenders"
    __table_args__ = (UniqueConstraint("org_id", "name"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    acquisition_fee: Mapped[float] = mapped_column(Float, default=0)
    notes: Mapped[str] = mapped_column(Text, default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class LeaseProgram(TimestampMixin, Base):
    __tablename__ = "lease_programs"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    lender_id: Mapped[int] = mapped_column(ForeignKey("lenders.id", ondelete="CASCADE"), index=True)
    make: Mapped[str] = mapped_column(String(60), index=True)
    model: Mapped[str | None] = mapped_column(String(80))  # null means all models of the make
    trim: Mapped[str | None] = mapped_column(String(120))  # null means all trims
    model_year: Mapped[int | None] = mapped_column(Integer)  # null means any year
    term_months: Mapped[int] = mapped_column(Integer)
    annual_miles: Mapped[int] = mapped_column(Integer)
    residual_pct: Mapped[float] = mapped_column(Float)
    money_factor: Mapped[float] = mapped_column(Float)
    max_mf_markup: Mapped[float] = mapped_column(Float, default=0.0004)
    acquisition_fee: Mapped[float | None] = mapped_column(Float)  # overrides lender default
    program_code: Mapped[str] = mapped_column(String(60), default="")
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str] = mapped_column(Text, default="")

    lender: Mapped[Lender] = relationship()


class FinanceProgram(TimestampMixin, Base):
    __tablename__ = "finance_programs"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    lender_id: Mapped[int] = mapped_column(ForeignKey("lenders.id", ondelete="CASCADE"), index=True)
    make: Mapped[str] = mapped_column(String(60), index=True)
    model: Mapped[str | None] = mapped_column(String(80))
    trim: Mapped[str | None] = mapped_column(String(120))
    model_year: Mapped[int | None] = mapped_column(Integer)
    is_used: Mapped[bool] = mapped_column(Boolean, default=False)
    term_months: Mapped[int] = mapped_column(Integer)
    apr: Mapped[float] = mapped_column(Float)
    max_rate_markup: Mapped[float] = mapped_column(Float, default=2.0)
    program_code: Mapped[str] = mapped_column(String(60), default="")
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str] = mapped_column(Text, default="")

    lender: Mapped[Lender] = relationship()


class Rebate(TimestampMixin, Base):
    __tablename__ = "rebates"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    make: Mapped[str] = mapped_column(String(60), index=True)
    model: Mapped[str | None] = mapped_column(String(80))
    trim: Mapped[str | None] = mapped_column(String(120))
    model_year: Mapped[int | None] = mapped_column(Integer)
    amount: Mapped[float] = mapped_column(Float)
    applies_to: Mapped[str] = mapped_column(String(10), default="all")  # lease, finance, cash, all
    lender_id: Mapped[int | None] = mapped_column(ForeignKey("lenders.id", ondelete="SET NULL"))
    stackable: Mapped[bool] = mapped_column(Boolean, default=True)
    exclusive_group: Mapped[str | None] = mapped_column(String(60))  # only one rebate per group applies
    requires_proof: Mapped[str] = mapped_column(String(200), default="")  # loyalty, conquest, military
    auto_apply: Mapped[bool] = mapped_column(Boolean, default=True)
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


# Pricing index


class VehiclePricing(TimestampMixin, Base):
    __tablename__ = "vehicle_pricing"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    model_year: Mapped[int] = mapped_column(Integer)
    make: Mapped[str] = mapped_column(String(60), index=True)
    model: Mapped[str] = mapped_column(String(80))
    trim: Mapped[str] = mapped_column(String(120), default="")
    msrp: Mapped[float] = mapped_column(Float)
    invoice: Mapped[float | None] = mapped_column(Float)
    target_price: Mapped[float | None] = mapped_column(Float)
    broker_fee: Mapped[float | None] = mapped_column(Float)
    notes: Mapped[str] = mapped_column(Text, default="")
    updated_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


# Inventory


class Dealership(TimestampMixin, Base):
    __tablename__ = "dealerships"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    address: Mapped[str] = mapped_column(String(300), default="")
    city: Mapped[str] = mapped_column(String(100), default="")
    state: Mapped[str] = mapped_column(String(2), default="")
    zipcode: Mapped[str] = mapped_column(String(10), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    website: Mapped[str] = mapped_column(String(300), default="")
    contact_name: Mapped[str] = mapped_column(String(120), default="")
    # Saved dealers show in the inventory sidebar and power the "My dealers" filter
    is_saved: Mapped[bool] = mapped_column(Boolean, default=False, server_default=sa_false())
    # Filled from the ZIP code so inventory can be searched by distance
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)


class Listing(TimestampMixin, Base):
    __tablename__ = "listings"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    dealership_id: Mapped[int | None] = mapped_column(ForeignKey("dealerships.id", ondelete="SET NULL"))
    vin: Mapped[str] = mapped_column(String(17), index=True)
    stock_number: Mapped[str] = mapped_column(String(40), default="")
    condition: Mapped[str] = mapped_column(String(10), default="new")  # new, used, certified
    availability: Mapped[str] = mapped_column(String(12), default="on_lot", server_default="on_lot")  # on_lot, in_transit, build
    model_year: Mapped[int] = mapped_column(Integer)
    make: Mapped[str] = mapped_column(String(60), index=True)
    model: Mapped[str] = mapped_column(String(80))
    trim: Mapped[str] = mapped_column(String(120), default="")
    exterior_color: Mapped[str] = mapped_column(String(80), default="")
    interior_color: Mapped[str] = mapped_column(String(80), default="")
    drivetrain: Mapped[str] = mapped_column(String(10), default="", server_default="")  # AWD, FWD, RWD, 4WD
    seats: Mapped[int | None] = mapped_column(Integer)
    miles: Mapped[int] = mapped_column(Integer, default=0)
    msrp: Mapped[float | None] = mapped_column(Float)
    price: Mapped[float | None] = mapped_column(Float)
    photo_url: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(10), default="active")  # active, sold, removed
    source: Mapped[str] = mapped_column(String(40), default="manual")  # manual, csv, feed name

    dealership: Mapped[Dealership | None] = relationship()


# CRM


class Household(TimestampMixin, Base):
    __tablename__ = "households"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    notes: Mapped[str] = mapped_column(Text, default="")

    members: Mapped[list["Person"]] = relationship(back_populates="household")


class Person(TimestampMixin, Base):
    __tablename__ = "people"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    household_id: Mapped[int | None] = mapped_column(ForeignKey("households.id", ondelete="SET NULL"))
    first_name: Mapped[str] = mapped_column(String(100))
    last_name: Mapped[str] = mapped_column(String(100), default="")
    email: Mapped[str] = mapped_column(String(320), default="", index=True)
    phone: Mapped[str] = mapped_column(String(40), default="", index=True)
    address: Mapped[str] = mapped_column(String(300), default="")
    city: Mapped[str] = mapped_column(String(100), default="")
    state: Mapped[str] = mapped_column(String(2), default="")
    zipcode: Mapped[str] = mapped_column(String(10), default="")
    source: Mapped[str] = mapped_column(String(80), default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    is_dead: Mapped[bool] = mapped_column(Boolean, default=False)

    household: Mapped[Household | None] = relationship(back_populates="members")
    vehicles: Mapped[list["CustomerVehicle"]] = relationship(back_populates="person", cascade="all, delete-orphan")


class CustomerVehicle(TimestampMixin, Base):
    """A vehicle tied to a person: one they want, one they own, or one bought through us."""

    __tablename__ = "customer_vehicles"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    opportunity_id: Mapped[int | None] = mapped_column(ForeignKey("opportunities.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(12), default="interested")  # interested, owned, purchased
    model_year: Mapped[int | None] = mapped_column(Integer)
    make: Mapped[str] = mapped_column(String(60), default="")
    model: Mapped[str] = mapped_column(String(80), default="")
    trim: Mapped[str] = mapped_column(String(120), default="")
    vin: Mapped[str] = mapped_column(String(17), default="")
    deal_type: Mapped[str] = mapped_column(String(10), default="")  # lease, finance, cash
    lender: Mapped[str] = mapped_column(String(120), default="")
    term_months: Mapped[int | None] = mapped_column(Integer)
    purchased_on: Mapped[date | None] = mapped_column(Date)
    lease_end_date: Mapped[date | None] = mapped_column(Date, index=True)
    notes: Mapped[str] = mapped_column(Text, default="")

    person: Mapped[Person] = relationship(back_populates="vehicles")


class PipelineStage(TimestampMixin, Base):
    __tablename__ = "pipeline_stages"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    position: Mapped[int] = mapped_column(Integer, default=0)
    kind: Mapped[str] = mapped_column(String(10), default="open")  # open, won, lost
    color: Mapped[str] = mapped_column(String(9), default="#64748b")


class Opportunity(TimestampMixin, Base):
    __tablename__ = "opportunities"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    stage_id: Mapped[int] = mapped_column(ForeignKey("pipeline_stages.id"), index=True)
    assigned_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200), default="")
    position: Mapped[int] = mapped_column(Integer, default=0)
    source: Mapped[str] = mapped_column(String(80), default="")
    expected_close: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str] = mapped_column(Text, default="")
    # Sale details, filled when the deal closes
    sold_on: Mapped[date | None] = mapped_column(Date)
    sold_vehicle_id: Mapped[int | None] = mapped_column(
        ForeignKey("customer_vehicles.id", ondelete="SET NULL", use_alter=True, name="opportunities_sold_vehicle_id_fkey")
    )
    deal_type: Mapped[str] = mapped_column(String(10), default="")
    lender: Mapped[str] = mapped_column(String(120), default="")
    front_profit: Mapped[float] = mapped_column(Float, default=0)
    broker_fee: Mapped[float] = mapped_column(Float, default=0)
    is_renewal: Mapped[bool] = mapped_column(Boolean, default=False)

    person: Mapped[Person] = relationship()
    stage: Mapped[PipelineStage] = relationship()


class Activity(TimestampMixin, Base):
    __tablename__ = "activities"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    person_id: Mapped[int | None] = mapped_column(ForeignKey("people.id", ondelete="CASCADE"), index=True)
    opportunity_id: Mapped[int | None] = mapped_column(ForeignKey("opportunities.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(10), default="note")  # note, call, email, text, task, system
    body: Mapped[str] = mapped_column(Text, default="")
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# Quotes


class Quote(TimestampMixin, Base):
    __tablename__ = "quotes"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    person_id: Mapped[int | None] = mapped_column(ForeignKey("people.id", ondelete="SET NULL"), index=True)
    opportunity_id: Mapped[int | None] = mapped_column(ForeignKey("opportunities.id", ondelete="SET NULL"), index=True)
    title: Mapped[str] = mapped_column(String(200), default="")
    model_year: Mapped[int | None] = mapped_column(Integer)
    make: Mapped[str] = mapped_column(String(60), default="")
    model: Mapped[str] = mapped_column(String(80), default="")
    trim: Mapped[str] = mapped_column(String(120), default="")
    vin: Mapped[str] = mapped_column(String(17), default="")
    msrp: Mapped[float] = mapped_column(Float, default=0)
    selling_price: Mapped[float] = mapped_column(Float, default=0)
    request: Mapped[dict] = mapped_column(JSON, default=dict)  # the desking request as sent
    options: Mapped[list] = mapped_column(JSON, default=list)  # every computed option
    selected: Mapped[dict | None] = mapped_column(JSON)  # the option chosen for the customer
    status: Mapped[str] = mapped_column(String(12), default="draft")  # draft, sent, accepted, expired


class Notification(TimestampMixin, Base):
    __tablename__ = "notifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    org_id: Mapped[int] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20), default="info")
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str] = mapped_column(String(300), default="")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)

"""Request and response schemas. Out models read from ORM rows; In models never accept org_id."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Partial(BaseModel):
    """Base for update payloads: only fields that are sent get applied."""


# Auth and users

Role = Literal["owner", "manager", "member"]


class RegisterIn(BaseModel):
    org_name: str = Field(min_length=2, max_length=200)
    full_name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    password: str = Field(min_length=10, max_length=200)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(ORM):
    id: int
    org_id: int
    email: str
    full_name: str
    role: str
    is_active: bool


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = ""
    role: Role = "member"
    password: str = Field(min_length=10, max_length=200)


class UserUpdate(Partial):
    full_name: str | None = None
    role: Role | None = None
    is_active: bool | None = None


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=10, max_length=200)


class OrgOut(ORM):
    id: int
    name: str
    settings: dict
    logo_url: str | None


class OrgUpdate(Partial):
    name: str | None = None
    settings: dict | None = None
    logo_url: str | None = None


class ApiTokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class ApiTokenOut(ORM):
    id: int
    name: str
    prefix: str
    created_at: datetime
    last_used_at: datetime | None
    revoked: bool


# Tax locations

TaxMethod = Literal["monthly", "upfront_payments", "upfront_price"]


class TaxLocationIn(BaseModel):
    name: str
    zipcode: str
    state: str = Field(min_length=2, max_length=2)
    tax_rate: float = Field(ge=0, le=20)
    lease_tax_method: TaxMethod = "monthly"
    tax_rebates: bool = True
    trade_tax_credit: bool = False
    doc_fee: float = 0
    registration_fee: float = 0
    other_fees: float = 0
    is_default: bool = False


class TaxLocationUpdate(Partial):
    name: str | None = None
    zipcode: str | None = None
    state: str | None = None
    tax_rate: float | None = Field(default=None, ge=0, le=20)
    lease_tax_method: TaxMethod | None = None
    tax_rebates: bool | None = None
    trade_tax_credit: bool | None = None
    doc_fee: float | None = None
    registration_fee: float | None = None
    other_fees: float | None = None
    is_default: bool | None = None


class TaxLocationOut(ORM, TaxLocationIn):
    id: int


# Rate sheets


class LenderIn(BaseModel):
    name: str
    acquisition_fee: float = 0
    notes: str = ""
    active: bool = True


class LenderUpdate(Partial):
    name: str | None = None
    acquisition_fee: float | None = None
    notes: str | None = None
    active: bool | None = None


class LenderOut(ORM, LenderIn):
    id: int


class LeaseProgramIn(BaseModel):
    lender_id: int
    make: str
    model: str | None = None
    trim: str | None = None
    model_year: int | None = None
    term_months: int = Field(gt=0, le=120)
    annual_miles: int = Field(gt=0)
    residual_pct: float = Field(gt=0, lt=100)
    money_factor: float = Field(ge=0, lt=0.02)
    max_mf_markup: float = Field(default=0.0004, ge=0, lt=0.01)
    acquisition_fee: float | None = None
    program_code: str = ""
    valid_from: date | None = None
    valid_to: date | None = None
    notes: str = ""


class LeaseProgramUpdate(Partial):
    lender_id: int | None = None
    make: str | None = None
    model: str | None = None
    trim: str | None = None
    model_year: int | None = None
    term_months: int | None = None
    annual_miles: int | None = None
    residual_pct: float | None = None
    money_factor: float | None = None
    max_mf_markup: float | None = None
    acquisition_fee: float | None = None
    program_code: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    notes: str | None = None


class LeaseProgramOut(ORM, LeaseProgramIn):
    id: int


class FinanceProgramIn(BaseModel):
    lender_id: int
    make: str
    model: str | None = None
    trim: str | None = None
    model_year: int | None = None
    is_used: bool = False
    term_months: int = Field(gt=0, le=120)
    apr: float = Field(ge=0, lt=40)
    max_rate_markup: float = Field(default=2.0, ge=0, le=10)
    program_code: str = ""
    valid_from: date | None = None
    valid_to: date | None = None
    notes: str = ""


class FinanceProgramUpdate(Partial):
    lender_id: int | None = None
    make: str | None = None
    model: str | None = None
    trim: str | None = None
    model_year: int | None = None
    is_used: bool | None = None
    term_months: int | None = None
    apr: float | None = None
    max_rate_markup: float | None = None
    program_code: str | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    notes: str | None = None


class FinanceProgramOut(ORM, FinanceProgramIn):
    id: int


AppliesTo = Literal["lease", "finance", "cash", "all"]


class RebateIn(BaseModel):
    name: str
    make: str
    model: str | None = None
    trim: str | None = None
    model_year: int | None = None
    amount: float = Field(ge=0)
    applies_to: AppliesTo = "all"
    lender_id: int | None = None
    stackable: bool = True
    exclusive_group: str | None = None
    requires_proof: str = ""
    auto_apply: bool = True
    valid_from: date | None = None
    valid_to: date | None = None
    active: bool = True


class RebateUpdate(Partial):
    name: str | None = None
    make: str | None = None
    model: str | None = None
    trim: str | None = None
    model_year: int | None = None
    amount: float | None = None
    applies_to: AppliesTo | None = None
    lender_id: int | None = None
    stackable: bool | None = None
    exclusive_group: str | None = None
    requires_proof: str | None = None
    auto_apply: bool | None = None
    valid_from: date | None = None
    valid_to: date | None = None
    active: bool | None = None


class RebateOut(ORM, RebateIn):
    id: int


# Pricing index


class PricingIn(BaseModel):
    model_year: int
    make: str
    model: str
    trim: str = ""
    msrp: float = Field(gt=0)
    invoice: float | None = None
    target_price: float | None = None
    broker_fee: float | None = None
    notes: str = ""


class PricingUpdate(Partial):
    model_year: int | None = None
    make: str | None = None
    model: str | None = None
    trim: str | None = None
    msrp: float | None = None
    invoice: float | None = None
    target_price: float | None = None
    broker_fee: float | None = None
    notes: str | None = None


class PricingOut(ORM, PricingIn):
    id: int
    updated_at: datetime


# Inventory


class DealershipIn(BaseModel):
    name: str
    address: str = ""
    city: str = ""
    state: str = ""
    zipcode: str = ""
    phone: str = ""
    website: str = ""
    contact_name: str = ""
    is_saved: bool = False


class DealershipUpdate(Partial):
    name: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    zipcode: str | None = None
    phone: str | None = None
    website: str | None = None
    contact_name: str | None = None
    is_saved: bool | None = None


class DealershipOut(ORM, DealershipIn):
    id: int
    latitude: float | None = None
    longitude: float | None = None


class ListingIn(BaseModel):
    dealership_id: int | None = None
    vin: str = Field(min_length=11, max_length=17)
    stock_number: str = ""
    condition: Literal["new", "used", "certified"] = "new"
    availability: Literal["on_lot", "in_transit", "build"] = "on_lot"
    model_year: int
    make: str
    model: str
    trim: str = ""
    exterior_color: str = ""
    interior_color: str = ""
    drivetrain: str = Field("", max_length=10)
    seats: int | None = Field(None, ge=1, le=15)
    miles: int = 0
    msrp: float | None = None
    price: float | None = None
    photo_url: str = ""
    status: Literal["active", "sold", "removed"] = "active"


class ListingUpdate(Partial):
    dealership_id: int | None = None
    stock_number: str | None = None
    condition: Literal["new", "used", "certified"] | None = None
    availability: Literal["on_lot", "in_transit", "build"] | None = None
    trim: str | None = None
    exterior_color: str | None = None
    interior_color: str | None = None
    drivetrain: str | None = Field(None, max_length=10)
    seats: int | None = Field(None, ge=1, le=15)
    miles: int | None = None
    msrp: float | None = None
    price: float | None = None
    photo_url: str | None = None
    status: Literal["active", "sold", "removed"] | None = None


class ListingOut(ORM, ListingIn):
    id: int
    source: str
    updated_at: datetime


# CRM


class HouseholdIn(BaseModel):
    name: str
    notes: str = ""


class HouseholdUpdate(Partial):
    name: str | None = None
    notes: str | None = None


class HouseholdOut(ORM, HouseholdIn):
    id: int


class PersonIn(BaseModel):
    first_name: str = Field(min_length=1)
    last_name: str = ""
    email: str = ""
    phone: str = ""
    address: str = ""
    city: str = ""
    state: str = ""
    zipcode: str = ""
    source: str = ""
    tags: list[str] = []
    notes: str = ""
    is_dead: bool = False
    household_id: int | None = None
    owner_id: int | None = None


class PersonUpdate(Partial):
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    zipcode: str | None = None
    source: str | None = None
    tags: list[str] | None = None
    notes: str | None = None
    is_dead: bool | None = None
    household_id: int | None = None
    owner_id: int | None = None


class PersonOut(ORM, PersonIn):
    id: int
    created_at: datetime


class CustomerVehicleIn(BaseModel):
    person_id: int
    opportunity_id: int | None = None
    status: Literal["interested", "owned", "purchased"] = "interested"
    model_year: int | None = None
    make: str = ""
    model: str = ""
    trim: str = ""
    vin: str = ""
    deal_type: str = ""
    lender: str = ""
    term_months: int | None = None
    purchased_on: date | None = None
    lease_end_date: date | None = None
    notes: str = ""


class CustomerVehicleUpdate(Partial):
    opportunity_id: int | None = None
    status: Literal["interested", "owned", "purchased"] | None = None
    model_year: int | None = None
    make: str | None = None
    model: str | None = None
    trim: str | None = None
    vin: str | None = None
    deal_type: str | None = None
    lender: str | None = None
    term_months: int | None = None
    purchased_on: date | None = None
    lease_end_date: date | None = None
    notes: str | None = None


class CustomerVehicleOut(ORM, CustomerVehicleIn):
    id: int


class StageIn(BaseModel):
    name: str
    position: int = 0
    kind: Literal["open", "won", "lost"] = "open"
    color: str = Field(default="#64748b", pattern=r"^#[0-9a-fA-F]{6}$")


class StageUpdate(Partial):
    name: str | None = None
    position: int | None = None
    kind: Literal["open", "won", "lost"] | None = None
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


class StageOut(ORM, StageIn):
    id: int


class OpportunityIn(BaseModel):
    person_id: int
    stage_id: int
    assigned_user_id: int | None = None
    title: str = ""
    source: str = ""
    expected_close: date | None = None
    notes: str = ""


class OpportunityUpdate(Partial):
    stage_id: int | None = None
    assigned_user_id: int | None = None
    title: str | None = None
    source: str | None = None
    expected_close: date | None = None
    notes: str | None = None


class OpportunityOut(ORM):
    id: int
    person_id: int
    stage_id: int
    assigned_user_id: int | None
    title: str
    position: int
    source: str
    expected_close: date | None
    notes: str
    sold_on: date | None
    sold_vehicle_id: int | None
    deal_type: str
    lender: str
    front_profit: float
    broker_fee: float
    is_renewal: bool
    created_at: datetime
    updated_at: datetime
    person_name: str = ""


class MoveIn(BaseModel):
    stage_id: int
    position: int = 0


class SaleIn(BaseModel):
    sold_on: date
    deal_type: Literal["lease", "finance", "cash"]
    lender: str = ""
    front_profit: float = 0
    broker_fee: float = 0
    model_year: int | None = None
    make: str = ""
    model: str = ""
    trim: str = ""
    vin: str = ""
    term_months: int | None = None
    quote_id: int | None = None


class ActivityIn(BaseModel):
    person_id: int | None = None
    opportunity_id: int | None = None
    kind: Literal["note", "call", "email", "text", "task"] = "note"
    body: str = Field(min_length=1, max_length=10000)
    due_at: datetime | None = None


class ActivityUpdate(Partial):
    body: str | None = None
    due_at: datetime | None = None
    completed: bool | None = None


class ActivityOut(ORM):
    id: int
    person_id: int | None
    opportunity_id: int | None
    user_id: int | None
    kind: str
    body: str
    due_at: datetime | None
    completed_at: datetime | None
    created_at: datetime


class NotificationOut(ORM):
    id: int
    kind: str
    title: str
    body: str
    link: str
    is_read: bool
    created_at: datetime


# Desking and quotes

DealType = Literal["lease", "finance", "cash"]


class DeskRequest(BaseModel):
    model_year: int | None = None
    make: str
    model: str = ""
    trim: str = ""
    vin: str = ""
    is_used: bool = False
    msrp: float = Field(gt=0)
    selling_price: float = Field(gt=0)
    invoice: float | None = None
    # What the dealer charges the broker. When given, profit shows the markup (selling price minus cost).
    cost: float | None = None
    broker_fee: float = 0
    deal_types: list[DealType] = ["lease", "finance", "cash"]
    lease_terms: list[int] | None = None
    finance_terms: list[int] | None = None
    annual_miles: int | None = None
    tax_location_id: int | None = None
    tax_rate: float | None = None  # used when no saved location is chosen
    lease_tax_method: TaxMethod | None = None
    cash_down: float = 0
    target_due_at_signing: float | None = None  # solve for cash down when set
    trade_allowance: float = 0
    trade_payoff: float = 0
    addons: float = 0
    doc_fee: float | None = None
    registration_fee: float | None = None
    other_fees: float | None = None
    capitalize_fees: bool = False
    capitalize_acq_fee: bool = True
    extra_rebate_ids: list[int] = []  # rebates that need proof, opted in by the broker
    excluded_rebate_ids: list[int] = []
    custom_rebate: float = 0
    mf_markup: float = 0
    mf_override: float | None = None
    residual_override: float | None = None
    rate_markup: float = 0
    apr_override: float | None = None
    lender_ids: list[int] | None = None


class QuoteIn(BaseModel):
    title: str = ""
    person_id: int | None = None
    opportunity_id: int | None = None
    request: DeskRequest
    selected_index: int | None = None


class QuoteUpdate(Partial):
    title: str | None = None
    person_id: int | None = None
    opportunity_id: int | None = None
    status: Literal["draft", "sent", "accepted", "expired"] | None = None
    selected_index: int | None = None


class QuoteOut(ORM):
    id: int
    title: str
    person_id: int | None
    opportunity_id: int | None
    user_id: int | None
    model_year: int | None
    make: str
    model: str
    trim: str
    vin: str
    msrp: float
    selling_price: float
    request: dict
    options: list
    selected: dict | None
    status: str
    created_at: datetime
    updated_at: datetime

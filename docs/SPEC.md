# BrokerDesk Product Spec

Working name: **BrokerDesk** (rename later). A desking, quoting and CRM tool for auto brokers and salespeople.

This is an original product. It offers the same category of features as other broker desking tools, but all code, design, copy and branding are our own. Do not copy code, text, images or styling from any competitor.

## Users and roles

| Role | Can do |
| --- | --- |
| owner | Everything, including billing, users, org settings |
| manager | Everything except billing and deleting the org |
| member | Desk deals, manage own CRM records, view shared pricing and rates |

Every record belongs to an **Organization**. Users only ever see their own org's data.

## Feature map

### 1. Calculator and desking
* Pick a vehicle (year, make, model, trim) from the pricing index, from live inventory, or type it in.
* Enter MSRP, selling price, down payment, trade in, fees, rebates, tax location, annual mileage.
* Quote **lease, finance, and cash** at once across many terms (24 to 84 months).
* Compare every lender program that matches the vehicle, term and mileage, sorted by payment.
* Overrides per quote: money factor markup, money factor override, APR override, residual override.
* Solve for a target due at signing (for example "$0 drive off" or "first month only").
* Save the quote to a customer, export a PDF, or copy a text summary for texting a client.

### 2. Rate sheets (manual lender programs)
* Admins enter or CSV upload monthly lender programs: lender, make, model, trim, model year, term, annual miles, residual percent, base money factor, max markup, acquisition fee, valid dates.
* Finance programs: lender, make, model, year, term, APR, max markup.
* Rebates and incentives: name, make, model, year, amount, applies to (lease, finance, cash), stackable flag, exclusive group, expiry.
* Rate sheet history is kept by valid date range.

### 3. Pricing index (shared across the team)
* Per make, model, trim, year: MSRP, invoice, target selling price or discount, default broker fee.
* Entered once, used by everyone in the org.

### 4. Tax locations
* Saved locations with ZIP, sales tax rate, lease tax method (monthly, upfront on payments, upfront on price), doc fee, registration estimate.

### 5. CRM
* **People**: name, phone, email, address, source, tags, notes, dead flag.
* **Households**: group people who buy together.
* **Pipeline stages**: per org, ordered, drag to reorder.
* **Opportunities**: a person in a stage, with vehicles of interest, attached quotes, assigned user, and sale info when closed (sold date, vehicle, lender, profit, broker fee).
* **Activities**: notes, calls, emails, tasks with due dates.
* Board view with drag and drop between stages.
* CSV import with preview and commit. CSV export.
* **Renewals**: find customers whose lease ends within N months and open opportunities for them.

### 6. Inventory
* Dealerships and listings (VIN, year, make, model, trim, condition, miles, MSRP, price, stock number, photos).
* CSV import now. A feed adapter interface so a paid inventory API can be plugged in later.
* Click a listing to load it into the calculator with MSRP filled.

### 7. Reports
* Closed deals and profit by month, by user, by lead source, by make.
* Pipeline counts by stage.

### 8. Notifications
* Tasks due, renewals coming up, quote activity.

### 9. AI assistant and MCP server
* In app assistant chat that can search CRM, list opportunities, and run lease quotes through the same tool layer the API uses.
* MCP server so Claude or ChatGPT can connect to a user's account. First version uses a personal access token; OAuth is on the roadmap.

## Lease math (standard)

```
gross_cap        = selling_price + capitalized_fees + addons
cap_reduction    = cash_down + lease_rebates + trade_equity
adjusted_cap     = gross_cap - cap_reduction
residual_value   = msrp * residual_pct
depreciation     = (adjusted_cap - residual_value) / term
rent_charge      = (adjusted_cap + residual_value) * money_factor
base_payment     = depreciation + rent_charge
apr_equivalent   = money_factor * 2400
```

Tax depends on the location's lease tax method:
* **monthly**: tax each payment, plus tax on the cash cap reduction at signing.
* **upfront_payments**: tax the total of all payments, paid at signing or capitalized.
* **upfront_price**: tax the selling price, paid at signing or capitalized.

Finance payment uses standard amortization: `payment = r * principal / (1 - (1 + r) ** -n)` with `r = apr / 1200`.

## Security requirements

* Access token lives in memory only. Refresh token is an httpOnly, Secure, SameSite cookie.
* No raw HTML rendering of user content. If rich text is ever needed, sanitize on the server.
* No production source maps.
* Every query is scoped by organization id.
* Passwords hashed with bcrypt. Rate limit login.
* Secrets only from environment variables.

## Roadmap after v1

1. OAuth 2.1 for the MCP server.
2. Paid rate and residual data provider adapter.
3. Paid inventory feed adapter with daily refresh job.
4. E sign and credit application handoff.
5. Stripe billing per seat.

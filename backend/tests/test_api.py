import io

import pytest

from .conftest import register


@pytest.fixture(scope="module")
def h(client):
    return register(client, "owner@example.com")


@pytest.fixture(scope="module")
def setup_rates(client, h):
    lender = client.post("/api/rates/lenders", json={"name": "Captive Finance", "acquisition_fee": 650}, headers=h).json()
    for term, res in ((36, 60), (24, 66)):
        r = client.post(
            "/api/rates/lease-programs",
            json={"lender_id": lender["id"], "make": "Toyota", "model": "RAV4", "term_months": term, "annual_miles": 10000, "residual_pct": res, "money_factor": 0.00150},
            headers=h,
        )
        assert r.status_code == 201, r.text
    client.post(
        "/api/rates/finance-programs",
        json={"lender_id": lender["id"], "make": "Toyota", "model": "RAV4", "term_months": 60, "apr": 4.9},
        headers=h,
    )
    client.post("/api/rates/rebates", json={"name": "Lease cash", "make": "Toyota", "model": "RAV4", "amount": 1000, "applies_to": "lease"}, headers=h)
    client.post("/api/rates/rebates", json={"name": "Military", "make": "Toyota", "amount": 500, "auto_apply": False, "requires_proof": "military ID"}, headers=h)
    tax = client.post(
        "/api/tax-locations",
        json={"name": "Glendale CA", "zipcode": "91203", "state": "CA", "tax_rate": 10.25, "doc_fee": 85, "registration_fee": 650, "is_default": True},
        headers=h,
    ).json()
    client.post("/api/pricing", json={"model_year": 2026, "make": "Toyota", "model": "RAV4", "trim": "XLE", "msrp": 34000, "invoice": 31500, "target_price": 32000}, headers=h)
    return {"lender": lender, "tax": tax}


def test_auth_flow(client):
    r = client.post("/api/auth/register", json={"org_name": "Flow", "full_name": "A", "email": "flow@example.com", "password": "correct-horse-battery"})
    assert r.status_code == 201
    assert "bd_refresh" in r.cookies or "bd_refresh" in client.cookies
    r = client.post("/api/auth/login", json={"email": "flow@example.com", "password": "nope-nope-nope"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "FLOW@example.com", "password": "correct-horse-battery"})
    assert r.status_code == 200
    r = client.post("/api/auth/refresh")
    assert r.status_code == 200 and r.json()["access_token"]
    assert client.get("/api/auth/me").status_code == 401  # no bearer header


def test_desk_lease_finance_cash(client, h, setup_rates):
    req = {"model_year": 2026, "make": "toyota", "model": "rav4", "trim": "XLE", "msrp": 34000, "selling_price": 32000, "invoice": 31500, "broker_fee": 500}
    r = client.post("/api/desk/calculate", json=req, headers=h)
    assert r.status_code == 200, r.text
    data = r.json()
    types = [o["deal_type"] for o in data["options"]]
    assert types.count("lease") == 2 and "finance" in types and "cash" in types
    lease36 = next(o for o in data["options"] if o["deal_type"] == "lease" and o["term"] == 36)
    assert lease36["rebate_total"] == 1000
    assert lease36["acquisition_fee"] == 650
    assert lease36["profit"]["front"] == 500
    assert data["tax"]["name"] == "Glendale CA"
    assert any(rb["name"] == "Military" for rb in data["optional_rebates"])
    # Opting into the military rebate adds it
    r2 = client.post("/api/desk/calculate", json={**req, "extra_rebate_ids": [data["optional_rebates"][0]["id"]], "deal_types": ["lease"]}, headers=h)
    assert next(o for o in r2.json()["options"] if o["term"] == 36)["rebate_total"] == 1500


def test_markup_is_capped_and_drive_off_solves(client, h, setup_rates):
    req = {"make": "Toyota", "model": "RAV4", "msrp": 34000, "selling_price": 32000, "deal_types": ["lease"], "lease_terms": [36], "mf_markup": 0.01, "target_due_at_signing": 0}
    o = client.post("/api/desk/calculate", json=req, headers=h).json()["options"][0]
    assert o["money_factor"] == pytest.approx(0.0015 + 0.0004)
    assert o["overrides"]["markup_capped"] is True
    assert o["due_at_signing"] == pytest.approx(0, abs=0.02)


def test_mileage_tier_fallback_flags_estimate(client, h, setup_rates):
    req = {"make": "Toyota", "model": "RAV4", "msrp": 34000, "selling_price": 32000, "deal_types": ["lease"], "lease_terms": [36], "annual_miles": 15000}
    o = client.post("/api/desk/calculate", json=req, headers=h).json()["options"][0]
    assert o["residual_estimated"] is True
    assert o["residual_pct"] == 58


def test_quote_save_pdf_text(client, h, setup_rates):
    person = client.post("/api/crm/people", json={"first_name": "Ana", "last_name": "Lopez", "phone": "8185550100"}, headers=h).json()
    req = {"model_year": 2026, "make": "Toyota", "model": "RAV4", "trim": "XLE", "msrp": 34000, "selling_price": 32000, "deal_types": ["lease"]}
    q = client.post("/api/quotes", json={"person_id": person["id"], "request": req, "selected_index": 0}, headers=h)
    assert q.status_code == 201, q.text
    qid = q.json()["id"]
    pdf = client.get(f"/api/quotes/{qid}/pdf", headers=h)
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    text = client.get(f"/api/quotes/{qid}/text", headers=h).text
    assert "Lease:" in text and "RAV4" in text
    assert client.post(f"/api/quotes/{qid}/recalculate", headers=h).status_code == 200
    detail = client.get(f"/api/crm/people/{person['id']}/detail", headers=h).json()
    assert detail["quotes"][0]["id"] == qid
    assert any("Quote #" in a["body"] for a in detail["activities"])


def test_pipeline_sale_and_reports(client, h):
    stages = client.get("/api/crm/stages", headers=h).json()["items"]
    assert len(stages) == 6
    person = client.post("/api/crm/people", json={"first_name": "Ben"}, headers=h).json()
    opp = client.post("/api/crm/opportunities", json={"person_id": person["id"], "stage_id": stages[0]["id"]}, headers=h).json()
    moved = client.post(f"/api/crm/opportunities/{opp['id']}/move", json={"stage_id": stages[2]["id"], "position": 0}, headers=h).json()
    assert moved["stage_id"] == stages[2]["id"]
    sold = client.post(
        f"/api/crm/opportunities/{opp['id']}/sale",
        json={"sold_on": "2026-11-01", "deal_type": "lease", "make": "Toyota", "model": "RAV4", "model_year": 2026, "term_months": 36, "front_profit": 500, "broker_fee": 750},
        headers=h,
    ).json()
    won = next(s for s in stages if s["kind"] == "won")
    assert sold["stage_id"] == won["id"]
    rep = client.get("/api/crm/reports?start=2026-01-01&end=2026-12-31", headers=h).json()
    assert rep["totals"]["deals"] >= 1 and rep["totals"]["profit"] >= 1250
    vehicles = client.get(f"/api/crm/vehicles?person_id={person['id']}", headers=h).json()["items"]
    assert vehicles[0]["lease_end_date"] == "2029-11-01"
    rev = client.post(f"/api/crm/opportunities/{opp['id']}/reverse_sale", headers=h)
    assert rev.status_code == 200 and rev.json()["sold_on"] is None


def test_renewals_and_tasks(client, h):
    stages = client.get("/api/crm/stages", headers=h).json()["items"]
    p = client.post("/api/crm/people", json={"first_name": "Cara"}, headers=h).json()
    client.post("/api/crm/vehicles", json={"person_id": p["id"], "status": "owned", "make": "Honda", "model": "Civic", "lease_end_date": "2026-12-15"}, headers=h)
    r = client.post("/api/crm/renewals/run", headers=h).json()
    assert r["created"] >= 1
    assert client.post("/api/crm/renewals/run", headers=h).json()["created"] == 0  # no duplicates
    t = client.post("/api/crm/activities", json={"person_id": p["id"], "kind": "task", "body": "Call about renewal", "due_at": "2020-01-01T10:00:00Z"}, headers=h)
    assert t.status_code == 201
    assert client.get("/api/notifications/summary", headers=h).json()["unread"] >= 2
    assert len(client.get("/api/crm/activities?open_tasks=true", headers=h).json()["items"]) >= 1
    assert stages


def test_csv_uploads(client, h):
    sheet = "lender,make,model,term_months,annual_miles,residual_pct,money_factor\nBank One,Honda,Civic,36,10000,59,0.00180\nBank One,Honda,Civic,36,12000,58,0.00180\n"
    r = client.post("/api/rates/lease-programs/upload", files={"file": ("s.csv", io.BytesIO(sheet.encode()), "text/csv")}, headers=h).json()
    assert r == {"created": 2, "errors": []}
    bad = "lender,make\nX,Y\n"
    r = client.post("/api/rates/lease-programs/upload", files={"file": ("s.csv", io.BytesIO(bad.encode()), "text/csv")}, headers=h).json()
    assert r["created"] == 0 and r["errors"]
    inv = "vin,model_year,make,model,trim,msrp,price,dealer\n1HGCV1F30PA000001,2026,Honda,Civic,Sport,27000,26500,Glendale Honda\n"
    r = client.post("/api/inventory/upload", files={"file": ("i.csv", io.BytesIO(inv.encode()), "text/csv")}, headers=h).json()
    assert r["created"] == 1
    found = client.get("/api/inventory/search?make=honda", headers=h).json()
    assert found["items"][0]["dealership_name"] == "Glendale Honda"
    people = "first_name,last_name,email\nDan,Ng,dan@example.com\n=cmd,Evil,evil@example.com\n"
    r = client.post("/api/crm/imports/commit", files={"file": ("p.csv", io.BytesIO(people.encode()), "text/csv")}, headers=h).json()
    assert r["created"] == 2
    export = client.get("/api/crm/people/export.csv", headers=h).text
    assert "'=cmd" in export  # formula injection neutralized


def test_org_isolation(client, h, setup_rates):
    other = register(client, "intruder@example.com", org="Other Org")
    mine = client.post("/api/crm/people", json={"first_name": "Private"}, headers=h).json()
    assert client.get(f"/api/crm/people/{mine['id']}", headers=other).status_code == 404
    assert client.patch(f"/api/crm/people/{mine['id']}", json={"first_name": "x"}, headers=other).status_code == 404
    assert all(p["first_name"] != "Private" for p in client.get("/api/crm/people", headers=other).json()["items"])
    # Cannot attach another org's lender to your own program
    r = client.post(
        "/api/rates/lease-programs",
        json={"lender_id": setup_rates["lender"]["id"], "make": "Toyota", "term_months": 36, "annual_miles": 10000, "residual_pct": 60, "money_factor": 0.001},
        headers=other,
    )
    assert r.status_code == 422
    # Desking only sees your own rate sheet
    o = client.post("/api/desk/calculate", json={"make": "Toyota", "model": "RAV4", "msrp": 34000, "selling_price": 32000, "deal_types": ["lease"]}, headers=other).json()
    assert o["options"] == [] and o["warnings"]


def test_roles(client, h):
    r = client.post("/api/account/users", json={"email": "rep@example.com", "full_name": "Rep", "role": "member", "password": "correct-horse-battery"}, headers=h)
    assert r.status_code == 201
    tok = client.post("/api/auth/login", json={"email": "rep@example.com", "password": "correct-horse-battery"}).json()["access_token"]
    rep = {"Authorization": f"Bearer {tok}"}
    assert client.post("/api/rates/lenders", json={"name": "Nope"}, headers=rep).status_code == 403
    assert client.post("/api/account/users", json={"email": "x@example.com", "password": "correct-horse-battery"}, headers=rep).status_code == 403
    assert client.get("/api/rates/lenders", headers=rep).status_code == 200


def test_api_token_and_mcp(client, h, setup_rates):
    created = client.post("/api/account/tokens", json={"name": "Claude"}, headers=h).json()
    raw = created["token"]
    assert raw.startswith("bdk_")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {raw}"}).status_code == 200
    assert client.post("/mcp/", json={}).status_code == 401
    mcp_headers = {"Authorization": f"Bearer {raw}", "Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
    init = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}},
    }
    r = client.post("/mcp/", json=init, headers=mcp_headers)
    assert r.status_code == 200, r.text
    r = client.post("/mcp/", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, headers=mcp_headers)
    assert r.status_code == 200, r.text
    names = {t["name"] for t in r.json()["result"]["tools"]}
    assert {"quote_vehicle", "search_people", "list_opportunities"} <= names
    call = {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "quote_vehicle", "arguments": {"make": "Toyota", "model": "RAV4", "model_year": 2026}}}
    r = client.post("/mcp/", json=call, headers=mcp_headers)
    assert r.status_code == 200, r.text
    assert "Captive Finance" in r.text
    client.delete(f"/api/account/tokens/{created['info']['id']}", headers=h)
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {raw}"}).status_code == 401


def test_ai_not_configured(client, h):
    assert client.get("/api/ai/status", headers=h).json()["configured"] is False
    assert client.post("/api/ai/chat", json={"messages": [{"role": "user", "content": "hi"}]}, headers=h).status_code == 503

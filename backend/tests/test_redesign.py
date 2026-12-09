"""Inventory facets and distance, VIN lookup, pipeline card details, desk markup and migrations."""

import io
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from .conftest import register


@pytest.fixture(scope="module")
def h(client):
    return register(client, "redesign@example.com", org="Redesign Brokers")


@pytest.fixture(scope="module")
def stock(client, h):
    csv = (
        "vin,model_year,make,model,trim,drivetrain,seats,availability,condition,exterior_color,msrp,price,dealer,dealer_zip\n"
        "2T3P1RFV1RW000001,2026,Toyota,RAV4,XLE,AWD,5,On Lot,new,Blue,36000,35000,Near Toyota,91203\n"
        "2T3P1RFV1RW000002,2026,Toyota,RAV4,XLE,FWD,5,In Transit,new,White,34000,33000,Near Toyota,91203\n"
        "5UX23EM02V9000003,2027,BMW,X5,xDrive40i,AWD,5,build,cpo,Gray,70000,69000,Far BMW,10001\n"
        "1HGCV1F30PA000004,2026,Honda,Pilot,Touring,AWD,8,on lot,used,Black,50000,45000,No Zip Honda,\n"
    )
    r = client.post("/api/inventory/upload", files={"file": ("i.csv", io.BytesIO(csv.encode()), "text/csv")}, headers=h).json()
    assert r["created"] == 4 and not r["errors"], r
    return r


def facet(res, name):
    return {f["value"]: f["count"] for f in res["facets"][name]}


def test_csv_fields_and_condition_mapping(client, h, stock):
    res = client.get("/api/inventory/search?q=x5", headers=h).json()
    item = res["items"][0]
    assert (item["condition"], item["availability"], item["drivetrain"], item["seats"]) == ("certified", "build", "AWD", 5)


def test_facet_counts_ignore_their_own_filter(client, h, stock):
    res = client.get("/api/inventory/search?availability=on_lot", headers=h).json()
    assert res["total"] == 2
    # Availability counts still show every option, so the user can widen the filter
    assert facet(res, "availability") == {"on_lot": 2, "in_transit": 1, "build": 1}
    # Other facets reflect the availability filter
    assert facet(res, "drivetrain") == {"AWD": 2}
    both = client.get("/api/inventory/search?availability=on_lot&availability=in_transit&drivetrain=FWD", headers=h).json()
    assert [i["vin"] for i in both["items"]] == ["2T3P1RFV1RW000002"]


def test_free_text_matches_every_word(client, h, stock):
    res = client.get("/api/inventory/search?q=2026 toyota rav4", headers=h).json()
    assert res["total"] == 2
    assert client.get("/api/inventory/search?q=toyota x5", headers=h).json()["total"] == 0


def test_distance_search_and_saved_dealers(client, h, stock):
    near = client.get("/api/inventory/search?zip=90036&radius=50&sort=distance", headers=h).json()
    assert {i["dealership_name"] for i in near["items"]} == {"Near Toyota"}
    assert near["area"]["city"] == "Los Angeles"
    assert near["unlocated"] == 1  # the dealer without a ZIP is left out and counted
    assert all(i["distance_miles"] < 50 for i in near["items"])
    dealers = client.get("/api/inventory/dealerships?q=Far", headers=h).json()["items"]
    assert dealers[0]["latitude"] is not None  # located from the CSV dealer_zip
    client.patch(f"/api/inventory/dealerships/{dealers[0]['id']}", json={"is_saved": True}, headers=h)
    saved = client.get("/api/inventory/search?dealers=saved", headers=h).json()
    assert [i["dealership_name"] for i in saved["items"]] == ["Far BMW"]
    assert saved["saved_dealers"][0]["name"] == "Far BMW"


def test_dealer_location_follows_zip(client, h):
    d = client.post("/api/inventory/dealerships", json={"name": "Moved Dealer", "zipcode": "91203"}, headers=h).json()
    assert round(d["latitude"]) == 34
    d = client.patch(f"/api/inventory/dealerships/{d['id']}", json={"zipcode": "10001"}, headers=h).json()
    assert round(d["latitude"]) == 41
    d = client.patch(f"/api/inventory/dealerships/{d['id']}", json={"zipcode": ""}, headers=h).json()
    assert d["latitude"] is None


def test_vin_lookup(client, h, stock, monkeypatch):
    assert client.get("/api/catalog/vin/ABC", headers=h).status_code == 422
    assert client.get("/api/catalog/vin/2T3P1RFV1RW00000O", headers=h).status_code == 422  # letter O is never used
    own = client.get("/api/catalog/vin/2t3p1rfv1rw000001", headers=h).json()
    assert own["source"] == "inventory" and own["model"] == "RAV4"

    class Fake:
        def raise_for_status(self):
            pass

        def json(self):
            return {"Results": [{"ModelYear": "2024", "Make": "TOYOTA", "Model": "Camry", "Trim": "SE", "DriveType": "FWD"}]}

    monkeypatch.setattr("app.services.vin.httpx.get", lambda *a, **k: Fake())
    out = client.get("/api/catalog/vin/4T1G11AK5RU000123", headers=h).json()
    assert out == {"source": "nhtsa", "vin": "4T1G11AK5RU000123", "model_year": 2024, "make": "Toyota", "model": "Camry", "trim": "SE", "drivetrain": "FWD"}

    def down(*a, **k):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr("app.services.vin.httpx.get", down)
    r = client.get("/api/catalog/vin/4T1G11AK5RU000124", headers=h)
    assert r.status_code == 502 and "by hand" in r.json()["detail"]


def test_pipeline_cards_show_phone_vehicle_and_follow_up(client, h):
    p = client.post("/api/crm/people", json={"first_name": "Card", "last_name": "Test", "phone": "3105550100"}, headers=h).json()
    stages = client.get("/api/crm/stages?limit=50", headers=h).json()["items"]
    o = client.post("/api/crm/opportunities", json={"person_id": p["id"], "stage_id": stages[0]["id"], "title": "2026 Toyota RAV4 XLE"}, headers=h).json()
    card = next(c for c in client.get("/api/crm/opportunities", headers=h).json()["items"] if c["id"] == o["id"])
    assert card["person_phone"] == "3105550100" and card["vehicle"] == "2026 Toyota RAV4 XLE" and card["follow_up"] == "on_track"
    past = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
    r = client.post("/api/crm/activities", json={"opportunity_id": o["id"], "kind": "task", "body": "Call back", "due_at": past}, headers=h)
    assert r.status_code == 201, r.text
    card = next(c for c in client.get("/api/crm/opportunities", headers=h).json()["items"] if c["id"] == o["id"])
    assert card["follow_up"] == "overdue" and card["next_task_due"]


def test_desk_reports_markup_over_cost(client, h):
    client.post("/api/rates/lenders", json={"name": "Markup Bank", "acquisition_fee": 0}, headers=h)
    body = {"make": "Toyota", "model": "RAV4", "msrp": 36000, "selling_price": 34000, "cost": 33000, "invoice": 32500, "deal_types": ["cash"]}
    out = client.post("/api/desk/calculate", json=body, headers=h).json()
    profit = out["options"][0]["profit"]
    assert profit["markup"] == 1000 and profit["front"] == 1500


def test_migrations_match_models(tmp_path, monkeypatch):
    """A fresh database built by the migrations has exactly the tables and columns the models expect."""
    from alembic import command
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from sqlalchemy import create_engine

    from app import migrate
    from app.db import Base

    eng = create_engine(f"sqlite:///{tmp_path / 'm.db'}")
    monkeypatch.setattr("app.db.engine", eng)  # migrations/env.py reads the engine from app.db
    command.upgrade(migrate.alembic_config(), "head")
    with eng.connect() as conn:
        assert compare_metadata(MigrationContext.configure(conn), Base.metadata) == []

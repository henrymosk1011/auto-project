"""MCP server so Claude, ChatGPT and other MCP clients can work with a user's account.

Auth: send a personal access token (created in Settings, starts with bdk_) as
Authorization: Bearer <token>. OAuth 2.1 is on the roadmap for one click connectors.
"""

import contextvars
import json

from fastapi import FastAPI
from mcp.server.mcpserver import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from starlette.types import ASGIApp, Receive, Scope, Send

from .config import get_settings
from .db import SessionLocal
from .deps import user_from_bearer
from .services import tools as t

current_user_id: contextvars.ContextVar[int | None] = contextvars.ContextVar("mcp_user_id", default=None)

server = MCPServer(
    name="BrokerDesk",
    instructions="Tools for an auto broker's CRM, saved quotes, inventory and live lease and finance quoting. All data is scoped to the signed in user's organization.",
)


def _call(name: str, **args) -> str:
    user_id = current_user_id.get()
    if user_id is None:
        return json.dumps({"error": "not authenticated"})
    db = SessionLocal()
    try:
        from .models import User

        user = db.get(User, user_id)
        if not user or not user.is_active:
            return json.dumps({"error": "not authenticated"})
        clean = {k: v for k, v in args.items() if v is not None}
        return json.dumps(t.run_tool(db, user, name, clean), default=str)
    finally:
        db.close()


@server.tool(description=t.TOOLS["search_people"]["description"])
def search_people(query: str, limit: int = 10) -> str:
    return _call("search_people", query=query, limit=limit)


@server.tool(description=t.TOOLS["get_person"]["description"])
def get_person(person_id: int) -> str:
    return _call("get_person", person_id=person_id)


@server.tool(description=t.TOOLS["list_opportunities"]["description"])
def list_opportunities(stage: str | None = None, mine: bool = False, query: str | None = None, limit: int = 25) -> str:
    return _call("list_opportunities", stage=stage, mine=mine, query=query, limit=limit)


@server.tool(description=t.TOOLS["pipeline_summary"]["description"])
def pipeline_summary() -> str:
    return _call("pipeline_summary")


@server.tool(description=t.TOOLS["list_quotes"]["description"])
def list_quotes(query: str | None = None, limit: int = 10) -> str:
    return _call("list_quotes", query=query, limit=limit)


@server.tool(description=t.TOOLS["quote_vehicle"]["description"])
def quote_vehicle(
    make: str,
    model: str,
    model_year: int | None = None,
    trim: str = "",
    msrp: float | None = None,
    selling_price: float | None = None,
    deal_type: str = "lease",
    term: int | None = None,
    annual_miles: int | None = None,
    cash_down: float = 0,
    zipcode: str | None = None,
) -> str:
    return _call(
        "quote_vehicle", make=make, model=model, model_year=model_year, trim=trim, msrp=msrp, selling_price=selling_price,
        deal_type=deal_type, term=term, annual_miles=annual_miles, cash_down=cash_down, zipcode=zipcode,
    )


@server.tool(description=t.TOOLS["search_inventory"]["description"])
def search_inventory(make: str | None = None, model: str | None = None, max_price: float | None = None, limit: int = 10) -> str:
    return _call("search_inventory", make=make, model=model, max_price=max_price, limit=limit)


@server.tool(description=t.TOOLS["add_note"]["description"])
def add_note(person_id: int, body: str) -> str:
    return _call("add_note", person_id=person_id, body=body)


class BearerAuth:
    """Reject requests without a valid token; expose the user id to tools through a contextvar."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode().lower(): v.decode() for k, v in scope.get("headers", [])}
        auth = headers.get("authorization", "")
        user_id = None
        if auth.lower().startswith("bearer "):
            db = SessionLocal()
            try:
                user_id = user_from_bearer(auth[7:].strip(), db).id
            except Exception:
                user_id = None
            finally:
                db.close()
        if user_id is None:
            body = json.dumps({"error": "unauthorized", "detail": "Send Authorization: Bearer <personal access token>"}).encode()
            await send({"type": "http.response.start", "status": 401, "headers": [(b"content-type", b"application/json"), (b"www-authenticate", b"Bearer")]})
            await send({"type": "http.response.body", "body": body})
            return
        token = current_user_id.set(user_id)
        try:
            await self.app(scope, receive, send)
        finally:
            current_user_id.reset(token)


def mount_mcp(app: FastAPI) -> None:
    # DNS rebinding protection: only accept requests addressed to our own hostnames
    hosts = [h.strip() for h in get_settings().mcp_allowed_hosts.split(",") if h.strip()]
    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=hosts + [f"{h}:*" for h in hosts],
        allowed_origins=[f"https://{h}" for h in hosts] + [f"http://{h}:*" for h in hosts if h in ("localhost", "127.0.0.1")],
    )
    mcp_app = server.streamable_http_app(streamable_http_path="/", stateless_http=True, json_response=True, transport_security=security)
    app.mount("/mcp", BearerAuth(mcp_app))
    app.state.mcp_server = server
    app.state.mcp_starlette = mcp_app

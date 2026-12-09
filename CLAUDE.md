# CLAUDE.md

Guide for Claude Code working in this repo.

## What this is

BrokerDesk (working name): a desking, quoting and CRM web app for auto brokers. Original product. Do not copy code, text, images or styling from any competitor site, including from their public source maps.

Owner: Henry (TENELEVENMEDIA / cyberxLA). Full spec in `docs/SPEC.md`.

## Commands

```bash
# backend
cd backend && pip install -r requirements.txt
python -m app.seed                       # demo data, login demo@example.com / demo-password-123
uvicorn app.main:app --reload --port 8000
python -m pytest -q                      # must stay green
alembic revision --autogenerate -m "what changed"   # after any model change; review the file before committing

# frontend
cd frontend && npm install
npm run dev                              # port 5173, proxies /api and /mcp to 8000
npm run build                            # tsc + vite build, must stay green
```

## Layout

* `backend/app/calc/` pure lease and finance math. No database. Every change needs a unit test in `tests/test_calc.py`.
* `backend/app/services/desking.py` matches rate sheet programs and rebates to a vehicle and prices every option.
* `backend/app/services/tools.py` one tool layer shared by the AI assistant (`routers/ai.py`) and the MCP server (`mcp_server.py`).
* `backend/app/crud.py` CRUD router factory. New simple resources should use it.
* `backend/migrations/` Alembic migrations. `app/migrate.py` runs them on startup and stamps databases made before migrations existed.
* `backend/app/services/geo.py` ZIP code locations for distance search (bundled data, no network). `services/vin.py` VIN decoding.
* `backend/app/routers/` API routes, all mounted under `/api`.
* `frontend/src/components/CrudPage.tsx` generic admin table plus form. Use it for simple resources.
* `frontend/src/components/Layout.tsx` icon rail shell; `SectionNav.tsx` the CRM and rate data tab bars.
* `frontend/src/index.css` theme tokens for light and dark mode.
* `frontend/src/pages/Calculator.tsx` the main desking screen.

## Rules that must hold

1. **Org scoping.** Every query filters by `org_id`. Use `get_owned()` for single rows and `check_foreign_keys()` for any id a client sends. Add a test to `test_org_isolation` for new resources.
2. **Auth.** Access token in memory on the client; refresh token in the httpOnly cookie. Never put tokens in localStorage.
3. **No raw HTML.** Never use `dangerouslySetInnerHTML`. Keep the CSP in `main.py` strict.
4. **No production source maps.** `vite.config.ts` has `sourcemap: false`; keep it.
5. **Money math** lives in `calc/` and is rounded to cents only at the output.
6. **MCP SDK is v2** (`mcp.server.mcpserver.MCPServer`). v1 examples using `FastMCP` will not work.
7. **Schema changes:** change the model, run `alembic revision --autogenerate`, read the generated file (Postgres booleans need `sa.false()` style defaults), and commit it. Never call `create_all`; `test_migrations_match_models` must stay green.
8. **Theme colors:** use the tokens (`bg-surface`, `bg-canvas`, `text-fg`, `text-fg-2`, `text-muted`, `border-line`, `bg-accent-strong` with `text-snow`, `text-accent-fg`, `bad`/`warn`/`ok`/`info`) instead of raw Tailwind palette colors, so light and dark mode both pass contrast.

## Henry's style rules

* No em dashes, en dashes or double dashes anywhere: UI copy, docs, code comments, commit messages. Use commas, colons or rewrite.
* Front end: focus rings only on keyboard focus (`:focus-visible`), no text under 12px, decorative icons `aria-hidden`, 0 contrast errors, no horizontal scroll on mobile.
* Before finishing UI work: test fast scrolling, keyboard navigation, and run an accessibility check.
* Bug reports: diagnose and explain first, then ask before editing.

## Roadmap (next good tasks)

1. California tax rate lookup by address (free CDTFA API), then other states.
2. OAuth 2.1 for the MCP server so Claude.ai and ChatGPT connectors work with one click.
3. Paid data adapters: MarketCheck inventory feed (`services/inventory_feeds.py`), lender programs and residuals; AI rate sheet PDF upload.
4. Email and SMS sending from the CRM timeline (Resend, Twilio).
5. One pay lease and multiple security deposit options in `calc/lease.py`.
6. Stripe per seat billing.
7. Rename the product and add the real brand.

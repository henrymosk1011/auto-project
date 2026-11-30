# BrokerDesk

Desking, quoting and CRM for auto brokers and salespeople. Working name, rename any time.

* **Calculator:** lease, finance and cash quotes across every lender on your rate sheet, side by side
* **Rate sheets:** your own lender programs, entered by hand or uploaded as CSV each month
* **Pricing index:** MSRP, invoice and target price shared across the team
* **CRM:** people, households, drag and drop pipeline, tasks, sales, renewals, reports
* **Inventory:** dealer stock by CSV, with a slot for a paid feed later
* **AI:** in app assistant plus an MCP server so Claude can work with your data

See [docs/SPEC.md](docs/SPEC.md) for the full feature map, lease math and security rules.

## Stack

* **Backend:** FastAPI, SQLAlchemy 2, SQLite locally, Postgres in production
* **Frontend:** React 19, Vite, Tailwind 4, TanStack Query, dnd kit
* **Deploy:** one Docker container (FastAPI serves the built React app), Render blueprint included

## Run it locally

Backend (terminal 1):

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.seed          # optional demo data: demo@example.com / demo-password-123
uvicorn app.main:app --reload --port 8000
```

Frontend (terminal 2):

```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173, proxies /api to port 8000
```

API docs while developing: http://localhost:8000/api/docs

The demo data is **sample numbers only**. Replace it with real rate sheets, pricing and tax rates before quoting anyone.

## Tests

```bash
cd backend && python -m pytest -q      # lease math, API, org isolation, MCP
cd frontend && npm run build           # typecheck plus production build
```

## Deploy to Render

1. Push this repo to GitHub.
2. In Render, choose **New, Blueprint**, and pick this repo. It reads `render.yaml`.
3. When asked, set `MCP_ALLOWED_HOSTS` to your Render hostname (for example `brokerdesk.onrender.com`) and any custom domain.
4. Optional: set `ANTHROPIC_API_KEY` to turn on the AI assistant.
5. Open the site and create the first account. That account becomes the owner. Signup is closed after that; add teammates in Settings.

## Connect Claude (MCP)

1. In the app, go to **Settings, AI connections** and create a token.
2. Claude Code: `claude mcp add --transport http brokerdesk https://YOUR_HOST/mcp/ --header "Authorization: Bearer YOUR_TOKEN"`

## Security choices

* Access token in memory only; refresh token in an httpOnly, SameSite strict cookie
* No raw HTML rendering, strict Content Security Policy, no production source maps
* Missing static files return 404, never the HTML page
* Every query scoped to the organization; tests prove one org cannot read another
* Login rate limiting, bcrypt passwords, hashed API tokens, CSV formula injection guard

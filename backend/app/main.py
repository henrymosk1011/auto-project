from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.exc import IntegrityError

from . import models  # noqa: F401  registers tables
from .config import get_settings
from .db import Base, engine
from .routers import ai, auth, catalog, crm, desking, inventory, reports

settings = get_settings()


@asynccontextmanager
async def lifespan(app_: FastAPI):
    if settings.is_production and settings.secret_key == "dev-only-change-me":
        raise RuntimeError("Set SECRET_KEY before running in production")
    Base.metadata.create_all(engine)
    mcp = getattr(app_.state, "mcp_server", None)
    if mcp is not None:
        # Mounted apps do not get their own lifespan, so run the MCP session manager here
        async with mcp.session_manager.run():
            yield
    else:
        yield


app = FastAPI(
    title=settings.app_name,
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/api/docs",
    redoc_url=None,
    openapi_url=None if settings.is_production else "/api/openapi.json",
)

if not settings.is_production:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if not request.url.path.startswith("/api/docs"):
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; "
            "script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
        )
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


@app.exception_handler(IntegrityError)
async def integrity_error(_request: Request, _exc: IntegrityError):
    return JSONResponse(status_code=409, content={"detail": "That change conflicts with existing data (duplicate or still in use)"})


api = APIRouter(prefix="/api")


@api.get("/health")
def health():
    return {"ok": True}


api.include_router(auth.router)
api.include_router(auth.account)
for r in catalog.routers + crm.routers + inventory.routers:
    api.include_router(r)
api.include_router(desking.router)
api.include_router(reports.router)
api.include_router(ai.router)
app.include_router(api)

# MCP server for Claude and ChatGPT connectors
try:
    from .mcp_server import mount_mcp

    mount_mcp(app)
except ImportError:  # mcp package not installed
    pass

# Serve the built React app with an SPA fallback. Unknown /api paths still 404 as JSON.
dist = Path(__file__).resolve().parent.parent / settings.frontend_dist
if dist.is_dir():

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith(("api/", "mcp")):
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        candidate = (dist / full_path).resolve()
        if full_path and candidate.is_file() and dist.resolve() in candidate.parents and not candidate.suffix == ".map":
            return FileResponse(candidate)
        # A missing file (anything with an extension) is a real 404, never the HTML shell
        if "." in full_path.rsplit("/", 1)[-1]:
            return JSONResponse(status_code=404, content={"detail": "Not found"})
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

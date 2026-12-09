"""Run database migrations on startup.

Databases created before migrations existed (by create_all) are stamped at the baseline first,
so only the newer migrations run on them.
"""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from .db import engine

BACKEND_DIR = Path(__file__).resolve().parent.parent
BASELINE = "0001"


def alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    return cfg


def run_migrations() -> None:
    cfg = alembic_config()
    tables = set(inspect(engine).get_table_names())
    if "alembic_version" not in tables and "organizations" in tables:
        command.stamp(cfg, BASELINE)
    command.upgrade(cfg, "head")

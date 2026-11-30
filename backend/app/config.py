from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "BrokerDesk"
    environment: str = "development"

    # SQLite for local dev, Postgres in production (postgresql+psycopg://...)
    database_url: str = "sqlite:///./brokerdesk.db"

    # Must be set to a long random value in production
    secret_key: str = "dev-only-change-me"
    access_token_minutes: int = 15
    refresh_token_days: int = 14

    # When false, only an owner or manager can add users
    allow_signup: bool = True

    # Comma separated origins, only needed when the frontend runs on another origin
    cors_origins: str = "http://localhost:5173"

    # AI assistant
    anthropic_api_key: str = ""
    ai_model: str = "claude-sonnet-5-5"

    # Hostnames the MCP endpoint answers to (DNS rebinding protection). Add your Render or custom domain.
    mcp_allowed_hosts: str = "localhost,127.0.0.1"

    # Path to the built frontend, served by FastAPI in production
    frontend_dist: str = "../frontend/dist"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()

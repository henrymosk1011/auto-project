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

    # Hostnames the MCP endpoint answers to (DNS rebinding protection). Add any custom domain here.
    mcp_allowed_hosts: str = "localhost,127.0.0.1"

    # Set by Render automatically (for example brokerdesk.onrender.com) and always allowed
    render_external_hostname: str = ""

    # Path to the built frontend, served by FastAPI in production
    frontend_dist: str = "../frontend/dist"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def mcp_hosts(self) -> list[str]:
        hosts = [h.strip() for h in self.mcp_allowed_hosts.split(",") if h.strip()]
        render_host = self.render_external_hostname.strip()
        if render_host and render_host not in hosts:
            hosts.append(render_host)
        return hosts


@lru_cache
def get_settings() -> Settings:
    return Settings()

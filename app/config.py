"""Application runtime configuration loaded from environment variables or .env."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Validated runtime settings; requires database_url and a 32+ char jwt_secret."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    jwt_secret: str = Field(min_length=32)
    access_token_minutes: int = Field(default=60, ge=1, le=1440)
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    payment_webhook_secret: str = Field(
        default="sandbox-webhook-secret-change-in-production-32", min_length=16
    )
    hold_ttl_seconds: int = Field(default=120, ge=30, le=3600)
    payment_grace_seconds: int = Field(default=60, ge=0, le=300)


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()

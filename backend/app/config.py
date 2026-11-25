from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = ""
    checkpoint_database_url: str = ""
    auth_secret: str = "resqroute-dev-secret-change-in-production"
    openrouter_api_key: str = ""
    openrouter_model: str = "google/gemini-2.0-flash-001"
    assemblyai_api_key: str = ""
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    overpass_endpoint: str = "https://overpass-api.de/api/interpreter"
    triage_provider_timeout_ms: int = 20_000
    stale_pending_threshold_ms: int = 60_000
    max_dispatch_attempts: int = 3
    approval_timeout_ms: int = 120_000
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:3005"]


settings = Settings()

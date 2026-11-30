from functools import lru_cache
from pathlib import Path
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(PROJECT_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SMART SOLAR INSPECTION & MONITORING"
    api_prefix: str = "/api/v1"
    environment: str = "development"

    database_url: str = "postgresql+psycopg://solar:solar@localhost:5433/solar_intelligence"
    test_database_url: str | None = None

    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 480

    file_url_signing_key: str
    file_url_ttl_seconds: int = 3600

    cors_origins: Annotated[list[str], NoDecode] = ["http://localhost:5173"]

    storage_backend: str = "local"
    storage_local_root: str = "../../storage"
    max_upload_size_mb: int = 25
    # Read-only DEMO fixtures produced by services/mock (python3 -m solar_mock).
    mock_data_root: str = "../../data/mock"
    demo_scenario_speed: float = 1.0  # >1 plays the 60 s demo scenario faster (tests)

    diagnostics_provider: str = "ai_service"
    ai_service_url: str = "http://localhost:8100"
    ai_confidence_threshold: float = 0.35
    diagnostics_model_path: str | None = None

    seed_demo_password: str = "SolarDemo!2026"

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [o.strip() for o in value.split(",") if o.strip()]
        return value

    @property
    def storage_root_path(self) -> Path:
        root = Path(self.storage_local_root)
        if not root.is_absolute():
            root = (BACKEND_DIR / root).resolve()
        return root

    @property
    def mock_data_path(self) -> Path:
        root = Path(self.mock_data_root)
        return root if root.is_absolute() else (BACKEND_DIR / root).resolve()

    @property
    def max_upload_size_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]

from __future__ import annotations

from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime configuration for the IngeTrazo Backend Bridge."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ingetrazo_mode: Literal["mock", "http", "headless_cli"] = "mock"
    ingetrazo_allow_fallback: bool = True
    ingetrazo_timeout_ms: int = 4000
    ingetrazo_mock_latency_ms: int = 120

    # HTTP / AI-Bridge settings
    ingetrazo_api_url: str = "http://localhost:9000/api"
    ingetrazo_api_key: str = ""

    # Headless CLI settings
    ingetrazo_cli_path: str = "ingetrazo"
    ingetrazo_project_path: str = "./farm_terrain.igz"

    # Server settings
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Terrain defaults
    terrain_width: int = 24
    terrain_height: int = 24
    terrain_cell_size_m: float = 10.0

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()

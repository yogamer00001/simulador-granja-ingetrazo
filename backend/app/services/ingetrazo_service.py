from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from typing import TypeVar
from app.adapters.base import IngeTrazoAdapter, IngeTrazoError
from app.adapters.headless_cli_adapter import HeadlessCliIngeTrazoAdapter
from app.adapters.http_adapter import HttpIngeTrazoAdapter
from app.adapters.mock_adapter import MockTopographyAdapter
from app.config import Settings
from app.models.geometry import (
    CanalRequest,
    CanalTraceResponse,
    HealthResponse,
    LevelTerrainRequest,
    LevelTerrainResponse,
    ParcelEvaluationResponse,
    ParcelRequest,
    ProviderName,
    RoadRequest,
    RoadTraceResponse,
    TerrainGridResponse,
)

logger = logging.getLogger("agrotrazo.service")
T = TypeVar("T")


class IngeTrazoService:
    """
    Facade over IngeTrazo adapters with transparent fallback to the local
    topographic engine if the configured external provider fails or times out.
    """

    def __init__(
        self,
        settings: Settings,
        primary_adapter: IngeTrazoAdapter | None = None,
        fallback_adapter: MockTopographyAdapter | None = None,
    ) -> None:
        self.settings = settings
        self.fallback_adapter = fallback_adapter or MockTopographyAdapter(
            width=settings.terrain_width,
            height=settings.terrain_height,
            cell_size_m=settings.terrain_cell_size_m,
            latency_ms=0,
            provider_name="fallback_local",
        )
        self.primary_adapter = primary_adapter or self._build_primary_adapter(settings)
        self._fallback_active = False

    def _build_primary_adapter(self, settings: Settings) -> IngeTrazoAdapter:
        if settings.ingetrazo_mode == "http":
            return HttpIngeTrazoAdapter(
                base_url=settings.ingetrazo_api_url,
                api_key=settings.ingetrazo_api_key,
                timeout_ms=settings.ingetrazo_timeout_ms,
            )
        if settings.ingetrazo_mode == "headless_cli":
            return HeadlessCliIngeTrazoAdapter(
                cli_path=settings.ingetrazo_cli_path,
                project_path=settings.ingetrazo_project_path,
                timeout_ms=settings.ingetrazo_timeout_ms,
            )
        return MockTopographyAdapter(
            width=settings.terrain_width,
            height=settings.terrain_height,
            cell_size_m=settings.terrain_cell_size_m,
            latency_ms=settings.ingetrazo_mock_latency_ms,
            provider_name="mock",
        )

    async def _execute(
        self,
        primary_call: Callable[[], Awaitable[T]],
        fallback_call: Callable[[], Awaitable[T]],
    ) -> T:
        try:
            result = await primary_call()
            self._fallback_active = False
            return result
        except IngeTrazoError as exc:
            if (
                self.settings.ingetrazo_allow_fallback
                and self.primary_adapter.provider_name != "mock"
            ):
                logger.warning(
                    "IngeTrazo provider '%s' unavailable (%s). Using fallback_local.",
                    self.primary_adapter.provider_name,
                    exc,
                )
                self._fallback_active = True
                return await fallback_call()
            raise

    async def get_health(self) -> HealthResponse:
        connected = await self.primary_adapter.health_check()
        if connected:
            self._fallback_active = False
            active_provider: ProviderName = self.primary_adapter.provider_name
            return HealthResponse(
                status="ok",
                configured_mode=self.settings.ingetrazo_mode,
                active_provider=active_provider,
                ingetrazo_connected=True,
                fallback_active=False,
            )

        if self.settings.ingetrazo_allow_fallback:
            self._fallback_active = True
            return HealthResponse(
                status="degraded",
                configured_mode=self.settings.ingetrazo_mode,
                active_provider="fallback_local",
                ingetrazo_connected=False,
                fallback_active=True,
            )

        return HealthResponse(
            status="degraded",
            configured_mode=self.settings.ingetrazo_mode,
            active_provider=self.primary_adapter.provider_name,
            ingetrazo_connected=False,
            fallback_active=False,
        )

    async def get_terrain_grid(self) -> TerrainGridResponse:
        return await self._execute(
            self.primary_adapter.get_terrain_grid,
            self.fallback_adapter.get_terrain_grid,
        )

    async def reset_terrain(self) -> TerrainGridResponse:
        return await self._execute(
            self.primary_adapter.reset_terrain,
            self.fallback_adapter.reset_terrain,
        )

    async def evaluate_parcel(self, request: ParcelRequest) -> ParcelEvaluationResponse:
        return await self._execute(
            lambda: self.primary_adapter.evaluate_parcel(request),
            lambda: self.fallback_adapter.evaluate_parcel(request),
        )

    async def trace_canal(self, request: CanalRequest) -> CanalTraceResponse:
        return await self._execute(
            lambda: self.primary_adapter.trace_canal(request),
            lambda: self.fallback_adapter.trace_canal(request),
        )

    async def level_terrain(self, request: LevelTerrainRequest) -> LevelTerrainResponse:
        return await self._execute(
            lambda: self.primary_adapter.level_terrain(request),
            lambda: self.fallback_adapter.level_terrain(request),
        )

    async def trace_road(self, request: RoadRequest) -> RoadTraceResponse:
        return await self._execute(
            lambda: self.primary_adapter.trace_road(request),
            lambda: self.fallback_adapter.trace_road(request),
        )

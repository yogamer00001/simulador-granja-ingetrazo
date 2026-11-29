from __future__ import annotations

from abc import ABC, abstractmethod
from app.models.geometry import (
    CanalRequest,
    CanalTraceResponse,
    LevelTerrainRequest,
    LevelTerrainResponse,
    ParcelEvaluationResponse,
    ParcelRequest,
    ProviderName,
    RoadRequest,
    RoadTraceResponse,
    TerrainGridResponse,
)


class IngeTrazoError(Exception):
    """Base exception for IngeTrazo integration failures."""


class IngeTrazoConnectionError(IngeTrazoError):
    """Raised when IngeTrazo service or CLI cannot be reached."""


class IngeTrazoTimeoutError(IngeTrazoError):
    """Raised when IngeTrazo exceeds the configured timeout."""


class IngeTrazoAdapter(ABC):
    """Abstract contract for any IngeTrazo backend integration (Mock, HTTP, CLI/MCP)."""

    provider_name: ProviderName

    @abstractmethod
    async def health_check(self) -> bool:
        """Return True if the provider is ready to accept geometric requests."""

    @abstractmethod
    async def get_terrain_grid(self) -> TerrainGridResponse:
        """Return the full DEM grid and topographic contour lines."""

    @abstractmethod
    async def reset_terrain(self) -> TerrainGridResponse:
        """Reset terrain state to initial topography."""

    @abstractmethod
    async def evaluate_parcel(self, request: ParcelRequest) -> ParcelEvaluationResponse:
        """Validate a closed polygon and return topographic/agricultural metrics."""

    @abstractmethod
    async def trace_canal(self, request: CanalRequest) -> CanalTraceResponse:
        """Evaluate an irrigation canal polyline for gravity flow and coverage."""

    @abstractmethod
    async def level_terrain(self, request: LevelTerrainRequest) -> LevelTerrainResponse:
        """Compute cut/fill volumes and update the DEM inside a polygon."""

    @abstractmethod
    async def trace_road(self, request: RoadRequest) -> RoadTraceResponse:
        """Evaluate a rural road polyline for slope limits, cost, and logistics."""

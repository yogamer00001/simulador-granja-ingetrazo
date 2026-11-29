from __future__ import annotations

from typing import Any
import httpx
from app.adapters.base import (
    IngeTrazoAdapter,
    IngeTrazoConnectionError,
    IngeTrazoTimeoutError,
)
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


class HttpIngeTrazoAdapter(IngeTrazoAdapter):
    """
    Production-ready async HTTP/REST adapter for connecting to an IngeTrazo
    REST gateway or HTTP-exposed AI-Bridge.
    """

    provider_name: ProviderName = "http"

    def __init__(
        self,
        base_url: str,
        api_key: str = "",
        timeout_ms: int = 4000,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout_s = max(0.5, timeout_ms / 1000.0)

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "User-Agent": "AgroTrazo-Bridge/1.0",
        }
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
            headers["X-API-Key"] = self.api_key
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        url = f"{self.base_url}{path}"
        try:
            async with httpx.AsyncClient(timeout=self.timeout_s) as client:
                response = await client.request(
                    method=method,
                    url=url,
                    headers=self._headers(),
                    json=json_body,
                )
                response.raise_for_status()
                return response.json()
        except httpx.TimeoutException as exc:
            raise IngeTrazoTimeoutError(f"Timeout consultando IngeTrazo ({url})") from exc
        except httpx.HTTPError as exc:
            raise IngeTrazoConnectionError(
                f"Error de conexión con IngeTrazo ({url}): {exc}"
            ) from exc

    async def health_check(self) -> bool:
        try:
            await self._request("GET", "/health")
            return True
        except Exception:
            return False

    async def get_terrain_grid(self) -> TerrainGridResponse:
        data = await self._request("GET", "/terrain")
        data["provider"] = self.provider_name
        return TerrainGridResponse.model_validate(data)

    async def reset_terrain(self) -> TerrainGridResponse:
        data = await self._request("POST", "/terrain/reset")
        data["provider"] = self.provider_name
        return TerrainGridResponse.model_validate(data)

    async def evaluate_parcel(self, request: ParcelRequest) -> ParcelEvaluationResponse:
        data = await self._request("POST", "/parcels/evaluate", request.model_dump())
        data["provider"] = self.provider_name
        return ParcelEvaluationResponse.model_validate(data)

    async def trace_canal(self, request: CanalRequest) -> CanalTraceResponse:
        data = await self._request("POST", "/canals/trace", request.model_dump())
        data["provider"] = self.provider_name
        return CanalTraceResponse.model_validate(data)

    async def level_terrain(self, request: LevelTerrainRequest) -> LevelTerrainResponse:
        data = await self._request("POST", "/terrain/level", request.model_dump())
        data["provider"] = self.provider_name
        return LevelTerrainResponse.model_validate(data)

    async def trace_road(self, request: RoadRequest) -> RoadTraceResponse:
        data = await self._request("POST", "/roads/trace", request.model_dump())
        data["provider"] = self.provider_name
        return RoadTraceResponse.model_validate(data)

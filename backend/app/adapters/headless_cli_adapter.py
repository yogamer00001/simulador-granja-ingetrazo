from __future__ import annotations

import asyncio
import json
import shutil
from typing import Any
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


class HeadlessCliIngeTrazoAdapter(IngeTrazoAdapter):
    """
    Adapter for local IngeTrazo installations running in headless/AI-Bridge mode:
        ingetrazo --headless --ai-bridge --open <project.igz> --save-format json

    Sends JSON-RPC / MCP-style commands over stdin and parses JSON responses from stdout.
    """

    provider_name: ProviderName = "headless_cli"

    def __init__(
        self,
        cli_path: str = "ingetrazo",
        project_path: str = "./farm_terrain.igz",
        timeout_ms: int = 6000,
    ) -> None:
        self.cli_path = cli_path
        self.project_path = project_path
        self.timeout_s = max(1.0, timeout_ms / 1000.0)

    def _resolve_binary(self) -> str:
        resolved = shutil.which(self.cli_path)
        if not resolved:
            raise IngeTrazoConnectionError(
                f"No se encontró el ejecutable de IngeTrazo en '{self.cli_path}'."
            )
        return resolved

    async def _invoke_tool(self, tool_name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        binary = self._resolve_binary()
        payload = json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": tool_name, "arguments": arguments},
            }
        ).encode("utf-8")

        try:
            proc = await asyncio.create_subprocess_exec(
                binary,
                "--headless",
                "--ai-bridge",
                "--open",
                self.project_path,
                "--save-format",
                "json",
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, stderr = await asyncio.wait_for(
                proc.communicate(input=payload), timeout=self.timeout_s
            )
        except asyncio.TimeoutError as exc:
            raise IngeTrazoTimeoutError(
                f"Timeout ejecutando herramienta '{tool_name}' en IngeTrazo CLI."
            ) from exc
        except OSError as exc:
            raise IngeTrazoConnectionError(
                f"Fallo al iniciar proceso IngeTrazo CLI: {exc}"
            ) from exc

        if proc.returncode != 0:
            err_msg = stderr.decode("utf-8", errors="replace").strip()
            raise IngeTrazoConnectionError(
                f"IngeTrazo CLI devolvió código {proc.returncode}: {err_msg}"
            )

        try:
            parsed = json.loads(stdout.decode("utf-8"))
            return parsed.get("result", parsed)
        except json.JSONDecodeError as exc:
            raise IngeTrazoConnectionError(
                f"Respuesta JSON inválida desde IngeTrazo CLI: {exc}"
            ) from exc

    async def health_check(self) -> bool:
        try:
            self._resolve_binary()
            return True
        except IngeTrazoConnectionError:
            return False

    async def get_terrain_grid(self) -> TerrainGridResponse:
        data = await self._invoke_tool("get_terrain_grid", {})
        data["provider"] = self.provider_name
        return TerrainGridResponse.model_validate(data)

    async def reset_terrain(self) -> TerrainGridResponse:
        data = await self._invoke_tool("reset_terrain", {})
        data["provider"] = self.provider_name
        return TerrainGridResponse.model_validate(data)

    async def evaluate_parcel(self, request: ParcelRequest) -> ParcelEvaluationResponse:
        data = await self._invoke_tool("evaluate_parcel", request.model_dump())
        data["provider"] = self.provider_name
        return ParcelEvaluationResponse.model_validate(data)

    async def trace_canal(self, request: CanalRequest) -> CanalTraceResponse:
        data = await self._invoke_tool("trace_canal", request.model_dump())
        data["provider"] = self.provider_name
        return CanalTraceResponse.model_validate(data)

    async def level_terrain(self, request: LevelTerrainRequest) -> LevelTerrainResponse:
        data = await self._invoke_tool("level_terrain", request.model_dump())
        data["provider"] = self.provider_name
        return LevelTerrainResponse.model_validate(data)

    async def trace_road(self, request: RoadRequest) -> RoadTraceResponse:
        data = await self._invoke_tool("trace_road", request.model_dump())
        data["provider"] = self.provider_name
        return RoadTraceResponse.model_validate(data)

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal
from pydantic import BaseModel, Field, field_validator


ProviderName = Literal["mock", "http", "headless_cli", "fallback_local"]
SuitabilityGrade = Literal["optimal", "moderate", "steep", "invalid"]
CropType = Literal["wheat", "corn", "sunflower", "vineyard", "tomato"]


class Point2D(BaseModel):
    x: float = Field(..., description="Coordenada X en metros del mundo de la granja")
    y: float = Field(..., description="Coordenada Y en metros del mundo de la granja")


class GridCoord(BaseModel):
    gx: int = Field(..., ge=0)
    gy: int = Field(..., ge=0)


class TerrainCell(BaseModel):
    gx: int
    gy: int
    elevation: float = Field(..., description="Elevación en metros (Z)")
    slope_pct: float = Field(..., ge=0.0, description="Pendiente local en porcentaje")
    moisture: float = Field(..., ge=0.0, le=1.0, description="Humedad relativa del suelo [0..1]")
    soil_quality: float = Field(..., ge=0.0, le=1.0, description="Calidad agronómica [0..1]")
    irrigated: bool = False
    has_road: bool = False
    parcel_id: str | None = None


class ContourLine(BaseModel):
    elevation: float
    points: list[Point2D]


class TerrainGridResponse(BaseModel):
    width: int
    height: int
    cell_size_m: float
    min_elevation: float
    max_elevation: float
    water_source: Point2D
    cells: list[TerrainCell]
    contours: list[ContourLine]
    provider: ProviderName
    computed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ParcelRequest(BaseModel):
    polygon: list[Point2D] = Field(..., min_length=3, description="Vértices del polígono cerrado en metros")
    name: str | None = Field(default=None, max_length=64)

    @field_validator("polygon")
    @classmethod
    def check_min_vertices(cls, v: list[Point2D]) -> list[Point2D]:
        if len(v) < 3:
            raise ValueError("Un polígono requiere al menos 3 vértices.")
        return v


class ParcelEvaluationResponse(BaseModel):
    parcel_id: str
    name: str
    polygon: list[Point2D]
    is_valid: bool
    validation_errors: list[str] = Field(default_factory=list)
    area_m2: float
    perimeter_m: float
    avg_elevation_m: float
    avg_slope_pct: float
    max_slope_pct: float
    suitability: SuitabilityGrade
    recommended_crops: list[CropType]
    cells: list[GridCoord]
    provider: ProviderName


class CanalRequest(BaseModel):
    polyline: list[Point2D] = Field(..., min_length=2, description="Vértices ordenados inicio -> fin en metros")
    flow_rate_lps: float = Field(default=25.0, gt=0.0, le=500.0)


class CanalSegmentResult(BaseModel):
    start: Point2D
    end: Point2D
    start_elevation: float
    end_elevation: float
    length_m: float
    slope_pct: float = Field(..., description="Negativa = bajada (favorable por gravedad), Positiva = contrapendiente")
    flow_ok: bool


class CanalTraceResponse(BaseModel):
    canal_id: str
    polyline: list[Point2D]
    total_length_m: float
    avg_slope_pct: float
    gravity_valid: bool
    requires_pumping: bool
    segments: list[CanalSegmentResult]
    irrigated_cells: list[GridCoord]
    construction_cost: float
    warnings: list[str] = Field(default_factory=list)
    provider: ProviderName


class LevelTerrainRequest(BaseModel):
    polygon: list[Point2D] = Field(..., min_length=3)
    target_elevation_m: float = Field(..., ge=0.0, le=500.0)


class LevelTerrainResponse(BaseModel):
    polygon: list[Point2D]
    target_elevation_m: float
    cut_m3: float
    fill_m3: float
    net_volume_m3: float
    earthwork_cost: float
    updated_cells: list[TerrainCell]
    contours: list[ContourLine]
    provider: ProviderName


class RoadRequest(BaseModel):
    polyline: list[Point2D] = Field(..., min_length=2)
    width_m: float = Field(default=4.5, ge=2.5, le=12.0)


class RoadTraceResponse(BaseModel):
    road_id: str
    polyline: list[Point2D]
    width_m: float
    length_m: float
    max_slope_pct: float
    grade_ok: bool
    construction_cost: float
    logistics_bonus: float = Field(..., description="Multiplicador de bonificación en cosecha cercana (ej. 1.15)")
    road_cells: list[GridCoord]
    warnings: list[str] = Field(default_factory=list)
    provider: ProviderName


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    configured_mode: Literal["mock", "http", "headless_cli"]
    active_provider: ProviderName
    ingetrazo_connected: bool
    fallback_active: bool
    version: str = "1.0.0"

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from app.adapters.base import IngeTrazoConnectionError, IngeTrazoTimeoutError
from app.models.geometry import (
    CanalRequest,
    CanalTraceResponse,
    HealthResponse,
    LevelTerrainRequest,
    LevelTerrainResponse,
    ParcelEvaluationResponse,
    ParcelRequest,
    RoadRequest,
    RoadTraceResponse,
    TerrainGridResponse,
)
from app.services.ingetrazo_service import IngeTrazoService

router = APIRouter(prefix="/api/v1", tags=["IngeTrazo Bridge"])


def get_ingetrazo_service(request: Request) -> IngeTrazoService:
    return request.app.state.ingetrazo_service


@router.get("/health", response_model=HealthResponse)
async def health(
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> HealthResponse:
    return await service.get_health()


@router.get("/terrain", response_model=TerrainGridResponse)
async def get_terrain(
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> TerrainGridResponse:
    try:
        return await service.get_terrain_grid()
    except IngeTrazoTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except IngeTrazoConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/terrain/reset", response_model=TerrainGridResponse)
async def reset_terrain(
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> TerrainGridResponse:
    try:
        return await service.reset_terrain()
    except IngeTrazoTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except IngeTrazoConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/parcels/evaluate", response_model=ParcelEvaluationResponse)
async def evaluate_parcel(
    payload: ParcelRequest,
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> ParcelEvaluationResponse:
    try:
        return await service.evaluate_parcel(payload)
    except IngeTrazoTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except IngeTrazoConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/canals/trace", response_model=CanalTraceResponse)
async def trace_canal(
    payload: CanalRequest,
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> CanalTraceResponse:
    try:
        return await service.trace_canal(payload)
    except IngeTrazoTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except IngeTrazoConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/terrain/level", response_model=LevelTerrainResponse)
async def level_terrain(
    payload: LevelTerrainRequest,
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> LevelTerrainResponse:
    try:
        return await service.level_terrain(payload)
    except IngeTrazoTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except IngeTrazoConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/roads/trace", response_model=RoadTraceResponse)
async def trace_road(
    payload: RoadRequest,
    service: IngeTrazoService = Depends(get_ingetrazo_service),
) -> RoadTraceResponse:
    try:
        return await service.trace_road(payload)
    except IngeTrazoTimeoutError as exc:
        raise HTTPException(status_code=status.HTTP_504_GATEWAY_TIMEOUT, detail=str(exc)) from exc
    except IngeTrazoConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

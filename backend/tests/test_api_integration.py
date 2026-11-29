from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient
from app.config import Settings
from app.main import create_app


@pytest.fixture
def mock_app():
    cfg = Settings(
        ingetrazo_mode="mock",
        ingetrazo_mock_latency_ms=0,
        ingetrazo_allow_fallback=True,
    )
    return create_app(app_settings=cfg)


@pytest.mark.asyncio
async def test_health_and_initial_terrain_dem(mock_app) -> None:
    transport = ASGITransport(app=mock_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        health_res = await client.get("/api/v1/health")
        assert health_res.status_code == 200
        health = health_res.json()
        assert health["status"] == "ok"
        assert health["active_provider"] == "mock"
        assert health["ingetrazo_connected"] is True

        terrain_res = await client.get("/api/v1/terrain")
        assert terrain_res.status_code == 200
        terrain = terrain_res.json()
        assert terrain["width"] == 24
        assert terrain["height"] == 24
        assert len(terrain["cells"]) == 24 * 24
        assert len(terrain["contours"]) > 0
        assert terrain["max_elevation"] > terrain["min_elevation"]


@pytest.mark.asyncio
async def test_parcel_polygon_evaluation_and_validation(mock_app) -> None:
    transport = ASGITransport(app=mock_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Valid 40m x 40m parcel (1600 m2) in the valley
        valid_payload = {
            "name": "Lote Norte",
            "polygon": [
                {"x": 100.0, "y": 100.0},
                {"x": 140.0, "y": 100.0},
                {"x": 140.0, "y": 140.0},
                {"x": 100.0, "y": 140.0},
            ],
        }
        res = await client.post("/api/v1/parcels/evaluate", json=valid_payload)
        assert res.status_code == 200
        data = res.json()
        assert data["is_valid"] is True
        assert data["area_m2"] == pytest.approx(1600.0, rel=1e-2)
        assert data["perimeter_m"] == pytest.approx(160.0, rel=1e-2)
        assert len(data["cells"]) >= 12
        assert len(data["recommended_crops"]) >= 1

        # Self-intersecting bowtie polygon should be rejected
        bowtie_payload = {
            "polygon": [
                {"x": 80.0, "y": 80.0},
                {"x": 120.0, "y": 120.0},
                {"x": 120.0, "y": 80.0},
                {"x": 80.0, "y": 120.0},
            ]
        }
        bad_res = await client.post("/api/v1/parcels/evaluate", json=bowtie_payload)
        assert bad_res.status_code == 200
        bad_data = bad_res.json()
        assert bad_data["is_valid"] is False
        assert bad_data["suitability"] == "invalid"
        assert len(bad_data["validation_errors"]) >= 1


@pytest.mark.asyncio
async def test_canal_gravity_downhill_vs_uphill(mock_app) -> None:
    transport = ASGITransport(app=mock_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Downhill from NW spring ridge (high Z) to SE valley (low Z)
        downhill = {
            "polyline": [
                {"x": 25.0, "y": 25.0},
                {"x": 100.0, "y": 100.0},
                {"x": 180.0, "y": 180.0},
            ],
            "flow_rate_lps": 30.0,
        }
        res_down = await client.post("/api/v1/canals/trace", json=downhill)
        assert res_down.status_code == 200
        d = res_down.json()
        assert d["gravity_valid"] is True
        assert d["requires_pumping"] is False
        assert d["avg_slope_pct"] < 0
        assert len(d["irrigated_cells"]) > 10

        # Uphill from SE valley up to NW ridge -> requires pumping
        uphill = {
            "polyline": [
                {"x": 200.0, "y": 200.0},
                {"x": 30.0, "y": 30.0},
            ]
        }
        res_up = await client.post("/api/v1/canals/trace", json=uphill)
        assert res_up.status_code == 200
        u = res_up.json()
        assert u["gravity_valid"] is False
        assert u["requires_pumping"] is True
        assert len(u["warnings"]) >= 1


@pytest.mark.asyncio
async def test_level_terrain_mutates_dem_and_computes_cut_fill(mock_app) -> None:
    transport = ASGITransport(app=mock_app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        level_payload = {
            "polygon": [
                {"x": 60.0, "y": 60.0},
                {"x": 100.0, "y": 60.0},
                {"x": 100.0, "y": 100.0},
                {"x": 60.0, "y": 100.0},
            ],
            "target_elevation_m": 12.0,
        }
        res = await client.post("/api/v1/terrain/level", json=level_payload)
        assert res.status_code == 200
        lvl = res.json()
        assert lvl["cut_m3"] + lvl["fill_m3"] > 0
        assert lvl["earthwork_cost"] > 0
        assert len(lvl["updated_cells"]) >= 16

        # Verify subsequent terrain fetch reflects updated elevation at (7, 7)
        terrain_after = (await client.get("/api/v1/terrain")).json()
        cell_7_7 = next(
            c for c in terrain_after["cells"] if c["gx"] == 7 and c["gy"] == 7
        )
        assert cell_7_7["elevation"] == pytest.approx(12.0, abs=0.05)


@pytest.mark.asyncio
async def test_rural_road_trace_and_http_fallback_resilience() -> None:
    # Configure unreachable HTTP IngeTrazo endpoint with fallback enabled
    cfg = Settings(
        ingetrazo_mode="http",
        ingetrazo_api_url="http://127.0.0.1:59999/unreachable",
        ingetrazo_timeout_ms=500,
        ingetrazo_allow_fallback=True,
    )
    app = create_app(app_settings=cfg)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        road_res = await client.post(
            "/api/v1/roads/trace",
            json={
                "polyline": [
                    {"x": 40.0, "y": 120.0},
                    {"x": 120.0, "y": 120.0},
                    {"x": 180.0, "y": 160.0},
                ],
                "width_m": 4.5,
            },
        )
        assert road_res.status_code == 200
        road = road_res.json()
        assert road["provider"] == "fallback_local"
        assert road["length_m"] > 100.0
        assert len(road["road_cells"]) > 5

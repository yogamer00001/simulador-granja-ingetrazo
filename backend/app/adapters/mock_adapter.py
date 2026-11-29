from __future__ import annotations

import asyncio
import math
import uuid
from app.adapters.base import IngeTrazoAdapter
from app.models.geometry import (
    CanalRequest,
    CanalSegmentResult,
    CanalTraceResponse,
    ContourLine,
    CropType,
    GridCoord,
    LevelTerrainRequest,
    LevelTerrainResponse,
    ParcelEvaluationResponse,
    ParcelRequest,
    Point2D,
    ProviderName,
    RoadRequest,
    RoadTraceResponse,
    SuitabilityGrade,
    TerrainCell,
    TerrainGridResponse,
)


def _dist(a: Point2D, b: Point2D) -> float:
    return math.hypot(b.x - a.x, b.y - a.y)


def _polygon_area_and_perimeter(pts: list[Point2D]) -> tuple[float, float]:
    n = len(pts)
    area2 = 0.0
    perim = 0.0
    for i in range(n):
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        area2 += p1.x * p2.y - p2.x * p1.y
        perim += _dist(p1, p2)
    return abs(area2) * 0.5, perim


def _ccw(a: Point2D, b: Point2D, c: Point2D) -> float:
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)


def _segments_intersect(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D) -> bool:
    d1 = _ccw(b1, b2, a1)
    d2 = _ccw(b1, b2, a2)
    d3 = _ccw(a1, a2, b1)
    d4 = _ccw(a1, a2, b2)
    if ((d1 > 0 and d2 < 0) or (d1 < 0 and d2 > 0)) and (
        (d3 > 0 and d4 < 0) or (d3 < 0 and d4 > 0)
    ):
        return True
    return False


def _has_self_intersection(pts: list[Point2D]) -> bool:
    n = len(pts)
    if n < 4:
        return False
    for i in range(n):
        a1, a2 = pts[i], pts[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            b1, b2 = pts[j], pts[(j + 1) % n]
            if _segments_intersect(a1, a2, b1, b2):
                return True
    return False


def _point_in_polygon(px: float, py: float, poly: list[Point2D]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i].x, poly[i].y
        xj, yj = poly[j].x, poly[j].y
        intersects = ((yi > py) != (yj > py)) and (
            px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi
        )
        if intersects:
            inside = not inside
        j = i
    return inside


def _point_to_segment_dist(px: float, py: float, a: Point2D, b: Point2D) -> float:
    dx = b.x - a.x
    dy = b.y - a.y
    len_sq = dx * dx + dy * dy
    if len_sq <= 1e-9:
        return math.hypot(px - a.x, py - a.y)
    t = max(0.0, min(1.0, ((px - a.x) * dx + (py - a.y) * dy) / len_sq))
    proj_x = a.x + t * dx
    proj_y = a.y + t * dy
    return math.hypot(px - proj_x, py - proj_y)


class MockTopographyAdapter(IngeTrazoAdapter):
    """
    Deterministic topographic & geometric engine simulating IngeTrazo locally.
    Computes genuine DEM elevations, Marching Squares contours, Shoelace areas,
    gravity canal hydraulics, cut/fill earthworks, and rural road grades.
    """

    def __init__(
        self,
        width: int = 24,
        height: int = 24,
        cell_size_m: float = 10.0,
        latency_ms: int = 0,
        provider_name: ProviderName = "mock",
    ) -> None:
        self.width = width
        self.height = height
        self.cell_size_m = cell_size_m
        self.latency_ms = latency_ms
        self.provider_name: ProviderName = provider_name
        self.water_source = Point2D(x=2.5 * cell_size_m, y=2.5 * cell_size_m)
        self._elevations: list[list[float]] = []
        self._irrigated: set[tuple[int, int]] = set()
        self._roads: set[tuple[int, int]] = set()
        self._cell_parcels: dict[tuple[int, int], str] = {}
        self._init_dem()

    def _init_dem(self) -> None:
        self._elevations = []
        self._irrigated.clear()
        self._roads.clear()
        self._cell_parcels.clear()

        for gy in range(self.height):
            row: list[float] = []
            for gx in range(self.width):
                nx = gx / max(1, self.width - 1)
                ny = gy / max(1, self.height - 1)
                # Natural NW-to-SE sloping valley with rolling hills and a flat fertile basin
                base_slope = 22.0 - 11.0 * nx - 9.0 * ny
                ridge = 4.2 * math.exp(-((nx - 0.12) ** 2 + (ny - 0.14) ** 2) / 0.045)
                knoll = 2.8 * math.exp(-((nx - 0.78) ** 2 + (ny - 0.25) ** 2) / 0.03)
                undulation = 0.85 * math.sin(nx * math.pi * 2.5) * math.cos(ny * math.pi * 2.0)
                z = max(2.0, round(base_slope + ridge + knoll + undulation, 2))
                row.append(z)
            self._elevations.append(row)

        # Natural moisture near the NW water spring
        for gy in range(0, 4):
            for gx in range(0, 4):
                if math.hypot(gx - 2, gy - 2) <= 2.2:
                    self._irrigated.add((gx, gy))

    async def _simulate_latency(self) -> None:
        if self.latency_ms > 0:
            await asyncio.sleep(self.latency_ms / 1000.0)

    def _sample_elevation(self, wx: float, wy: float) -> float:
        fx = max(0.0, min(self.width - 1.001, wx / self.cell_size_m - 0.5))
        fy = max(0.0, min(self.height - 1.001, wy / self.cell_size_m - 0.5))
        x0 = int(math.floor(fx))
        y0 = int(math.floor(fy))
        x1 = min(self.width - 1, x0 + 1)
        y1 = min(self.height - 1, y0 + 1)
        tx = fx - x0
        ty = fy - y0

        z00 = self._elevations[y0][x0]
        z10 = self._elevations[y0][x1]
        z01 = self._elevations[y1][x0]
        z11 = self._elevations[y1][x1]
        z0 = z00 + (z10 - z00) * tx
        z1 = z01 + (z11 - z01) * tx
        return round(z0 + (z1 - z0) * ty, 2)

    def _cell_slope_pct(self, gx: int, gy: int) -> float:
        x_prev = max(0, gx - 1)
        x_next = min(self.width - 1, gx + 1)
        y_prev = max(0, gy - 1)
        y_next = min(self.height - 1, gy + 1)
        dx_dist = max(1, x_next - x_prev) * self.cell_size_m
        dy_dist = max(1, y_next - y_prev) * self.cell_size_m
        dz_dx = (self._elevations[gy][x_next] - self._elevations[gy][x_prev]) / dx_dist
        dz_dy = (self._elevations[y_next][gx] - self._elevations[y_prev][gx]) / dy_dist
        return round(math.hypot(dz_dx, dz_dy) * 100.0, 2)

    def _build_cell(self, gx: int, gy: int) -> TerrainCell:
        z = self._elevations[gy][gx]
        slope = self._cell_slope_pct(gx, gy)
        irrigated = (gx, gy) in self._irrigated
        # Lower valley cells retain more natural moisture; irrigated cells sit at high moisture
        base_moisture = max(0.18, min(0.55, 0.52 - (z - 6.0) * 0.015))
        moisture = 0.88 if irrigated else round(base_moisture, 2)
        soil_quality = round(max(0.35, min(1.0, 0.95 - slope * 0.022)), 2)
        return TerrainCell(
            gx=gx,
            gy=gy,
            elevation=z,
            slope_pct=slope,
            moisture=moisture,
            soil_quality=soil_quality,
            irrigated=irrigated,
            has_road=(gx, gy) in self._roads,
            parcel_id=self._cell_parcels.get((gx, gy)),
        )

    def _compute_contours(self, interval_m: float = 2.5) -> list[ContourLine]:
        flat_vals = [z for row in self._elevations for z in row]
        z_min = math.ceil(min(flat_vals) / interval_m) * interval_m
        z_max = math.floor(max(flat_vals) / interval_m) * interval_m
        contours: list[ContourLine] = []

        level = z_min
        while level <= z_max + 1e-6:
            segments: list[tuple[Point2D, Point2D]] = []
            for gy in range(self.height - 1):
                for gx in range(self.width - 1):
                    z_tl = self._elevations[gy][gx]
                    z_tr = self._elevations[gy][gx + 1]
                    z_br = self._elevations[gy + 1][gx + 1]
                    z_bl = self._elevations[gy + 1][gx]

                    x0 = (gx + 0.5) * self.cell_size_m
                    x1 = (gx + 1.5) * self.cell_size_m
                    y0 = (gy + 0.5) * self.cell_size_m
                    y1 = (gy + 1.5) * self.cell_size_m

                    crossings: list[Point2D] = []
                    edges = [
                        ((x0, y0, z_tl), (x1, y0, z_tr)),
                        ((x1, y0, z_tr), (x1, y1, z_br)),
                        ((x1, y1, z_br), (x0, y1, z_bl)),
                        ((x0, y1, z_bl), (x0, y0, z_tl)),
                    ]
                    for (ax, ay, az), (bx, by, bz) in edges:
                        if (az < level <= bz) or (bz < level <= az):
                            t = (level - az) / ((bz - az) or 1e-9)
                            crossings.append(
                                Point2D(
                                    x=round(ax + t * (bx - ax), 2),
                                    y=round(ay + t * (by - ay), 2),
                                )
                            )
                    if len(crossings) == 2:
                        segments.append((crossings[0], crossings[1]))
                    elif len(crossings) == 4:
                        segments.append((crossings[0], crossings[1]))
                        segments.append((crossings[2], crossings[3]))

            # Emit chained polylines so the frontend can draw smooth contours
            for seg in self._chain_segments(segments):
                contours.append(ContourLine(elevation=round(level, 2), points=seg))
            level += interval_m

        return contours

    @staticmethod
    def _chain_segments(segments: list[tuple[Point2D, Point2D]]) -> list[list[Point2D]]:
        remaining = list(segments)
        polylines: list[list[Point2D]] = []
        eps = 0.05

        while remaining:
            a, b = remaining.pop(0)
            chain = [a, b]
            extended = True
            while extended:
                extended = False
                for idx, (s1, s2) in enumerate(remaining):
                    if _dist(chain[-1], s1) < eps:
                        chain.append(s2)
                        remaining.pop(idx)
                        extended = True
                        break
                    if _dist(chain[-1], s2) < eps:
                        chain.append(s1)
                        remaining.pop(idx)
                        extended = True
                        break
                    if _dist(chain[0], s2) < eps:
                        chain.insert(0, s1)
                        remaining.pop(idx)
                        extended = True
                        break
                    if _dist(chain[0], s1) < eps:
                        chain.insert(0, s2)
                        remaining.pop(idx)
                        extended = True
                        break
            if len(chain) >= 2:
                polylines.append(chain)
        return polylines

    def _cells_inside_polygon(self, polygon: list[Point2D]) -> list[GridCoord]:
        matched: list[GridCoord] = []
        for gy in range(self.height):
            cy = (gy + 0.5) * self.cell_size_m
            for gx in range(self.width):
                cx = (gx + 0.5) * self.cell_size_m
                if _point_in_polygon(cx, cy, polygon):
                    matched.append(GridCoord(gx=gx, gy=gy))

        if not matched and polygon:
            cx = sum(p.x for p in polygon) / len(polygon)
            cy = sum(p.y for p in polygon) / len(polygon)
            gx = max(0, min(self.width - 1, int(cx // self.cell_size_m)))
            gy = max(0, min(self.height - 1, int(cy // self.cell_size_m)))
            matched.append(GridCoord(gx=gx, gy=gy))
        return matched

    async def health_check(self) -> bool:
        return True

    async def get_terrain_grid(self) -> TerrainGridResponse:
        await self._simulate_latency()
        cells = [
            self._build_cell(gx, gy)
            for gy in range(self.height)
            for gx in range(self.width)
        ]
        elevs = [c.elevation for c in cells]
        return TerrainGridResponse(
            width=self.width,
            height=self.height,
            cell_size_m=self.cell_size_m,
            min_elevation=min(elevs),
            max_elevation=max(elevs),
            water_source=self.water_source,
            cells=cells,
            contours=self._compute_contours(),
            provider=self.provider_name,
        )

    async def reset_terrain(self) -> TerrainGridResponse:
        self._init_dem()
        return await self.get_terrain_grid()

    async def evaluate_parcel(self, request: ParcelRequest) -> ParcelEvaluationResponse:
        await self._simulate_latency()
        poly = request.polygon
        parcel_id = f"parcel-{uuid.uuid4().hex[:8]}"
        name = request.name or f"Parcela {parcel_id[-4:].upper()}"
        errors: list[str] = []

        area_m2, perim_m = _polygon_area_and_perimeter(poly)
        if _has_self_intersection(poly):
            errors.append("El polígono se auto-intersecta; corrige el orden de los vértices.")
        if area_m2 < 40.0:
            errors.append("El área de la parcela es demasiado pequeña (mínimo 40 m²).")

        max_x = self.width * self.cell_size_m
        max_y = self.height * self.cell_size_m
        if any(p.x < 0 or p.y < 0 or p.x > max_x or p.y > max_y for p in poly):
            errors.append("Algunos vértices salen de los límites catastrales de la granja.")

        if errors:
            return ParcelEvaluationResponse(
                parcel_id=parcel_id,
                name=name,
                polygon=poly,
                is_valid=False,
                validation_errors=errors,
                area_m2=round(area_m2, 2),
                perimeter_m=round(perim_m, 2),
                avg_elevation_m=0.0,
                avg_slope_pct=0.0,
                max_slope_pct=0.0,
                suitability="invalid",
                recommended_crops=[],
                cells=[],
                provider=self.provider_name,
            )

        cells = self._cells_inside_polygon(poly)
        elevs = [self._elevations[c.gy][c.gx] for c in cells]
        slopes = [self._cell_slope_pct(c.gx, c.gy) for c in cells]
        avg_elev = round(sum(elevs) / len(elevs), 2)
        avg_slope = round(sum(slopes) / len(slopes), 2)
        max_slope = round(max(slopes), 2)

        if avg_slope <= 7.0:
            suitability: SuitabilityGrade = "optimal"
            recommended: list[CropType] = ["wheat", "corn", "sunflower", "tomato", "vineyard"]
        elif avg_slope <= 14.0:
            suitability = "moderate"
            recommended = ["corn", "sunflower", "vineyard"]
        else:
            suitability = "steep"
            recommended = ["vineyard"]

        for c in cells:
            self._cell_parcels[(c.gx, c.gy)] = parcel_id

        return ParcelEvaluationResponse(
            parcel_id=parcel_id,
            name=name,
            polygon=poly,
            is_valid=True,
            validation_errors=[],
            area_m2=round(area_m2, 2),
            perimeter_m=round(perim_m, 2),
            avg_elevation_m=avg_elev,
            avg_slope_pct=avg_slope,
            max_slope_pct=max_slope,
            suitability=suitability,
            recommended_crops=recommended,
            cells=cells,
            provider=self.provider_name,
        )

    async def trace_canal(self, request: CanalRequest) -> CanalTraceResponse:
        await self._simulate_latency()
        pts = request.polyline
        canal_id = f"canal-{uuid.uuid4().hex[:8]}"
        segments: list[CanalSegmentResult] = []
        warnings: list[str] = []
        total_len = 0.0
        weighted_slope = 0.0
        requires_pumping = False

        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            length = max(0.1, _dist(a, b))
            z_a = self._sample_elevation(a.x, a.y)
            z_b = self._sample_elevation(b.x, b.y)
            # Negative slope = downhill (good for gravity flow); Positive = uphill
            slope_pct = round(((z_b - z_a) / length) * 100.0, 2)
            flow_ok = slope_pct <= 0.6
            if not flow_ok:
                requires_pumping = True
            segments.append(
                CanalSegmentResult(
                    start=a,
                    end=b,
                    start_elevation=z_a,
                    end_elevation=z_b,
                    length_m=round(length, 2),
                    slope_pct=slope_pct,
                    flow_ok=flow_ok,
                )
            )
            total_len += length
            weighted_slope += slope_pct * length

        avg_slope = round(weighted_slope / max(0.1, total_len), 2)
        gravity_valid = not requires_pumping

        if requires_pumping:
            warnings.append(
                "Contrapendiente detectada: el agua no fluye solo por gravedad en uno o más tramos (requiere bombeo o retrazado descendente)."
            )
        elif avg_slope < -15.0:
            warnings.append(
                "Pendiente muy pronunciada (>15%): riesgo de erosión en el canal; considera incluir saltos disipadores."
            )

        # Determine irrigated cells around valid canal segments (and slightly reduced radius if pumped)
        influence_radius = 22.0 if gravity_valid else 12.0
        irrigated_set: set[tuple[int, int]] = set()
        for seg in segments:
            seg_radius = influence_radius if seg.flow_ok else 8.0
            for gy in range(self.height):
                cy = (gy + 0.5) * self.cell_size_m
                for gx in range(self.width):
                    cx = (gx + 0.5) * self.cell_size_m
                    if _point_to_segment_dist(cx, cy, seg.start, seg.end) <= seg_radius:
                        irrigated_set.add((gx, gy))
                        self._irrigated.add((gx, gy))

        base_cost_per_m = 4.5 if gravity_valid else 8.2
        cost = round(total_len * base_cost_per_m, 2)

        return CanalTraceResponse(
            canal_id=canal_id,
            polyline=pts,
            total_length_m=round(total_len, 2),
            avg_slope_pct=avg_slope,
            gravity_valid=gravity_valid,
            requires_pumping=requires_pumping,
            segments=segments,
            irrigated_cells=[GridCoord(gx=gx, gy=gy) for gx, gy in sorted(irrigated_set)],
            construction_cost=cost,
            warnings=warnings,
            provider=self.provider_name,
        )

    async def level_terrain(self, request: LevelTerrainRequest) -> LevelTerrainResponse:
        await self._simulate_latency()
        cells_coords = self._cells_inside_polygon(request.polygon)
        cell_area = self.cell_size_m * self.cell_size_m
        cut_m3 = 0.0
        fill_m3 = 0.0

        affected_neighborhood: set[tuple[int, int]] = set()
        for c in cells_coords:
            old_z = self._elevations[c.gy][c.gx]
            diff = old_z - request.target_elevation_m
            if diff > 0:
                cut_m3 += diff * cell_area
            else:
                fill_m3 += abs(diff) * cell_area
            self._elevations[c.gy][c.gx] = round(request.target_elevation_m, 2)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    nx, ny = c.gx + dx, c.gy + dy
                    if 0 <= nx < self.width and 0 <= ny < self.height:
                        affected_neighborhood.add((nx, ny))

        updated_cells = [
            self._build_cell(gx, gy) for gx, gy in sorted(affected_neighborhood)
        ]
        earthwork_cost = round((cut_m3 * 0.55) + (fill_m3 * 0.65), 2)

        return LevelTerrainResponse(
            polygon=request.polygon,
            target_elevation_m=round(request.target_elevation_m, 2),
            cut_m3=round(cut_m3, 2),
            fill_m3=round(fill_m3, 2),
            net_volume_m3=round(cut_m3 - fill_m3, 2),
            earthwork_cost=earthwork_cost,
            updated_cells=updated_cells,
            contours=self._compute_contours(),
            provider=self.provider_name,
        )

    async def trace_road(self, request: RoadRequest) -> RoadTraceResponse:
        await self._simulate_latency()
        pts = request.polyline
        road_id = f"road-{uuid.uuid4().hex[:8]}"
        total_len = 0.0
        max_slope = 0.0
        warnings: list[str] = []

        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            length = max(0.1, _dist(a, b))
            z_a = self._sample_elevation(a.x, a.y)
            z_b = self._sample_elevation(b.x, b.y)
            slope_pct = abs((z_b - z_a) / length) * 100.0
            total_len += length
            max_slope = max(max_slope, slope_pct)

        grade_ok = max_slope <= 12.0
        if not grade_ok:
            warnings.append(
                f"Pendiente máxima ({max_slope:.1f}%) supera el 12% recomendado para maquinaria agrícola."
            )

        road_cells_set: set[tuple[int, int]] = set()
        half_width = max(request.width_m * 0.65, self.cell_size_m * 0.52)
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]
            for gy in range(self.height):
                cy = (gy + 0.5) * self.cell_size_m
                for gx in range(self.width):
                    cx = (gx + 0.5) * self.cell_size_m
                    if _point_to_segment_dist(cx, cy, a, b) <= half_width:
                        road_cells_set.add((gx, gy))
                        self._roads.add((gx, gy))

        cost_per_m = (5.0 if grade_ok else 8.5) * (request.width_m / 4.5)
        logistics_bonus = 1.2 if grade_ok else 1.08

        return RoadTraceResponse(
            road_id=road_id,
            polyline=pts,
            width_m=request.width_m,
            length_m=round(total_len, 2),
            max_slope_pct=round(max_slope, 2),
            grade_ok=grade_ok,
            construction_cost=round(total_len * cost_per_m, 2),
            logistics_bonus=logistics_bonus,
            road_cells=[GridCoord(gx=gx, gy=gy) for gx, gy in sorted(road_cells_set)],
            warnings=warnings,
            provider=self.provider_name,
        )

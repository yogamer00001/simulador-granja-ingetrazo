import type {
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
  RoadRequest,
  RoadTraceResponse,
  SuitabilityGrade,
  TerrainCell,
  TerrainGridResponse,
} from "../types/farm";

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function ccw(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsIntersect(a1: Point2D, a2: Point2D, b1: Point2D, b2: Point2D): boolean {
  const d1 = ccw(b1, b2, a1);
  const d2 = ccw(b1, b2, a2);
  const d3 = ccw(a1, a2, b1);
  const d4 = ccw(a1, a2, b2);
  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

function hasSelfIntersection(pts: Point2D[]): boolean {
  const n = pts.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a1 = pts[i];
    const a2 = pts[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const b1 = pts[j];
      const b2 = pts[(j + 1) % n];
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

function polygonAreaAndPerimeter(pts: Point2D[]): { area: number; perimeter: number } {
  let area2 = 0;
  let perimeter = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.y - b.x * a.y;
    perimeter += dist(a, b);
  }
  return { area: Math.abs(area2) * 0.5, perimeter };
}

function pointInPolygon(px: number, py: number, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersects =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointToSegmentDist(px: number, py: number, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - a.x, py - a.y);
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lenSq));
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
}

function chainSegments(segments: Array<[Point2D, Point2D]>): Point2D[][] {
  const remaining = [...segments];
  const polylines: Point2D[][] = [];
  const eps = 0.05;

  while (remaining.length > 0) {
    const first = remaining.shift()!;
    const chain: Point2D[] = [first[0], first[1]];
    let extended = true;
    while (extended) {
      extended = false;
      for (let i = 0; i < remaining.length; i++) {
        const [s1, s2] = remaining[i];
        if (dist(chain[chain.length - 1], s1) < eps) {
          chain.push(s2);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (dist(chain[chain.length - 1], s2) < eps) {
          chain.push(s1);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (dist(chain[0], s2) < eps) {
          chain.unshift(s1);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
        if (dist(chain[0], s1) < eps) {
          chain.unshift(s2);
          remaining.splice(i, 1);
          extended = true;
          break;
        }
      }
    }
    if (chain.length >= 2) {
      polylines.push(chain);
    }
  }
  return polylines;
}

/**
 * Full-parity Cloud-Ready browser topographic engine (TypeScript).
 * Executes identical DEM generation, Marching Squares contour chaining,
 * bilinear elevation sampling, Shoelace geometry, self-intersection checks,
 * gravity canal hydraulics, cut/fill earthworks, and rural road grading directly
 * in the browser whenever no external IngeTrazo / FastAPI backend is connected.
 */
export class LocalFallbackEngine {
  readonly width = 24;
  readonly height = 24;
  readonly cellSizeM = 10.0;
  readonly waterSource: Point2D = { x: 25, y: 25 };

  private elevations: number[][] = [];
  private irrigated = new Set<string>();
  private roads = new Set<string>();
  private cellParcels = new Map<string, string>();
  private seq = 1;

  constructor() {
    this.reset();
  }

  private key(gx: number, gy: number): string {
    return `${gx},${gy}`;
  }

  reset(): TerrainGridResponse {
    this.elevations = [];
    this.irrigated.clear();
    this.roads.clear();
    this.cellParcels.clear();

    for (let gy = 0; gy < this.height; gy++) {
      const row: number[] = [];
      for (let gx = 0; gx < this.width; gx++) {
        const nx = gx / (this.width - 1);
        const ny = gy / (this.height - 1);
        const baseSlope = 22.0 - 11.0 * nx - 9.0 * ny;
        const ridge = 4.2 * Math.exp(-((nx - 0.12) ** 2 + (ny - 0.14) ** 2) / 0.045);
        const knoll = 2.8 * Math.exp(-((nx - 0.78) ** 2 + (ny - 0.25) ** 2) / 0.03);
        const wave = 0.85 * Math.sin(nx * Math.PI * 2.5) * Math.cos(ny * Math.PI * 2.0);
        row.push(Math.max(2.0, Number((baseSlope + ridge + knoll + wave).toFixed(2))));
      }
      this.elevations.push(row);
    }

    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        if (Math.hypot(gx - 2, gy - 2) <= 2.2) {
          this.irrigated.add(this.key(gx, gy));
        }
      }
    }
    return this.getTerrainGrid();
  }

  private sampleElevation(wx: number, wy: number): number {
    const fx = Math.max(0, Math.min(this.width - 1.001, wx / this.cellSizeM - 0.5));
    const fy = Math.max(0, Math.min(this.height - 1.001, wy / this.cellSizeM - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(this.width - 1, x0 + 1);
    const y1 = Math.min(this.height - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const z00 = this.elevations[y0][x0];
    const z10 = this.elevations[y0][x1];
    const z01 = this.elevations[y1][x0];
    const z11 = this.elevations[y1][x1];
    const z0 = z00 + (z10 - z00) * tx;
    const z1 = z01 + (z11 - z01) * tx;
    return Number((z0 + (z1 - z0) * ty).toFixed(2));
  }

  private slopePct(gx: number, gy: number): number {
    const x0 = Math.max(0, gx - 1);
    const x1 = Math.min(this.width - 1, gx + 1);
    const y0 = Math.max(0, gy - 1);
    const y1 = Math.min(this.height - 1, gy + 1);
    const dzdx =
      (this.elevations[gy][x1] - this.elevations[gy][x0]) /
      (Math.max(1, x1 - x0) * this.cellSizeM);
    const dzdy =
      (this.elevations[y1][gx] - this.elevations[y0][gx]) /
      (Math.max(1, y1 - y0) * this.cellSizeM);
    return Number((Math.hypot(dzdx, dzdy) * 100).toFixed(2));
  }

  private buildCell(gx: number, gy: number): TerrainCell {
    const z = this.elevations[gy][gx];
    const slope = this.slopePct(gx, gy);
    const k = this.key(gx, gy);
    const irr = this.irrigated.has(k);
    const baseMoist = Math.max(0.18, Math.min(0.55, 0.52 - (z - 6.0) * 0.015));
    return {
      gx,
      gy,
      elevation: z,
      slope_pct: slope,
      moisture: irr ? 0.88 : Number(baseMoist.toFixed(2)),
      soil_quality: Number(Math.max(0.35, Math.min(1.0, 0.95 - slope * 0.022)).toFixed(2)),
      irrigated: irr,
      has_road: this.roads.has(k),
      parcel_id: this.cellParcels.get(k) ?? null,
    };
  }

  private buildContours(interval = 2.5): ContourLine[] {
    const flat: number[] = [];
    for (const row of this.elevations) {
      for (const z of row) flat.push(z);
    }
    const zMin = Math.ceil(Math.min(...flat) / interval) * interval;
    const zMax = Math.floor(Math.max(...flat) / interval) * interval;
    const lines: ContourLine[] = [];

    for (let level = zMin; level <= zMax + 1e-6; level += interval) {
      const segments: Array<[Point2D, Point2D]> = [];
      for (let gy = 0; gy < this.height - 1; gy++) {
        for (let gx = 0; gx < this.width - 1; gx++) {
          const z0 = this.elevations[gy][gx];
          const z1 = this.elevations[gy][gx + 1];
          const z2 = this.elevations[gy + 1][gx + 1];
          const z3 = this.elevations[gy + 1][gx];
          const x0 = (gx + 0.5) * this.cellSizeM;
          const x1 = (gx + 1.5) * this.cellSizeM;
          const y0 = (gy + 0.5) * this.cellSizeM;
          const y1 = (gy + 1.5) * this.cellSizeM;
          const crossings: Point2D[] = [];
          const edges: Array<[[number, number, number], [number, number, number]]> = [
            [[x0, y0, z0], [x1, y0, z1]],
            [[x1, y0, z1], [x1, y1, z2]],
            [[x1, y1, z2], [x0, y1, z3]],
            [[x0, y1, z3], [x0, y0, z0]],
          ];
          for (const [a, b] of edges) {
            if ((a[2] < level && b[2] >= level) || (b[2] < level && a[2] >= level)) {
              const t = (level - a[2]) / (b[2] - a[2] || 1e-9);
              crossings.push({
                x: Number((a[0] + t * (b[0] - a[0])).toFixed(2)),
                y: Number((a[1] + t * (b[1] - a[1])).toFixed(2)),
              });
            }
          }
          if (crossings.length === 2) {
            segments.push([crossings[0], crossings[1]]);
          } else if (crossings.length === 4) {
            segments.push([crossings[0], crossings[1]]);
            segments.push([crossings[2], crossings[3]]);
          }
        }
      }
      for (const poly of chainSegments(segments)) {
        lines.push({ elevation: Number(level.toFixed(2)), points: poly });
      }
    }
    return lines;
  }

  private cellsInPolygon(poly: Point2D[]): GridCoord[] {
    const res: GridCoord[] = [];
    for (let gy = 0; gy < this.height; gy++) {
      const cy = (gy + 0.5) * this.cellSizeM;
      for (let gx = 0; gx < this.width; gx++) {
        const cx = (gx + 0.5) * this.cellSizeM;
        if (pointInPolygon(cx, cy, poly)) {
          res.push({ gx, gy });
        }
      }
    }
    if (res.length === 0 && poly.length > 0) {
      const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
      const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
      res.push({
        gx: Math.max(0, Math.min(this.width - 1, Math.floor(cx / this.cellSizeM))),
        gy: Math.max(0, Math.min(this.height - 1, Math.floor(cy / this.cellSizeM))),
      });
    }
    return res;
  }

  getTerrainGrid(): TerrainGridResponse {
    const cells: TerrainCell[] = [];
    let minE = Infinity;
    let maxE = -Infinity;
    for (let gy = 0; gy < this.height; gy++) {
      for (let gx = 0; gx < this.width; gx++) {
        const cell = this.buildCell(gx, gy);
        minE = Math.min(minE, cell.elevation);
        maxE = Math.max(maxE, cell.elevation);
        cells.push(cell);
      }
    }
    return {
      width: this.width,
      height: this.height,
      cell_size_m: this.cellSizeM,
      min_elevation: minE,
      max_elevation: maxE,
      water_source: this.waterSource,
      cells,
      contours: this.buildContours(),
      provider: "frontend_offline",
      computed_at: new Date().toISOString(),
    };
  }

  evaluateParcel(req: ParcelRequest): ParcelEvaluationResponse {
    const id = `web-parcel-${this.seq++}`;
    const name = req.name ?? `Parcela #${this.seq - 1}`;
    const { area, perimeter } = polygonAreaAndPerimeter(req.polygon);
    const errors: string[] = [];

    if (hasSelfIntersection(req.polygon)) {
      errors.push("El polígono se auto-intersecta; corrige el orden de los vértices.");
    }
    if (area < 40) {
      errors.push("El área de la parcela es demasiado pequeña (mínimo 40 m²).");
    }

    const maxX = this.width * this.cellSizeM;
    const maxY = this.height * this.cellSizeM;
    if (req.polygon.some((p) => p.x < 0 || p.y < 0 || p.x > maxX || p.y > maxY)) {
      errors.push("Algunos vértices salen de los límites catastrales de la granja.");
    }

    if (errors.length > 0) {
      return {
        parcel_id: id,
        name,
        polygon: req.polygon,
        is_valid: false,
        validation_errors: errors,
        area_m2: Number(area.toFixed(2)),
        perimeter_m: Number(perimeter.toFixed(2)),
        avg_elevation_m: 0,
        avg_slope_pct: 0,
        max_slope_pct: 0,
        suitability: "invalid",
        recommended_crops: [],
        cells: [],
        provider: "frontend_offline",
      };
    }

    const cells = this.cellsInPolygon(req.polygon);
    const elevs = cells.map((c) => this.elevations[c.gy][c.gx]);
    const slopes = cells.map((c) => this.slopePct(c.gx, c.gy));
    const avgElev = elevs.reduce((a, b) => a + b, 0) / elevs.length;
    const avgSlope = slopes.reduce((a, b) => a + b, 0) / slopes.length;
    const maxSlope = Math.max(...slopes);
    let suitability: SuitabilityGrade = "steep";
    let recommended: CropType[] = ["vineyard"];
    if (avgSlope <= 7) {
      suitability = "optimal";
      recommended = ["wheat", "corn", "sunflower", "tomato", "vineyard"];
    } else if (avgSlope <= 14) {
      suitability = "moderate";
      recommended = ["corn", "sunflower", "vineyard"];
    }

    for (const c of cells) {
      this.cellParcels.set(this.key(c.gx, c.gy), id);
    }

    return {
      parcel_id: id,
      name,
      polygon: req.polygon,
      is_valid: true,
      validation_errors: [],
      area_m2: Number(area.toFixed(2)),
      perimeter_m: Number(perimeter.toFixed(2)),
      avg_elevation_m: Number(avgElev.toFixed(2)),
      avg_slope_pct: Number(avgSlope.toFixed(2)),
      max_slope_pct: Number(maxSlope.toFixed(2)),
      suitability,
      recommended_crops: recommended,
      cells,
      provider: "frontend_offline",
    };
  }

  traceCanal(req: CanalRequest): CanalTraceResponse {
    const id = `web-canal-${this.seq++}`;
    const segments: CanalSegmentResult[] = [];
    const warnings: string[] = [];
    let totalLen = 0;
    let weightedSlope = 0;
    let requiresPumping = false;

    for (let i = 0; i < req.polyline.length - 1; i++) {
      const a = req.polyline[i];
      const b = req.polyline[i + 1];
      const len = Math.max(0.1, dist(a, b));
      const za = this.sampleElevation(a.x, a.y);
      const zb = this.sampleElevation(b.x, b.y);
      const slope = Number((((zb - za) / len) * 100).toFixed(2));
      const ok = slope <= 0.6;
      if (!ok) requiresPumping = true;
      segments.push({
        start: a,
        end: b,
        start_elevation: za,
        end_elevation: zb,
        length_m: Number(len.toFixed(2)),
        slope_pct: slope,
        flow_ok: ok,
      });
      totalLen += len;
      weightedSlope += slope * len;
    }

    const avgSlope = Number((weightedSlope / Math.max(0.1, totalLen)).toFixed(2));
    if (requiresPumping) {
      warnings.push(
        "Contrapendiente detectada: requiere bombeo auxiliar en uno o más tramos."
      );
    } else if (avgSlope < -15) {
      warnings.push("Pendiente muy pronunciada (>15%): riesgo de erosión en canal.");
    }

    const irrigatedCells: GridCoord[] = [];
    const seen = new Set<string>();
    const influence = requiresPumping ? 12 : 22;
    for (const seg of segments) {
      const segRadius = seg.flow_ok ? influence : 8;
      for (let gy = 0; gy < this.height; gy++) {
        for (let gx = 0; gx < this.width; gx++) {
          const cx = (gx + 0.5) * this.cellSizeM;
          const cy = (gy + 0.5) * this.cellSizeM;
          if (pointToSegmentDist(cx, cy, seg.start, seg.end) <= segRadius) {
            const k = this.key(gx, gy);
            if (!seen.has(k)) {
              seen.add(k);
              this.irrigated.add(k);
              irrigatedCells.push({ gx, gy });
            }
          }
        }
      }
    }

    return {
      canal_id: id,
      polyline: req.polyline,
      total_length_m: Number(totalLen.toFixed(2)),
      avg_slope_pct: avgSlope,
      gravity_valid: !requiresPumping,
      requires_pumping: requiresPumping,
      segments,
      irrigated_cells: irrigatedCells,
      construction_cost: Number((totalLen * (requiresPumping ? 8.2 : 4.5)).toFixed(2)),
      warnings,
      provider: "frontend_offline",
    };
  }

  levelTerrain(req: LevelTerrainRequest): LevelTerrainResponse {
    const inside = this.cellsInPolygon(req.polygon);
    let cut = 0;
    let fill = 0;
    const area = this.cellSizeM * this.cellSizeM;
    const touched = new Set<string>();

    for (const c of inside) {
      const diff = this.elevations[c.gy][c.gx] - req.target_elevation_m;
      if (diff > 0) cut += diff * area;
      else fill += Math.abs(diff) * area;
      this.elevations[c.gy][c.gx] = Number(req.target_elevation_m.toFixed(2));
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = c.gx + dx;
          const ny = c.gy + dy;
          if (nx >= 0 && nx < this.width && ny >= 0 && ny < this.height) {
            touched.add(this.key(nx, ny));
          }
        }
      }
    }

    const updatedCells = Array.from(touched).map((k) => {
      const [gx, gy] = k.split(",").map(Number);
      return this.buildCell(gx, gy);
    });

    return {
      polygon: req.polygon,
      target_elevation_m: Number(req.target_elevation_m.toFixed(2)),
      cut_m3: Number(cut.toFixed(2)),
      fill_m3: Number(fill.toFixed(2)),
      net_volume_m3: Number((cut - fill).toFixed(2)),
      earthwork_cost: Number((cut * 0.55 + fill * 0.65).toFixed(2)),
      updated_cells: updatedCells,
      contours: this.buildContours(),
      provider: "frontend_offline",
    };
  }

  traceRoad(req: RoadRequest): RoadTraceResponse {
    const id = `web-road-${this.seq++}`;
    let length = 0;
    let maxSlope = 0;
    for (let i = 0; i < req.polyline.length - 1; i++) {
      const a = req.polyline[i];
      const b = req.polyline[i + 1];
      const len = Math.max(0.1, dist(a, b));
      const slope =
        (Math.abs(this.sampleElevation(b.x, b.y) - this.sampleElevation(a.x, a.y)) / len) * 100;
      length += len;
      maxSlope = Math.max(maxSlope, slope);
    }

    const roadCells: GridCoord[] = [];
    const seen = new Set<string>();
    const halfWidth = Math.max((req.width_m ?? 4.5) * 0.65, this.cellSizeM * 0.52);
    for (let i = 0; i < req.polyline.length - 1; i++) {
      const a = req.polyline[i];
      const b = req.polyline[i + 1];
      for (let gy = 0; gy < this.height; gy++) {
        for (let gx = 0; gx < this.width; gx++) {
          const cx = (gx + 0.5) * this.cellSizeM;
          const cy = (gy + 0.5) * this.cellSizeM;
          if (pointToSegmentDist(cx, cy, a, b) <= halfWidth) {
            const k = this.key(gx, gy);
            if (!seen.has(k)) {
              seen.add(k);
              this.roads.add(k);
              roadCells.push({ gx, gy });
            }
          }
        }
      }
    }

    const gradeOk = maxSlope <= 12;
    return {
      road_id: id,
      polyline: req.polyline,
      width_m: req.width_m ?? 4.5,
      length_m: Number(length.toFixed(2)),
      max_slope_pct: Number(maxSlope.toFixed(2)),
      grade_ok: gradeOk,
      construction_cost: Number((length * (gradeOk ? 5.0 : 8.5)).toFixed(2)),
      logistics_bonus: gradeOk ? 1.2 : 1.08,
      road_cells: roadCells,
      warnings: gradeOk
        ? []
        : [`Pendiente máxima (${maxSlope.toFixed(1)}%) supera el 12% recomendado.`],
      provider: "frontend_offline",
    };
  }
}

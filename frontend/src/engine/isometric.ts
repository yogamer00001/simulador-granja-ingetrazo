import type { Point2D } from "../types/farm";

export const TILE_WIDTH = 56;
export const TILE_HEIGHT = 28;
export const ELEVATION_SCALE = 3.2;

export interface IsoOrigin {
  x: number;
  y: number;
}

export const DEFAULT_ISO_ORIGIN: IsoOrigin = { x: 0, y: 120 };

export type TerrainBiome = "valley" | "meadow" | "highland" | "ridge";

export function worldToIso(
  wx: number,
  wy: number,
  elevation: number,
  cellSizeM: number,
  origin: IsoOrigin = DEFAULT_ISO_ORIGIN
): Point2D {
  const gx = wx / cellSizeM;
  const gy = wy / cellSizeM;
  const sx = origin.x + (gx - gy) * (TILE_WIDTH * 0.5);
  const sy =
    origin.y + (gx + gy) * (TILE_HEIGHT * 0.5) - elevation * ELEVATION_SCALE;
  return { x: sx, y: sy };
}

export function isoToWorld(
  sx: number,
  sy: number,
  referenceElevation: number,
  cellSizeM: number,
  origin: IsoOrigin = DEFAULT_ISO_ORIGIN
): Point2D {
  const adjX = sx - origin.x;
  const adjY = sy - origin.y + referenceElevation * ELEVATION_SCALE;
  const gx = (adjX / (TILE_WIDTH * 0.5) + adjY / (TILE_HEIGHT * 0.5)) * 0.5;
  const gy = (adjY / (TILE_HEIGHT * 0.5) - adjX / (TILE_WIDTH * 0.5)) * 0.5;
  return {
    x: gx * cellSizeM,
    y: gy * cellSizeM,
  };
}

export function tileDiamond(
  gx: number,
  gy: number,
  elevation: number,
  cellSizeM: number,
  origin: IsoOrigin = DEFAULT_ISO_ORIGIN
): [Point2D, Point2D, Point2D, Point2D] {
  const top = worldToIso(gx * cellSizeM, gy * cellSizeM, elevation, cellSizeM, origin);
  const right = worldToIso((gx + 1) * cellSizeM, gy * cellSizeM, elevation, cellSizeM, origin);
  const bottom = worldToIso((gx + 1) * cellSizeM, (gy + 1) * cellSizeM, elevation, cellSizeM, origin);
  const left = worldToIso(gx * cellSizeM, (gy + 1) * cellSizeM, elevation, cellSizeM, origin);
  return [top, right, bottom, left];
}

export function getTerrainBiome(
  elevation: number,
  minElev: number,
  maxElev: number
): TerrainBiome {
  const t = Math.max(0, Math.min(1, (elevation - minElev) / Math.max(0.1, maxElev - minElev)));
  if (t < 0.34) return "valley";
  if (t < 0.66) return "meadow";
  if (t < 0.86) return "highland";
  return "ridge";
}

export function getTerrainTileColor(
  elevation: number,
  minElev: number,
  maxElev: number,
  slopePct: number,
  irrigated: boolean,
  showSlopeMap: boolean,
  showIrrigation: boolean
): number {
  if (showSlopeMap) {
    if (slopePct <= 6) return 0x16a34a;
    if (slopePct <= 12) return 0xd97706;
    if (slopePct <= 18) return 0xea580c;
    return 0xdc2626;
  }

  const t = Math.max(0, Math.min(1, (elevation - minElev) / Math.max(0.1, maxElev - minElev)));
  let r: number;
  let g: number;
  let b: number;

  if (t < 0.35) {
    const k = t / 0.35;
    // Lush fertile emerald valley
    r = Math.round(52 + k * 34);
    g = Math.round(142 + k * 24);
    b = Math.round(72 - k * 10);
  } else if (t < 0.68) {
    const k = (t - 0.35) / 0.33;
    // Sunlit pasture meadow
    r = Math.round(86 + k * 56);
    g = Math.round(166 - k * 18);
    b = Math.round(62 + k * 6);
  } else if (t < 0.86) {
    const k = (t - 0.68) / 0.18;
    // Warm ochre highland terrace
    r = Math.round(142 + k * 42);
    g = Math.round(148 - k * 14);
    b = Math.round(68 + k * 18);
  } else {
    const k = (t - 0.86) / 0.14;
    // Rocky warm sandstone ridge
    r = Math.round(184 - k * 18);
    g = Math.round(134 + k * 12);
    b = Math.round(86 + k * 40);
  }

  if (irrigated && showIrrigation) {
    r = Math.round(r * 0.62 + 22 * 0.38);
    g = Math.round(g * 0.72 + 158 * 0.28);
    b = Math.round(b * 0.6 + 186 * 0.4);
  }

  return (r << 16) | (g << 8) | b;
}

export function shadeColor(hex: number, factor: number): number {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

export function mixColors(hexA: number, hexB: number, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const ar = (hexA >> 16) & 0xff;
  const ag = (hexA >> 8) & 0xff;
  const ab = hexA & 0xff;
  const br = (hexB >> 16) & 0xff;
  const bg = (hexB >> 8) & 0xff;
  const bb = hexB & 0xff;
  const r = Math.round(ar + (br - ar) * clamped);
  const g = Math.round(ag + (bg - ag) * clamped);
  const b = Math.round(ab + (bb - ab) * clamped);
  return (r << 16) | (g << 8) | b;
}

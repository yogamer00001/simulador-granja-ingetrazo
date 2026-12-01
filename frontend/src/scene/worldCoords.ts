import type { Point2D, TerrainGridResponse } from "../types/farm";

export function getWorldCenterOffset(terrain: TerrainGridResponse | null): {
  halfW: number;
  halfH: number;
} {
  const w = (terrain?.width ?? 24) * (terrain?.cell_size_m ?? 10);
  const h = (terrain?.height ?? 24) * (terrain?.cell_size_m ?? 10);
  return { halfW: w * 0.5, halfH: h * 0.5 };
}

/**
 * Converts continuous farm world coordinates (meters, [0..240]) and elevation Z
 * into Three.js Y-up scene coordinates (1 unit = 1 meter), centered at origin.
 */
export function farmToScene(
  wx: number,
  wy: number,
  elevation: number,
  terrain: TerrainGridResponse | null
): [number, number, number] {
  const { halfW, halfH } = getWorldCenterOffset(terrain);
  return [wx - halfW, elevation, wy - halfH];
}

/**
 * Converts Three.js horizontal scene coordinates (X, Z) back into farm meters (wx, wy).
 */
export function sceneToFarm(
  sx: number,
  sz: number,
  terrain: TerrainGridResponse | null
): Point2D {
  const { halfW, halfH } = getWorldCenterOffset(terrain);
  const maxW = halfW * 2;
  const maxH = halfH * 2;
  return {
    x: Number(Math.max(0, Math.min(maxW, sx + halfW)).toFixed(1)),
    y: Number(Math.max(0, Math.min(maxH, sz + halfH)).toFixed(1)),
  };
}

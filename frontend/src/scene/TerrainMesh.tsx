import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import type { FarmStore } from "../state/farmStore";
import type { FarmState } from "../types/farm";
import { farmToScene, sceneToFarm } from "./worldCoords";

interface TerrainMeshProps {
  store: FarmStore;
  state: FarmState;
}

function tileColorRGB(
  elevation: number,
  minE: number,
  maxE: number,
  slopePct: number,
  irrigated: boolean,
  hasRoad: boolean,
  hasParcel: boolean,
  unlocked: boolean,
  showSlope: boolean,
  showIrrigation: boolean
): [number, number, number] {
  const c = new THREE.Color();

  if (showSlope) {
    if (slopePct <= 6) c.set("#16a34a");
    else if (slopePct <= 12) c.set("#d97706");
    else if (slopePct <= 18) c.set("#ea580c");
    else c.set("#dc2626");
  } else if (hasRoad) {
    c.set("#8b95a5");
  } else if (hasParcel) {
    c.set(irrigated ? "#5b3b24" : "#7b5334");
  } else {
    const t = Math.max(0, Math.min(1, (elevation - minE) / Math.max(0.1, maxE - minE)));
    if (t < 0.38) {
      c.setRGB(0.24 + t * 0.35, 0.56 + t * 0.16, 0.29 - t * 0.1);
    } else if (t < 0.72) {
      const k = (t - 0.38) / 0.34;
      c.setRGB(0.37 + k * 0.22, 0.62 - k * 0.08, 0.25 + k * 0.05);
    } else {
      const k = (t - 0.72) / 0.28;
      c.setRGB(0.59 + k * 0.14, 0.54 - k * 0.02, 0.3 + k * 0.16);
    }

    if (irrigated && showIrrigation) {
      c.lerp(new THREE.Color("#0ea5e9"), 0.28);
    }
  }

  if (!unlocked) {
    c.lerp(new THREE.Color("#1e293b"), 0.52);
  }

  return [c.r, c.g, c.b];
}

export function TerrainMesh({ store, state }: TerrainMeshProps) {
  const terrain = state.terrain;
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);

  const geometry = useMemo(() => {
    if (!terrain) return null;
    const { width, height, cell_size_m: cs, min_elevation: minE, max_elevation: maxE } = terrain;

    // Build crisp per-cell quad mesh so parcel/road/sector borders look CAD-sharp
    // while sharing exact bilinearly interpolated corner heights for smooth terrain slopes!
    const cornerZ = (vx: number, vy: number): number => {
      let sum = 0;
      let count = 0;
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const gx = vx + dx;
          const gy = vy + dy;
          if (gx >= 0 && gx < width && gy >= 0 && gy < height) {
            const cell = store.getCell(gx, gy);
            if (cell) {
              sum += cell.elevation;
              count += 1;
            }
          }
        }
      }
      return count > 0 ? sum / count : minE;
    };

    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    let vertIndex = 0;

    for (let gy = 0; gy < height; gy++) {
      for (let gx = 0; gx < width; gx++) {
        const cell = store.getCell(gx, gy);
        if (!cell) continue;
        const unlocked = store.isCellUnlocked(gx, gy);

        const [r, g, b] = tileColorRGB(
          cell.elevation,
          minE,
          maxE,
          cell.slope_pct,
          cell.irrigated,
          cell.has_road,
          Boolean(cell.parcel_id),
          unlocked,
          state.layers.slopeMap,
          state.layers.irrigation
        );

        const p00 = farmToScene(gx * cs, gy * cs, cornerZ(gx, gy), terrain);
        const p10 = farmToScene((gx + 1) * cs, gy * cs, cornerZ(gx + 1, gy), terrain);
        const p11 = farmToScene((gx + 1) * cs, (gy + 1) * cs, cornerZ(gx + 1, gy + 1), terrain);
        const p01 = farmToScene(gx * cs, (gy + 1) * cs, cornerZ(gx, gy + 1), terrain);

        positions.push(...p00, ...p10, ...p11, ...p01);
        for (let k = 0; k < 4; k++) {
          colors.push(r, g, b);
        }

        // Two counter-clockwise triangles facing +Y
        indices.push(vertIndex, vertIndex + 3, vertIndex + 1);
        indices.push(vertIndex + 1, vertIndex + 3, vertIndex + 2);
        vertIndex += 4;
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }, [
    terrain,
    state.parcels,
    state.canals,
    state.roads,
    state.sectors,
    state.layers.slopeMap,
    state.layers.irrigation,
    store,
  ]);

  // CAD Ground Grid draped over the DEM
  const gridGeometry = useMemo(() => {
    if (!terrain || !state.layers.grid) return null;
    const { width, height, cell_size_m: cs } = terrain;
    const pts: number[] = [];

    for (let gy = 0; gy <= height; gy++) {
      for (let gx = 0; gx < width; gx++) {
        const x0 = gx * cs;
        const x1 = (gx + 1) * cs;
        const y = gy * cs;
        const a = farmToScene(x0, y, store.sampleElevationAtWorld(x0, y) + 0.08, terrain);
        const b = farmToScene(x1, y, store.sampleElevationAtWorld(x1, y) + 0.08, terrain);
        pts.push(...a, ...b);
      }
    }
    for (let gx = 0; gx <= width; gx++) {
      for (let gy = 0; gy < height; gy++) {
        const x = gx * cs;
        const y0 = gy * cs;
        const y1 = (gy + 1) * cs;
        const a = farmToScene(x, y0, store.sampleElevationAtWorld(x, y0) + 0.08, terrain);
        const b = farmToScene(x, y1, store.sampleElevationAtWorld(x, y1) + 0.08, terrain);
        pts.push(...a, ...b);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return geom;
  }, [terrain, state.layers.grid, store]);

  // Topographic Contour Lines draped cleanly over DEM
  const contourGeometry = useMemo(() => {
    if (!terrain || !state.layers.contours) return null;
    const pts: number[] = [];
    for (const c of terrain.contours) {
      for (let i = 0; i < c.points.length - 1; i++) {
        const a = farmToScene(c.points[i].x, c.points[i].y, c.elevation + 0.16, terrain);
        const b = farmToScene(c.points[i + 1].x, c.points[i + 1].y, c.elevation + 0.16, terrain);
        pts.push(...a, ...b);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return geom;
  }, [terrain, state.layers.contours]);

  if (!terrain || !geometry) return null;

  const handlePointerMove = (evt: ThreeEvent<PointerEvent>) => {
    evt.stopPropagation();
    const world = sceneToFarm(evt.point.x, evt.point.z, terrain);
    const gx = Math.max(0, Math.min(terrain.width - 1, Math.floor(world.x / terrain.cell_size_m)));
    const gy = Math.max(0, Math.min(terrain.height - 1, Math.floor(world.y / terrain.cell_size_m)));
    store.setHover(store.getCell(gx, gy), world);
  };

  const handlePointerDown = (evt: ThreeEvent<PointerEvent>) => {
    if (evt.button !== 0) return;
    pointerDownPos.current = { x: evt.clientX, y: evt.clientY };
  };

  const handleClick = (evt: ThreeEvent<MouseEvent>) => {
    evt.stopPropagation();
    if (evt.button !== 0 || state.isCalculating || state.activeModal !== "none") return;

    // Ignore clicks resulting from camera orbit/pan drags
    if (pointerDownPos.current) {
      const moved = Math.hypot(
        evt.clientX - pointerDownPos.current.x,
        evt.clientY - pointerDownPos.current.y
      );
      if (moved > 6) return;
    }

    const world = sceneToFarm(evt.point.x, evt.point.z, terrain);
    const gx = Math.max(0, Math.min(terrain.width - 1, Math.floor(world.x / terrain.cell_size_m)));
    const gy = Math.max(0, Math.min(terrain.height - 1, Math.floor(world.y / terrain.cell_size_m)));

    const tool = state.activeTool;
    if (tool === "inspect") {
      store.selectBuilding(null);
      return;
    }
    if (tool === "place_model") {
      store.placeActiveModel(world.x, world.y);
      return;
    }
    if (tool === "plant") {
      store.plantCrop(gx, gy);
      return;
    }
    if (tool === "harvest") {
      store.harvestCell(gx, gy);
      return;
    }

    // Tracing tools snap to cell centers for clean topographic precision
    const snapped = {
      x: Number(((gx + 0.5) * terrain.cell_size_m).toFixed(1)),
      y: Number(((gy + 0.5) * terrain.cell_size_m).toFixed(1)),
    };
    store.addDraftPoint(snapped);
  };

  const springPos = farmToScene(
    terrain.water_source.x,
    terrain.water_source.y,
    store.sampleElevationAtWorld(terrain.water_source.x, terrain.water_source.y) + 0.2,
    terrain
  );

  return (
    <group>
      {/* Main 3D DEM Terrain Surface */}
      <mesh
        geometry={geometry}
        receiveShadow
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onClick={handleClick}
      >
        <meshStandardMaterial vertexColors roughness={0.9} metalness={0.02} />
      </mesh>

      {/* Solid earth skirt base underneath the 240x240m valley slab */}
      <mesh position={[0, terrain.min_elevation - 3.5, 0]} receiveShadow>
        <boxGeometry args={[terrain.width * terrain.cell_size_m, 7, terrain.height * terrain.cell_size_m]} />
        <meshStandardMaterial color="#1e293b" roughness={1} />
      </mesh>

      {/* CAD 10m Reference Grid */}
      {gridGeometry && (
        <lineSegments geometry={gridGeometry}>
          <lineBasicMaterial color="#0f172a" transparent opacity={0.22} />
        </lineSegments>
      )}

      {/* Topographic Contour Lines */}
      {contourGeometry && (
        <lineSegments geometry={contourGeometry}>
          <lineBasicMaterial color="#fef3c7" transparent opacity={0.55} />
        </lineSegments>
      )}

      {/* Natural Water Spring Marker (NW) */}
      <group position={springPos}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[5.5, 24]} />
          <meshStandardMaterial color="#0284c7" roughness={0.2} metalness={0.1} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
          <ringGeometry args={[5.6, 6.4, 24]} />
          <meshBasicMaterial color="#7dd3fc" transparent opacity={0.85} />
        </mesh>
      </group>
    </group>
  );
}

import { useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import type { FarmStore } from "../state/farmStore";
import { CROP_SPECS, type FarmState } from "../types/farm";
import { farmToScene } from "./worldCoords";

interface InfrastructureLayerProps {
  store: FarmStore;
  state: FarmState;
}

export function InfrastructureLayer({ store, state }: InfrastructureLayerProps) {
  const terrain = state.terrain;
  const pulseRef = useRef(0);
  const beadsGroupRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    pulseRef.current = (pulseRef.current + delta * 0.6) % 1;
    if (beadsGroupRef.current) {
      beadsGroupRef.current.children.forEach((child) => {
        const { sx, sy, sz, ex, ey, ez, offset, speed } = child.userData as {
          sx: number;
          sy: number;
          sz: number;
          ex: number;
          ey: number;
          ez: number;
          offset: number;
          speed: number;
        };
        const t = (offset + pulseRef.current * speed) % 1;
        child.position.set(sx + (ex - sx) * t, sy + (ey - sy) * t, sz + (ez - sz) * t);
      });
    }
  });

  if (!terrain) return null;
  const cs = terrain.cell_size_m;

  const isPolygonDraft = state.activeTool === "parcel" || state.activeTool === "level";
  const draftColor =
    state.activeTool === "canal"
      ? "#38bdf8"
      : state.activeTool === "level"
        ? "#f59e0b"
        : state.activeTool === "road"
          ? "#e2e8f0"
          : "#34d399";

  const draftLinePts: Array<[number, number, number]> = state.draftPoints.map((pt) =>
    farmToScene(pt.x, pt.y, store.sampleElevationAtWorld(pt.x, pt.y) + 0.45, terrain)
  );
  if (isPolygonDraft && draftLinePts.length >= 3) {
    draftLinePts.push(draftLinePts[0]);
  }

  return (
    <group>
      {/* 1. Validated Parcel Outlines */}
      {state.parcels.map((parcel) => {
        const color =
          parcel.suitability === "optimal"
            ? "#34d399"
            : parcel.suitability === "moderate"
              ? "#fbbf24"
              : "#f97316";
        const pts: Array<[number, number, number]> = parcel.polygon.map((pt) =>
          farmToScene(pt.x, pt.y, store.sampleElevationAtWorld(pt.x, pt.y) + 0.35, terrain)
        );
        if (pts.length >= 3) pts.push(pts[0]);
        return <Line key={parcel.parcel_id} points={pts} color={color} lineWidth={2.5} />;
      })}

      {/* 2. Irrigation Canals + Animated Flowing Water Beads */}
      {state.canals.map((canal) => (
        <group key={canal.canal_id}>
          {canal.segments.map((seg, idx) => {
            const a = farmToScene(seg.start.x, seg.start.y, seg.start_elevation + 0.32, terrain);
            const b = farmToScene(seg.end.x, seg.end.y, seg.end_elevation + 0.32, terrain);
            return (
              <Line
                key={`${canal.canal_id}-seg-${idx}`}
                points={[a, b]}
                color={seg.flow_ok ? "#38bdf8" : "#f87171"}
                lineWidth={5}
              />
            );
          })}
        </group>
      ))}

      <group ref={beadsGroupRef}>
        {state.canals.flatMap((canal) =>
          canal.segments.flatMap((seg, sIdx) => {
            const a = farmToScene(seg.start.x, seg.start.y, seg.start_elevation + 0.55, terrain);
            const b = farmToScene(seg.end.x, seg.end.y, seg.end_elevation + 0.55, terrain);
            const count = Math.max(2, Math.floor(seg.length_m / 14));
            return Array.from({ length: count }).map((_, k) => (
              <mesh
                key={`${canal.canal_id}-${sIdx}-${k}`}
                position={a}
                userData={{
                  sx: a[0],
                  sy: a[1],
                  sz: a[2],
                  ex: b[0],
                  ey: b[1],
                  ez: b[2],
                  offset: k / count,
                  speed: seg.flow_ok ? 1.0 : 0.25,
                }}
              >
                <sphereGeometry args={[0.45, 8, 8]} />
                <meshBasicMaterial color={seg.flow_ok ? "#e0f2fe" : "#fecaca"} />
              </mesh>
            ));
          })
        )}
      </group>

      {/* 3. Rural Roads */}
      {state.roads.map((road) => {
        const pts = road.polyline.map((pt) =>
          farmToScene(pt.x, pt.y, store.sampleElevationAtWorld(pt.x, pt.y) + 0.28, terrain)
        );
        return (
          <Line
            key={road.road_id}
            points={pts}
            color={road.grade_ok ? "#e2e8f0" : "#fbbf24"}
            lineWidth={4.5}
          />
        );
      })}

      {/* 4. Minimal Geometric Crop Markers (no invented 3D assets; shows growth stages 0..4 clearly) */}
      {Array.from(state.crops.values()).map((crop) => {
        const spec = CROP_SPECS[crop.cropType];
        const wx = (crop.gx + 0.5) * cs;
        const wy = (crop.gy + 0.5) * cs;
        const z = store.sampleElevationAtWorld(wx, wy);
        const [x, y, zp] = farmToScene(wx, wy, z, terrain);
        const h = crop.stage === 4 ? 0.8 : 0.5 + crop.stage * 0.7;
        const color = crop.stage === 4 ? "#78716c" : crop.stage === 0 ? "#a16207" : spec.color;

        return (
          <group key={crop.id} position={[x, y, zp]}>
            <mesh position={[0, h * 0.5, 0]} castShadow>
              <cylinderGeometry args={[1.4, 1.8, h, 6]} />
              <meshStandardMaterial color={color} roughness={0.75} />
            </mesh>
            {crop.stage === 3 && (
              <mesh position={[0, h + 0.9, 0]}>
                <octahedronGeometry args={[0.55, 0]} />
                <meshBasicMaterial color={spec.accentColor} />
              </mesh>
            )}
          </group>
        );
      })}

      {/* 5. Active Tracing Draft Polyline / Polygon */}
      {draftLinePts.length >= 2 && (
        <Line points={draftLinePts} color={draftColor} lineWidth={3} />
      )}
      {state.draftPoints.map((pt, idx) => {
        const p = farmToScene(pt.x, pt.y, store.sampleElevationAtWorld(pt.x, pt.y) + 0.55, terrain);
        return (
          <mesh key={`draft-${idx}`} position={p}>
            <sphereGeometry args={[0.9, 12, 12]} />
            <meshBasicMaterial color={draftColor} />
          </mesh>
        );
      })}
    </group>
  );
}

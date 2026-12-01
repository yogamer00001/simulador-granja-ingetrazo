import { useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { FarmStore } from "../state/farmStore";
import type { CameraPreset, FarmState } from "../types/farm";
import { InfrastructureLayer } from "./InfrastructureLayer";
import { GhostPlacementPreview, PlacedBuildingItem } from "./ModelRenderer";
import { TerrainMesh } from "./TerrainMesh";

interface CameraRigProps {
  preset: CameraPreset;
  nonce: number;
}

function CameraRig({ preset, nonce }: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    const controls = controlsRef.current;
    if (preset === "top") {
      camera.position.set(0, 265, 0.1);
    } else if (preset === "perspective") {
      camera.position.set(145, 95, 165);
    } else {
      // Classic CAD Isometric 3/4 view matching IngeTrazo
      camera.position.set(165, 148, 165);
    }
    camera.lookAt(0, 12, 0);
    if (controls) {
      controls.target.set(0, 12, 0);
      controls.update();
    }
  }, [preset, nonce, camera]);

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={22}
      maxDistance={380}
      maxPolarAngle={Math.PI * 0.47}
      target={[0, 12, 0]}
    />
  );
}

function SimulationTicker({ store }: { store: FarmStore }) {
  useFrame((_, delta) => {
    store.stepSimulation(Math.min(0.05, delta));
  });
  return null;
}

interface FarmCanvas3DProps {
  store: FarmStore;
  state: FarmState;
}

export function FarmCanvas3D({ store, state }: FarmCanvas3DProps) {
  const activePreview =
    state.activeTool === "place_model" && state.hoveredWorld && state.activeModal === "none"
      ? store.previewModelPlacement(state.hoveredWorld.x, state.hoveredWorld.y)
      : null;

  const skyColor =
    state.weather === "rainy"
      ? "#0c1829"
      : state.weather === "dry"
        ? "#1e1b18"
        : "#0f172a";

  const sunIntensity =
    state.weather === "rainy" ? 1.1 : state.weather === "cloudy" ? 1.5 : 2.15;

  return (
    <div className="viewport-3d">
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [165, 148, 165], fov: 38, near: 0.5, far: 1200 }}
        onPointerMissed={() => {
          if (state.activeTool === "inspect") store.selectBuilding(null);
        }}
      >
        <color attach="background" args={[skyColor]} />
        <fog attach="fog" args={[skyColor, 260, 620]} />

        {/* Clean CAD Daylight Lighting + Real-time Shadows */}
        <ambientLight intensity={0.45} />
        <hemisphereLight args={["#bae6fd", "#1e293b", 0.65]} />
        <directionalLight
          position={[140, 190, 95]}
          intensity={sunIntensity}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-left={-150}
          shadow-camera-right={150}
          shadow-camera-top={150}
          shadow-camera-bottom={-150}
          shadow-camera-near={20}
          shadow-camera-far={480}
          shadow-bias={-0.0005}
        />

        <CameraRig preset={state.cameraPreset} nonce={state.cameraPresetNonce} />
        <SimulationTicker store={store} />

        {/* Real 3D DEM Terrain */}
        <TerrainMesh store={store} state={state} />

        {/* Parcels, Animated Canals, Rural Roads, Crops & Drafts */}
        <InfrastructureLayer store={store} state={state} />

        {/* Placed User IngeTrazo .GLB Buildings + Automatic Slope Foundations */}
        {state.buildings.map((b) => (
          <PlacedBuildingItem
            key={b.instanceId}
            building={b}
            asset={state.modelLibrary.find((a) => a.id === b.assetId)}
            terrain={state.terrain}
            selected={state.selectedBuildingId === b.instanceId}
            onSelect={(id) => store.selectBuilding(id)}
          />
        ))}

        {/* Live 1:1 Ghost Placement Preview + Live Concrete Foundation Plinth */}
        {activePreview && (
          <GhostPlacementPreview
            asset={activePreview.asset}
            worldX={activePreview.snappedX}
            worldY={activePreview.snappedY}
            rotationY={activePreview.rotationY}
            foundation={activePreview.foundation}
            valid={activePreview.unlocked && activePreview.totalCost <= state.budget}
            terrain={state.terrain}
          />
        )}
      </Canvas>
    </div>
  );
}

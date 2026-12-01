import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { ThreeEvent } from "@react-three/fiber";
import { normalizeModelRoot } from "../engine/glbAnalyzer";
import {
  BUILDING_ROLES,
  type ImportedModelAsset,
  type PlacedBuilding,
  type SlopeFoundationResult,
  type TerrainGridResponse,
} from "../types/farm";
import { farmToScene } from "./worldCoords";

const gltfCache = new Map<string, Promise<THREE.Group>>();
const loader = new GLTFLoader();

function loadCachedNormalizedGlb(url: string, zUp: boolean): Promise<THREE.Group> {
  const key = `${url}::${zUp ? "zup" : "yup"}`;
  const existing = gltfCache.get(key);
  if (existing) return existing;

  const promise = loader.loadAsync(url).then((gltf) => normalizeModelRoot(gltf.scene, zUp));
  gltfCache.set(key, promise);
  return promise;
}

interface ModelBodyProps {
  asset: ImportedModelAsset;
  ghost?: boolean;
  valid?: boolean;
}

export function ModelBody({ asset, ghost = false, valid = true }: ModelBodyProps) {
  const [loadedGroup, setLoadedGroup] = useState<THREE.Group | null>(null);

  useEffect(() => {
    if (asset.sourceKind === "reference_box" || !asset.url) {
      setLoadedGroup(null);
      return;
    }
    let cancelled = false;
    loadCachedNormalizedGlb(asset.url, asset.zUp)
      .then((group) => {
        if (!cancelled) {
          setLoadedGroup(group.clone(true));
        }
      })
      .catch(() => {
        if (!cancelled) setLoadedGroup(null);
      });
    return () => {
      cancelled = true;
    };
  }, [asset.url, asset.zUp, asset.sourceKind]);

  const ghostScene = useMemo(() => {
    if (!loadedGroup || !ghost) return loadedGroup;
    const cloned = loadedGroup.clone(true);
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.material = new THREE.MeshStandardMaterial({
          color: valid ? "#38bdf8" : "#f87171",
          transparent: true,
          opacity: 0.55,
          roughness: 0.4,
        });
      }
    });
    return cloned;
  }, [loadedGroup, ghost, valid]);

  // Simple geometric reference test box (used ONLY as a placeholder test block)
  if (asset.sourceKind === "reference_box" && asset.referenceBoxDims) {
    const { w, h, d, color } = asset.referenceBoxDims;
    return (
      <group>
        <mesh position={[0, h * 0.5, 0]} castShadow={!ghost} receiveShadow>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial
            color={ghost ? (valid ? "#38bdf8" : "#f87171") : color}
            transparent={ghost}
            opacity={ghost ? 0.52 : 0.92}
            roughness={0.75}
          />
        </mesh>
        <lineSegments position={[0, h * 0.5, 0]}>
          <edgesGeometry args={[new THREE.BoxGeometry(w, h, d)]} />
          <lineBasicMaterial color={ghost ? "#e0f2fe" : "#0f172a"} transparent opacity={0.75} />
        </lineSegments>
      </group>
    );
  }

  if (ghostScene) {
    return <primitive object={ghostScene} />;
  }

  // Fallback wireframe while GLB is asynchronously cloning
  return (
    <mesh position={[0, asset.metrics.heightM * 0.5, 0]}>
      <boxGeometry args={[asset.metrics.widthM, asset.metrics.heightM, asset.metrics.depthM]} />
      <meshStandardMaterial color="#38bdf8" wireframe />
    </mesh>
  );
}

interface FoundationPlinthProps {
  widthM: number;
  depthM: number;
  foundation: SlopeFoundationResult;
  ghost?: boolean;
  valid?: boolean;
}

/**
 * Automatic concrete slope foundation (zócalo/zapata) that drops from the level
 * building base down below the lowest corner of the sloped terrain.
 */
function FoundationPlinth({
  widthM,
  depthM,
  foundation,
  ghost = false,
  valid = true,
}: FoundationPlinthProps) {
  const h = Math.max(0.35, foundation.plinthHeightM);
  return (
    <mesh position={[0, -h * 0.5, 0]} castShadow={!ghost} receiveShadow>
      <boxGeometry args={[widthM + 0.4, h, depthM + 0.4]} />
      <meshStandardMaterial
        color={ghost ? (valid ? "#7dd3fc" : "#fca5a5") : "#64748b"}
        roughness={0.92}
        metalness={0.05}
        transparent={ghost}
        opacity={ghost ? 0.45 : 1}
      />
    </mesh>
  );
}

interface PlacedBuildingItemProps {
  building: PlacedBuilding;
  asset: ImportedModelAsset | undefined;
  terrain: TerrainGridResponse | null;
  selected: boolean;
  onSelect: (id: string) => void;
}

export function PlacedBuildingItem({
  building,
  asset,
  terrain,
  selected,
  onSelect,
}: PlacedBuildingItemProps) {
  if (!asset) return null;

  const pos = farmToScene(
    building.worldX,
    building.worldY,
    building.foundation.baseElevationM,
    terrain
  );
  const roleMeta = BUILDING_ROLES[building.role];
  const radiusM = Math.max(building.irrigationRadiusM, building.greenhouseRadiusM);

  const handleClick = (evt: ThreeEvent<MouseEvent>) => {
    evt.stopPropagation();
    onSelect(building.instanceId);
  };

  return (
    <group position={pos} rotation={[0, building.rotationY, 0]} onClick={handleClick}>
      <FoundationPlinth
        widthM={building.metrics.widthM}
        depthM={building.metrics.depthM}
        foundation={building.foundation}
      />
      <ModelBody asset={asset} />

      {selected && (
        <>
          <lineSegments position={[0, building.metrics.heightM * 0.5, 0]}>
            <edgesGeometry
              args={[
                new THREE.BoxGeometry(
                  building.metrics.widthM + 0.5,
                  building.metrics.heightM + 0.4,
                  building.metrics.depthM + 0.5
                ),
              ]}
            />
            <lineBasicMaterial color={roleMeta.accentHex} />
          </lineSegments>

          {radiusM > 0 && (
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25, 0]}>
              <ringGeometry args={[radiusM - 0.5, radiusM, 48]} />
              <meshBasicMaterial color={roleMeta.accentHex} transparent opacity={0.7} />
            </mesh>
          )}
        </>
      )}
    </group>
  );
}

interface GhostPlacementPreviewProps {
  asset: ImportedModelAsset;
  worldX: number;
  worldY: number;
  rotationY: number;
  foundation: SlopeFoundationResult;
  valid: boolean;
  terrain: TerrainGridResponse | null;
}

export function GhostPlacementPreview({
  asset,
  worldX,
  worldY,
  rotationY,
  foundation,
  valid,
  terrain,
}: GhostPlacementPreviewProps) {
  const pos = farmToScene(worldX, worldY, foundation.baseElevationM, terrain);
  return (
    <group position={pos} rotation={[0, rotationY, 0]}>
      <FoundationPlinth
        widthM={asset.metrics.widthM}
        depthM={asset.metrics.depthM}
        foundation={foundation}
        ghost
        valid={valid}
      />
      <ModelBody asset={asset} ghost valid={valid} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <ringGeometry
          args={[
            Math.max(asset.metrics.widthM, asset.metrics.depthM) * 0.55,
            Math.max(asset.metrics.widthM, asset.metrics.depthM) * 0.62,
            32,
          ]}
        />
        <meshBasicMaterial color={valid ? "#38bdf8" : "#f87171"} transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

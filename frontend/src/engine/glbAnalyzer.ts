import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  CONCRETE_FOUNDATION_COST_PER_M3,
  classifyMaterial,
} from "./materialCatalog";
import type {
  BuildingRole,
  ImportedModelAsset,
  MaterialTakeoffItem,
  ModelMetrics,
  SlopeFoundationResult,
} from "../types/farm";

const loader = new GLTFLoader();

/**
 * Normalizes a loaded Three.js Object3D so that:
 * - Scale remains 1:1 (1 unit = 1 real meter)
 * - Optional Z-up (CAD) -> Y-up (Three.js) conversion is applied
 * - Horizontal center sits at (X = 0, Z = 0) and lowest vertex sits at Y = 0
 */
export function normalizeModelRoot(root: THREE.Object3D, zUp: boolean): THREE.Group {
  const wrapper = new THREE.Group();
  const inner = root.clone(true);

  if (zUp) {
    inner.rotation.x = -Math.PI / 2;
  }

  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const center = new THREE.Vector3();
  box.getCenter(center);

  inner.position.x -= center.x;
  inner.position.z -= center.z;
  inner.position.y -= box.min.y;

  inner.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });

  wrapper.add(inner);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Analyzes any Three.js Object3D (loaded from IngeTrazo .glb/.gltf or reference box)
 * to extract exact real-world dimensions, surface area per material, mesh volume (m³),
 * structural durability, and construction budget.
 */
export function analyzeObject3D(root: THREE.Object3D): ModelMetrics {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);

  const widthM = Math.max(0.1, Number(size.x.toFixed(2)));
  const heightM = Math.max(0.1, Number(size.y.toFixed(2)));
  const depthM = Math.max(0.1, Number(size.z.toFixed(2)));
  const footprintM2 = Number((widthM * depthM).toFixed(2));
  const boundingVolumeM3 = widthM * heightM * depthM;

  let triangleCount = 0;
  let meshCount = 0;
  let totalSurfaceArea = 0;
  let signedVolumeSum = 0;

  const matBuckets = new Map<
    string,
    {
      rawName: string;
      areaM2: number;
      pbr?: { metalness?: number; roughness?: number; opacity?: number; transparent?: boolean };
    }
  >();

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const edge1 = new THREE.Vector3();
  const edge2 = new THREE.Vector3();
  const cross = new THREE.Vector3();

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const geom = mesh.geometry as THREE.BufferGeometry | undefined;
    if (!geom) return;
    const pos = geom.getAttribute("position");
    if (!pos) return;

    meshCount += 1;
    const index = geom.getIndex();
    const triTotal = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    triangleCount += triTotal;

    const matRef = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const rawName = (matRef && "name" in matRef && matRef.name) || mesh.name || "Material_CAD";
    const std = matRef as THREE.MeshStandardMaterial | undefined;
    const pbr = std
      ? {
          metalness: typeof std.metalness === "number" ? std.metalness : undefined,
          roughness: typeof std.roughness === "number" ? std.roughness : undefined,
          opacity: typeof std.opacity === "number" ? std.opacity : undefined,
          transparent: Boolean(std.transparent),
        }
      : undefined;

    let meshArea = 0;
    for (let t = 0; t < triTotal; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

      vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
      vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
      vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

      edge1.subVectors(vB, vA);
      edge2.subVectors(vC, vA);
      cross.crossVectors(edge1, edge2);
      meshArea += cross.length() * 0.5;

      // Signed tetrahedron volume relative to origin (for closed meshes)
      signedVolumeSum += vA.dot(cross.crossVectors(vB, vC)) / 6.0;
    }

    totalSurfaceArea += meshArea;
    const existing = matBuckets.get(rawName);
    if (existing) {
      existing.areaM2 += meshArea;
    } else {
      matBuckets.set(rawName, { rawName, areaM2: meshArea, pbr });
    }
  });

  const absSignedVol = Math.abs(signedVolumeSum);
  // If mesh is closed/valid, signed volume sits within reasonable bounds of bounding box
  const volumeM3 =
    absSignedVol > boundingVolumeM3 * 0.08 && absSignedVol <= boundingVolumeM3 * 1.15
      ? Number(absSignedVol.toFixed(2))
      : Number((boundingVolumeM3 * 0.65).toFixed(2));

  const materials: MaterialTakeoffItem[] = [];
  let structureCost = 0;
  let weightedDurability = 0;
  let glassArea = 0;
  let concreteArea = 0;

  for (const bucket of matBuckets.values()) {
    const spec = classifyMaterial(bucket.rawName, bucket.pbr);
    const area = Number(bucket.areaM2.toFixed(2));
    const subtotal = Number((area * spec.costPerM2).toFixed(2));
    structureCost += subtotal;
    weightedDurability += spec.durability * area;
    if (spec.category === "glass") glassArea += area;
    if (spec.category === "concrete" || spec.category === "stone") concreteArea += area;

    materials.push({
      rawName: bucket.rawName,
      category: spec.category,
      categoryLabel: spec.label,
      areaM2: area,
      unitCostPerM2: spec.costPerM2,
      subtotalCost: subtotal,
      durability: spec.durability,
      swatchHex: spec.swatchHex,
    });
  }

  materials.sort((a, b) => b.areaM2 - a.areaM2);
  const safeArea = Math.max(0.01, totalSurfaceArea);

  return {
    widthM,
    depthM,
    heightM,
    footprintM2,
    surfaceAreaM2: Number(totalSurfaceArea.toFixed(2)),
    volumeM3,
    triangleCount,
    meshCount,
    materials,
    structureCost: Math.max(40, Math.round(structureCost * 0.35)),
    durabilityScore: Math.round(weightedDurability / safeArea),
    glassRatio: Number((glassArea / safeArea).toFixed(2)),
    concreteRatio: Number((concreteArea / safeArea).toFixed(2)),
  };
}

/**
 * Suggests a sensible default BuildingRole from file name or material ratios.
 */
export function suggestRoleFromModel(fileName: string, metrics: ModelMetrics): BuildingRole {
  const lower = fileName.toLowerCase();
  if (lower.includes("silo") || lower.includes("torre")) return "silo";
  if (lower.includes("invern") || lower.includes("greenhouse") || metrics.glassRatio >= 0.32) {
    return "greenhouse";
  }
  if (lower.includes("granero") || lower.includes("barn") || lower.includes("galpon") || lower.includes("bodega")) {
    return "barn";
  }
  if (lower.includes("casa") || lower.includes("house") || lower.includes("oficina")) return "house";
  if (lower.includes("reserv") || lower.includes("tanque") || lower.includes("bomba") || lower.includes("agua")) {
    return "reservoir";
  }
  if (lower.includes("terreno") || lower.includes("puente") || lower.includes("muro") || lower.includes("camino")) {
    return "terrain";
  }
  if (metrics.heightM > Math.max(metrics.widthM, metrics.depthM) * 1.45) return "silo";
  return "custom";
}

/**
 * Computes the automatic concrete foundation plinth (zócalo/zapata) required
 * to seat a 1:1 model horizontally on sloped DEM terrain.
 */
export function computeSlopeFoundation(
  worldX: number,
  worldY: number,
  widthM: number,
  depthM: number,
  rotationYRad: number,
  sampleElevation: (wx: number, wy: number) => number
): SlopeFoundationResult {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  const cos = Math.cos(rotationYRad);
  const sin = Math.sin(rotationYRad);

  const localOffsets: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
    [0, 0],
  ];

  const elevs = localOffsets.map(([lx, lz]) => {
    const wx = worldX + lx * cos - lz * sin;
    const wy = worldY + lx * sin + lz * cos;
    return sampleElevation(wx, wy);
  });

  const minZ = Math.min(...elevs);
  const maxZ = Math.max(...elevs);
  const avgZ = elevs.reduce((a, b) => a + b, 0) / elevs.length;
  const diag = Math.max(0.5, Math.hypot(widthM, depthM));
  const slopePct = Number((((maxZ - minZ) / diag) * 100).toFixed(1));

  // Seat building flush with the highest terrain point; concrete plinth extends down below lowest point
  const embedmentM = 0.35;
  const baseElevationM = Number(maxZ.toFixed(2));
  const plinthHeightM = Number((maxZ - minZ + embedmentM).toFixed(2));
  const avgFillDepthM = Math.max(embedmentM, maxZ - avgZ + embedmentM);
  const concreteVolumeM3 = Number((widthM * depthM * avgFillDepthM).toFixed(2));
  const foundationCost = Math.round(concreteVolumeM3 * CONCRETE_FOUNDATION_COST_PER_M3 * 0.25);

  return {
    baseElevationM,
    minGroundElevationM: Number(minZ.toFixed(2)),
    maxGroundElevationM: Number(maxZ.toFixed(2)),
    slopePct,
    plinthHeightM,
    concreteVolumeM3,
    foundationCost,
  };
}

/**
 * Computes gameplay bonuses from an asset's role and real geometry metrics.
 */
export function computeRoleGameplayBonuses(role: BuildingRole, metrics: ModelMetrics): {
  storageBonus: number;
  irrigationRadiusM: number;
  greenhouseRadiusM: number;
} {
  switch (role) {
    case "barn":
      return {
        storageBonus: Math.max(25, Math.round(metrics.volumeM3 * 1.4)),
        irrigationRadiusM: 0,
        greenhouseRadiusM: 0,
      };
    case "silo":
      return {
        storageBonus: Math.max(40, Math.round(metrics.volumeM3 * 2.5)),
        irrigationRadiusM: 0,
        greenhouseRadiusM: 0,
      };
    case "greenhouse":
      return {
        storageBonus: 0,
        irrigationRadiusM: 0,
        greenhouseRadiusM: Number(
          Math.max(12, Math.sqrt(metrics.footprintM2) * (1.8 + metrics.glassRatio)).toFixed(1)
        ),
      };
    case "reservoir":
      return {
        storageBonus: 0,
        irrigationRadiusM: Number(Math.max(16, Math.cbrt(metrics.volumeM3) * 5.2).toFixed(1)),
        greenhouseRadiusM: 0,
      };
    default:
      return { storageBonus: 0, irrigationRadiusM: 0, greenhouseRadiusM: 0 };
  }
}

/**
 * Parses a user-uploaded .glb / .gltf File directly in the browser and returns
 * a fully analyzed ImportedModelAsset ready for role confirmation & 3D placement.
 */
export async function importGlbFile(file: File, zUp = false): Promise<ImportedModelAsset> {
  const buffer = await file.arrayBuffer();
  const objectUrl = URL.createObjectURL(file);

  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      "",
      (parsed) => resolve(parsed),
      (err) => reject(err)
    );
  });

  const normalized = normalizeModelRoot(gltf.scene, zUp);
  const metrics = analyzeObject3D(normalized);
  const cleanName = file.name.replace(/\.(glb|gltf)$/i, "");
  const role = suggestRoleFromModel(file.name, metrics);

  return {
    id: `glb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    fileName: file.name,
    sourceKind: "uploaded_glb",
    url: objectUrl,
    zUp,
    role,
    metrics,
  };
}

/**
 * Loads a .glb / .gltf file listed in public/mis-modelos/manifest.json.
 */
export async function loadManifestGlbAsset(entry: {
  id: string;
  name: string;
  file: string;
  defaultRole?: BuildingRole;
  zUp?: boolean;
}): Promise<ImportedModelAsset> {
  const url = `./mis-modelos/${entry.file}`;
  const gltf = await loader.loadAsync(url);
  const zUp = Boolean(entry.zUp);
  const normalized = normalizeModelRoot(gltf.scene, zUp);
  const metrics = analyzeObject3D(normalized);
  const role = entry.defaultRole ?? suggestRoleFromModel(entry.file, metrics);

  return {
    id: entry.id,
    name: entry.name,
    fileName: entry.file,
    sourceKind: "manifest_glb",
    url,
    zUp,
    role,
    metrics,
  };
}

/**
 * Creates a simple geometric reference test box (strictly for testing placement,
 * slope foundations, and metrado math before the user loads their real IngeTrazo models).
 */
export function createReferenceTestBox(params: {
  id: string;
  name: string;
  w: number;
  h: number;
  d: number;
  materialName: string;
  color: string;
  role: BuildingRole;
}): ImportedModelAsset {
  const geom = new THREE.BoxGeometry(params.w, params.h, params.d);
  const mat = new THREE.MeshStandardMaterial({ name: params.materialName, color: params.color });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.y = params.h * 0.5;
  const metrics = analyzeObject3D(mesh);
  geom.dispose();
  mat.dispose();

  return {
    id: params.id,
    name: params.name,
    fileName: `${params.id} (caja de prueba)`,
    sourceKind: "reference_box",
    referenceBoxDims: { w: params.w, h: params.h, d: params.d, color: params.color },
    zUp: false,
    role: params.role,
    metrics,
  };
}

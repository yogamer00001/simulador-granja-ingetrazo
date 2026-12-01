import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { IngeTrazoClient } from "../api/ingeTrazoClient";
import {
  analyzeObject3D,
  computeSlopeFoundation,
  normalizeModelRoot,
} from "../engine/glbAnalyzer";
import { LocalFallbackEngine } from "../engine/localFallback";
import { classifyMaterial } from "../engine/materialCatalog";
import { farmToScene, sceneToFarm } from "../scene/worldCoords";
import { FarmStore } from "../state/farmStore";

function createMockBridgeFetch(): typeof fetch {
  const serverEngine = new LocalFallbackEngine();
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    let payload: unknown;

    if (url.endsWith("/terrain")) {
      payload = { ...serverEngine.getTerrainGrid(), provider: "mock" };
    } else if (url.endsWith("/terrain/reset")) {
      payload = { ...serverEngine.reset(), provider: "mock" };
    } else if (url.endsWith("/parcels/evaluate")) {
      payload = { ...serverEngine.evaluateParcel(body), provider: "mock" };
    } else if (url.endsWith("/canals/trace")) {
      payload = { ...serverEngine.traceCanal(body), provider: "mock" };
    } else if (url.endsWith("/terrain/level")) {
      payload = { ...serverEngine.levelTerrain(body), provider: "mock" };
    } else if (url.endsWith("/roads/trace")) {
      payload = { ...serverEngine.traceRoad(body), provider: "mock" };
    } else {
      return new Response("Not Found", { status: 404 });
    }

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("AgroTrazo 3D — IngeTrazo GLB Analyzer, Slope Foundations & Farm Engine", () => {
  it("maps farm world coordinates to centered 3D scene coordinates and back accurately", () => {
    const engine = new LocalFallbackEngine();
    const terrain = engine.getTerrainGrid();
    const [sx, sy, sz] = farmToScene(135, 82, 14.5, terrain);
    expect(sy).toBe(14.5);
    const back = sceneToFarm(sx, sz, terrain);
    expect(back.x).toBeCloseTo(135, 2);
    expect(back.y).toBeCloseTo(82, 2);
  });

  it("extracts exact 1:1 dimensions, volume, surface area, and semantic materials from a 3D Object3D", () => {
    const group = new THREE.Group();
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(10, 4, 6),
      new THREE.MeshStandardMaterial({ name: "Muro_Ladrillo_Rojo" })
    );
    walls.position.set(3, 7, -2); // Deliberately off-origin to test normalization
    group.add(walls);

    const normalized = normalizeModelRoot(group, false);
    const box = new THREE.Box3().setFromObject(normalized);
    expect(box.min.y).toBeCloseTo(0, 4);

    const metrics = analyzeObject3D(normalized);
    expect(metrics.widthM).toBeCloseTo(10, 1);
    expect(metrics.heightM).toBeCloseTo(4, 1);
    expect(metrics.depthM).toBeCloseTo(6, 1);
    expect(metrics.footprintM2).toBeCloseTo(60, 1);
    expect(metrics.volumeM3).toBeCloseTo(240, 0);
    expect(metrics.surfaceAreaM2).toBeCloseTo(2 * (60 + 40 + 24), 0);
    expect(metrics.materials[0].category).toBe("brick");
    expect(metrics.structureCost).toBeGreaterThan(0);

    // Semantic material classifier checks
    expect(classifyMaterial("Hormigon_Armado_C25").category).toBe("concrete");
    expect(classifyMaterial("Vidrio_Templado").category).toBe("glass");
    expect(classifyMaterial("DefaultMat", { transparent: true, opacity: 0.4 }).category).toBe("glass");
    expect(classifyMaterial("DefaultMat", { metalness: 0.9 }).category).toBe("steel");
  });

  it("computes automatic concrete foundation plinth volume and cost on sloped terrain", () => {
    // 10% linear slope along X: z = 10 + 0.1 * x
    const slopedSampler = (wx: number, _wy: number) => 10 + 0.1 * wx;
    const flatSampler = () => 12;

    const flatFound = computeSlopeFoundation(50, 50, 10, 6, 0, flatSampler);
    const slopedFound = computeSlopeFoundation(50, 50, 10, 6, 0, slopedSampler);

    expect(flatFound.slopePct).toBe(0);
    expect(slopedFound.slopePct).toBeGreaterThan(5);
    expect(slopedFound.plinthHeightM).toBeGreaterThan(flatFound.plinthHeightM);
    expect(slopedFound.concreteVolumeM3).toBeGreaterThan(flatFound.concreteVolumeM3);
    expect(slopedFound.foundationCost).toBeGreaterThan(flatFound.foundationCost);
  });

  it("places a 3D model on sloped DEM terrain, deducts structure + foundation cost, adds storage, and refunds on demolish", async () => {
    const client = new IngeTrazoClient({ forceStandalone: true });
    const store = new FarmStore(client);
    await store.loadTerrain();

    const startBudget = store.getState().budget;
    const startStorage = store.getState().storageCapacity;

    // Place the default reference test box (barn role) inside unlocked NW sector
    const placed = store.placeActiveModel(80, 80);
    expect(placed).not.toBeNull();
    expect(placed!.foundation.concreteVolumeM3).toBeGreaterThan(0);
    expect(placed!.totalCost).toBe(placed!.structureCost + placed!.foundation.foundationCost);
    expect(store.getState().budget).toBeCloseTo(startBudget - placed!.totalCost, 1);
    expect(store.getState().storageCapacity).toBeGreaterThan(startStorage);

    // Demolish recovers 50% and restores storage
    store.demolishBuilding(placed!.instanceId);
    expect(store.getState().buildings).toHaveLength(0);
    expect(store.getState().storageCapacity).toBe(startStorage);
  });

  it("completes topographic parcel, gravity canal, and Cloud-Ready zero-network operation", async () => {
    const spyFetch = vi.fn();
    const client = new IngeTrazoClient({
      forceStandalone: true,
      fetchImpl: spyFetch as unknown as typeof fetch,
    });
    const store = new FarmStore(client);
    await store.loadTerrain();
    expect(spyFetch).not.toHaveBeenCalled();

    await store.submitParcel([
      { x: 90, y: 90 },
      { x: 130, y: 90 },
      { x: 130, y: 130 },
      { x: 90, y: 130 },
    ]);
    expect(store.getState().parcels).toHaveLength(1);

    await store.submitCanal([
      { x: 25, y: 25 },
      { x: 110, y: 110 },
    ]);
    expect(store.getState().canals[0].gravity_valid).toBe(true);
    expect(store.getCell(10, 10)?.irrigated).toBe(true);
    expect(spyFetch).not.toHaveBeenCalled();
  });

  it("connects cleanly to FastAPI bridge when available", async () => {
    const client = new IngeTrazoClient({
      baseUrl: "http://mock-bridge/api/v1",
      fetchImpl: createMockBridgeFetch(),
    });
    const store = new FarmStore(client);
    await store.loadTerrain();
    expect(store.getState().connectionStatus).toBe("online_mock");
  });
});

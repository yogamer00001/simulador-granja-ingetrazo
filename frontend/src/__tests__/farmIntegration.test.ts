import { describe, expect, it, vi } from "vitest";
import { IngeTrazoClient } from "../api/ingeTrazoClient";
import { LocalFallbackEngine } from "../engine/localFallback";
import { isoToWorld, worldToIso } from "../engine/isometric";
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

describe("AgroTrazo Full Integration (API + Standalone Cloud-Ready + Farm Economy)", () => {
  it("projects world coordinates to isometric space and back accurately", () => {
    const iso = worldToIso(125, 85, 14.5, 10);
    const back = isoToWorld(iso.x, iso.y, 14.5, 10);
    expect(back.x).toBeCloseTo(125, 3);
    expect(back.y).toBeCloseTo(85, 3);
  });

  it("sends a parcel polygon to IngeTrazo Bridge and updates terrain cells in FarmStore", async () => {
    const fetchMock = createMockBridgeFetch();
    const client = new IngeTrazoClient({
      baseUrl: "http://mock-bridge/api/v1",
      fetchImpl: fetchMock,
    });
    const store = new FarmStore(client);

    await store.loadTerrain();
    expect(store.getState().connectionStatus).toBe("online_mock");
    expect(store.getState().terrain?.cells.length).toBe(576);

    await store.submitParcel([
      { x: 90, y: 90 },
      { x: 130, y: 90 },
      { x: 130, y: 130 },
      { x: 90, y: 130 },
    ]);

    const state = store.getState();
    expect(state.parcels).toHaveLength(1);
    const parcel = state.parcels[0];
    expect(parcel.is_valid).toBe(true);
    expect(parcel.area_m2).toBeCloseTo(1600, 0);
    expect(store.getCell(10, 10)?.parcel_id).toBe(parcel.parcel_id);
  });

  it("completes full cycle: level terrain, parcel, gravity canal, seed shop, plant, grow, and harvest with visual effects", async () => {
    const client = new IngeTrazoClient({
      baseUrl: "http://mock-bridge/api/v1",
      fetchImpl: createMockBridgeFetch(),
    });
    const store = new FarmStore(client);
    const effects: string[] = [];
    store.onVisualEffect((evt) => effects.push(evt.kind));

    await store.loadTerrain();

    // 1. Level area to 13.0 m
    await store.submitLevelTerrain(
      [
        { x: 90, y: 90 },
        { x: 130, y: 90 },
        { x: 130, y: 130 },
        { x: 90, y: 130 },
      ],
      13.0
    );
    expect(store.getCell(10, 10)?.elevation).toBeCloseTo(13.0, 1);
    expect(effects).toContain("level");

    // 2. Parcel and gravity irrigation canal
    await store.submitParcel([
      { x: 90, y: 90 },
      { x: 130, y: 90 },
      { x: 130, y: 130 },
      { x: 90, y: 130 },
    ]);
    await store.submitCanal([
      { x: 25, y: 25 },
      { x: 105, y: 105 },
    ]);
    expect(store.getState().canals[0].gravity_valid).toBe(true);
    expect(store.getCell(10, 10)?.irrigated).toBe(true);
    expect(effects).toContain("canal");

    // 3. Buy a pack of 5 Tomato seeds in the Seed Shop and plant one
    const initialStock = store.getState().seedInventory.tomato;
    expect(store.buySeeds("tomato", 5)).toBe(true);
    expect(store.getState().seedInventory.tomato).toBe(initialStock + 5);

    store.setSelectedCrop("tomato");
    expect(store.plantCrop(10, 10)).toBe(true);
    expect(store.getState().seedInventory.tomato).toBe(initialStock + 4);

    // 4. Advance simulation until mature (stage 3)
    for (let i = 0; i < 24; i++) {
      store.stepSimulation(1.0);
    }
    expect(store.getState().crops.get("10,10")?.stage).toBe(3);

    // 5. Harvest and confirm payout & harvest particles
    const before = store.getState().budget;
    const payout = store.harvestCell(10, 10);
    expect(payout).toBeGreaterThan(200);
    expect(store.getState().budget).toBeGreaterThan(before);
    expect(effects).toContain("harvest");
  });

  it("supports land sector expansion and crop wilting under dry stress", async () => {
    const client = new IngeTrazoClient({ forceStandalone: true });
    const store = new FarmStore(client);
    await store.loadTerrain();

    // Sector NE starts locked
    expect(store.isCellUnlocked(18, 5)).toBe(false);
    expect(store.unlockSector("sector-ne")).toBe(true);
    expect(store.isCellUnlocked(18, 5)).toBe(true);

    // Dry high-elevation leveled tile without irrigation -> tomato wilts (stage 4)
    await store.submitLevelTerrain(
      [
        { x: 180, y: 40 },
        { x: 210, y: 40 },
        { x: 210, y: 70 },
        { x: 180, y: 70 },
      ],
      18.0
    );
    await store.submitParcel([
      { x: 180, y: 40 },
      { x: 210, y: 40 },
      { x: 210, y: 70 },
      { x: 180, y: 70 },
    ]);
    store.setSelectedCrop("tomato");
    expect(store.plantCrop(19, 5)).toBe(true);

    // Force dry ticks
    for (let i = 0; i < 20; i++) {
      store.stepSimulation(1.0);
    }
    expect(store.getState().crops.get("19,5")?.stage).toBe(4);
    // Harvesting wilted crop clears it with 0 payout
    expect(store.harvestCell(19, 5)).toBe(0);
    expect(store.getState().crops.has("19,5")).toBe(false);
  });

  it("operates 100% Cloud-Ready in standalone mode with zero external network calls", async () => {
    const spyFetch = vi.fn();
    const client = new IngeTrazoClient({
      forceStandalone: true,
      fetchImpl: spyFetch as unknown as typeof fetch,
    });
    const store = new FarmStore(client);

    await store.loadTerrain();
    expect(spyFetch).not.toHaveBeenCalled();
    expect(store.getState().connectionStatus).toBe("offline_fallback");
    expect(store.getState().terrain?.contours.length).toBeGreaterThan(5);

    // Self-intersecting polygon is rejected locally too
    await store.submitParcel([
      { x: 60, y: 60 },
      { x: 100, y: 100 },
      { x: 100, y: 60 },
      { x: 60, y: 100 },
    ]);
    expect(store.getState().parcels).toHaveLength(0);
    expect(spyFetch).not.toHaveBeenCalled();
  });
});

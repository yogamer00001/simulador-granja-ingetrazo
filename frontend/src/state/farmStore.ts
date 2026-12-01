import { IngeTrazoClient, mapProviderToStatus } from "../api/ingeTrazoClient";
import {
  computeRoleGameplayBonuses,
  computeSlopeFoundation,
  createReferenceTestBox,
  importGlbFile,
  loadManifestGlbAsset,
} from "../engine/glbAnalyzer";
import {
  BUILDING_ROLES,
  CROP_SPECS,
  WEATHER_CATALOG,
  type BuildingRole,
  type CameraPreset,
  type CropInstance,
  type CropType,
  type FarmState,
  type ImportedModelAsset,
  type LandSector,
  type LayerToggles,
  type PlacedBuilding,
  type Point2D,
  type SlopeFoundationResult,
  type TerrainCell,
  type ToolMode,
  type WeatherType,
} from "../types/farm";

export type StateListener = (state: FarmState) => void;

const WEATHER_CYCLE: WeatherType[] = ["sunny", "cloudy", "rainy", "sunny", "dry", "cloudy"];

function createInitialSectors(): LandSector[] {
  return [
    {
      id: "sector-nw",
      name: "Manantial y Meseta Central",
      description: "Terreno inicial con naciente de agua natural y suave pendiente.",
      minGx: 0,
      maxGx: 15,
      minGy: 0,
      maxGy: 15,
      cost: 0,
      unlocked: true,
    },
    {
      id: "sector-ne",
      name: "Ladera del Sol (Este)",
      description: "Lomas orientadas al sol, excelentes para viñedos y construcciones en ladera.",
      minGx: 16,
      maxGx: 23,
      minGy: 0,
      maxGy: 15,
      cost: 850,
      unlocked: false,
    },
    {
      id: "sector-sw",
      name: "Vega Fértil (Sur)",
      description: "Suelo aluvial de baja pendiente, ideal para parcelas amplias e invernaderos.",
      minGx: 0,
      maxGx: 15,
      minGy: 16,
      maxGy: 23,
      cost: 1100,
      unlocked: false,
    },
    {
      id: "sector-se",
      name: "Valle Bajo (Sureste)",
      description: "Extensa planicie lista para gran irrigación gravitacional.",
      minGx: 16,
      maxGx: 23,
      minGy: 16,
      maxGy: 23,
      cost: 1500,
      unlocked: false,
    },
  ];
}

function createInitialSeedInventory(): Record<CropType, number> {
  return {
    wheat: 8,
    corn: 4,
    sunflower: 2,
    vineyard: 2,
    tomato: 1,
  };
}

/**
 * Only simple geometric reference boxes strictly for testing placement,
 * automatic slope foundations, and metrado math until the user imports
 * their own IngeTrazo .glb / .gltf models.
 */
function createReferenceBoxes(): ImportedModelAsset[] {
  return [
    createReferenceTestBox({
      id: "ref-box-8x4x6",
      name: "Caja Referencia 8×6×4m",
      w: 8,
      h: 4,
      d: 6,
      materialName: "Ladrillo_Referencia",
      color: "#c27849",
      role: "barn",
    }),
    createReferenceTestBox({
      id: "ref-box-5x9x5",
      name: "Caja Referencia 5×5×9m",
      w: 5,
      h: 9,
      d: 5,
      materialName: "Concreto_Referencia",
      color: "#94a3b8",
      role: "silo",
    }),
  ];
}

export class FarmStore {
  private state: FarmState;
  private listeners = new Set<StateListener>();
  private cellLookup = new Map<string, TerrainCell>();
  private tickAccumulator = 0;
  private toastSeq = 1;
  private buildingSeq = 1;
  private lastWeatherDay = 1;
  private uploadedFiles = new Map<string, File>();

  constructor(private readonly client: IngeTrazoClient) {
    const initialRefs = createReferenceBoxes();
    this.state = {
      terrain: null,
      parcels: [],
      canals: [],
      roads: [],
      crops: new Map(),
      seedInventory: createInitialSeedInventory(),
      sectors: createInitialSectors(),
      modelLibrary: initialRefs,
      activeAssetId: initialRefs[0]?.id ?? null,
      pendingImportAsset: null,
      buildings: [],
      selectedBuildingId: null,
      placementRotationDeg: 0,
      snapToGrid: true,
      cameraPreset: "isometric",
      cameraPresetNonce: 0,
      budget: 5000,
      totalRevenue: 0,
      harvestCount: 0,
      storageCapacity: 50,
      day: 1,
      weather: "sunny",
      simSpeed: 1,
      activeTool: "place_model",
      selectedCrop: "wheat",
      targetElevationM: 14.0,
      draftPoints: [],
      hoveredCell: null,
      hoveredWorld: null,
      layers: {
        contours: true,
        slopeMap: false,
        irrigation: true,
        grid: true,
      },
      activeModal: "none",
      reportExpanded: true,
      connectionStatus: "connecting",
      isCalculating: false,
      calculatingLabel: "",
      lastReport: null,
      toasts: [],
    };
  }

  getState(): FarmState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    // Shallow-clone top-level object so React useSyncExternalStore detects every update
    this.state = { ...this.state };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private rebuildCellLookup(): void {
    this.cellLookup.clear();
    if (!this.state.terrain) return;
    for (const cell of this.state.terrain.cells) {
      this.cellLookup.set(`${cell.gx},${cell.gy}`, cell);
    }
  }

  getCell(gx: number, gy: number): TerrainCell | null {
    return this.cellLookup.get(`${gx},${gy}`) ?? null;
  }

  /**
   * Bilinearly samples the exact DEM terrain elevation (in meters) at any
   * continuous world coordinate (wx, wy) in meters.
   */
  sampleElevationAtWorld(wx: number, wy: number): number {
    const terrain = this.state.terrain;
    if (!terrain) return 10;
    const cs = terrain.cell_size_m;
    const fx = Math.max(0, Math.min(terrain.width - 1.001, wx / cs - 0.5));
    const fy = Math.max(0, Math.min(terrain.height - 1.001, wy / cs - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(terrain.width - 1, x0 + 1);
    const y1 = Math.min(terrain.height - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;

    const z00 = this.getCell(x0, y0)?.elevation ?? terrain.min_elevation;
    const z10 = this.getCell(x1, y0)?.elevation ?? z00;
    const z01 = this.getCell(x0, y1)?.elevation ?? z00;
    const z11 = this.getCell(x1, y1)?.elevation ?? z00;
    const z0 = z00 + (z10 - z00) * tx;
    const z1 = z01 + (z11 - z01) * tx;
    return Number((z0 + (z1 - z0) * ty).toFixed(2));
  }

  isCellUnlocked(gx: number, gy: number): boolean {
    const sector = this.state.sectors.find(
      (s) => gx >= s.minGx && gx <= s.maxGx && gy >= s.minGy && gy <= s.maxGy
    );
    return sector ? sector.unlocked : false;
  }

  getSectorForCell(gx: number, gy: number): LandSector | null {
    return (
      this.state.sectors.find(
        (s) => gx >= s.minGx && gx <= s.maxGx && gy >= s.minGy && gy <= s.maxGy
      ) ?? null
    );
  }

  private areWorldPointsUnlocked(pts: Point2D[]): boolean {
    const cellSize = this.state.terrain?.cell_size_m ?? 10;
    for (const pt of pts) {
      const gx = Math.max(0, Math.min(23, Math.floor(pt.x / cellSize)));
      const gy = Math.max(0, Math.min(23, Math.floor(pt.y / cellSize)));
      if (!this.isCellUnlocked(gx, gy)) return false;
    }
    return true;
  }

  pushToast(level: "info" | "success" | "warning" | "error", text: string): void {
    const id = `toast-${this.toastSeq++}`;
    this.state.toasts = [...this.state.toasts.slice(-3), { id, level, text }];
    this.emit();
    setTimeout(() => {
      this.state.toasts = this.state.toasts.filter((t) => t.id !== id);
      this.emit();
    }, 4200);
  }

  setTool(tool: ToolMode): void {
    this.state.activeTool = tool;
    this.state.draftPoints = [];
    if (tool !== "inspect") {
      this.state.selectedBuildingId = null;
    }
    this.emit();
  }

  setSelectedCrop(crop: CropType): void {
    this.state.selectedCrop = crop;
    this.emit();
  }

  setTargetElevation(elev: number): void {
    this.state.targetElevationM = Number(elev.toFixed(1));
    this.emit();
  }

  setSimSpeed(speed: 0 | 1 | 2): void {
    this.state.simSpeed = speed;
    this.emit();
  }

  setCameraPreset(preset: CameraPreset): void {
    this.state.cameraPreset = preset;
    this.state.cameraPresetNonce += 1;
    this.emit();
  }

  toggleSnapToGrid(): void {
    this.state.snapToGrid = !this.state.snapToGrid;
    this.emit();
  }

  rotatePlacement(deltaDeg = 45): void {
    this.state.placementRotationDeg = (this.state.placementRotationDeg + deltaDeg + 360) % 360;
    this.emit();
  }

  setModal(modal: FarmState["activeModal"]): void {
    this.state.activeModal = this.state.activeModal === modal ? "none" : modal;
    if (this.state.activeModal === "none") {
      this.state.pendingImportAsset = null;
    }
    this.emit();
  }

  toggleReport(): void {
    this.state.reportExpanded = !this.state.reportExpanded;
    this.emit();
  }

  toggleLayer(layer: keyof LayerToggles): void {
    this.state.layers = {
      ...this.state.layers,
      [layer]: !this.state.layers[layer],
    };
    this.emit();
  }

  setHover(cell: TerrainCell | null, world: Point2D | null): void {
    if (
      this.state.hoveredCell?.gx === cell?.gx &&
      this.state.hoveredCell?.gy === cell?.gy &&
      this.state.hoveredWorld?.x === world?.x &&
      this.state.hoveredWorld?.y === world?.y
    ) {
      return;
    }
    this.state.hoveredCell = cell;
    this.state.hoveredWorld = world;
    this.emit();
  }

  addDraftPoint(pt: Point2D): void {
    if (!this.areWorldPointsUnlocked([pt])) {
      this.pushToast(
        "warning",
        "Sector bloqueado: adquiere la expansión de terreno primero."
      );
      return;
    }
    this.state.draftPoints = [...this.state.draftPoints, pt];
    this.emit();
  }

  undoDraftPoint(): void {
    if (this.state.draftPoints.length === 0) return;
    this.state.draftPoints = this.state.draftPoints.slice(0, -1);
    this.emit();
  }

  clearDraft(): void {
    if (this.state.draftPoints.length === 0) return;
    this.state.draftPoints = [];
    this.emit();
  }

  // --- INGETRAZO 3D MODEL LIBRARY & PLACEMENT ---

  async loadManifestModels(): Promise<void> {
    try {
      const res = await fetch("./mis-modelos/manifest.json");
      if (!res.ok) return;
      const manifest = (await res.json()) as {
        models?: Array<{
          id: string;
          name: string;
          file: string;
          defaultRole?: BuildingRole;
          zUp?: boolean;
        }>;
      };
      if (!manifest.models || manifest.models.length === 0) return;

      const loaded: ImportedModelAsset[] = [];
      for (const entry of manifest.models) {
        try {
          const asset = await loadManifestGlbAsset(entry);
          loaded.push(asset);
        } catch {
          this.pushToast("warning", `No se pudo cargar ./mis-modelos/${entry.file}`);
        }
      }

      if (loaded.length > 0) {
        this.state.modelLibrary = [...loaded, ...this.state.modelLibrary];
        this.state.activeAssetId = loaded[0].id;
        this.pushToast(
          "success",
          `Cargados ${loaded.length} modelos de tu carpeta mis-modelos/.`
        );
        this.emit();
      }
    } catch {
      // Manifest absent or empty in test environment — safe no-op
    }
  }

  async importGlbFromFile(file: File, zUp = false): Promise<ImportedModelAsset | null> {
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      this.pushToast("error", "Formato no compatible. Exporta tu modelo en .glb o .gltf desde IngeTrazo.");
      return null;
    }
    this.setCalculating(true, `Analizando geometría y materiales de ${file.name}...`);
    try {
      const asset = await importGlbFile(file, zUp);
      this.uploadedFiles.set(asset.id, file);
      this.state.pendingImportAsset = asset;
      this.state.activeModal = "import_review";
      this.emit();
      return asset;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Error leyendo el archivo 3D.";
      this.pushToast("error", `No se pudo leer ${file.name}: ${msg}`);
      return null;
    } finally {
      this.setCalculating(false);
    }
  }

  async updatePendingImportZUp(zUp: boolean): Promise<void> {
    const pending = this.state.pendingImportAsset;
    if (!pending) return;
    const file = this.uploadedFiles.get(pending.id);
    if (!file) return;

    this.setCalculating(true, "Recalculando ejes (Z-up ↔ Y-up) y metrados...");
    try {
      const reanalyzed = await importGlbFile(file, zUp);
      this.uploadedFiles.set(reanalyzed.id, file);
      this.state.pendingImportAsset = {
        ...reanalyzed,
        name: pending.name,
        role: pending.role,
      };
      this.emit();
    } finally {
      this.setCalculating(false);
    }
  }

  updatePendingImportMeta(patch: { name?: string; role?: BuildingRole }): void {
    if (!this.state.pendingImportAsset) return;
    this.state.pendingImportAsset = {
      ...this.state.pendingImportAsset,
      ...patch,
    };
    this.emit();
  }

  confirmPendingImport(): void {
    const pending = this.state.pendingImportAsset;
    if (!pending) return;
    this.state.modelLibrary = [pending, ...this.state.modelLibrary];
    this.state.activeAssetId = pending.id;
    this.state.activeTool = "place_model";
    this.state.pendingImportAsset = null;
    this.state.activeModal = "none";
    this.pushToast(
      "success",
      `«${pending.name}» añadido (${pending.metrics.widthM}×${pending.metrics.depthM}×${pending.metrics.heightM}m · $${pending.metrics.structureCost}). Haz clic en el terreno para colocarlo.`
    );
    this.emit();
  }

  registerModelAsset(asset: ImportedModelAsset): void {
    this.state.modelLibrary = [asset, ...this.state.modelLibrary];
    this.state.activeAssetId = asset.id;
    this.state.activeTool = "place_model";
    this.emit();
  }

  selectLibraryAsset(assetId: string): void {
    this.state.activeAssetId = assetId;
    this.state.activeTool = "place_model";
    this.state.activeModal = "none";
    this.emit();
  }

  updateLibraryAssetRole(assetId: string, role: BuildingRole): void {
    this.state.modelLibrary = this.state.modelLibrary.map((m) =>
      m.id === assetId ? { ...m, role } : m
    );
    this.emit();
  }

  getActiveAsset(): ImportedModelAsset | null {
    return this.state.modelLibrary.find((a) => a.id === this.state.activeAssetId) ?? null;
  }

  previewModelPlacement(worldX: number, worldY: number): {
    asset: ImportedModelAsset;
    snappedX: number;
    snappedY: number;
    rotationY: number;
    foundation: SlopeFoundationResult;
    totalCost: number;
    unlocked: boolean;
  } | null {
    const asset = this.getActiveAsset();
    if (!asset || !this.state.terrain) return null;

    const snappedX = this.state.snapToGrid ? Math.round(worldX / 2) * 2 : Number(worldX.toFixed(1));
    const snappedY = this.state.snapToGrid ? Math.round(worldY / 2) * 2 : Number(worldY.toFixed(1));
    const rotationY = (this.state.placementRotationDeg * Math.PI) / 180;

    const foundation = computeSlopeFoundation(
      snappedX,
      snappedY,
      asset.metrics.widthM,
      asset.metrics.depthM,
      rotationY,
      (x, y) => this.sampleElevationAtWorld(x, y)
    );

    const unlocked = this.areWorldPointsUnlocked([{ x: snappedX, y: snappedY }]);
    return {
      asset,
      snappedX,
      snappedY,
      rotationY,
      foundation,
      totalCost: asset.metrics.structureCost + foundation.foundationCost,
      unlocked,
    };
  }

  placeActiveModel(worldX: number, worldY: number): PlacedBuilding | null {
    const preview = this.previewModelPlacement(worldX, worldY);
    if (!preview) return null;

    if (!preview.unlocked) {
      this.pushToast("warning", "No puedes construir en un sector bloqueado. Expande el terreno primero.");
      return null;
    }

    if (preview.totalCost > this.state.budget) {
      this.pushToast(
        "error",
        `Presupuesto insuficiente ($${preview.totalCost} requeridos: $${preview.asset.metrics.structureCost} obra + $${preview.foundation.foundationCost} cimentación).`
      );
      return null;
    }

    const bonuses = computeRoleGameplayBonuses(preview.asset.role, preview.asset.metrics);
    const placed: PlacedBuilding = {
      instanceId: `bldg-${this.buildingSeq++}`,
      assetId: preview.asset.id,
      name: preview.asset.name,
      role: preview.asset.role,
      worldX: preview.snappedX,
      worldY: preview.snappedY,
      rotationY: preview.rotationY,
      foundation: preview.foundation,
      structureCost: preview.asset.metrics.structureCost,
      totalCost: preview.totalCost,
      storageBonus: bonuses.storageBonus,
      irrigationRadiusM: bonuses.irrigationRadiusM,
      greenhouseRadiusM: bonuses.greenhouseRadiusM,
      metrics: preview.asset.metrics,
    };

    this.state.budget = Number((this.state.budget - placed.totalCost).toFixed(2));
    this.state.buildings = [...this.state.buildings, placed];
    this.state.selectedBuildingId = placed.instanceId;
    this.recomputeBuildingEffects();

    const roleInfo = BUILDING_ROLES[placed.role];
    this.state.lastReport = {
      title: `${placed.name} (${roleInfo.shortLabel})`,
      provider: this.state.terrain?.provider ?? "frontend_offline",
      metrics: [
        {
          label: "Dimensiones 1:1",
          value: `${placed.metrics.widthM}×${placed.metrics.depthM}×${placed.metrics.heightM} m`,
        },
        { label: "Volumen real", value: `${placed.metrics.volumeM3} m³` },
        {
          label: "Zapata concreto",
          value: `${placed.foundation.concreteVolumeM3} m³ (h=${placed.foundation.plinthHeightM}m)`,
          tone: placed.foundation.slopePct > 12 ? "warn" : "good",
        },
        { label: "Costo total", value: `-$${placed.totalCost}`, tone: "warn" },
        ...(placed.storageBonus > 0
          ? [{ label: "Capacidad", value: `+${placed.storageBonus} u.`, tone: "good" as const }]
          : []),
        ...(placed.irrigationRadiusM > 0
          ? [{ label: "Radio riego", value: `${placed.irrigationRadiusM} m`, tone: "good" as const }]
          : []),
        ...(placed.greenhouseRadiusM > 0
          ? [{ label: "Radio clima", value: `${placed.greenhouseRadiusM} m`, tone: "good" as const }]
          : []),
      ],
      warnings:
        placed.foundation.slopePct > 14
          ? [`Pendiente alta (${placed.foundation.slopePct}%): zócalo de concreto reforzado generado.`]
          : [],
    };
    this.state.reportExpanded = true;
    this.pushToast(
      "success",
      `${placed.name} construido (-$${placed.totalCost}, zócalo ${placed.foundation.concreteVolumeM3} m³).`
    );
    this.emit();
    return placed;
  }

  selectBuilding(instanceId: string | null): void {
    this.state.selectedBuildingId = instanceId;
    this.emit();
  }

  demolishBuilding(instanceId: string): void {
    const target = this.state.buildings.find((b) => b.instanceId === instanceId);
    if (!target) return;
    const refund = Math.round(target.totalCost * 0.5);
    this.state.buildings = this.state.buildings.filter((b) => b.instanceId !== instanceId);
    this.state.budget = Number((this.state.budget + refund).toFixed(2));
    if (this.state.selectedBuildingId === instanceId) {
      this.state.selectedBuildingId = null;
    }
    this.recomputeBuildingEffects();
    this.pushToast("info", `${target.name} retirado (+$${refund} recuperación de materiales).`);
    this.emit();
  }

  private recomputeBuildingEffects(): void {
    let storage = 50;
    const terrain = this.state.terrain;
    for (const b of this.state.buildings) {
      storage += b.storageBonus;
      if (b.irrigationRadiusM > 0 && terrain) {
        const cs = terrain.cell_size_m;
        for (const cell of terrain.cells) {
          const cx = (cell.gx + 0.5) * cs;
          const cy = (cell.gy + 0.5) * cs;
          if (Math.hypot(cx - b.worldX, cy - b.worldY) <= b.irrigationRadiusM) {
            cell.irrigated = true;
            cell.moisture = Math.max(cell.moisture, 0.9);
          }
        }
      }
    }
    this.state.storageCapacity = storage;
  }

  private isProtectedByGreenhouse(gx: number, gy: number): boolean {
    const cs = this.state.terrain?.cell_size_m ?? 10;
    const cx = (gx + 0.5) * cs;
    const cy = (gy + 0.5) * cs;
    for (const b of this.state.buildings) {
      if (b.greenhouseRadiusM > 0 && Math.hypot(cx - b.worldX, cy - b.worldY) <= b.greenhouseRadiusM) {
        return true;
      }
    }
    return false;
  }

  // --- SHOP & SECTORS ---

  buySeeds(crop: CropType, quantity: 1 | 5): boolean {
    const spec = CROP_SPECS[crop];
    const price = quantity === 5 ? spec.packPrice5 : spec.seedCost;
    if (this.state.budget < price) {
      this.pushToast("error", `Saldo insuficiente ($${price} requeridos).`);
      return false;
    }
    this.state.budget = Number((this.state.budget - price).toFixed(2));
    this.state.seedInventory = {
      ...this.state.seedInventory,
      [crop]: this.state.seedInventory[crop] + quantity,
    };
    this.state.selectedCrop = crop;
    this.pushToast("success", `Compraste ×${quantity} semillas de ${spec.label} (-$${price}).`);
    this.emit();
    return true;
  }

  unlockSector(sectorId: string): boolean {
    const sector = this.state.sectors.find((s) => s.id === sectorId);
    if (!sector || sector.unlocked) return false;
    if (this.state.budget < sector.cost) {
      this.pushToast("error", `Necesitas $${sector.cost} para adquirir '${sector.name}'.`);
      return false;
    }

    this.state.budget = Number((this.state.budget - sector.cost).toFixed(2));
    this.state.sectors = this.state.sectors.map((s) =>
      s.id === sectorId ? { ...s, unlocked: true } : s
    );
    this.pushToast("success", `¡Terreno expandido! Ahora posees ${sector.name}.`);
    this.emit();
    return true;
  }

  private setCalculating(active: boolean, label = ""): void {
    this.state.isCalculating = active;
    this.state.calculatingLabel = label;
    this.emit();
  }

  async loadTerrain(): Promise<void> {
    this.setCalculating(true, "Cargando modelo topográfico DEM 3D...");
    try {
      const terrain = await this.client.getTerrain();
      this.state.terrain = terrain;
      this.state.connectionStatus = mapProviderToStatus(terrain.provider);
      this.rebuildCellLookup();
      this.state.targetElevationM = Number(
        ((terrain.min_elevation + terrain.max_elevation) * 0.5).toFixed(1)
      );
      if (terrain.provider === "frontend_offline") {
        this.pushToast(
          "info",
          "Modo Web Autónomo activo. Arrastra tus modelos .GLB de IngeTrazo directamente al terreno 3D."
        );
      } else {
        this.pushToast(
          "success",
          `DEM 3D cargado desde Bridge (${terrain.width}×${terrain.height}, ${terrain.provider}).`
        );
      }
    } finally {
      this.setCalculating(false);
    }
  }

  async resetFarm(): Promise<void> {
    this.setCalculating(true, "Reiniciando proyecto topográfico...");
    try {
      const terrain = await this.client.resetTerrain();
      this.state.terrain = terrain;
      this.state.parcels = [];
      this.state.canals = [];
      this.state.roads = [];
      this.state.buildings = [];
      this.state.selectedBuildingId = null;
      this.state.crops = new Map();
      this.state.seedInventory = createInitialSeedInventory();
      this.state.sectors = createInitialSectors();
      this.state.draftPoints = [];
      this.state.budget = 5000;
      this.state.totalRevenue = 0;
      this.state.harvestCount = 0;
      this.state.storageCapacity = 50;
      this.state.day = 1;
      this.state.weather = "sunny";
      this.lastWeatherDay = 1;
      this.state.lastReport = null;
      this.state.activeModal = "none";
      this.state.connectionStatus = mapProviderToStatus(terrain.provider);
      this.rebuildCellLookup();
      this.pushToast("info", "Terreno 3D y obras reiniciados (tus modelos importados se conservan).");
    } finally {
      this.setCalculating(false);
    }
  }

  async toggleConnectionMode(): Promise<void> {
    if (!this.client.isStandalone) {
      this.client.setStandaloneMode(true);
      this.state.connectionStatus = "offline_fallback";
      this.pushToast("info", "Modo Web Autónomo activado (100% en navegador).");
      this.emit();
      return;
    }
    await this.reconnect();
  }

  async reconnect(): Promise<void> {
    this.setCalculating(true, "Buscando servidor IngeTrazo Bridge...");
    try {
      const health = await this.client.checkHealth();
      if (health) {
        this.state.connectionStatus = mapProviderToStatus(health.active_provider);
        this.pushToast("success", `Conectado a IngeTrazo Bridge (${health.active_provider}).`);
      } else {
        this.state.connectionStatus = "offline_fallback";
        this.pushToast("info", "Sin servidor externo. Continuando en Modo Web Autónomo.");
      }
    } finally {
      this.setCalculating(false);
    }
  }

  // --- TOPOGRAPHIC TRACING TOOLS ---

  async submitDraft(): Promise<void> {
    const pts = this.state.draftPoints;
    const tool = this.state.activeTool;

    if (tool === "parcel") {
      if (pts.length < 3) {
        this.pushToast("warning", "Marca al menos 3 vértices para cerrar la parcela.");
        return;
      }
      await this.submitParcel(pts);
    } else if (tool === "canal") {
      if (pts.length < 2) {
        this.pushToast("warning", "Marca al menos 2 puntos (inicio → fin) para el canal.");
        return;
      }
      await this.submitCanal(pts);
    } else if (tool === "level") {
      if (pts.length < 3) {
        this.pushToast("warning", "Marca al menos 3 vértices para nivelar el terreno.");
        return;
      }
      await this.submitLevelTerrain(pts, this.state.targetElevationM);
    } else if (tool === "road") {
      if (pts.length < 2) {
        this.pushToast("warning", "Marca al menos 2 puntos para el camino rural.");
        return;
      }
      await this.submitRoad(pts);
    }
  }

  async submitParcel(polygon: Point2D[], name?: string): Promise<void> {
    this.setCalculating(true, "Calculando polígono, área y pendientes...");
    try {
      const res = await this.client.evaluateParcel({ polygon, name });
      this.state.connectionStatus = mapProviderToStatus(res.provider);
      this.state.draftPoints = [];

      if (!res.is_valid) {
        this.state.lastReport = {
          title: "Parcela rechazada",
          provider: res.provider,
          metrics: [{ label: "Área bruta", value: `${res.area_m2} m²`, tone: "bad" }],
          warnings: res.validation_errors,
        };
        this.state.reportExpanded = true;
        this.pushToast("error", res.validation_errors[0] ?? "Polígono inválido.");
        return;
      }

      const surveyCost = Math.round(Math.max(15, res.area_m2 * 0.02));
      if (surveyCost > this.state.budget) {
        this.pushToast("error", `Presupuesto insuficiente para replanteo ($${surveyCost}).`);
        return;
      }

      this.state.budget = Number((this.state.budget - surveyCost).toFixed(2));
      this.state.parcels = [...this.state.parcels, res];
      for (const c of res.cells) {
        const cell = this.getCell(c.gx, c.gy);
        if (cell) cell.parcel_id = res.parcel_id;
      }

      this.state.lastReport = {
        title: `Parcela: ${res.name}`,
        provider: res.provider,
        metrics: [
          { label: "Área neta", value: `${res.area_m2} m²`, tone: "good" },
          { label: "Perímetro", value: `${res.perimeter_m} m` },
          {
            label: "Pendiente media",
            value: `${res.avg_slope_pct}%`,
            tone: res.avg_slope_pct <= 7 ? "good" : res.avg_slope_pct <= 14 ? "warn" : "bad",
          },
          { label: "Replanteo", value: `-$${surveyCost}`, tone: "warn" },
        ],
        warnings: [],
      };
      this.state.reportExpanded = true;
      this.pushToast("success", `${res.name} delimitada (${res.area_m2} m²).`);
    } finally {
      this.setCalculating(false);
    }
  }

  async submitCanal(polyline: Point2D[]): Promise<void> {
    this.setCalculating(true, "Analizando perfil hidráulico por gravedad...");
    try {
      const res = await this.client.traceCanal({ polyline, flow_rate_lps: 30 });
      this.state.connectionStatus = mapProviderToStatus(res.provider);
      this.state.draftPoints = [];

      if (res.construction_cost > this.state.budget) {
        this.pushToast("error", `Presupuesto insuficiente ($${res.construction_cost.toFixed(0)}).`);
        return;
      }

      this.state.budget = Number((this.state.budget - res.construction_cost).toFixed(2));
      this.state.canals = [...this.state.canals, res];
      for (const c of res.irrigated_cells) {
        const cell = this.getCell(c.gx, c.gy);
        if (cell) {
          cell.irrigated = true;
          cell.moisture = 0.9;
        }
      }

      this.state.lastReport = {
        title: "Canal de Riego",
        provider: res.provider,
        metrics: [
          { label: "Longitud", value: `${res.total_length_m} m` },
          {
            label: "Pendiente media",
            value: `${res.avg_slope_pct}%`,
            tone: res.gravity_valid ? "good" : "bad",
          },
          {
            label: "Hidráulica",
            value: res.gravity_valid ? "GRAVEDAD OK" : "BOMBEO",
            tone: res.gravity_valid ? "good" : "bad",
          },
          { label: "Costo obra", value: `-$${res.construction_cost.toFixed(0)}`, tone: "warn" },
        ],
        warnings: res.warnings,
      };
      this.state.reportExpanded = true;
      this.pushToast(
        res.gravity_valid ? "success" : "warning",
        res.gravity_valid
          ? `Canal por gravedad activo (${res.irrigated_cells.length} celdas irrigadas).`
          : "Canal construido con contrapendiente (requiere bombeo)."
      );
    } finally {
      this.setCalculating(false);
    }
  }

  async submitLevelTerrain(polygon: Point2D[], targetElevationM: number): Promise<void> {
    this.setCalculating(true, "Calculando volúmenes de corte/relleno...");
    try {
      const res = await this.client.levelTerrain({
        polygon,
        target_elevation_m: targetElevationM,
      });
      this.state.connectionStatus = mapProviderToStatus(res.provider);
      this.state.draftPoints = [];

      if (res.earthwork_cost > this.state.budget) {
        this.pushToast("error", `Nivelación excede el saldo ($${res.earthwork_cost.toFixed(0)}).`);
        return;
      }

      this.state.budget = Number((this.state.budget - res.earthwork_cost).toFixed(2));
      if (this.state.terrain) {
        for (const updated of res.updated_cells) {
          const existing = this.getCell(updated.gx, updated.gy);
          if (existing) {
            existing.elevation = updated.elevation;
            existing.slope_pct = updated.slope_pct;
            existing.soil_quality = updated.soil_quality;
            existing.moisture = updated.moisture;
          }
        }
        this.state.terrain.contours = res.contours;
        const elevs = this.state.terrain.cells.map((c) => c.elevation);
        this.state.terrain.min_elevation = Math.min(...elevs);
        this.state.terrain.max_elevation = Math.max(...elevs);
      }

      this.state.lastReport = {
        title: `Nivelación a ${res.target_elevation_m} m`,
        provider: res.provider,
        metrics: [
          { label: "Vol. Corte", value: `${res.cut_m3} m³` },
          { label: "Vol. Relleno", value: `${res.fill_m3} m³` },
          { label: "Balance neto", value: `${res.net_volume_m3} m³` },
          { label: "Costo obra", value: `-$${res.earthwork_cost.toFixed(0)}`, tone: "warn" },
        ],
        warnings: [],
      };
      this.state.reportExpanded = true;
      this.pushToast("success", `Terreno nivelado a ${res.target_elevation_m} m.`);
    } finally {
      this.setCalculating(false);
    }
  }

  async submitRoad(polyline: Point2D[]): Promise<void> {
    this.setCalculating(true, "Evaluando rasante de camino rural...");
    try {
      const res = await this.client.traceRoad({ polyline, width_m: 4.5 });
      this.state.connectionStatus = mapProviderToStatus(res.provider);
      this.state.draftPoints = [];

      if (res.construction_cost > this.state.budget) {
        this.pushToast("error", `Saldo insuficiente ($${res.construction_cost.toFixed(0)}).`);
        return;
      }

      this.state.budget = Number((this.state.budget - res.construction_cost).toFixed(2));
      this.state.roads = [...this.state.roads, res];
      for (const c of res.road_cells) {
        const cell = this.getCell(c.gx, c.gy);
        if (cell) cell.has_road = true;
      }

      this.state.lastReport = {
        title: "Camino Rural",
        provider: res.provider,
        metrics: [
          { label: "Longitud", value: `${res.length_m} m` },
          {
            label: "Pendiente máx.",
            value: `${res.max_slope_pct}%`,
            tone: res.grade_ok ? "good" : "bad",
          },
          {
            label: "Bono cosecha",
            value: `+${Math.round((res.logistics_bonus - 1) * 100)}%`,
            tone: "good",
          },
          { label: "Costo obra", value: `-$${res.construction_cost.toFixed(0)}`, tone: "warn" },
        ],
        warnings: res.warnings,
      };
      this.state.reportExpanded = true;
      this.pushToast("success", `Camino rural trazado (${res.length_m} m).`);
    } finally {
      this.setCalculating(false);
    }
  }

  // --- AGRICULTURAL LOOP ---

  plantCrop(gx: number, gy: number): boolean {
    if (!this.isCellUnlocked(gx, gy)) {
      this.pushToast("warning", "Sector bloqueado. Expande tu granja primero.");
      return false;
    }
    const cell = this.getCell(gx, gy);
    if (!cell) return false;
    if (!cell.parcel_id) {
      this.pushToast("warning", "Traza primero una Parcela antes de sembrar.");
      return false;
    }
    if (cell.has_road) {
      this.pushToast("warning", "No puedes sembrar sobre un camino rural.");
      return false;
    }
    const key = `${gx},${gy}`;
    if (this.state.crops.has(key)) return false;

    const spec = CROP_SPECS[this.state.selectedCrop];
    if (cell.slope_pct > spec.maxSlopePct) {
      this.pushToast(
        "warning",
        `${spec.label} exige pendiente ≤ ${spec.maxSlopePct}% (actual: ${cell.slope_pct}%).`
      );
      return false;
    }

    const stock = this.state.seedInventory[spec.id];
    if (stock > 0) {
      this.state.seedInventory = { ...this.state.seedInventory, [spec.id]: stock - 1 };
    } else {
      if (this.state.budget < spec.seedCost) {
        this.pushToast("error", `Saldo insuficiente ($${spec.seedCost}).`);
        return false;
      }
      this.state.budget = Number((this.state.budget - spec.seedCost).toFixed(2));
    }

    const crop: CropInstance = {
      id: `crop-${gx}-${gy}-${Date.now()}`,
      gx,
      gy,
      cropType: spec.id,
      progress: 0,
      stage: 0,
      hydration: cell.moisture,
      dryStress: 0,
      overripeTicks: 0,
    };
    const nextCrops = new Map(this.state.crops);
    nextCrops.set(key, crop);
    this.state.crops = nextCrops;
    this.emit();
    return true;
  }

  private hasNearbyRoad(gx: number, gy: number): boolean {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (this.getCell(gx + dx, gy + dy)?.has_road) return true;
      }
    }
    return false;
  }

  harvestCell(gx: number, gy: number): number {
    const key = `${gx},${gy}`;
    const crop = this.state.crops.get(key);
    if (!crop) return 0;

    if (crop.stage === 4) {
      const next = new Map(this.state.crops);
      next.delete(key);
      this.state.crops = next;
      this.pushToast("info", "Cultivo marchito retirado.");
      this.emit();
      return 0;
    }
    if (crop.stage < 3) return 0;

    const spec = CROP_SPECS[crop.cropType];
    const cell = this.getCell(gx, gy);
    const roadBonus = this.hasNearbyRoad(gx, gy) ? 1.2 : 1.0;
    const soilBonus = cell ? 0.85 + cell.soil_quality * 0.3 : 1.0;
    const storageBonus = this.state.storageCapacity > 100 ? 1.1 : 1.0;
    const payout = Math.round(spec.harvestValue * roadBonus * soilBonus * storageBonus);

    const next = new Map(this.state.crops);
    next.delete(key);
    this.state.crops = next;
    this.state.budget = Number((this.state.budget + payout).toFixed(2));
    this.state.totalRevenue = Number((this.state.totalRevenue + payout).toFixed(2));
    this.state.harvestCount += 1;
    this.pushToast("success", `¡Cosechado ${spec.label}: +$${payout}!`);
    this.emit();
    return payout;
  }

  harvestAllReady(): number {
    let total = 0;
    for (const crop of Array.from(this.state.crops.values())) {
      if (crop.stage === 3) total += this.harvestCell(crop.gx, crop.gy);
    }
    return total;
  }

  stepSimulation(deltaSeconds: number): void {
    if (this.state.simSpeed === 0 || !this.state.terrain) return;
    this.tickAccumulator += deltaSeconds * this.state.simSpeed;
    if (this.tickAccumulator < 1.0) return;

    const steps = Math.floor(this.tickAccumulator);
    this.tickAccumulator -= steps;
    let changed = false;

    for (let s = 0; s < steps; s++) {
      this.state.day += 0.25;
      changed = true;

      const currentWholeDay = Math.floor(this.state.day);
      if (currentWholeDay - this.lastWeatherDay >= 4) {
        this.lastWeatherDay = currentWholeDay;
        const idx = Math.floor(currentWholeDay / 4) % WEATHER_CYCLE.length;
        this.state.weather = WEATHER_CYCLE[idx];
      }

      const weatherInfo = WEATHER_CATALOG[this.state.weather];

      for (const crop of this.state.crops.values()) {
        if (crop.stage === 4) continue;
        const cell = this.getCell(crop.gx, crop.gy);
        const spec = CROP_SPECS[crop.cropType];
        const protectedByGh = this.isProtectedByGreenhouse(crop.gx, crop.gy);

        const baseMoisture = cell ? cell.moisture : 0.3;
        const effectiveMoisture = Math.max(
          0.05,
          Math.min(
            1.0,
            baseMoisture + (protectedByGh ? Math.max(0.15, weatherInfo.moistureDelta) : weatherInfo.moistureDelta)
          )
        );
        crop.hydration = effectiveMoisture;

        if (crop.stage === 3) {
          crop.overripeTicks += this.state.weather === "dry" && !protectedByGh ? 1.5 : 0.7;
          if (crop.overripeTicks >= spec.wiltToleranceTicks * 2.4) {
            crop.stage = 4;
          }
          continue;
        }

        if (!protectedByGh && effectiveMoisture < spec.waterNeed * 0.75) {
          crop.dryStress += 1;
          if (crop.dryStress >= spec.wiltToleranceTicks) {
            crop.stage = 4;
            continue;
          }
        } else {
          crop.dryStress = Math.max(0, crop.dryStress - 1.5);
        }

        const waterFactor = effectiveMoisture >= spec.waterNeed ? 1.35 : 0.45;
        const soilFactor = cell ? 0.7 + cell.soil_quality * 0.5 : 1.0;
        const ghMult = protectedByGh ? 1.35 : 1.0;
        const increment =
          (100 / spec.growthTicks) * waterFactor * soilFactor * weatherInfo.growthMult * ghMult;

        crop.progress = Math.min(100, crop.progress + increment);
        if (crop.progress >= 100) crop.stage = 3;
        else if (crop.progress >= 60) crop.stage = 2;
        else if (crop.progress >= 25) crop.stage = 1;
        else crop.stage = 0;
      }
    }

    if (changed) {
      this.emit();
    }
  }
}

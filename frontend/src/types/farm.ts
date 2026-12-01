export type ProviderName =
  | "mock"
  | "http"
  | "headless_cli"
  | "fallback_local"
  | "frontend_offline";

export type SuitabilityGrade = "optimal" | "moderate" | "steep" | "invalid";
export type CropType = "wheat" | "corn" | "sunflower" | "vineyard" | "tomato";

export type ToolMode =
  | "inspect"
  | "place_model"
  | "parcel"
  | "canal"
  | "level"
  | "road"
  | "plant"
  | "harvest";

export type WeatherType = "sunny" | "cloudy" | "rainy" | "dry";

export type CameraPreset = "isometric" | "perspective" | "top";

export type BuildingRole =
  | "barn"
  | "silo"
  | "greenhouse"
  | "house"
  | "reservoir"
  | "terrain"
  | "custom";

export interface RoleMeta {
  id: BuildingRole;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
}

export const BUILDING_ROLES: Record<BuildingRole, RoleMeta> = {
  barn: {
    id: "barn",
    label: "Granero / Almacén",
    shortLabel: "Granero",
    description: "Almacena cosechas según el volumen real (m³) del modelo.",
    accentHex: "#ef4444",
  },
  silo: {
    id: "silo",
    label: "Silo de Granos",
    shortLabel: "Silo",
    description: "Alta densidad de almacenamiento (2.5× volumen m³) y conservación.",
    accentHex: "#94a3b8",
  },
  greenhouse: {
    id: "greenhouse",
    label: "Invernadero",
    shortLabel: "Invernadero",
    description: "Protege cultivos en su radio del clima seco y acelera crecimiento.",
    accentHex: "#38bdf8",
  },
  house: {
    id: "house",
    label: "Casa / Sede Agrícola",
    shortLabel: "Casa",
    description: "Centro operativo de la granja y referencia catastral.",
    accentHex: "#f59e0b",
  },
  reservoir: {
    id: "reservoir",
    label: "Reservorio / Bombeo",
    shortLabel: "Reservorio",
    description: "Irriga automáticamente las celdas circundantes según su volumen.",
    accentHex: "#0ea5e9",
  },
  terrain: {
    id: "terrain",
    label: "Terreno / Obra Civil",
    shortLabel: "Terreno",
    description: "Muro de contención, puente, terraza o entorno modelado en IngeTrazo.",
    accentHex: "#84cc16",
  },
  custom: {
    id: "custom",
    label: "Estructura Libre",
    shortLabel: "Estructura",
    description: "Edificación personalizada con metrado real de materiales y zapata.",
    accentHex: "#a855f7",
  },
};

export type MaterialCategory =
  | "concrete"
  | "brick"
  | "stone"
  | "wood"
  | "steel"
  | "glass"
  | "earth"
  | "generic";

export interface MaterialTakeoffItem {
  rawName: string;
  category: MaterialCategory;
  categoryLabel: string;
  areaM2: number;
  unitCostPerM2: number;
  subtotalCost: number;
  durability: number;
  swatchHex: string;
}

export interface ModelMetrics {
  widthM: number;
  depthM: number;
  heightM: number;
  footprintM2: number;
  surfaceAreaM2: number;
  volumeM3: number;
  triangleCount: number;
  meshCount: number;
  materials: MaterialTakeoffItem[];
  structureCost: number;
  durabilityScore: number; // 0..100
  glassRatio: number; // 0..1
  concreteRatio: number; // 0..1
}

export interface ImportedModelAsset {
  id: string;
  name: string;
  fileName: string;
  sourceKind: "reference_box" | "manifest_glb" | "uploaded_glb";
  /** Object URL or relative path under ./mis-modelos/ for GLTFLoader */
  url?: string;
  /** Reference box dimensions when sourceKind === "reference_box" */
  referenceBoxDims?: { w: number; h: number; d: number; color: string };
  zUp: boolean;
  role: BuildingRole;
  metrics: ModelMetrics;
}

export interface SlopeFoundationResult {
  baseElevationM: number;
  minGroundElevationM: number;
  maxGroundElevationM: number;
  slopePct: number;
  plinthHeightM: number;
  concreteVolumeM3: number;
  foundationCost: number;
}

export interface PlacedBuilding {
  instanceId: string;
  assetId: string;
  name: string;
  role: BuildingRole;
  worldX: number;
  worldY: number;
  rotationY: number; // radians
  foundation: SlopeFoundationResult;
  structureCost: number;
  totalCost: number;
  storageBonus: number;
  irrigationRadiusM: number;
  greenhouseRadiusM: number;
  metrics: ModelMetrics;
}

export type ConnectionStatus =
  | "connecting"
  | "online_mock"
  | "online_ingetrazo"
  | "backend_fallback"
  | "offline_fallback";

export interface Point2D {
  x: number;
  y: number;
}

export interface GridCoord {
  gx: number;
  gy: number;
}

export interface TerrainCell {
  gx: number;
  gy: number;
  elevation: number;
  slope_pct: number;
  moisture: number;
  soil_quality: number;
  irrigated: boolean;
  has_road: boolean;
  parcel_id: string | null;
}

export interface ContourLine {
  elevation: number;
  points: Point2D[];
}

export interface TerrainGridResponse {
  width: number;
  height: number;
  cell_size_m: number;
  min_elevation: number;
  max_elevation: number;
  water_source: Point2D;
  cells: TerrainCell[];
  contours: ContourLine[];
  provider: ProviderName;
  computed_at: string;
}

export interface ParcelRequest {
  polygon: Point2D[];
  name?: string;
}

export interface ParcelEvaluationResponse {
  parcel_id: string;
  name: string;
  polygon: Point2D[];
  is_valid: boolean;
  validation_errors: string[];
  area_m2: number;
  perimeter_m: number;
  avg_elevation_m: number;
  avg_slope_pct: number;
  max_slope_pct: number;
  suitability: SuitabilityGrade;
  recommended_crops: CropType[];
  cells: GridCoord[];
  provider: ProviderName;
}

export interface CanalRequest {
  polyline: Point2D[];
  flow_rate_lps?: number;
}

export interface CanalSegmentResult {
  start: Point2D;
  end: Point2D;
  start_elevation: number;
  end_elevation: number;
  length_m: number;
  slope_pct: number;
  flow_ok: boolean;
}

export interface CanalTraceResponse {
  canal_id: string;
  polyline: Point2D[];
  total_length_m: number;
  avg_slope_pct: number;
  gravity_valid: boolean;
  requires_pumping: boolean;
  segments: CanalSegmentResult[];
  irrigated_cells: GridCoord[];
  construction_cost: number;
  warnings: string[];
  provider: ProviderName;
}

export interface LevelTerrainRequest {
  polygon: Point2D[];
  target_elevation_m: number;
}

export interface LevelTerrainResponse {
  polygon: Point2D[];
  target_elevation_m: number;
  cut_m3: number;
  fill_m3: number;
  net_volume_m3: number;
  earthwork_cost: number;
  updated_cells: TerrainCell[];
  contours: ContourLine[];
  provider: ProviderName;
}

export interface RoadRequest {
  polyline: Point2D[];
  width_m?: number;
}

export interface RoadTraceResponse {
  road_id: string;
  polyline: Point2D[];
  width_m: number;
  length_m: number;
  max_slope_pct: number;
  grade_ok: boolean;
  construction_cost: number;
  logistics_bonus: number;
  road_cells: GridCoord[];
  warnings: string[];
  provider: ProviderName;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  configured_mode: "mock" | "http" | "headless_cli";
  active_provider: ProviderName;
  ingetrazo_connected: boolean;
  fallback_active: boolean;
  version: string;
}

export interface CropSpec {
  id: CropType;
  label: string;
  description: string;
  seedCost: number;
  packPrice5: number;
  harvestValue: number;
  maxSlopePct: number;
  waterNeed: number;
  growthTicks: number;
  wiltToleranceTicks: number;
  color: string;
  accentColor: string;
}

export const CROP_SPECS: Record<CropType, CropSpec> = {
  wheat: {
    id: "wheat",
    label: "Trigo",
    description: "Ciclo rápido y resistente. Ideal para terrazas planas.",
    seedCost: 18,
    packPrice5: 80,
    harvestValue: 64,
    maxSlopePct: 10,
    waterNeed: 0.42,
    growthTicks: 16,
    wiltToleranceTicks: 16,
    color: "#eab308",
    accentColor: "#fef08a",
  },
  corn: {
    id: "corn",
    label: "Maíz",
    description: "Alto rendimiento si cuenta con riego por gravedad.",
    seedCost: 30,
    packPrice5: 135,
    harvestValue: 118,
    maxSlopePct: 14,
    waterNeed: 0.62,
    growthTicks: 22,
    wiltToleranceTicks: 12,
    color: "#22c55e",
    accentColor: "#fde047",
  },
  sunflower: {
    id: "sunflower",
    label: "Girasol",
    description: "Tolera días secos y aporta excelente margen en loma suave.",
    seedCost: 38,
    packPrice5: 170,
    harvestValue: 148,
    maxSlopePct: 15,
    waterNeed: 0.35,
    growthTicks: 20,
    wiltToleranceTicks: 20,
    color: "#f59e0b",
    accentColor: "#fef08a",
  },
  vineyard: {
    id: "vineyard",
    label: "Vid",
    description: "Prospera en laderas pronunciadas (hasta 24% de pendiente).",
    seedCost: 52,
    packPrice5: 235,
    harvestValue: 215,
    maxSlopePct: 24,
    waterNeed: 0.38,
    growthTicks: 28,
    wiltToleranceTicks: 18,
    color: "#9333ea",
    accentColor: "#d8b4fe",
  },
  tomato: {
    id: "tomato",
    label: "Tomate",
    description: "Cultivo gourmet: requiere nivelación (<8%) y riego constante.",
    seedCost: 62,
    packPrice5: 280,
    harvestValue: 265,
    maxSlopePct: 8,
    waterNeed: 0.7,
    growthTicks: 24,
    wiltToleranceTicks: 10,
    color: "#ef4444",
    accentColor: "#fca5a5",
  },
};

export interface CropInstance {
  id: string;
  gx: number;
  gy: number;
  cropType: CropType;
  progress: number; // 0..100
  stage: 0 | 1 | 2 | 3 | 4;
  hydration: number;
  dryStress: number;
  overripeTicks: number;
}

export interface LandSector {
  id: string;
  name: string;
  description: string;
  minGx: number;
  maxGx: number;
  minGy: number;
  maxGy: number;
  cost: number;
  unlocked: boolean;
}

export interface WeatherInfo {
  type: WeatherType;
  label: string;
  moistureDelta: number;
  growthMult: number;
}

export const WEATHER_CATALOG: Record<WeatherType, WeatherInfo> = {
  sunny: { type: "sunny", label: "Soleado", moistureDelta: -0.02, growthMult: 1.15 },
  cloudy: { type: "cloudy", label: "Nublado", moistureDelta: 0.0, growthMult: 1.0 },
  rainy: { type: "rainy", label: "Lluvioso", moistureDelta: 0.14, growthMult: 1.25 },
  dry: { type: "dry", label: "Seco", moistureDelta: -0.08, growthMult: 0.85 },
};

export interface LayerToggles {
  contours: boolean;
  slopeMap: boolean;
  irrigation: boolean;
  grid: boolean;
}

export interface ToastMessage {
  id: string;
  level: "info" | "success" | "warning" | "error";
  text: string;
}

export interface LastReport {
  title: string;
  provider: ProviderName;
  metrics: Array<{ label: string; value: string; tone?: "good" | "warn" | "bad" }>;
  warnings: string[];
}

export interface FarmState {
  terrain: TerrainGridResponse | null;
  parcels: ParcelEvaluationResponse[];
  canals: CanalTraceResponse[];
  roads: RoadTraceResponse[];
  crops: Map<string, CropInstance>;
  seedInventory: Record<CropType, number>;
  sectors: LandSector[];
  /** Library of user's IngeTrazo GLB/GLTF models + geometric reference test boxes */
  modelLibrary: ImportedModelAsset[];
  /** Currently selected asset to place in 3D */
  activeAssetId: string | null;
  /** Draft imported asset open in the role-assignment modal before adding to library */
  pendingImportAsset: ImportedModelAsset | null;
  /** Placed 3D structures on the farm */
  buildings: PlacedBuilding[];
  /** Selected placed building for CAD inspection/demolition */
  selectedBuildingId: string | null;
  placementRotationDeg: number;
  snapToGrid: boolean;
  cameraPreset: CameraPreset;
  cameraPresetNonce: number;
  budget: number;
  totalRevenue: number;
  harvestCount: number;
  storageCapacity: number;
  day: number;
  weather: WeatherType;
  simSpeed: 0 | 1 | 2;
  activeTool: ToolMode;
  selectedCrop: CropType;
  targetElevationM: number;
  draftPoints: Point2D[];
  hoveredCell: TerrainCell | null;
  hoveredWorld: Point2D | null;
  layers: LayerToggles;
  activeModal: "none" | "shop" | "expand" | "models" | "import_review";
  reportExpanded: boolean;
  connectionStatus: ConnectionStatus;
  isCalculating: boolean;
  calculatingLabel: string;
  lastReport: LastReport | null;
  toasts: ToastMessage[];
}

import { LocalFallbackEngine } from "../engine/localFallback";
import type {
  CanalRequest,
  CanalTraceResponse,
  ConnectionStatus,
  HealthResponse,
  LevelTerrainRequest,
  LevelTerrainResponse,
  ParcelEvaluationResponse,
  ParcelRequest,
  ProviderName,
  RoadRequest,
  RoadTraceResponse,
  TerrainGridResponse,
} from "../types/farm";

export interface IngeTrazoClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** When true, runs 100% client-side with zero external network requests. */
  forceStandalone?: boolean;
}

export function mapProviderToStatus(provider: ProviderName): ConnectionStatus {
  switch (provider) {
    case "http":
    case "headless_cli":
      return "online_ingetrazo";
    case "mock":
      return "online_mock";
    case "fallback_local":
      return "backend_fallback";
    case "frontend_offline":
      return "offline_fallback";
  }
}

function detectStaticCloudDeployment(explicitBaseUrl?: string): boolean {
  if (explicitBaseUrl) return false;
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  const isLocal =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "" ||
    host.endsWith(".local");
  return !isLocal;
}

export class IngeTrazoClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly fallback = new LocalFallbackEngine();
  private lastStatus: ConnectionStatus = "connecting";
  private standaloneMode: boolean;

  constructor(options: IngeTrazoClientOptions = {}) {
    const envBase =
      typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE_URL
        ? String(import.meta.env.VITE_API_BASE_URL).trim()
        : "";
    const envTimeout =
      typeof import.meta !== "undefined" && import.meta.env?.VITE_API_TIMEOUT_MS
        ? Number(import.meta.env.VITE_API_TIMEOUT_MS)
        : 2500;
    const envStandalone =
      typeof import.meta !== "undefined" &&
      String(import.meta.env?.VITE_STANDALONE_MODE ?? "").toLowerCase() === "true";

    const configuredUrl = options.baseUrl ?? envBase;
    this.baseUrl = (configuredUrl || "http://127.0.0.1:8000/api/v1").replace(/\/$/, "");
    this.timeoutMs = options.timeoutMs ?? envTimeout;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

    // Cloud-Ready: on static web hosts without an explicit API URL, operate
    // directly in zero-error TypeScript standalone mode without hitting localhost:8000.
    this.standaloneMode =
      options.forceStandalone ??
      (envStandalone || detectStaticCloudDeployment(configuredUrl || undefined));

    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
    }
  }

  get connectionStatus(): ConnectionStatus {
    return this.lastStatus;
  }

  get isStandalone(): boolean {
    return this.standaloneMode;
  }

  setStandaloneMode(enabled: boolean): void {
    this.standaloneMode = enabled;
    if (enabled) {
      this.lastStatus = "offline_fallback";
    }
  }

  private async requestJson<T>(
    path: string,
    init: RequestInit = {}
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(init.headers ?? {}),
        },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async checkHealth(): Promise<HealthResponse | null> {
    try {
      const data = await this.requestJson<HealthResponse>("/health", { method: "GET" });
      this.standaloneMode = false;
      this.lastStatus = mapProviderToStatus(data.active_provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return null;
    }
  }

  async getTerrain(): Promise<TerrainGridResponse> {
    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
      return this.fallback.getTerrainGrid();
    }
    try {
      const data = await this.requestJson<TerrainGridResponse>("/terrain", { method: "GET" });
      this.lastStatus = mapProviderToStatus(data.provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return this.fallback.getTerrainGrid();
    }
  }

  async resetTerrain(): Promise<TerrainGridResponse> {
    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
      return this.fallback.reset();
    }
    try {
      const data = await this.requestJson<TerrainGridResponse>("/terrain/reset", {
        method: "POST",
      });
      this.lastStatus = mapProviderToStatus(data.provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return this.fallback.reset();
    }
  }

  async evaluateParcel(req: ParcelRequest): Promise<ParcelEvaluationResponse> {
    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
      return this.fallback.evaluateParcel(req);
    }
    try {
      const data = await this.requestJson<ParcelEvaluationResponse>("/parcels/evaluate", {
        method: "POST",
        body: JSON.stringify(req),
      });
      this.lastStatus = mapProviderToStatus(data.provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return this.fallback.evaluateParcel(req);
    }
  }

  async traceCanal(req: CanalRequest): Promise<CanalTraceResponse> {
    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
      return this.fallback.traceCanal(req);
    }
    try {
      const data = await this.requestJson<CanalTraceResponse>("/canals/trace", {
        method: "POST",
        body: JSON.stringify(req),
      });
      this.lastStatus = mapProviderToStatus(data.provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return this.fallback.traceCanal(req);
    }
  }

  async levelTerrain(req: LevelTerrainRequest): Promise<LevelTerrainResponse> {
    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
      return this.fallback.levelTerrain(req);
    }
    try {
      const data = await this.requestJson<LevelTerrainResponse>("/terrain/level", {
        method: "POST",
        body: JSON.stringify(req),
      });
      this.lastStatus = mapProviderToStatus(data.provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return this.fallback.levelTerrain(req);
    }
  }

  async traceRoad(req: RoadRequest): Promise<RoadTraceResponse> {
    if (this.standaloneMode) {
      this.lastStatus = "offline_fallback";
      return this.fallback.traceRoad(req);
    }
    try {
      const data = await this.requestJson<RoadTraceResponse>("/roads/trace", {
        method: "POST",
        body: JSON.stringify(req),
      });
      this.lastStatus = mapProviderToStatus(data.provider);
      return data;
    } catch {
      this.standaloneMode = true;
      this.lastStatus = "offline_fallback";
      return this.fallback.traceRoad(req);
    }
  }
}

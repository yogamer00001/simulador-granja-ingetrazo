import type { FarmStore } from "../state/farmStore";
import {
  CROP_SPECS,
  WEATHER_CATALOG,
  type ConnectionStatus,
  type CropType,
  type FarmState,
  type ToolMode,
  type WeatherType,
} from "../types/farm";

interface ToolMeta {
  id: ToolMode;
  key: string;
  label: string;
  hint: string;
  icon: string;
}

const ICONS = {
  parcel: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5,6 18,4 20,17 7,20"/><circle cx="5" cy="6" r="1.5" fill="currentColor"/><circle cx="18" cy="4" r="1.5" fill="currentColor"/><circle cx="20" cy="17" r="1.5" fill="currentColor"/><circle cx="7" cy="20" r="1.5" fill="currentColor"/></svg>`,
  canal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8c2.5-2 5-2 7.5 0s5 2 7.5 0 3-1 3-1"/><path d="M3 14c2.5-2 5-2 7.5 0s5 2 7.5 0 3-1 3-1"/><path d="M12 18l3 3 3-3"/></svg>`,
  road: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 20L10 4M18 20L14 4"/><path d="M12 6v3M12 12v3M12 18v2" stroke-dasharray="2 2"/></svg>`,
  level: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 16h18"/><path d="M5 12l4-5 4 4 3-3 3 4"/><path d="M12 20v-4m-3 2l3 2 3-2"/></svg>`,
  plant: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20V10"/><path d="M12 14c-4 0-7-2.5-7-6 4 0 7 2 7 6z"/><path d="M12 11c0-4 3-7 7-7 0 4-2.5 7-7 7z"/></svg>`,
  harvest: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20l6-6"/><path d="M10 14c4-4 8-8 9-10-4 1-7 2-10 5-2 2-2 4 1 5z"/><circle cx="17" cy="15" r="2"/><circle cx="14" cy="19" r="1.5"/></svg>`,
  inspect: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>`,
  shop: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9z"/><path d="M9 14h6"/></svg>`,
  expand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`,
  sunny: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  cloudy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 6.8 9.2 3.8 3.8 0 0 0 7 18z"/></svg>`,
  rainy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 14h10a4 4 0 0 0 .5-7.96A5.5 5.5 0 0 0 6.8 5.2 3.8 3.8 0 0 0 7 14z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/></svg>`,
  dry: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="10" r="4"/><path d="M12 2v2M4 10H2M22 10h-2M5 19h14M8 22h8"/></svg>`,
};

const TOOLS: ToolMeta[] = [
  {
    id: "parcel",
    key: "1",
    label: "Parcela",
    hint: "Marca 3+ vértices para evaluar área y pendiente con IngeTrazo",
    icon: ICONS.parcel,
  },
  {
    id: "canal",
    key: "2",
    label: "Canal Riego",
    hint: "Traza desde el manantial (NW) cuesta abajo para flujo gravitacional",
    icon: ICONS.canal,
  },
  {
    id: "road",
    key: "3",
    label: "Camino",
    hint: "Traza un camino rural para ganar +20% de bono en cosechas cercanas",
    icon: ICONS.road,
  },
  {
    id: "level",
    key: "4",
    label: "Nivelar",
    hint: "Traza un polígono y ajusta la cota Z objetivo (cálculo corte/relleno)",
    icon: ICONS.level,
  },
  {
    id: "plant",
    key: "5",
    label: "Plantar",
    hint: "Clic dentro de una parcela validada (usa stock o compra rápida)",
    icon: ICONS.plant,
  },
  {
    id: "harvest",
    key: "6",
    label: "Cosechar",
    hint: "Clic en cultivos maduros para vender o en marchitos para limpiar",
    icon: ICONS.harvest,
  },
  {
    id: "inspect",
    key: "7",
    label: "Inspección",
    hint: "Explora cotas Z, pendientes y humedad sin modificar el terreno",
    icon: ICONS.inspect,
  },
];

function connectionBadge(status: ConnectionStatus): { text: string; cls: string; tip: string } {
  switch (status) {
    case "online_ingetrazo":
      return {
        text: "IngeTrazo API",
        cls: "badge-online",
        tip: "Conectado a instancia IngeTrazo. Clic para probar Modo Web Autónomo.",
      };
    case "online_mock":
      return {
        text: "Bridge Python",
        cls: "badge-mock",
        tip: "Conectado a FastAPI Bridge (:8000). Clic para alternar a Modo Web Autónomo.",
      };
    case "backend_fallback":
      return {
        text: "Bridge Local",
        cls: "badge-warn",
        tip: "Fallback del backend activo. Clic para alternar modo.",
      };
    case "offline_fallback":
      return {
        text: "Web Autónomo",
        cls: "badge-standalone",
        tip: "Motor topográfico 100% en navegador (Cloud-Ready). Clic para buscar servidor Bridge.",
      };
    default:
      return { text: "Conectando...", cls: "badge-warn", tip: "Detectando backend..." };
  }
}

function weatherIcon(type: WeatherType): string {
  return ICONS[type];
}

export class HudController {
  private readonly root: HTMLElement;
  private unsubscribe?: () => void;

  constructor(
    container: HTMLElement,
    private readonly store: FarmStore
  ) {
    this.root = container;
    this.unsubscribe = this.store.subscribe((state) => this.render(state));
  }

  destroy(): void {
    this.unsubscribe?.();
  }

  private renderShopModal(state: FarmState): string {
    if (state.activeModal !== "shop") return "";
    const cards = (Object.keys(CROP_SPECS) as CropType[])
      .map((id) => {
        const s = CROP_SPECS[id];
        const owned = state.seedInventory[id];
        const roi = Math.round(((s.harvestValue - s.seedCost) / s.seedCost) * 100);
        return `
          <div class="shop-card">
            <div class="shop-card-head">
              <span class="crop-dot" style="background:${s.badgeColor}"></span>
              <div>
                <strong>${s.label}</strong>
                <small>En inventario: <b>${owned}</b></small>
              </div>
              <span class="roi-pill">+${roi}%</span>
            </div>
            <p class="shop-desc">${s.description}</p>
            <div class="shop-specs">
              <span>Cosecha: <b>$${s.harvestValue}</b></span>
              <span>Ciclo: <b>${Math.round(s.growthTicks / 4)} días</b></span>
              <span>Pendiente ≤ <b>${s.maxSlopePct}%</b></span>
              <span>Agua: <b>${Math.round(s.waterNeed * 100)}%</b></span>
            </div>
            <div class="shop-actions">
              <button class="btn-ghost" data-buy="${id}:1" ${state.budget < s.seedCost ? "disabled" : ""}>x1 ($${s.seedCost})</button>
              <button class="btn-primary" data-buy="${id}:5" ${state.budget < s.packPrice5 ? "disabled" : ""}>Pack x5 ($${s.packPrice5})</button>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal-panel" onclick="event.stopPropagation()">
          <div class="modal-header">
            <div>
              <h2>Tienda de Semillas</h2>
              <p class="muted">Compra semillas según pendiente y disponibilidad de riego en tus parcelas.</p>
            </div>
            <div class="modal-head-right">
              <span class="modal-balance">Saldo: <strong>$${state.budget.toFixed(0)}</strong></span>
              <button class="btn-ghost" data-action="close-modal">✕</button>
            </div>
          </div>
          <div class="shop-grid">${cards}</div>
        </div>
      </div>
    `;
  }

  private renderExpandModal(state: FarmState): string {
    if (state.activeModal !== "expand") return "";
    const cards = state.sectors
      .map((sec) => {
        const tiles = (sec.maxGx - sec.minGx + 1) * (sec.maxGy - sec.minGy + 1);
        return `
          <div class="sector-card ${sec.unlocked ? "unlocked" : ""}">
            <div class="sector-head">
              <strong>${sec.name}</strong>
              <span class="sector-badge ${sec.unlocked ? "open" : "locked"}">${sec.unlocked ? "EN PROPIEDAD" : `$${sec.cost}`}</span>
            </div>
            <p class="shop-desc">${sec.description}</p>
            <div class="sector-meta">
              <span>Superficie: <b>${tiles * 100} m²</b> (${tiles} celdas)</span>
              <span>Grilla: X[${sec.minGx}-${sec.maxGx}] Y[${sec.minGy}-${sec.maxGy}]</span>
            </div>
            ${
              sec.unlocked
                ? `<button class="btn-ghost" disabled>Sector Activo</button>`
                : `<button class="btn-primary" data-unlock="${sec.id}" ${state.budget < sec.cost ? "disabled" : ""}>Comprar Expansión ($${sec.cost})</button>`
            }
          </div>
        `;
      })
      .join("");

    return `
      <div class="modal-backdrop" data-action="close-modal">
        <div class="modal-panel modal-compact" onclick="event.stopPropagation()">
          <div class="modal-header">
            <div>
              <h2>Expansión de Terrenos</h2>
              <p class="muted">Adquiere nuevos sectores del valle para ampliar parcelas y canales.</p>
            </div>
            <div class="modal-head-right">
              <span class="modal-balance">Saldo: <strong>$${state.budget.toFixed(0)}</strong></span>
              <button class="btn-ghost" data-action="close-modal">✕</button>
            </div>
          </div>
          <div class="sector-grid">${cards}</div>
        </div>
      </div>
    `;
  }

  private render(state: FarmState): void {
    const badge = connectionBadge(state.connectionStatus);
    const activeMeta = TOOLS.find((t) => t.id === state.activeTool) ?? TOOLS[0];
    const isTracingTool = ["parcel", "canal", "level", "road"].includes(state.activeTool);
    const readyCount = Array.from(state.crops.values()).filter((c) => c.stage === 3).length;
    const unlockedCount = state.sectors.filter((s) => s.unlocked).length;
    const weather = WEATHER_CATALOG[state.weather];

    const hover = state.hoveredCell;
    const hoverSector = hover ? this.store.getSectorForCell(hover.gx, hover.gy) : null;
    const minZ = state.terrain ? Math.floor(state.terrain.min_elevation) : 4;
    const maxZ = state.terrain ? Math.ceil(state.terrain.max_elevation) : 26;

    this.root.innerHTML = `
      <header class="hud-topbar">
        <div class="top-left">
          <div class="brand">
            <span class="brand-dot"></span>
            <strong>AgroTrazo</strong>
          </div>

          <div class="kpi-pill money-pill" title="Saldo disponible">
            <span class="kpi-label">SALDO</span>
            <strong class="kpi-val money">$${state.budget.toFixed(0)}</strong>
          </div>

          <div class="kpi-pill weather-pill weather-${state.weather}" title="Día agrícola y clima actual">
            <span class="weather-ico">${weatherIcon(state.weather)}</span>
            <div>
              <span class="kpi-label">DÍA ${Math.floor(state.day)}</span>
              <strong class="kpi-val">${weather.label}</strong>
            </div>
          </div>

          <div class="speed-group">
            <button class="btn-chip ${state.simSpeed === 0 ? "active" : ""}" data-speed="0" title="Pausar">⏸</button>
            <button class="btn-chip ${state.simSpeed === 1 ? "active" : ""}" data-speed="1" title="Normal 1x">1x</button>
            <button class="btn-chip ${state.simSpeed === 2 ? "active" : ""}" data-speed="2" title="Rápido 2x">2x</button>
          </div>
        </div>

        <div class="top-telemetry" title="Telemetría topográfica bajo el cursor">
          ${
            hover
              ? `
            <div class="tele-item"><span>POS</span><strong>${hover.gx},${hover.gy}</strong></div>
            <div class="tele-item"><span>COTA Z</span><strong>${hover.elevation.toFixed(1)}m</strong></div>
            <div class="tele-item"><span>PEND.</span><strong class="${hover.slope_pct > 14 ? "text-bad" : hover.slope_pct > 8 ? "text-warn" : "text-good"}">${hover.slope_pct.toFixed(1)}%</strong></div>
            <div class="tele-item"><span>HUMEDAD</span><strong>${Math.round(hover.moisture * 100)}%</strong></div>
            <div class="tele-item"><span>ESTADO</span><strong>${hoverSector && !hoverSector.unlocked ? "Bloqueado" : hover.irrigated ? "Irrigado" : "Secano"}</strong></div>
          `
              : `<span class="tele-placeholder">Telemetría Topográfica · Mueve el cursor sobre el valle DEM</span>`
          }
        </div>

        <div class="top-right">
          <div class="layer-pills" title="Capas topográficas">
            <button class="pill-toggle ${state.layers.contours ? "on" : ""}" data-layer="contours">Curvas</button>
            <button class="pill-toggle ${state.layers.slopeMap ? "on" : ""}" data-layer="slopeMap">Pendiente</button>
            <button class="pill-toggle ${state.layers.irrigation ? "on" : ""}" data-layer="irrigation">Agua</button>
          </div>

          <button class="btn-action ${state.activeModal === "shop" ? "active" : ""}" data-action="open-shop">
            <span class="ico-sm">${ICONS.shop}</span>Tienda
          </button>
          <button class="btn-action ${state.activeModal === "expand" ? "active" : ""}" data-action="open-expand">
            <span class="ico-sm">${ICONS.expand}</span>${unlockedCount}/${state.sectors.length}
          </button>

          <button class="conn-badge ${badge.cls}" data-action="toggle-mode" title="${badge.tip}">${badge.text}</button>
          <button class="btn-ghost btn-icon" data-action="reset" title="Reiniciar granja">↺</button>
        </div>
      </header>

      ${
        state.lastReport && state.reportExpanded
          ? `
        <aside class="report-float">
          <div class="report-head">
            <div>
              <strong>${state.lastReport.title}</strong>
              <span class="provider-tag">${state.lastReport.provider === "frontend_offline" ? "motor web TS" : state.lastReport.provider}</span>
            </div>
            <button class="btn-close-sm" data-action="toggle-report" title="Ocultar informe">✕</button>
          </div>
          <div class="report-rows">
            ${state.lastReport.metrics
              .map(
                (m) => `
              <div class="report-row">
                <span>${m.label}</span>
                <strong class="${m.tone ? `text-${m.tone}` : ""}">${m.value}</strong>
              </div>
            `
              )
              .join("")}
          </div>
          ${
            state.lastReport.warnings.length > 0
              ? `<div class="report-warnings">${state.lastReport.warnings
                  .map((w) => `<p>⚠ ${w}</p>`)
                  .join("")}</div>`
              : ""
          }
        </aside>
      `
          : ""
      }

      ${
        state.isCalculating
          ? `
        <div class="calculating-banner">
          <span class="spinner"></span>
          <span>${state.calculatingLabel || "Calculando trazo en IngeTrazo..."}</span>
        </div>
      `
          : ""
      }

      <div class="toast-stack">
        ${state.toasts
          .map((t) => `<div class="toast toast-${t.level}">${t.text}</div>`)
          .join("")}
      </div>

      <footer class="hud-dock">
        <div class="dock-context">
          <span class="tool-hint"><strong>${activeMeta.label}:</strong> ${activeMeta.hint}</span>

          ${
            state.activeTool === "level"
              ? `
            <div class="level-control">
              <label for="elev-slider">Cota Z objetivo: <strong>${state.targetElevationM.toFixed(1)} m</strong></label>
              <input id="elev-slider" type="range" min="${minZ}" max="${maxZ}" step="0.5" value="${state.targetElevationM}" />
            </div>
          `
              : ""
          }

          ${
            isTracingTool
              ? `
            <div class="trace-actions">
              <span class="vertex-count">Vértices: <strong>${state.draftPoints.length}</strong></span>
              <button class="btn-primary" data-action="confirm-trace" ${state.draftPoints.length < (state.activeTool === "canal" || state.activeTool === "road" ? 2 : 3) || state.isCalculating ? "disabled" : ""}>Confirmar [Enter]</button>
              <button class="btn-ghost" data-action="undo-point" ${state.draftPoints.length === 0 ? "disabled" : ""}>Deshacer</button>
              <button class="btn-ghost" data-action="cancel-trace" ${state.draftPoints.length === 0 ? "disabled" : ""}>Cancelar</button>
            </div>
          `
              : ""
          }

          ${
            state.activeTool === "plant"
              ? `
            <div class="seed-picker">
              ${(Object.keys(CROP_SPECS) as CropType[])
                .map((id) => {
                  const s = CROP_SPECS[id];
                  const qty = state.seedInventory[id];
                  return `<button class="seed-btn ${state.selectedCrop === id ? "active" : ""}" data-crop="${id}">
                    <span class="seed-title"><i class="crop-dot-sm" style="background:${s.badgeColor}"></i>${s.label} <b>×${qty}</b></span>
                    <small>$${s.seedCost} → $${s.harvestValue} · ≤${s.maxSlopePct}%</small>
                  </button>`;
                })
                .join("")}
              <button class="btn-action" data-action="open-shop">+ Tienda</button>
            </div>
          `
              : ""
          }

          ${
            readyCount > 0
              ? `<button class="btn-harvest" data-action="harvest-all">★ Cosechar Todo (${readyCount})</button>`
              : ""
          }
        </div>

        <nav class="tool-dock">
          ${TOOLS.map(
            (t) => `
            <button class="dock-btn ${state.activeTool === t.id ? "active" : ""}" data-tool="${t.id}" title="${t.label} (Tecla ${t.key})">
              <span class="dock-key">${t.key}</span>
              <span class="dock-icon">${t.icon}</span>
              <span class="dock-label">${t.label}</span>
            </button>
          `
          ).join("")}
        </nav>
      </footer>

      ${this.renderShopModal(state)}
      ${this.renderExpandModal(state)}
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.root.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((btn) => {
      btn.onclick = () => this.store.setTool(btn.dataset.tool as ToolMode);
    });

    this.root.querySelectorAll<HTMLButtonElement>("[data-crop]").forEach((btn) => {
      btn.onclick = () => this.store.setSelectedCrop(btn.dataset.crop as CropType);
    });

    this.root.querySelectorAll<HTMLButtonElement>("[data-speed]").forEach((btn) => {
      btn.onclick = () => this.store.setSimSpeed(Number(btn.dataset.speed) as 0 | 1 | 2);
    });

    this.root.querySelectorAll<HTMLButtonElement>("[data-layer]").forEach((btn) => {
      btn.onclick = () =>
        this.store.toggleLayer(btn.dataset.layer as "contours" | "slopeMap" | "irrigation");
    });

    this.root.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((btn) => {
      btn.onclick = () => {
        const [crop, qtyStr] = (btn.dataset.buy ?? "").split(":");
        this.store.buySeeds(crop as CropType, Number(qtyStr) as 1 | 5);
      };
    });

    this.root.querySelectorAll<HTMLButtonElement>("[data-unlock]").forEach((btn) => {
      btn.onclick = () => {
        if (btn.dataset.unlock) this.store.unlockSector(btn.dataset.unlock);
      };
    });

    const elevSlider = this.root.querySelector<HTMLInputElement>("#elev-slider");
    if (elevSlider) {
      elevSlider.oninput = () => this.store.setTargetElevation(Number(elevSlider.value));
    }

    this.root.querySelectorAll<HTMLElement>("[data-action]").forEach((el) => {
      el.onclick = () => {
        switch (el.dataset.action) {
          case "confirm-trace":
            void this.store.submitDraft();
            break;
          case "undo-point":
            this.store.undoDraftPoint();
            break;
          case "cancel-trace":
            this.store.clearDraft();
            break;
          case "toggle-mode":
            void this.store.toggleConnectionMode();
            break;
          case "reset":
            void this.store.resetFarm();
            break;
          case "harvest-all":
            this.store.harvestAllReady();
            break;
          case "open-shop":
            this.store.setModal("shop");
            break;
          case "open-expand":
            this.store.setModal("expand");
            break;
          case "close-modal":
            this.store.setModal("none");
            break;
          case "toggle-report":
            this.store.toggleReport();
            break;
        }
      };
    });
  }
}

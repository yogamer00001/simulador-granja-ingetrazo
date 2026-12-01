import { useRef } from "react";
import { computeRoleGameplayBonuses } from "../engine/glbAnalyzer";
import type { FarmStore } from "../state/farmStore";
import {
  BUILDING_ROLES,
  CROP_SPECS,
  WEATHER_CATALOG,
  type BuildingRole,
  type ConnectionStatus,
  type CropType,
  type FarmState,
  type ToolMode,
} from "../types/farm";

interface ToolDef {
  id: ToolMode;
  key: string;
  label: string;
  hint: string;
}

const TOOLS: ToolDef[] = [
  {
    id: "place_model",
    key: "1",
    label: "Colocar 3D",
    hint: "Coloca tus modelos .GLB de IngeTrazo (escala 1:1, zapata automática). Tecla R para rotar.",
  },
  {
    id: "parcel",
    key: "2",
    label: "Parcela",
    hint: "Marca 3+ vértices en el terreno 3D para delimitar una parcela cultivable.",
  },
  {
    id: "canal",
    key: "3",
    label: "Canal Riego",
    hint: "Traza desde el manantial NW cuesta abajo para irrigación por gravedad.",
  },
  {
    id: "road",
    key: "4",
    label: "Camino",
    hint: "Traza un camino rural para obtener +20% de bonificación en cosechas.",
  },
  {
    id: "level",
    key: "5",
    label: "Nivelar",
    hint: "Marca 3+ vértices y fija la cota Z objetivo (cálculo de corte y relleno m³).",
  },
  {
    id: "plant",
    key: "6",
    label: "Plantar",
    hint: "Haz clic dentro de una parcela validada para sembrar.",
  },
  {
    id: "harvest",
    key: "7",
    label: "Cosechar",
    hint: "Haz clic en cultivos maduros para vender o en marchitos para limpiar.",
  },
  {
    id: "inspect",
    key: "8",
    label: "Inspección",
    hint: "Selecciona cualquier edificio 3D colocado para ver su ficha técnica CAD o demolerlo.",
  },
];

function badgeInfo(status: ConnectionStatus): { text: string; cls: string } {
  switch (status) {
    case "online_ingetrazo":
      return { text: "IngeTrazo API", cls: "badge-online" };
    case "online_mock":
      return { text: "Bridge Python", cls: "badge-mock" };
    case "backend_fallback":
      return { text: "Bridge Local", cls: "badge-warn" };
    case "offline_fallback":
      return { text: "Web Autónomo", cls: "badge-standalone" };
    default:
      return { text: "Conectando...", cls: "badge-warn" };
  }
}

interface HudOverlayProps {
  store: FarmStore;
  state: FarmState;
}

export function HudOverlay({ store, state }: HudOverlayProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const badge = badgeInfo(state.connectionStatus);
  const activeToolMeta = TOOLS.find((t) => t.id === state.activeTool) ?? TOOLS[0];
  const isTracing = ["parcel", "canal", "level", "road"].includes(state.activeTool);
  const readyCount = Array.from(state.crops.values()).filter((c) => c.stage === 3).length;
  const unlockedCount = state.sectors.filter((s) => s.unlocked).length;
  const weather = WEATHER_CATALOG[state.weather];

  const activeAsset = store.getActiveAsset();
  const hoverPreview =
    state.activeTool === "place_model" && state.hoveredWorld
      ? store.previewModelPlacement(state.hoveredWorld.x, state.hoveredWorld.y)
      : null;

  const selectedBuilding = state.selectedBuildingId
    ? state.buildings.find((b) => b.instanceId === state.selectedBuildingId) ?? null
    : null;

  const hover = state.hoveredCell;
  const hoverSector = hover ? store.getSectorForCell(hover.gx, hover.gy) : null;
  const minZ = state.terrain ? Math.floor(state.terrain.min_elevation) : 4;
  const maxZ = state.terrain ? Math.ceil(state.terrain.max_elevation) : 26;

  const handleFileChange = (evt: React.ChangeEvent<HTMLInputElement>) => {
    const file = evt.target.files?.[0];
    if (file) {
      void store.importGlbFromFile(file);
    }
    evt.target.value = "";
  };

  return (
    <div id="hud-root">
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        style={{ display: "none" }}
        onChange={handleFileChange}
      />

      {/* TOP CAD & SIMULATION BAR */}
      <header className="hud-topbar">
        <div className="top-left">
          <div className="brand">
            <span className="brand-dot" />
            <strong>AgroTrazo 3D</strong>
          </div>

          <div className="kpi-pill">
            <span className="kpi-label">SALDO</span>
            <strong className="kpi-val money">${state.budget.toFixed(0)}</strong>
          </div>

          <div className="kpi-pill">
            <span className="kpi-label">DÍA {Math.floor(state.day)}</span>
            <strong className="kpi-val">{weather.label}</strong>
          </div>

          <div className="kpi-pill" title="Capacidad de almacenamiento según tus graneros y silos 3D">
            <span className="kpi-label">ALMACÉN</span>
            <strong className="kpi-val">{state.storageCapacity} u.</strong>
          </div>

          <div className="speed-group">
            {([0, 1, 2] as const).map((sp) => (
              <button
                key={sp}
                className={`btn-chip ${state.simSpeed === sp ? "active" : ""}`}
                onClick={() => store.setSimSpeed(sp)}
              >
                {sp === 0 ? "⏸" : `${sp}x`}
              </button>
            ))}
          </div>
        </div>

        <div className="top-telemetry">
          {hover ? (
            <>
              <div className="tele-item">
                <span>X / Y</span>
                <strong>
                  {state.hoveredWorld?.x.toFixed(0)}m, {state.hoveredWorld?.y.toFixed(0)}m
                </strong>
              </div>
              <div className="tele-item">
                <span>COTA Z</span>
                <strong>{hover.elevation.toFixed(1)}m</strong>
              </div>
              <div className="tele-item">
                <span>PEND.</span>
                <strong
                  className={
                    hover.slope_pct > 14
                      ? "text-bad"
                      : hover.slope_pct > 8
                        ? "text-warn"
                        : "text-good"
                  }
                >
                  {hover.slope_pct.toFixed(1)}%
                </strong>
              </div>
              <div className="tele-item">
                <span>ESTADO</span>
                <strong>
                  {hoverSector && !hoverSector.unlocked
                    ? "Bloqueado"
                    : hover.irrigated
                      ? "Irrigado"
                      : "Secano"}
                </strong>
              </div>
            </>
          ) : (
            <span className="tele-placeholder">
              Cámara CAD: Arrastra para orbitar · Rueda para zoom · Arrastra archivos .GLB aquí
            </span>
          )}
        </div>

        <div className="top-right">
          <div className="layer-pills" title="Vistas de cámara CAD">
            <button
              className={`pill-toggle ${state.cameraPreset === "isometric" ? "on" : ""}`}
              onClick={() => store.setCameraPreset("isometric")}
            >
              Iso
            </button>
            <button
              className={`pill-toggle ${state.cameraPreset === "perspective" ? "on" : ""}`}
              onClick={() => store.setCameraPreset("perspective")}
            >
              3D
            </button>
            <button
              className={`pill-toggle ${state.cameraPreset === "top" ? "on" : ""}`}
              onClick={() => store.setCameraPreset("top")}
            >
              Planta
            </button>
          </div>

          <div className="layer-pills" title="Capas CAD y topografía">
            <button
              className={`pill-toggle ${state.layers.grid ? "on" : ""}`}
              onClick={() => store.toggleLayer("grid")}
            >
              Grilla
            </button>
            <button
              className={`pill-toggle ${state.layers.contours ? "on" : ""}`}
              onClick={() => store.toggleLayer("contours")}
            >
              Curvas
            </button>
            <button
              className={`pill-toggle ${state.layers.slopeMap ? "on" : ""}`}
              onClick={() => store.toggleLayer("slopeMap")}
            >
              Pend.
            </button>
            <button
              className={`pill-toggle ${state.layers.irrigation ? "on" : ""}`}
              onClick={() => store.toggleLayer("irrigation")}
            >
              Agua
            </button>
          </div>

          <button
            className="btn-primary"
            onClick={() => fileInputRef.current?.click()}
            title="Importar modelo 3D (.glb / .gltf) exportado desde IngeTrazo"
          >
            + Importar .GLB
          </button>

          <button
            className={`btn-action ${state.activeModal === "models" ? "active" : ""}`}
            onClick={() => store.setModal("models")}
          >
            Mis Modelos ({state.modelLibrary.length})
          </button>

          <button
            className={`btn-action ${state.activeModal === "shop" ? "active" : ""}`}
            onClick={() => store.setModal("shop")}
          >
            Tienda
          </button>

          <button
            className={`btn-action ${state.activeModal === "expand" ? "active" : ""}`}
            onClick={() => store.setModal("expand")}
          >
            Sectores {unlockedCount}/{state.sectors.length}
          </button>

          <button
            className={`conn-badge ${badge.cls}`}
            onClick={() => void store.toggleConnectionMode()}
            title="Alternar entre Bridge Python y Modo Web Autónomo"
          >
            {badge.text}
          </button>

          <button
            className="btn-ghost"
            onClick={() => void store.resetFarm()}
            title="Reiniciar terreno"
          >
            ↺
          </button>
        </div>
      </header>

      {/* SELECTED PLACED BUILDING CAD INSPECTOR */}
      {selectedBuilding && (
        <aside className="inspector-float">
          <div className="report-head">
            <div>
              <strong>{selectedBuilding.name}</strong>
              <span className="provider-tag">{BUILDING_ROLES[selectedBuilding.role].shortLabel}</span>
            </div>
            <button className="btn-close-sm" onClick={() => store.selectBuilding(null)}>
              ✕
            </button>
          </div>
          <div className="report-rows">
            <div className="report-row">
              <span>Dimensiones 1:1</span>
              <strong>
                {selectedBuilding.metrics.widthM}×{selectedBuilding.metrics.depthM}×
                {selectedBuilding.metrics.heightM} m
              </strong>
            </div>
            <div className="report-row">
              <span>Volumen / Huella</span>
              <strong>
                {selectedBuilding.metrics.volumeM3} m³ · {selectedBuilding.metrics.footprintM2} m²
              </strong>
            </div>
            <div className="report-row">
              <span>Cimentación (zócalo)</span>
              <strong>
                {selectedBuilding.foundation.concreteVolumeM3} m³ (h=
                {selectedBuilding.foundation.plinthHeightM}m)
              </strong>
            </div>
            <div className="report-row">
              <span>Durabilidad material</span>
              <strong className="text-good">{selectedBuilding.metrics.durabilityScore}/100</strong>
            </div>
            <div className="report-row">
              <span>Costo invertido</span>
              <strong className="text-warn">${selectedBuilding.totalCost}</strong>
            </div>
          </div>

          {selectedBuilding.metrics.materials.length > 0 && (
            <div className="mat-mini-list">
              {selectedBuilding.metrics.materials.slice(0, 3).map((m) => (
                <div key={m.rawName} className="mat-chip">
                  <span className="crop-dot-sm" style={{ background: m.swatchHex }} />
                  <span>{m.categoryLabel}</span>
                  <b>{m.areaM2} m²</b>
                </div>
              ))}
            </div>
          )}

          <button
            className="btn-danger full-w"
            onClick={() => store.demolishBuilding(selectedBuilding.instanceId)}
          >
            Retirar estructura (+${Math.round(selectedBuilding.totalCost * 0.5)})
          </button>
        </aside>
      )}

      {/* LAST INGETRAZO CALCULATION REPORT */}
      {state.lastReport && state.reportExpanded && !selectedBuilding && (
        <aside className="report-float">
          <div className="report-head">
            <div>
              <strong>{state.lastReport.title}</strong>
              <span className="provider-tag">
                {state.lastReport.provider === "frontend_offline"
                  ? "motor web TS"
                  : state.lastReport.provider}
              </span>
            </div>
            <button className="btn-close-sm" onClick={() => store.toggleReport()}>
              ✕
            </button>
          </div>
          <div className="report-rows">
            {state.lastReport.metrics.map((m) => (
              <div key={m.label} className="report-row">
                <span>{m.label}</span>
                <strong className={m.tone ? `text-${m.tone}` : ""}>{m.value}</strong>
              </div>
            ))}
          </div>
          {state.lastReport.warnings.length > 0 && (
            <div className="report-warnings">
              {state.lastReport.warnings.map((w, i) => (
                <p key={i}>⚠ {w}</p>
              ))}
            </div>
          )}
        </aside>
      )}

      {state.isCalculating && (
        <div className="calculating-banner">
          <span className="spinner" />
          <span>{state.calculatingLabel || "Procesando geometría 3D..."}</span>
        </div>
      )}

      <div className="toast-stack">
        {state.toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.level}`}>
            {t.text}
          </div>
        ))}
      </div>

      {/* BOTTOM CAD & SIMULATION DOCK */}
      <footer className="hud-dock">
        <div className="dock-context">
          <span className="tool-hint">
            <strong>{activeToolMeta.label}:</strong> {activeToolMeta.hint}
          </span>

          {state.activeTool === "place_model" && activeAsset && (
            <div className="place-strip">
              <span className="active-model-pill">
                <b>{activeAsset.name}</b> ({BUILDING_ROLES[activeAsset.role].shortLabel})
                {activeAsset.sourceKind === "reference_box" && <em> · Caja prueba</em>}
              </span>

              {hoverPreview && (
                <span className="cost-preview">
                  Obra <b>${activeAsset.metrics.structureCost}</b> + Zapata{" "}
                  <b>{hoverPreview.foundation.concreteVolumeM3}m³</b> (
                  <b>${hoverPreview.foundation.foundationCost}</b>) ={" "}
                  <strong className={hoverPreview.totalCost <= state.budget ? "text-good" : "text-bad"}>
                    ${hoverPreview.totalCost}
                  </strong>
                </span>
              )}

              <button className="btn-ghost" onClick={() => store.rotatePlacement(45)}>
                Rotar {state.placementRotationDeg}° [R]
              </button>
              <button
                className={`btn-ghost ${state.snapToGrid ? "active" : ""}`}
                onClick={() => store.toggleSnapToGrid()}
              >
                Anclaje 2m: {state.snapToGrid ? "ON" : "OFF"}
              </button>
              <button className="btn-action" onClick={() => store.setModal("models")}>
                Cambiar Modelo
              </button>
            </div>
          )}

          {state.activeTool === "level" && (
            <div className="level-control">
              <label>
                Cota Z objetivo: <strong>{state.targetElevationM.toFixed(1)} m</strong>
              </label>
              <input
                type="range"
                min={minZ}
                max={maxZ}
                step={0.5}
                value={state.targetElevationM}
                onChange={(e) => store.setTargetElevation(Number(e.target.value))}
              />
            </div>
          )}

          {isTracing && (
            <div className="trace-actions">
              <span>
                Vértices: <strong>{state.draftPoints.length}</strong>
              </span>
              <button
                className="btn-primary"
                disabled={
                  state.draftPoints.length <
                    (state.activeTool === "canal" || state.activeTool === "road" ? 2 : 3) ||
                  state.isCalculating
                }
                onClick={() => void store.submitDraft()}
              >
                Confirmar [Enter]
              </button>
              <button
                className="btn-ghost"
                disabled={state.draftPoints.length === 0}
                onClick={() => store.undoDraftPoint()}
              >
                Deshacer
              </button>
              <button
                className="btn-ghost"
                disabled={state.draftPoints.length === 0}
                onClick={() => store.clearDraft()}
              >
                Cancelar
              </button>
            </div>
          )}

          {state.activeTool === "plant" && (
            <div className="seed-picker">
              {(Object.keys(CROP_SPECS) as CropType[]).map((id) => {
                const s = CROP_SPECS[id];
                return (
                  <button
                    key={id}
                    className={`seed-btn ${state.selectedCrop === id ? "active" : ""}`}
                    onClick={() => store.setSelectedCrop(id)}
                  >
                    <span className="seed-title">
                      <i className="crop-dot-sm" style={{ background: s.color }} />
                      {s.label} <b>×{state.seedInventory[id]}</b>
                    </span>
                    <small>
                      ${s.seedCost} → ${s.harvestValue} · ≤{s.maxSlopePct}%
                    </small>
                  </button>
                );
              })}
            </div>
          )}

          {readyCount > 0 && (
            <button className="btn-harvest" onClick={() => store.harvestAllReady()}>
              ★ Cosechar Todo ({readyCount})
            </button>
          )}
        </div>

        <nav className="tool-dock">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`dock-btn ${state.activeTool === t.id ? "active" : ""}`}
              onClick={() => store.setTool(t.id)}
              title={`${t.label} (Tecla ${t.key})`}
            >
              <span className="dock-key">{t.key}</span>
              <span className="dock-label">{t.label}</span>
            </button>
          ))}
        </nav>
      </footer>

      {/* MODAL: IMPORT REVIEW (ROLE ASSIGNMENT & REAL METRADO FROM INGETRAZO GLB) */}
      {state.activeModal === "import_review" && state.pendingImportAsset && (
        <div className="modal-backdrop" onClick={() => store.setModal("none")}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Inspección CAD — Modelo IngeTrazo (.GLB/.GLTF)</h2>
                <p className="muted">
                  Archivo: <b>{state.pendingImportAsset.fileName}</b> · Escala 1:1 (1 unidad = 1 metro) · Pivote normalizado a suelo (minY = 0)
                </p>
              </div>
              <button className="btn-ghost" onClick={() => store.setModal("none")}>
                ✕
              </button>
            </div>

            <div className="import-grid">
              <div className="import-col">
                <label className="field-label">Nombre de la estructura</label>
                <input
                  className="text-input"
                  value={state.pendingImportAsset.name}
                  onChange={(e) => store.updatePendingImportMeta({ name: e.target.value })}
                />

                <div className="axis-row">
                  <span>Orientación de exportación:</span>
                  <button
                    className={`btn-chip ${!state.pendingImportAsset.zUp ? "active" : ""}`}
                    onClick={() => void store.updatePendingImportZUp(false)}
                  >
                    Y-Up (glTF estándar)
                  </button>
                  <button
                    className={`btn-chip ${state.pendingImportAsset.zUp ? "active" : ""}`}
                    onClick={() => void store.updatePendingImportZUp(true)}
                  >
                    Z-Up (CAD / SketchUp)
                  </button>
                </div>

                <label className="field-label">Rol funcional en la granja</label>
                <div className="role-grid">
                  {(Object.keys(BUILDING_ROLES) as BuildingRole[]).map((roleId) => {
                    const r = BUILDING_ROLES[roleId];
                    const selected = state.pendingImportAsset?.role === roleId;
                    return (
                      <button
                        key={roleId}
                        className={`role-card ${selected ? "active" : ""}`}
                        onClick={() => store.updatePendingImportMeta({ role: roleId })}
                      >
                        <strong>{r.shortLabel}</strong>
                        <small>{r.description}</small>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="import-col">
                <div className="metrado-box">
                  <h3>Metrado Real Extraído</h3>
                  <div className="report-rows">
                    <div className="report-row">
                      <span>Dimensiones (Ancho × Fondo × Alto)</span>
                      <strong>
                        {state.pendingImportAsset.metrics.widthM} ×{" "}
                        {state.pendingImportAsset.metrics.depthM} ×{" "}
                        {state.pendingImportAsset.metrics.heightM} m
                      </strong>
                    </div>
                    <div className="report-row">
                      <span>Huella en terreno</span>
                      <strong>{state.pendingImportAsset.metrics.footprintM2} m²</strong>
                    </div>
                    <div className="report-row">
                      <span>Volumen calculado</span>
                      <strong>{state.pendingImportAsset.metrics.volumeM3} m³</strong>
                    </div>
                    <div className="report-row">
                      <span>Superficie envolvente</span>
                      <strong>{state.pendingImportAsset.metrics.surfaceAreaM2} m²</strong>
                    </div>
                    <div className="report-row">
                      <span>Mallas / Triángulos</span>
                      <strong>
                        {state.pendingImportAsset.metrics.meshCount} /{" "}
                        {state.pendingImportAsset.metrics.triangleCount.toLocaleString()}
                      </strong>
                    </div>
                    <div className="report-row">
                      <span>Costo base estructura</span>
                      <strong className="text-warn">
                        ${state.pendingImportAsset.metrics.structureCost} (+ zapata según pendiente)
                      </strong>
                    </div>
                    {(() => {
                      const b = computeRoleGameplayBonuses(
                        state.pendingImportAsset.role,
                        state.pendingImportAsset.metrics
                      );
                      return (
                        <>
                          {b.storageBonus > 0 && (
                            <div className="report-row">
                              <span>Bono almacenamiento</span>
                              <strong className="text-good">+{b.storageBonus} unidades</strong>
                            </div>
                          )}
                          {b.irrigationRadiusM > 0 && (
                            <div className="report-row">
                              <span>Radio irrigación</span>
                              <strong className="text-good">{b.irrigationRadiusM} m</strong>
                            </div>
                          )}
                          {b.greenhouseRadiusM > 0 && (
                            <div className="report-row">
                              <span>Radio invernadero</span>
                              <strong className="text-good">{b.greenhouseRadiusM} m</strong>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div className="metrado-box">
                  <h3>Materiales Detectados ({state.pendingImportAsset.metrics.materials.length})</h3>
                  <div className="mat-table">
                    {state.pendingImportAsset.metrics.materials.map((m) => (
                      <div key={m.rawName} className="mat-row">
                        <span className="mat-name">
                          <i className="crop-dot-sm" style={{ background: m.swatchHex }} />
                          {m.rawName} <small>({m.categoryLabel})</small>
                        </span>
                        <span>{m.areaM2} m²</span>
                        <strong>${m.subtotalCost.toFixed(0)}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  className="btn-primary full-w"
                  onClick={() => store.confirmPendingImport()}
                >
                  Añadir a Mis Modelos y Colocar en Terreno 3D
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MY INGETRAZO MODELS LIBRARY */}
      {state.activeModal === "models" && (
        <div className="modal-backdrop" onClick={() => store.setModal("none")}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Mis Modelos 3D de IngeTrazo</h2>
                <p className="muted">
                  Guarda tus archivos en <code>frontend/public/mis-modelos/</code> o impórtalos al instante arrastrando cualquier <code>.glb / .gltf</code>.
                </p>
              </div>
              <div className="modal-head-right">
                <button className="btn-primary" onClick={() => fileInputRef.current?.click()}>
                  + Subir .GLB / .GLTF
                </button>
                <button className="btn-ghost" onClick={() => store.setModal("none")}>
                  ✕
                </button>
              </div>
            </div>

            <div className="shop-grid">
              {state.modelLibrary.map((asset) => {
                const isActive = state.activeAssetId === asset.id;
                return (
                  <div
                    key={asset.id}
                    className={`shop-card ${isActive ? "card-active" : ""}`}
                  >
                    <div className="shop-card-head">
                      <div>
                        <strong>{asset.name}</strong>
                        <small>
                          {asset.sourceKind === "reference_box"
                            ? "Caja geométrica de prueba"
                            : asset.sourceKind === "manifest_glb"
                              ? "Carpeta public/mis-modelos/"
                              : "Importado desde IngeTrazo"}
                        </small>
                      </div>
                      <span className="roi-pill">${asset.metrics.structureCost}</span>
                    </div>

                    <div className="shop-specs">
                      <span>
                        Medidas:{" "}
                        <b>
                          {asset.metrics.widthM}×{asset.metrics.depthM}×{asset.metrics.heightM}m
                        </b>
                      </span>
                      <span>
                        Volumen: <b>{asset.metrics.volumeM3} m³</b>
                      </span>
                      <span>
                        Huella: <b>{asset.metrics.footprintM2} m²</b>
                      </span>
                      <span>
                        Durab.: <b>{asset.metrics.durabilityScore}/100</b>
                      </span>
                    </div>

                    <label className="field-label-sm">Rol asignado:</label>
                    <select
                      className="select-input"
                      value={asset.role}
                      onChange={(e) =>
                        store.updateLibraryAssetRole(asset.id, e.target.value as BuildingRole)
                      }
                    >
                      {(Object.keys(BUILDING_ROLES) as BuildingRole[]).map((r) => (
                        <option key={r} value={r}>
                          {BUILDING_ROLES[r].label}
                        </option>
                      ))}
                    </select>

                    <button
                      className="btn-primary full-w"
                      onClick={() => store.selectLibraryAsset(asset.id)}
                    >
                      {isActive ? "Seleccionado — Colocar en 3D" : "Colocar en Terreno 3D"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: SEED SHOP */}
      {state.activeModal === "shop" && (
        <div className="modal-backdrop" onClick={() => store.setModal("none")}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Tienda de Semillas</h2>
                <p className="muted">Elige cultivos según pendiente y cobertura hídrica.</p>
              </div>
              <div className="modal-head-right">
                <span className="modal-balance">
                  Saldo: <strong>${state.budget.toFixed(0)}</strong>
                </span>
                <button className="btn-ghost" onClick={() => store.setModal("none")}>
                  ✕
                </button>
              </div>
            </div>

            <div className="shop-grid">
              {(Object.keys(CROP_SPECS) as CropType[]).map((id) => {
                const s = CROP_SPECS[id];
                const roi = Math.round(((s.harvestValue - s.seedCost) / s.seedCost) * 100);
                return (
                  <div key={id} className="shop-card">
                    <div className="shop-card-head">
                      <span className="crop-dot" style={{ background: s.color }} />
                      <div>
                        <strong>{s.label}</strong>
                        <small>
                          Stock: <b>{state.seedInventory[id]}</b>
                        </small>
                      </div>
                      <span className="roi-pill">+{roi}%</span>
                    </div>
                    <p className="shop-desc">{s.description}</p>
                    <div className="shop-specs">
                      <span>
                        Cosecha: <b>${s.harvestValue}</b>
                      </span>
                      <span>
                        Pendiente ≤ <b>{s.maxSlopePct}%</b>
                      </span>
                    </div>
                    <div className="shop-actions">
                      <button
                        className="btn-ghost"
                        disabled={state.budget < s.seedCost}
                        onClick={() => store.buySeeds(id, 1)}
                      >
                        x1 (${s.seedCost})
                      </button>
                      <button
                        className="btn-primary"
                        disabled={state.budget < s.packPrice5}
                        onClick={() => store.buySeeds(id, 5)}
                      >
                        Pack x5 (${s.packPrice5})
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: LAND SECTOR EXPANSION */}
      {state.activeModal === "expand" && (
        <div className="modal-backdrop" onClick={() => store.setModal("none")}>
          <div className="modal-panel modal-compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>Expansión de Sectores del Valle</h2>
                <p className="muted">Adquiere terreno adicional para tus obras de IngeTrazo.</p>
              </div>
              <div className="modal-head-right">
                <span className="modal-balance">
                  Saldo: <strong>${state.budget.toFixed(0)}</strong>
                </span>
                <button className="btn-ghost" onClick={() => store.setModal("none")}>
                  ✕
                </button>
              </div>
            </div>

            <div className="sector-grid">
              {state.sectors.map((sec) => {
                const tiles = (sec.maxGx - sec.minGx + 1) * (sec.maxGy - sec.minGy + 1);
                return (
                  <div
                    key={sec.id}
                    className={`sector-card ${sec.unlocked ? "unlocked" : ""}`}
                  >
                    <div className="sector-head">
                      <strong>{sec.name}</strong>
                      <span className={`sector-badge ${sec.unlocked ? "open" : "locked"}`}>
                        {sec.unlocked ? "ACTIVO" : `$${sec.cost}`}
                      </span>
                    </div>
                    <p className="shop-desc">{sec.description}</p>
                    <div className="sector-meta">
                      <span>
                        Superficie: <b>{tiles * 100} m²</b>
                      </span>
                      <span>
                        Grilla: X[{sec.minGx}-{sec.maxGx}] Y[{sec.minGy}-{sec.maxGy}]
                      </span>
                    </div>
                    {sec.unlocked ? (
                      <button className="btn-ghost" disabled>
                        Sector en propiedad
                      </button>
                    ) : (
                      <button
                        className="btn-primary"
                        disabled={state.budget < sec.cost}
                        onClick={() => store.unlockSector(sec.id)}
                      >
                        Comprar Expansión (${sec.cost})
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

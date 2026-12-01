import { useEffect, useState, useSyncExternalStore } from "react";
import { IngeTrazoClient } from "./api/ingeTrazoClient";
import { FarmCanvas3D } from "./scene/FarmCanvas3D";
import { FarmStore } from "./state/farmStore";
import type { ToolMode } from "./types/farm";
import { HudOverlay } from "./ui/HudOverlay";

const client = new IngeTrazoClient();
const farmStore = new FarmStore(client);

const SHORTCUTS: Record<string, ToolMode> = {
  "1": "place_model",
  "2": "parcel",
  "3": "canal",
  "4": "road",
  "5": "level",
  "6": "plant",
  "7": "harvest",
  "8": "inspect",
};

export function App() {
  const state = useSyncExternalStore(
    (cb) => farmStore.subscribe(cb),
    () => farmStore.getState()
  );
  const [draggingFile, setDraggingFile] = useState(false);

  useEffect(() => {
    void farmStore.loadTerrain();
    void farmStore.loadManifestModels();
  }, []);

  useEffect(() => {
    const onKeyDown = (evt: KeyboardEvent) => {
      const target = evt.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) {
        return;
      }

      if (SHORTCUTS[evt.key]) {
        farmStore.setTool(SHORTCUTS[evt.key]);
        return;
      }
      if (evt.key.toLowerCase() === "r") {
        farmStore.rotatePlacement(45);
        return;
      }
      if (evt.key === "Enter") {
        void farmStore.submitDraft();
        return;
      }
      if (evt.key === "Escape") {
        farmStore.clearDraft();
        if (farmStore.getState().activeModal !== "none") {
          farmStore.setModal("none");
        }
        return;
      }
      if ((evt.ctrlKey || evt.metaKey) && evt.key.toLowerCase() === "z") {
        farmStore.undoDraftPoint();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleDragOver = (evt: React.DragEvent) => {
    evt.preventDefault();
    if (!draggingFile) setDraggingFile(true);
  };

  const handleDragLeave = (evt: React.DragEvent) => {
    if (evt.currentTarget.contains(evt.relatedTarget as Node | null)) return;
    setDraggingFile(false);
  };

  const handleDrop = (evt: React.DragEvent) => {
    evt.preventDefault();
    setDraggingFile(false);
    const file = evt.dataTransfer.files?.[0];
    if (file) {
      void farmStore.importGlbFromFile(file);
    }
  };

  return (
    <div
      id="app"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <FarmCanvas3D store={farmStore} state={state} />
      <HudOverlay store={farmStore} state={state} />

      {draggingFile && (
        <div className="drop-overlay">
          <div className="drop-box">
            <strong>Suelta tu modelo .GLB / .GLTF de IngeTrazo</strong>
            <span>Se calcularán sus medidas 1:1, volumen (m³), materiales y cimentación automáticamente.</span>
          </div>
        </div>
      )}
    </div>
  );
}

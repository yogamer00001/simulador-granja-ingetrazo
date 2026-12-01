import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles/main.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Contenedor #root no encontrado.");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>
);

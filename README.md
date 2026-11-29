# AgroTrazo — Simulador de Granja Isométrico impulsado por IngeTrazo

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Phaser 3](https://img.shields.io/badge/Phaser-3.87-8E44AD)](https://phaser.io/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Cloud-Ready](https://img.shields.io/badge/Modo%20Web-Cloud--Ready-22C55E)](#modo-web-independiente-cloud-ready)

**AgroTrazo** es un videojuego web de simulación agrícola en **2D isométrico** que integra conceptos reales de ingeniería civil y topografía mediante **IngeTrazo**. El jugador diseña parcelas poligonales, traza canales de riego por gravedad, nivela terrenos con cálculo de volúmenes de corte y relleno ($m^3$) y construye caminos rurales para maximizar la rentabilidad de su granja.

Funciona tanto conectado a un **Backend Bridge en FastAPI** (preparado para integrarse con **IngeTrazo** vía API REST o CLI `--headless --ai-bridge`) como en **Modo Web Autónomo (100% en navegador)**, listo para publicarse en cualquier hosting estático sin errores.

---

## Mecánicas Principales

### 1. Ingeniería Topográfica y Terreno (*Powered by IngeTrazo*)
- **Modelo Digital de Elevaciones (DEM 24×24):** Mapa isométrico con biomas según cota $Z$ (valle fértil, pradera media, ladera alta y cumbre rocosa) y **curvas de nivel** generadas mediante *Marching Squares*.
- **Parcelación Poligonal (`1`):** Traza polígonos cerrados para evaluar validez topológica (detección de auto-intersecciones), área neta ($m^2$), perímetro, pendiente media (%) y aptitud agronómica.
- **Canales de Riego por Gravedad (`2`):** Traza desde el manantial natural (esquina NW) cuesta abajo; el motor calcula la pendiente tramo a tramo ($\Delta z / d$), valida el flujo gravitacional (animando la velocidad de la corriente) y alerta si existe contrapendiente que requiera bombeo.
- **Nivelación de Terrenos (`4`):** Define un polígono y una cota objetivo $Z$ para calcular volúmenes exactos de **corte y relleno ($m^3$)**, costo de movimiento de tierra y regenerar en tiempo real las elevaciones y curvas de nivel.
- **Caminos Rurales (`3`):** Evalúa la rasante máxima admisible ($\le 12\%$) y otorga un **+20% de bonificación logística** a las cosechas cercanas.

### 2. Ciclo Agrícola, Clima y Economía
- **5 Cultivos con perfil topográfico propio:** *Trigo*, *Maíz*, *Girasol*, *Vid* (ideal para laderas de hasta 24% de pendiente) y *Tomate* (cultivo gourmet de alto margen que exige terreno nivelado $\le 8\%$ y riego constante).
- **Fases visuales claras:** `Semilla → Brote → Crecimiento → Maduro` (con brillo indicador y partículas doradas al cosechar) y **`Marchito`** si el cultivo sufre estrés hídrico prolongado sin riego o pasa demasiado tiempo sin cosechar.
- **Clima Dinámico:** Alternancia entre *Soleado*, *Nublado*, *Lluvioso* (recarga humedad y lluvia animada) y *Seco* (aumenta evaporación y demanda de canales de riego).
- **Tienda de Semillas y Expansión de Terrenos:** Compra semillas unitarias o en **Packs x5 con descuento** y desbloquea progresivamente los **4 sectores del valle** (*Manantial y Meseta Central*, *Ladera del Sol*, *Vega Fértil* y *Valle Bajo*).

### 3. Interfaz (HUD) y Controles
- **Barra Superior:** Saldo, Día/Clima, controles de velocidad (`⏸ / 1x / 2x`), **telemetría topográfica en vivo bajo el cursor** (`POS`, `COTA Z`, `PEND.`, `HUMEDAD`, `ESTADO`), capas CAD/SIG (`Curvas`, `Pendiente`, `Agua`), acceso a **Tienda**, **Expandir** y conmutador de modo (`Bridge Python` ↔ `Web Autónomo`).
- **Barra Inferior de Herramientas:** Iconos claros con atajos de teclado `1`–`7`, controles de vértices (`Confirmar [Enter]`, `Deshacer [Ctrl+Z]`, `Cancelar [Esc]`), selector de cota $Z$ y cosecha rápida (`★ Cosechar Todo`).
- **Cámara:** Arrastrar con botón derecho/central o teclas `WASD` / Flechas para mover; rueda del ratón para zoom.

---

## Arquitectura del Proyecto

```text
simulador-granja-ingetrazo/
├── docs/
│   └── architecture.md        # Diagramas Mermaid, contratos REST y guía de conexión IngeTrazo
├── backend/                   # Middleware FastAPI + Pydantic v2 + IngeTrazoService
│   ├── app/
│   │   ├── adapters/          # MockTopographyAdapter, HttpIngeTrazoAdapter, HeadlessCliAdapter
│   │   ├── models/            # Contratos estrictamente tipados (DEM, parcelas, canales, obras)
│   │   ├── services/          # Orquestación y fallback automático transparente
│   │   └── routes/            # Endpoints REST /api/v1/*
│   └── tests/                 # Tests de integración con pytest + httpx
├── frontend/                  # Motor 2D isométrico (TypeScript + Vite + Phaser 3)
│   ├── src/
│   │   ├── api/               # Cliente HTTP con detección automática Cloud-Ready
│   │   ├── engine/            # Proyección isométrica + motor topográfico autónomo en TS
│   │   ├── game/              # FarmScene (Phaser 3, partículas, agua animada, clima)
│   │   ├── state/             # FarmStore (economía, tienda, expansión y ciclo agrícola)
│   │   └── ui/                # HudController + modales de tienda y expansión
│   └── src/__tests__/         # Tests de integración con Vitest
└── .env.example               # Variables para conectar IngeTrazo real (HTTP o Headless CLI)
```

Ver el detalle completo de los diagramas de flujo y contratos API en [docs/architecture.md](docs/architecture.md).

---

## Ejecución Local

### Requisitos
- **Python 3.11+**
- **Node.js 20+** y **npm**

### 1. Backend Bridge (Puerto `8000`)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Documentación interactiva OpenAPI disponible en `http://127.0.0.1:8000/docs`.

### 2. Frontend del Juego (Puerto `5173`)
```powershell
cd frontend
npm install
npm run dev
```
Abre `http://localhost:5173` en tu navegador.

---

## Modo Web Independiente (Cloud-Ready)

El frontend incluye una implementación completa en TypeScript del motor topográfico ([localFallback.ts](frontend/src/engine/localFallback.ts)) con paridad total respecto al backend Python (DEM, curvas de nivel *Marching Squares*, validación de auto-intersecciones, hidráulica de canales y cálculo de corte/relleno).

- Para generar el paquete listo para producción (Netlify, Vercel, GitHub Pages, Cloudflare Pages):
  ```powershell
  cd frontend
  npm run build
  ```
- Al desplegar `frontend/dist` en un dominio público sin configurar `VITE_API_BASE_URL`, el juego arranca automáticamente en **Modo Web Autónomo** sin intentar conectarse a `localhost:8000` ni producir errores de red en la consola.

---

## Conectar una Instancia Real de IngeTrazo

Copia `.env.example` a `backend/.env` y configura el adaptador que corresponda a tu entorno:
- **API REST / AI-Bridge HTTP:** `INGETRAZO_MODE=http`, `INGETRAZO_API_URL` y `INGETRAZO_API_KEY`.
- **CLI Headless / MCP local:** `INGETRAZO_MODE=headless_cli`, `INGETRAZO_CLI_PATH` e `INGETRAZO_PROJECT_PATH`.

---

## Pruebas Automatizadas

```powershell
# Backend (pytest)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend (Vitest + TypeScript + Build de producción)
cd frontend
npm test
npm run build
```

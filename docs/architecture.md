# Arquitectura del Sistema — AgroTrazo (Granja Isométrica + IngeTrazo)

## 1. Visión General

**AgroTrazo** es un simulador de granja 2D isométrico que delega los cálculos topográficos, geométricos e hidráulicos a **IngeTrazo** mediante un servicio intermedio (**Backend Bridge**) con capa de abstracción intercambiable (`IngeTrazoService`).

Esta arquitectura garantiza:
- **Desacoplamiento total** entre el bucle del juego (60 FPS en Phaser 3) y la latencia o protocolo de IngeTrazo.
- **Portabilidad de integración**: permite alternar entre motor `mock` (cálculo geométrico real en memoria), `http` (API REST / AI-Bridge) y `headless_cli` (`ingetrazo --headless --ai-bridge`) sin tocar una sola línea del frontend.
- **Resiliencia operativa**: fallbacks automáticos en backend y frontend con feedback visual (`Calculando trazo...` y `Modo Offline`).

---

## 2. Diagrama de Flujo de Datos

```mermaid
flowchart LR
    subgraph Client["Frontend (TypeScript + Phaser 3)"]
        UI["HUD Técnico + Telemetría"]
        Scene["FarmScene (Isométrico 2D + Trazado)"]
        Store["FarmStore (Estado + Ciclo Agrícola)"]
        ApiClient["IngeTrazoClient (HTTP + Timeout)"]
        OfflineEngine["LocalFallbackEngine (TS)"]
    end

    subgraph Bridge["Backend Bridge (Python + FastAPI)"]
        Router["REST API /api/v1/*"]
        Service["IngeTrazoService (Orquestador + Fallback)"]
        Mock["MockTopographyAdapter"]
        HttpAdapter["HttpIngeTrazoAdapter"]
        CliAdapter["HeadlessCliAdapter"]
    end

    subgraph External["IngeTrazo (Entorno Externo)"]
        RestSrv["API REST / AI-Bridge"]
        CliBin["ingetrazo --headless --ai-bridge (.igz)"]
    end

    UI <--> Store
    Scene <--> Store
    Store --> ApiClient
    ApiClient -->|"JSON sobre HTTP"| Router
    ApiClient -.->|"Timeout / Sin red"| OfflineEngine
    OfflineEngine -.->|"Estimación local"| Store

    Router --> Service
    Service -->|"mode=mock o fallback"| Mock
    Service -->|"mode=http"| HttpAdapter
    Service -->|"mode=headless_cli"| CliAdapter

    HttpAdapter -->|"HTTPS + Bearer/API Key"| RestSrv
    CliAdapter -->|"Subproceso JSON / MCP"| CliBin
```

---

## 3. Secuencia de Trazado y Actualización del Terreno

```mermaid
sequenceDiagram
    actor Jugador
    participant Scene as FarmScene (Phaser 3)
    participant Store as FarmStore
    participant Client as IngeTrazoClient
    participant Bridge as FastAPI / IngeTrazoService
    participant Engine as IngeTrazo (o MockAdapter)

    Jugador->>Scene: Traza polígono/polilínea y confirma
    Scene->>Store: submitParcel / submitCanal / submitLevel / submitRoad
    Store->>Scene: Estado = CALCULATING (ghost preview + spinner)
    Store->>Client: POST /api/v1/... (payload coordenadas mundo)
    Client->>Bridge: Petición HTTP con AbortController (timeout)
    Bridge->>Engine: Ejecuta cálculo topográfico / geométrico
    alt Respuesta exitosa
        Engine-->>Bridge: Métricas (área, pendientes, corte/relleno, celdas, curvas)
        Bridge-->>Client: 200 OK (DTO tipado)
        Client-->>Store: Actualiza terreno, parcelas, canales y economía
        Store-->>Scene: Redibuja elevaciones, curvas de nivel y capas
    else Timeout o fallo de conexión
        Client->>Client: Activa LocalFallbackEngine
        Client-->>Store: Respuesta marcada provider="frontend_offline"
        Store-->>Scene: Aplica cambio local + badge "Modo Offline"
    end
```

---

## 4. Contratos de API (`/api/v1`)

Todas las coordenadas enviadas por el cliente están en **metros del mundo de la granja** `(x, y)`, donde cada celda de la grilla DEM equivale a `cell_size_m = 10.0 m`.

| Endpoint | Método | Entrada principal | Salida clave |
| :--- | :--- | :--- | :--- |
| `/api/v1/health` | `GET` | — | Estado del bridge, proveedor activo (`mock`, `http`, `headless_cli`, `fallback_local`) y conectividad. |
| `/api/v1/terrain` | `GET` | — | Malla DEM completa (`cells[]` con `gx, gy, elevation, slope_pct, moisture, irrigated, has_road`), curvas de nivel (`contours[]`) y cotas min/max. |
| `/api/v1/terrain/reset` | `POST` | — | Reinicia el modelo DEM inicial y limpia parcelas/obras en sesión. |
| `/api/v1/parcels/evaluate` | `POST` | `{ polygon: Point2D[], name?: string }` | Validación topológica (sin auto-intersecciones), `area_m2`, `perimeter_m`, `avg_slope_pct`, `suitability`, `recommended_crops`, `cells[]`. |
| `/api/v1/canals/trace` | `POST` | `{ polyline: Point2D[], flow_rate_lps?: number }` | Análisis tramo a tramo (`slope_pct`, `flow_ok`), `gravity_valid`, `requires_pumping`, `irrigated_cells[]`, `construction_cost`, `warnings[]`. |
| `/api/v1/terrain/level` | `POST` | `{ polygon: Point2D[], target_elevation_m: number }` | Volúmenes `cut_m3`, `fill_m3`, `earthwork_cost`, `updated_cells[]` y nuevas `contours[]`. |
| `/api/v1/roads/trace` | `POST` | `{ polyline: Point2D[], width_m?: number }` | `length_m`, `max_slope_pct`, `grade_ok`, `construction_cost`, `logistics_bonus`, `road_cells[]`, `warnings[]`. |

---

## 5. Máquina de Estados de Conexión y Fallbacks

```mermaid
stateDiagram-v2
    [*] --> Connecting
    Connecting --> OnlineMock : Backend responde (provider=mock)
    Connecting --> OnlineIngeTrazo : Backend responde (provider=http/headless_cli)
    Connecting --> BackendFallback : Backend responde (provider=fallback_local)
    Connecting --> OfflineFallback : Error de red / Timeout

    OnlineMock --> Calculating : Jugador envía trazo
    OnlineIngeTrazo --> Calculating : Jugador envía trazo
    BackendFallback --> Calculating : Jugador envía trazo
    OfflineFallback --> Calculating : Jugador intenta trazo

    Calculating --> OnlineMock : Respuesta OK (mock)
    Calculating --> OnlineIngeTrazo : Respuesta OK (real)
    Calculating --> BackendFallback : Real falló -> Bridge usó mock local
    Calculating --> OfflineFallback : Timeout / Red caída -> Cálculo TS local
```

---

## 6. Cómo Conectar una Instancia Real de IngeTrazo

1. Copia `.env.example` a `backend/.env`.
2. Selecciona el modo de integración:
   - **Opción A — API REST / AI-Bridge HTTP:**
     ```env
     INGETRAZO_MODE=http
     INGETRAZO_API_URL=http://localhost:9000/api
     INGETRAZO_API_KEY=tu_token_aqui
     INGETRAZO_TIMEOUT_MS=5000
     INGETRAZO_ALLOW_FALLBACK=true
     ```
   - **Opción B — CLI Headless / MCP local:**
     ```env
     INGETRAZO_MODE=headless_cli
     INGETRAZO_CLI_PATH=C:\Program Files\IngeTrazo\ingetrazo.exe
     INGETRAZO_PROJECT_PATH=C:\Proyectos\granja_base.igz
     INGETRAZO_TIMEOUT_MS=8000
     INGETRAZO_ALLOW_FALLBACK=true
     ```
3. Reinicia el backend (`uvicorn app.main:app --reload`). Si el servicio real no responde y `INGETRAZO_ALLOW_FALLBACK=true`, el puente activará automáticamente el motor local y reportará `provider="fallback_local"` en el HUD.

# AgroTrazo 3D — Motor Web CAD para tus Modelos de IngeTrazo

[![React Three Fiber](https://img.shields.io/badge/Three.js-React%20Three%20Fiber-000000?logo=threedotjs)](https://docs.pmnd.rs/react-three-fiber)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python%203.12-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![GitHub Pages](https://img.shields.io/badge/Demo%20Live-GitHub%20Pages-22C55E)](https://yogamer00001.github.io/simulador-granja-ingetrazo/)

**Demo en vivo:** https://yogamer00001.github.io/simulador-granja-ingetrazo/

**AgroTrazo 3D** es un simulador agrícola y visor topográfico 3D (**Three.js + React Three Fiber**) diseñado específicamente para que **tú modeles, exportes e importes tus propios edificios, terrenos y obras en `.glb` / `.gltf` hechos en IngeTrazo** (sin catálogos inventados ni assets prefabricados).

---

## Flujo Real: IngeTrazo → AgroTrazo 3D

1. **Diseña en IngeTrazo:** Modela tu granero, silo, invernadero, casa, reservorio o infraestructura a **escala real 1:1 en metros** aplicando tus materiales (`Concreto`, `Ladrillo`, `Piedra`, `Madera`, `Acero`, `Vidrio`, etc.) y expórtalo como **`.glb`** (recomendado) o **`.gltf`**.
2. **Importa en 1 clic o Drag & Drop:**
   - **En vivo en el navegador:** Arrastra tu `.glb` directamente sobre el terreno 3D o haz clic en **`+ Importar .GLB`**.
   - **En el repositorio (permanente):** Guarda tus archivos en [`frontend/public/mis-modelos/`](frontend/public/mis-modelos/README.md) y regístralos en `manifest.json`.
3. **Análisis Automático CAD y Metrado Real:**
   - Normaliza el pivote al nivel de suelo (`minY = 0`), permite alternar orientación `Y-Up` / `Z-Up (CAD)` y conserva escala `1:1` (`1 unidad = 1 metro`).
   - Extrae automáticamente **dimensiones reales**, **huella ($m^2$)**, **volumen ($m^3$)**, **superficie por material** y calcula el **costo real de obra** y la **durabilidad**.
   - Te permite asignar su **rol funcional** (`Granero`, `Silo`, `Invernadero`, `Casa`, `Reservorio`, `Terreno` o `Estructura Libre`) vinculando volumen y materiales directamente al gameplay.
4. **Cimentación Automática en Pendientes (Zócalo de Concreto):**
   - Al colocar cualquier modelo 3D sobre terreno inclinado del DEM, el motor calcula el desnivel bajo las 4 esquinas de la huella, genera automáticamente el **zócalo/zapata de concreto** hasta el punto más bajo y suma sus $m^3$ reales al presupuesto.

> **Sin assets inventados:** Mientras incorporas tus propios `.glb` desde IngeTrazo, el proyecto incluye únicamente 2 cajas geométricas simples de referencia (*Caja Referencia 8×6×4m* y *5×5×9m*) para probar anclaje, rotación y cálculo de zapatas.

---

## Capacidades Topográficas y Agrícolas
- **Terreno 3D DEM (240×240 m):** Cámara orbital estilo CAD (`Iso`, `3D`, `Planta`), sombras en tiempo real, grilla de anclaje, curvas de nivel (*Marching Squares*) y mapa de pendientes.
- **Obras Civiles:** Parcelación poligonal, canales de riego por gravedad con partículas de flujo animadas, nivelación de terrenos con volúmenes de corte/relleno ($m^3$) y caminos rurales.
- **Modo Web Autónomo (*Cloud-Ready*):** Funciona 100% en navegador en GitHub Pages sin servidor externo, y también se conecta automáticamente al backend puente FastAPI (`/backend`) en local.

---

## Ejecución Local y Pruebas

```powershell
# Frontend 3D (Vite + React Three Fiber)
cd frontend
npm install
npm test
npm run dev      # http://127.0.0.1:5173
npm run build    # Build estático listo para producción

# Backend Bridge opcional (FastAPI)
cd backend
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

# Carpeta `mis-modelos` — Tus Modelos 3D de IngeTrazo

Esta carpeta está reservada exclusivamente para los modelos `.glb` y `.gltf` que diseñes y exportes desde **IngeTrazo**.

## Cómo usar tus modelos en AgroTrazo 3D

### Opción A — En tiempo real (sin tocar código)
1. Exporta tu modelo desde IngeTrazo como `.glb` (recomendado, incluye texturas y materiales en un solo archivo) o `.gltf`.
2. Abre AgroTrazo 3D en el navegador.
3. Haz clic en **«Importar .GLB»** o **arrastra y suelta** tu archivo directamente sobre el terreno 3D.
4. El analizador leerá automáticamente las dimensiones reales (escala `1:1` en metros), el volumen ($m^3$) y los materiales aplicados (concreto, ladrillo, madera, piedra, vidrio, acero), calculará el costo de obra y te permitirá asignarle su rol (`Granero`, `Silo`, `Invernadero`, `Casa`, `Reservorio`, `Terreno` o `Estructura Libre`).

### Opción B — Catálogo persistente del proyecto (`manifest.json`)
1. Copia tus archivos exportados aquí, por ejemplo: `frontend/public/mis-modelos/mi-granero.glb`.
2. Regístralos en `manifest.json`:
   ```json
   {
     "version": "1.0",
     "models": [
       {
         "id": "mi-granero",
         "name": "Granero Principal",
         "file": "mi-granero.glb",
         "defaultRole": "barn",
         "zUp": false
       }
     ]
   }
   ```
3. Al recargar el juego (o al hacer `git push` para publicar en GitHub Pages), aparecerán automáticamente en tu biblioteca **«Mis Modelos»**.

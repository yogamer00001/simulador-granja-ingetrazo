import Phaser from "phaser";
import {
  DEFAULT_ISO_ORIGIN,
  ELEVATION_SCALE,
  getTerrainBiome,
  getTerrainTileColor,
  isoToWorld,
  mixColors,
  shadeColor,
  tileDiamond,
  worldToIso,
} from "../engine/isometric";
import type { FarmStore } from "../state/farmStore";
import {
  CROP_SPECS,
  type CropInstance,
  type FarmState,
  type Point2D,
  type TerrainCell,
  type ToolMode,
  type VisualEffectEvent,
} from "../types/farm";

interface WorldParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  size: number;
  color: number;
  life: number;
  maxLife: number;
  shape: "circle" | "square" | "spark";
}

interface RainDrop {
  x: number;
  y: number;
  speed: number;
  len: number;
}

function pointInConvexQuad(
  px: number,
  py: number,
  quad: [Point2D, Point2D, Point2D, Point2D]
): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const cross = (b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x);
    if (Math.abs(cross) < 1e-6) continue;
    const current = cross > 0 ? 1 : -1;
    if (sign === 0) sign = current;
    else if (sign !== current) return false;
  }
  return true;
}

function tileHash(gx: number, gy: number, salt = 0): number {
  const n = Math.sin(gx * 127.1 + gy * 311.7 + salt * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

const TOOL_SHORTCUTS: Record<string, ToolMode> = {
  ONE: "parcel",
  TWO: "canal",
  THREE: "road",
  FOUR: "level",
  FIVE: "plant",
  SIX: "harvest",
  SEVEN: "inspect",
};

export class FarmScene extends Phaser.Scene {
  private bgGfx!: Phaser.GameObjects.Graphics;
  private terrainGfx!: Phaser.GameObjects.Graphics;
  private overlayGfx!: Phaser.GameObjects.Graphics;
  private dynamicGfx!: Phaser.GameObjects.Graphics;
  private particleGfx!: Phaser.GameObjects.Graphics;
  private draftGfx!: Phaser.GameObjects.Graphics;
  private weatherGfx!: Phaser.GameObjects.Graphics;

  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private camStartX = 0;
  private camStartY = 0;
  private lastClickTime = 0;
  private animPhase = 0;
  private needsStaticRedraw = true;
  private hasFittedCamera = false;

  private particles: WorldParticle[] = [];
  private rainDrops: RainDrop[] = [];

  private unsubscribe?: () => void;
  private unsubEffects?: () => void;

  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
  };

  constructor(private readonly store: FarmStore) {
    super({ key: "FarmScene" });
  }

  create(): void {
    this.cameras.main.setBackgroundColor(0x0b1324);

    this.bgGfx = this.add.graphics().setDepth(0).setScrollFactor(0);
    this.terrainGfx = this.add.graphics().setDepth(1);
    this.overlayGfx = this.add.graphics().setDepth(2);
    this.dynamicGfx = this.add.graphics().setDepth(3);
    this.particleGfx = this.add.graphics().setDepth(4);
    this.draftGfx = this.add.graphics().setDepth(5);
    this.weatherGfx = this.add.graphics().setDepth(6).setScrollFactor(0);

    this.drawSkyBackdrop();
    this.initRainDrops();
    this.fitCameraToMap();

    this.scale.on("resize", () => {
      this.drawSkyBackdrop();
      this.initRainDrops();
    });

    this.input.mouse?.disableContextMenu();

    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.wasd = {
        W: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W),
        A: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A),
        S: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S),
        D: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D),
      };

      this.input.keyboard.on("keydown-ENTER", () => {
        void this.store.submitDraft();
      });
      this.input.keyboard.on("keydown-ESC", () => {
        this.store.clearDraft();
        if (this.store.getState().activeModal !== "none") {
          this.store.setModal("none");
        }
      });
      this.input.keyboard.on("keydown-Z", (evt: KeyboardEvent) => {
        if (evt.ctrlKey || evt.metaKey) {
          this.store.undoDraftPoint();
        }
      });

      for (const [keyName, tool] of Object.entries(TOOL_SHORTCUTS)) {
        this.input.keyboard.on(`keydown-${keyName}`, () => {
          this.store.setTool(tool);
        });
      }
    }

    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      if (this.store.getState().activeModal !== "none") return;

      if (pointer.rightButtonDown() || pointer.middleButtonDown()) {
        this.isPanning = true;
        this.panStartX = pointer.x;
        this.panStartY = pointer.y;
        this.camStartX = this.cameras.main.scrollX;
        this.camStartY = this.cameras.main.scrollY;
        return;
      }

      if (pointer.leftButtonDown()) {
        this.handleLeftClick(pointer);
      }
    });

    this.input.on("pointerup", () => {
      this.isPanning = false;
    });

    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      if (this.isPanning) {
        const zoom = this.cameras.main.zoom;
        this.cameras.main.scrollX = this.camStartX - (pointer.x - this.panStartX) / zoom;
        this.cameras.main.scrollY = this.camStartY - (pointer.y - this.panStartY) / zoom;
        return;
      }
      if (this.store.getState().activeModal === "none") {
        this.updateHoverFromPointer(pointer);
      }
    });

    this.input.on(
      "wheel",
      (
        _pointer: Phaser.Input.Pointer,
        _go: Phaser.GameObjects.GameObject[],
        _dx: number,
        dy: number
      ) => {
        if (this.store.getState().activeModal !== "none") return;
        const nextZoom = Phaser.Math.Clamp(
          this.cameras.main.zoom - dy * 0.0008,
          0.45,
          1.9
        );
        this.cameras.main.setZoom(nextZoom);
      }
    );

    this.unsubscribe = this.store.subscribe((state) => {
      this.needsStaticRedraw = true;
      if (state.terrain && !this.hasFittedCamera) {
        this.fitCameraToMap();
        this.hasFittedCamera = true;
      }
    });

    this.unsubEffects = this.store.onVisualEffect((evt) => {
      this.spawnVisualEffect(evt);
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.unsubscribe?.();
      this.unsubEffects?.();
    });
  }

  private drawSkyBackdrop(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    this.bgGfx.clear();
    this.bgGfx.fillGradientStyle(0x0c192c, 0x0f213a, 0x0b1526, 0x112038, 1);
    this.bgGfx.fillRect(0, 0, w, h);

    // Subtle atmospheric radial horizon glow
    this.bgGfx.fillStyle(0x1e3a5f, 0.22);
    this.bgGfx.fillEllipse(w * 0.5, h * 0.48, w * 0.85, h * 0.65);
  }

  private initRainDrops(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    this.rainDrops = [];
    for (let i = 0; i < 85; i++) {
      this.rainDrops.push({
        x: Math.random() * w,
        y: Math.random() * h,
        speed: 440 + Math.random() * 220,
        len: 10 + Math.random() * 12,
      });
    }
  }

  private fitCameraToMap(): void {
    const w = Math.max(640, this.scale.width);
    const h = Math.max(480, this.scale.height);
    // 24x24 isometric diamond spans ~1344px wide and ~740px tall
    const fitZoom = Phaser.Math.Clamp(
      Math.min((w - 80) / 1420, (h - 190) / 790),
      0.5,
      1.02
    );
    this.cameras.main.setZoom(fitZoom);
    this.cameras.main.centerOn(0, 415);
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(0.05, delta / 1000);
    this.animPhase += dt;
    this.handleKeyboardPan(dt);
    this.store.stepSimulation(dt);

    const state = this.store.getState();
    if (this.needsStaticRedraw) {
      this.renderStaticLayers(state);
      this.needsStaticRedraw = false;
    }
    this.renderDynamicLayers(state);
    this.updateAndRenderParticles(dt);
    this.renderDraftLayer(state);
    this.renderWeatherOverlay(state, dt);
  }

  private handleKeyboardPan(dt: number): void {
    if (!this.cursors || !this.wasd || this.store.getState().activeModal !== "none") return;
    const speed = 440 / this.cameras.main.zoom;
    if (this.cursors.left.isDown || this.wasd.A.isDown) {
      this.cameras.main.scrollX -= speed * dt;
    }
    if (this.cursors.right.isDown || this.wasd.D.isDown) {
      this.cameras.main.scrollX += speed * dt;
    }
    if (this.cursors.up.isDown || this.wasd.W.isDown) {
      this.cameras.main.scrollY -= speed * dt;
    }
    if (this.cursors.down.isDown || this.wasd.S.isDown) {
      this.cameras.main.scrollY += speed * dt;
    }
  }

  private spawnVisualEffect(evt: VisualEffectEvent): void {
    const state = this.store.getState();
    const terrain = state.terrain;
    if (!terrain || evt.cells.length === 0) return;
    const cellSize = terrain.cell_size_m;

    const sampleCells = evt.cells.slice(0, 14);
    for (const coord of sampleCells) {
      const cell = this.store.getCell(coord.gx, coord.gy);
      const z = cell?.elevation ?? terrain.min_elevation;
      const iso = worldToIso(
        (coord.gx + 0.5) * cellSize,
        (coord.gy + 0.5) * cellSize,
        z + 0.3,
        cellSize,
        DEFAULT_ISO_ORIGIN
      );

      const count = evt.kind === "harvest" ? 16 : evt.kind === "level" ? 8 : 10;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const spd = evt.kind === "level" ? 28 + Math.random() * 52 : 35 + Math.random() * 68;
        let color = evt.color ?? 0xfef08a;
        let shape: WorldParticle["shape"] = "circle";

        if (evt.kind === "level") {
          color = i % 2 === 0 ? 0xb45309 : 0xd6a572;
          shape = "square";
        } else if (evt.kind === "harvest") {
          color = i % 3 === 0 ? 0xfef08a : i % 3 === 1 ? 0x4ade80 : (evt.color ?? 0xfacc15);
          shape = i % 2 === 0 ? "spark" : "circle";
        } else if (evt.kind === "canal") {
          color = i % 2 === 0 ? 0x38bdf8 : 0xe0f2fe;
        } else if (evt.kind === "plant") {
          color = i % 2 === 0 ? 0x78350f : 0x4ade80;
          shape = "square";
        } else if (evt.kind === "unlock") {
          color = i % 2 === 0 ? 0x34d399 : 0xfde047;
          shape = "spark";
        }

        this.particles.push({
          x: iso.x + (Math.random() - 0.5) * 14,
          y: iso.y + (Math.random() - 0.5) * 8,
          vx: Math.cos(angle) * spd,
          vy: -Math.abs(Math.sin(angle)) * spd - (evt.kind === "harvest" ? 38 : 18),
          gravity: evt.kind === "harvest" ? 95 : 130,
          size: evt.kind === "level" ? 3 + Math.random() * 3 : 2.5 + Math.random() * 2.8,
          color,
          life: 0.75 + Math.random() * 0.45,
          maxLife: 1.2,
          shape,
        });
      }
    }

    if (evt.text) {
      const anchor = evt.cells[Math.floor(evt.cells.length / 2)];
      const cell = this.store.getCell(anchor.gx, anchor.gy);
      const iso = worldToIso(
        (anchor.gx + 0.5) * cellSize,
        (anchor.gy + 0.5) * cellSize,
        (cell?.elevation ?? 12) + 1.2,
        cellSize,
        DEFAULT_ISO_ORIGIN
      );
      const labelColor =
        evt.kind === "harvest"
          ? "#fde047"
          : evt.kind === "level"
            ? "#fdba74"
            : evt.kind === "unlock"
              ? "#6ee7b7"
              : evt.kind === "wilt"
                ? "#fca5a5"
                : "#7dd3fc";

      const txt = this.add
        .text(iso.x, iso.y - 10, evt.text, {
          fontFamily: "Inter, Segoe UI, sans-serif",
          fontSize: "14px",
          fontStyle: "bold",
          color: labelColor,
          stroke: "#0f172a",
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(8);

      this.tweens.add({
        targets: txt,
        y: iso.y - 54,
        alpha: 0,
        duration: 1350,
        ease: "Cubic.Out",
        onComplete: () => txt.destroy(),
      });
    }
  }

  private updateAndRenderParticles(dt: number): void {
    this.particleGfx.clear();
    if (this.particles.length === 0) return;

    const alive: WorldParticle[] = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));

      this.particleGfx.fillStyle(p.color, alpha);
      if (p.shape === "square") {
        this.particleGfx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      } else if (p.shape === "spark") {
        this.particleGfx.fillRect(p.x - p.size, p.y - 1, p.size * 2, 2);
        this.particleGfx.fillRect(p.x - 1, p.y - p.size, 2, p.size * 2);
      } else {
        this.particleGfx.fillCircle(p.x, p.y, p.size);
      }
      alive.push(p);
    }
    this.particles = alive;
  }

  private renderWeatherOverlay(state: FarmState, dt: number): void {
    this.weatherGfx.clear();
    const w = this.scale.width;
    const h = this.scale.height;

    if (state.weather === "rainy") {
      this.weatherGfx.fillStyle(0x0c1b33, 0.14);
      this.weatherGfx.fillRect(0, 0, w, h);
      this.weatherGfx.lineStyle(1.3, 0x93c5fd, 0.45);
      for (const drop of this.rainDrops) {
        drop.x -= drop.speed * 0.22 * dt;
        drop.y += drop.speed * dt;
        if (drop.y > h) {
          drop.y = -16;
          drop.x = Math.random() * (w + 180);
        }
        if (drop.x < -20) drop.x = w + 20;
        this.weatherGfx.lineBetween(drop.x, drop.y, drop.x - drop.len * 0.22, drop.y + drop.len);
      }
    } else if (state.weather === "dry") {
      this.weatherGfx.fillStyle(0xf59e0b, 0.055);
      this.weatherGfx.fillRect(0, 0, w, h);
    } else if (state.weather === "sunny") {
      this.weatherGfx.fillStyle(0xfef08a, 0.03);
      this.weatherGfx.fillCircle(w * 0.12, h * 0.14, 240);
    }
  }

  private pickCellAtPointer(pointer: Phaser.Input.Pointer): {
    cell: TerrainCell | null;
    world: Point2D | null;
  } {
    const state = this.store.getState();
    const terrain = state.terrain;
    if (!terrain) return { cell: null, world: null };

    const camPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const midElev = (terrain.min_elevation + terrain.max_elevation) * 0.5;
    const approx = isoToWorld(
      camPt.x,
      camPt.y,
      midElev,
      terrain.cell_size_m,
      DEFAULT_ISO_ORIGIN
    );

    const approxGx = Math.floor(approx.x / terrain.cell_size_m);
    const approxGy = Math.floor(approx.y / terrain.cell_size_m);
    const minGx = Math.max(0, approxGx - 5);
    const maxGx = Math.min(terrain.width - 1, approxGx + 5);
    const minGy = Math.max(0, approxGy - 5);
    const maxGy = Math.min(terrain.height - 1, approxGy + 5);

    const candidates: TerrainCell[] = [];
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const c = this.store.getCell(gx, gy);
        if (c) candidates.push(c);
      }
    }
    candidates.sort((a, b) => b.gx + b.gy - (a.gx + a.gy));

    for (const c of candidates) {
      const diamond = tileDiamond(
        c.gx,
        c.gy,
        c.elevation,
        terrain.cell_size_m,
        DEFAULT_ISO_ORIGIN
      );
      if (pointInConvexQuad(camPt.x, camPt.y, diamond)) {
        const exactWorld = isoToWorld(
          camPt.x,
          camPt.y,
          c.elevation,
          terrain.cell_size_m,
          DEFAULT_ISO_ORIGIN
        );
        return {
          cell: c,
          world: {
            x: Number(
              Phaser.Math.Clamp(exactWorld.x, 0, terrain.width * terrain.cell_size_m).toFixed(1)
            ),
            y: Number(
              Phaser.Math.Clamp(exactWorld.y, 0, terrain.height * terrain.cell_size_m).toFixed(1)
            ),
          },
        };
      }
    }

    return { cell: null, world: null };
  }

  private updateHoverFromPointer(pointer: Phaser.Input.Pointer): void {
    const { cell, world } = this.pickCellAtPointer(pointer);
    this.store.setHover(cell, world);
  }

  private handleLeftClick(pointer: Phaser.Input.Pointer): void {
    const state = this.store.getState();
    if (state.isCalculating || !state.terrain) return;

    const { cell, world } = this.pickCellAtPointer(pointer);
    if (!cell || !world) return;

    const now = performance.now();
    const isDoubleClick = now - this.lastClickTime < 300;
    this.lastClickTime = now;

    const tool = state.activeTool;
    if (tool === "inspect") {
      this.store.setHover(cell, world);
      return;
    }

    if (tool === "plant") {
      this.store.plantCrop(cell.gx, cell.gy);
      return;
    }

    if (tool === "harvest") {
      this.store.harvestCell(cell.gx, cell.gy);
      return;
    }

    if (
      isDoubleClick &&
      state.draftPoints.length >= (tool === "canal" || tool === "road" ? 2 : 3)
    ) {
      void this.store.submitDraft();
      return;
    }

    const snapped: Point2D = {
      x: Number(((cell.gx + 0.5) * state.terrain.cell_size_m).toFixed(1)),
      y: Number(((cell.gy + 0.5) * state.terrain.cell_size_m).toFixed(1)),
    };
    this.store.addDraftPoint(snapped);
  }

  private sampleElevationAtWorld(state: FarmState, pt: Point2D): number {
    const terrain = state.terrain;
    if (!terrain) return 10;
    const gx = Phaser.Math.Clamp(Math.floor(pt.x / terrain.cell_size_m), 0, terrain.width - 1);
    const gy = Phaser.Math.Clamp(Math.floor(pt.y / terrain.cell_size_m), 0, terrain.height - 1);
    return this.store.getCell(gx, gy)?.elevation ?? terrain.min_elevation;
  }

  private drawTileTextureDetails(
    cell: TerrainCell,
    center: Point2D,
    biome: ReturnType<typeof getTerrainBiome>,
    unlocked: boolean
  ): void {
    if (!unlocked || cell.has_road) return;

    if (cell.parcel_id) {
      // Rich ploughed soil furrows
      this.terrainGfx.lineStyle(1.3, 0x452a1b, 0.55);
      for (let row = -1; row <= 1; row++) {
        const ox = row * 6;
        const oy = row * 3;
        this.terrainGfx.lineBetween(center.x - 10 + ox, center.y - 3 + oy, center.x + 10 + ox, center.y + 3 + oy);
      }
      return;
    }

    const h1 = tileHash(cell.gx, cell.gy, 1);
    const h2 = tileHash(cell.gx, cell.gy, 2);

    if (biome === "valley" || biome === "meadow") {
      // Grass tufts and sunlit meadow flecks
      this.terrainGfx.lineStyle(1, biome === "valley" ? 0x86efac : 0xbef264, 0.42);
      const bx = center.x + (h1 - 0.5) * 16;
      const by = center.y + (h2 - 0.5) * 7;
      this.terrainGfx.lineBetween(bx, by, bx - 1.5, by - 4);
      this.terrainGfx.lineBetween(bx, by, bx + 1.5, by - 3.5);
      if (h1 > 0.65) {
        this.terrainGfx.fillStyle(0xfef08a, 0.55);
        this.terrainGfx.fillCircle(bx + 5, by - 1, 1.1);
      }
    } else if (biome === "highland") {
      // Highland pebble speckles
      this.terrainGfx.fillStyle(0xd6d3d1, 0.42);
      this.terrainGfx.fillEllipse(center.x + (h1 - 0.5) * 14, center.y + (h2 - 0.5) * 6, 4, 2.2);
      this.terrainGfx.fillStyle(0x78716c, 0.35);
      this.terrainGfx.fillCircle(center.x - 5 + h2 * 8, center.y + 2, 1.4);
    } else {
      // Ridge rock striations
      this.terrainGfx.lineStyle(1.2, 0xe7e5e4, 0.32);
      this.terrainGfx.lineBetween(center.x - 9, center.y - 1, center.x + 6, center.y + 2);
      this.terrainGfx.fillStyle(0xa8a29e, 0.5);
      this.terrainGfx.fillEllipse(center.x + (h1 - 0.5) * 10, center.y - 1, 6, 3);
    }
  }

  private drawDecorProp(
    gx: number,
    gy: number,
    center: Point2D,
    biome: ReturnType<typeof getTerrainBiome>
  ): void {
    // Cozy starter farmhouse & red-roofed silo at (5, 1)
    if (gx === 5 && gy === 1) {
      // Barn base
      this.terrainGfx.fillStyle(0xf5f5f4, 1);
      this.terrainGfx.fillRect(center.x - 10, center.y - 14, 16, 12);
      this.terrainGfx.fillStyle(0xd6d3d1, 1);
      this.terrainGfx.fillRect(center.x + 6, center.y - 14, 7, 12);
      // Red pitched roof
      this.terrainGfx.fillStyle(0xdc2626, 1);
      this.terrainGfx.fillTriangle(
        center.x - 12,
        center.y - 14,
        center.x - 2,
        center.y - 24,
        center.x + 8,
        center.y - 14
      );
      this.terrainGfx.fillStyle(0x991b1b, 1);
      this.terrainGfx.fillTriangle(
        center.x - 2,
        center.y - 24,
        center.x + 15,
        center.y - 14,
        center.x + 8,
        center.y - 14
      );
      // Silo
      this.terrainGfx.fillStyle(0xe2e8f0, 1);
      this.terrainGfx.fillRect(center.x + 11, center.y - 20, 7, 16);
      this.terrainGfx.fillStyle(0xef4444, 1);
      this.terrainGfx.fillEllipse(center.x + 14.5, center.y - 20, 7.5, 4);
      return;
    }

    const h = tileHash(gx, gy, 9);
    // Scattered decorative cypress / pine trees on perimeter & hilltops
    if (h > 0.91 && !(gx <= 4 && gy <= 4)) {
      if (biome === "ridge" && h > 0.95) {
        // Stylized boulder
        this.terrainGfx.fillStyle(0x64748b, 0.95);
        this.terrainGfx.fillEllipse(center.x, center.y - 2, 11, 7);
        this.terrainGfx.fillStyle(0x94a3b8, 0.9);
        this.terrainGfx.fillEllipse(center.x - 2, center.y - 4, 6, 4);
      } else {
        // Pine tree shadow + trunk + 2 foliage tiers
        this.terrainGfx.fillStyle(0x0f172a, 0.28);
        this.terrainGfx.fillEllipse(center.x + 2, center.y + 1, 11, 5);
        this.terrainGfx.fillStyle(0x78350f, 1);
        this.terrainGfx.fillRect(center.x - 1.5, center.y - 7, 3, 7);
        this.terrainGfx.fillStyle(0x166534, 1);
        this.terrainGfx.fillTriangle(
          center.x - 7,
          center.y - 5,
          center.x,
          center.y - 18,
          center.x + 7,
          center.y - 5
        );
        this.terrainGfx.fillStyle(0x15803d, 1);
        this.terrainGfx.fillTriangle(
          center.x - 5.5,
          center.y - 11,
          center.x,
          center.y - 23,
          center.x + 5.5,
          center.y - 11
        );
      }
    }
  }

  private renderStaticLayers(state: FarmState): void {
    this.terrainGfx.clear();
    this.overlayGfx.clear();

    const terrain = state.terrain;
    if (!terrain) return;

    const cellSize = terrain.cell_size_m;
    const baseSkirtY = terrain.min_elevation - 3.5;

    for (let sum = 0; sum <= terrain.width + terrain.height - 2; sum++) {
      for (let gx = 0; gx < terrain.width; gx++) {
        const gy = sum - gx;
        if (gy < 0 || gy >= terrain.height) continue;
        const cell = this.store.getCell(gx, gy);
        if (!cell) continue;

        const unlocked = this.store.isCellUnlocked(gx, gy);
        const biome = getTerrainBiome(
          cell.elevation,
          terrain.min_elevation,
          terrain.max_elevation
        );

        const [top, right, bottom, left] = tileDiamond(
          gx,
          gy,
          cell.elevation,
          cellSize,
          DEFAULT_ISO_ORIGIN
        );
        const center: Point2D = {
          x: (top.x + bottom.x) * 0.5,
          y: (top.y + bottom.y) * 0.5,
        };

        let fillColor = getTerrainTileColor(
          cell.elevation,
          terrain.min_elevation,
          terrain.max_elevation,
          cell.slope_pct,
          cell.irrigated,
          state.layers.slopeMap,
          state.layers.irrigation
        );

        if (cell.has_road) {
          fillColor = 0x94a3b8;
        } else if (cell.parcel_id && !state.layers.slopeMap) {
          // Fertile ploughed soil inside validated parcels
          fillColor = cell.irrigated ? 0x5c3c24 : 0x7c5434;
        } else if (!unlocked) {
          // Subtle misted desaturated look for locked expansion sectors
          fillColor = mixColors(fillColor, 0x1e293b, 0.52);
        }

        const skirtDrop = Math.max(9, (cell.elevation - baseSkirtY) * ELEVATION_SCALE);
        const leftWallColor = shadeColor(fillColor, 0.6);
        const rightWallColor = shadeColor(fillColor, 0.44);

        // Left cliff face
        this.terrainGfx.fillStyle(leftWallColor, 1);
        this.terrainGfx.beginPath();
        this.terrainGfx.moveTo(left.x, left.y);
        this.terrainGfx.lineTo(bottom.x, bottom.y);
        this.terrainGfx.lineTo(bottom.x, bottom.y + skirtDrop);
        this.terrainGfx.lineTo(left.x, left.y + skirtDrop);
        this.terrainGfx.closePath();
        this.terrainGfx.fillPath();

        // Right cliff face
        this.terrainGfx.fillStyle(rightWallColor, 1);
        this.terrainGfx.beginPath();
        this.terrainGfx.moveTo(bottom.x, bottom.y);
        this.terrainGfx.lineTo(right.x, right.y);
        this.terrainGfx.lineTo(right.x, right.y + skirtDrop);
        this.terrainGfx.lineTo(bottom.x, bottom.y + skirtDrop);
        this.terrainGfx.closePath();
        this.terrainGfx.fillPath();

        // Top isometric diamond
        this.terrainGfx.fillStyle(fillColor, 1);
        this.terrainGfx.beginPath();
        this.terrainGfx.moveTo(top.x, top.y);
        this.terrainGfx.lineTo(right.x, right.y);
        this.terrainGfx.lineTo(bottom.x, bottom.y);
        this.terrainGfx.lineTo(left.x, left.y);
        this.terrainGfx.closePath();
        this.terrainGfx.fillPath();

        this.terrainGfx.lineStyle(1, shadeColor(fillColor, 0.8), unlocked ? 0.35 : 0.2);
        this.terrainGfx.strokePath();

        this.drawTileTextureDetails(cell, center, biome, unlocked);

        if (unlocked && !cell.parcel_id && !cell.has_road && !state.layers.slopeMap) {
          this.drawDecorProp(gx, gy, center, biome);
        }
      }
    }

    // 2. Highlight unlocked/locked sector boundary stakes
    for (const sector of state.sectors) {
      if (sector.unlocked) continue;
      const x0 = sector.minGx * cellSize;
      const y0 = sector.minGy * cellSize;
      const x1 = (sector.maxGx + 1) * cellSize;
      const y1 = (sector.maxGy + 1) * cellSize;
      const corners: Point2D[] = [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ];
      this.overlayGfx.lineStyle(2, 0xfbbf24, 0.45);
      this.overlayGfx.beginPath();
      corners.forEach((pt, idx) => {
        const z = this.sampleElevationAtWorld(state, pt) + 0.3;
        const iso = worldToIso(pt.x, pt.y, z, cellSize, DEFAULT_ISO_ORIGIN);
        if (idx === 0) this.overlayGfx.moveTo(iso.x, iso.y);
        else this.overlayGfx.lineTo(iso.x, iso.y);
      });
      this.overlayGfx.closePath();
      this.overlayGfx.strokePath();
    }

    // 3. Topographic contour lines
    if (state.layers.contours) {
      this.overlayGfx.lineStyle(1.3, 0xfef3c7, 0.45);
      for (const contour of terrain.contours) {
        if (contour.points.length < 2) continue;
        this.overlayGfx.beginPath();
        contour.points.forEach((pt, idx) => {
          const iso = worldToIso(
            pt.x,
            pt.y,
            contour.elevation + 0.14,
            cellSize,
            DEFAULT_ISO_ORIGIN
          );
          if (idx === 0) this.overlayGfx.moveTo(iso.x, iso.y);
          else this.overlayGfx.lineTo(iso.x, iso.y);
        });
        this.overlayGfx.strokePath();
      }
    }

    // 4. Validated parcel boundaries
    for (const parcel of state.parcels) {
      const borderColor =
        parcel.suitability === "optimal"
          ? 0x34d399
          : parcel.suitability === "moderate"
            ? 0xfbbf24
            : 0xf97316;
      this.overlayGfx.lineStyle(2.6, borderColor, 0.95);
      this.overlayGfx.beginPath();
      parcel.polygon.forEach((pt, idx) => {
        const z = this.sampleElevationAtWorld(state, pt) + 0.25;
        const iso = worldToIso(pt.x, pt.y, z, cellSize, DEFAULT_ISO_ORIGIN);
        if (idx === 0) this.overlayGfx.moveTo(iso.x, iso.y);
        else this.overlayGfx.lineTo(iso.x, iso.y);
      });
      this.overlayGfx.closePath();
      this.overlayGfx.strokePath();
    }

    // 5. Rural roads with stone shoulder and center stripe
    for (const road of state.roads) {
      this.overlayGfx.lineStyle(9, 0x334155, 0.95);
      this.overlayGfx.beginPath();
      road.polyline.forEach((pt, idx) => {
        const z = this.sampleElevationAtWorld(state, pt) + 0.22;
        const iso = worldToIso(pt.x, pt.y, z, cellSize, DEFAULT_ISO_ORIGIN);
        if (idx === 0) this.overlayGfx.moveTo(iso.x, iso.y);
        else this.overlayGfx.lineTo(iso.x, iso.y);
      });
      this.overlayGfx.strokePath();

      this.overlayGfx.lineStyle(5, 0x94a3b8, 0.95);
      this.overlayGfx.strokePath();

      this.overlayGfx.lineStyle(1.5, road.grade_ok ? 0xf8fafc : 0xfbbf24, 0.85);
      this.overlayGfx.strokePath();
    }
  }

  private drawCropSprite(crop: CropInstance, iso: Point2D): void {
    const spec = CROP_SPECS[crop.cropType];

    // Stage 4: Wilted / Marchito
    if (crop.stage === 4) {
      this.dynamicGfx.lineStyle(2, 0x78716c, 0.95);
      this.dynamicGfx.lineBetween(iso.x - 4, iso.y + 1, iso.x - 9, iso.y - 5);
      this.dynamicGfx.lineBetween(iso.x, iso.y + 1, iso.x + 5, iso.y - 6);
      this.dynamicGfx.lineBetween(iso.x + 4, iso.y + 2, iso.x + 9, iso.y - 2);
      this.dynamicGfx.fillStyle(0x92400e, 0.95);
      this.dynamicGfx.fillCircle(iso.x - 7, iso.y - 4, 2.2);
      this.dynamicGfx.fillCircle(iso.x + 6, iso.y - 5, 2.2);
      // Subtle warning marker
      this.dynamicGfx.fillStyle(0xef4444, 0.9);
      this.dynamicGfx.fillCircle(iso.x, iso.y - 13, 3);
      return;
    }

    // Stage 0: Semilla (mounded soil + visible seeds)
    if (crop.stage === 0) {
      this.dynamicGfx.fillStyle(0x451a03, 0.85);
      this.dynamicGfx.fillEllipse(iso.x, iso.y + 1, 14, 7);
      this.dynamicGfx.fillStyle(0xfef3c7, 0.95);
      this.dynamicGfx.fillCircle(iso.x - 4, iso.y, 1.7);
      this.dynamicGfx.fillCircle(iso.x + 4, iso.y + 1, 1.7);
      this.dynamicGfx.fillCircle(iso.x, iso.y - 1.5, 1.7);
      return;
    }

    // Stage 1: Brote (fresh green twin sprouts)
    if (crop.stage === 1) {
      this.dynamicGfx.lineStyle(2, 0x22c55e, 1);
      this.dynamicGfx.lineBetween(iso.x - 4, iso.y + 2, iso.x - 5, iso.y - 6);
      this.dynamicGfx.lineBetween(iso.x + 3, iso.y + 2, iso.x + 4, iso.y - 7);
      this.dynamicGfx.fillStyle(0x86efac, 1);
      this.dynamicGfx.fillEllipse(iso.x - 7, iso.y - 6, 4.5, 2.5);
      this.dynamicGfx.fillEllipse(iso.x + 6, iso.y - 7, 4.5, 2.5);
      return;
    }

    // Stage 2: Crecimiento (lush developing foliage)
    if (crop.stage === 2) {
      this.dynamicGfx.lineStyle(2.2, 0x15803d, 1);
      this.dynamicGfx.lineBetween(iso.x - 5, iso.y + 2, iso.x - 6, iso.y - 10);
      this.dynamicGfx.lineBetween(iso.x, iso.y + 2, iso.x, iso.y - 13);
      this.dynamicGfx.lineBetween(iso.x + 5, iso.y + 2, iso.x + 6, iso.y - 10);
      this.dynamicGfx.fillStyle(spec.color, 0.85);
      this.dynamicGfx.fillCircle(iso.x - 5, iso.y - 9, 3.6);
      this.dynamicGfx.fillCircle(iso.x + 5, iso.y - 9, 3.6);
      this.dynamicGfx.fillCircle(iso.x, iso.y - 13, 4.2);
      return;
    }

    // Stage 3: Maduro (distinct silhouettes per crop + harvest bobbing sparkle)
    const bob = Math.sin(this.animPhase * 4.2 + crop.gx * 0.8) * 2.4;
    if (crop.cropType === "wheat") {
      this.dynamicGfx.lineStyle(2, 0xca8a04, 1);
      for (const ox of [-6, -2, 2, 6]) {
        this.dynamicGfx.lineBetween(iso.x + ox, iso.y + 2, iso.x + ox * 1.15, iso.y - 14);
        this.dynamicGfx.fillStyle(0xfacc15, 1);
        this.dynamicGfx.fillEllipse(iso.x + ox * 1.15, iso.y - 15, 3.5, 6);
      }
    } else if (crop.cropType === "corn") {
      this.dynamicGfx.lineStyle(2.6, 0x15803d, 1);
      for (const ox of [-5, 0, 5]) {
        this.dynamicGfx.lineBetween(iso.x + ox, iso.y + 2, iso.x + ox, iso.y - 18);
        this.dynamicGfx.fillStyle(0xfde047, 1);
        this.dynamicGfx.fillEllipse(iso.x + ox + 2, iso.y - 11, 3.2, 6.2);
      }
    } else if (crop.cropType === "sunflower") {
      this.dynamicGfx.lineStyle(2.4, 0x16a34a, 1);
      this.dynamicGfx.lineBetween(iso.x - 4, iso.y + 2, iso.x - 5, iso.y - 14);
      this.dynamicGfx.lineBetween(iso.x + 4, iso.y + 2, iso.x + 5, iso.y - 16);
      for (const [fx, fy] of [[iso.x - 5, iso.y - 15], [iso.x + 5, iso.y - 17]]) {
        this.dynamicGfx.fillStyle(0xfacc15, 1);
        this.dynamicGfx.fillCircle(fx, fy, 5.5);
        this.dynamicGfx.fillStyle(0x451a03, 1);
        this.dynamicGfx.fillCircle(fx, fy, 2.6);
      }
    } else if (crop.cropType === "vineyard") {
      // Wooden trellis + lush grape clusters
      this.dynamicGfx.lineStyle(2, 0x78350f, 1);
      this.dynamicGfx.lineBetween(iso.x - 8, iso.y + 2, iso.x - 8, iso.y - 14);
      this.dynamicGfx.lineBetween(iso.x + 8, iso.y + 2, iso.x + 8, iso.y - 14);
      this.dynamicGfx.lineBetween(iso.x - 9, iso.y - 11, iso.x + 9, iso.y - 11);
      this.dynamicGfx.fillStyle(0x15803d, 1);
      this.dynamicGfx.fillEllipse(iso.x, iso.y - 13, 16, 7);
      this.dynamicGfx.fillStyle(0x9333ea, 1);
      this.dynamicGfx.fillCircle(iso.x - 4, iso.y - 9, 3.2);
      this.dynamicGfx.fillCircle(iso.x + 4, iso.y - 9, 3.2);
      this.dynamicGfx.fillCircle(iso.x, iso.y - 7, 3);
    } else {
      // Tomato bush with bright red fruits
      this.dynamicGfx.fillStyle(0x166534, 1);
      this.dynamicGfx.fillCircle(iso.x - 5, iso.y - 7, 5.5);
      this.dynamicGfx.fillCircle(iso.x + 5, iso.y - 7, 5.5);
      this.dynamicGfx.fillCircle(iso.x, iso.y - 11, 6);
      this.dynamicGfx.fillStyle(0xef4444, 1);
      this.dynamicGfx.fillCircle(iso.x - 5, iso.y - 8, 2.7);
      this.dynamicGfx.fillCircle(iso.x + 5, iso.y - 7, 2.7);
      this.dynamicGfx.fillCircle(iso.x, iso.y - 12, 2.8);
    }

    // Harvest-ready floating golden diamond sparkle
    this.dynamicGfx.fillStyle(spec.accentColor, 1);
    this.dynamicGfx.fillCircle(iso.x, iso.y - 25 + bob, 3.4);
  }

  private renderDynamicLayers(state: FarmState): void {
    this.dynamicGfx.clear();
    const terrain = state.terrain;
    if (!terrain) return;
    const cellSize = terrain.cell_size_m;

    // 1. Animated NW natural water spring pond
    const srcZ = this.sampleElevationAtWorld(state, terrain.water_source) + 0.3;
    const srcIso = worldToIso(
      terrain.water_source.x,
      terrain.water_source.y,
      srcZ,
      cellSize,
      DEFAULT_ISO_ORIGIN
    );
    const ripple1 = 1 + ((this.animPhase * 0.6) % 1) * 0.7;
    const ripple2 = 1 + (((this.animPhase * 0.6) + 0.5) % 1) * 0.7;

    this.dynamicGfx.fillStyle(0x0369a1, 0.92);
    this.dynamicGfx.fillEllipse(srcIso.x, srcIso.y, 32, 17);
    this.dynamicGfx.fillStyle(0x38bdf8, 0.88);
    this.dynamicGfx.fillEllipse(srcIso.x, srcIso.y - 1, 22, 11);
    this.dynamicGfx.lineStyle(1.8, 0xbae6fd, Math.max(0, 1.5 - ripple1));
    this.dynamicGfx.strokeEllipse(srcIso.x, srcIso.y, 24 * ripple1, 13 * ripple1);
    this.dynamicGfx.lineStyle(1.4, 0xe0f2fe, Math.max(0, 1.5 - ripple2));
    this.dynamicGfx.strokeEllipse(srcIso.x, srcIso.y, 24 * ripple2, 13 * ripple2);

    // 2. Animated irrigation canals
    for (const canal of state.canals) {
      for (const seg of canal.segments) {
        const a = worldToIso(
          seg.start.x,
          seg.start.y,
          seg.start_elevation + 0.28,
          cellSize,
          DEFAULT_ISO_ORIGIN
        );
        const b = worldToIso(
          seg.end.x,
          seg.end.y,
          seg.end_elevation + 0.28,
          cellSize,
          DEFAULT_ISO_ORIGIN
        );

        // Stone embankment
        this.dynamicGfx.lineStyle(9, 0x334155, 0.92);
        this.dynamicGfx.lineBetween(a.x, a.y, b.x, b.y);
        // Deep water bed
        this.dynamicGfx.lineStyle(6, seg.flow_ok ? 0x0284c7 : 0xb91c1c, 0.96);
        this.dynamicGfx.lineBetween(a.x, a.y, b.x, b.y);
        // Shimmering center current
        const shimmer = 0.75 + Math.sin(this.animPhase * 5) * 0.2;
        this.dynamicGfx.lineStyle(2.8, seg.flow_ok ? 0x38bdf8 : 0xf87171, shimmer);
        this.dynamicGfx.lineBetween(a.x, a.y, b.x, b.y);

        // Flowing water foam streaks moving downstream
        const flowSpeed = seg.flow_ok ? 0.55 + Math.min(0.6, Math.abs(seg.slope_pct) * 0.04) : 0.16;
        const dashes = Math.max(3, Math.floor(seg.length_m / 9));
        for (let i = 0; i < dashes; i++) {
          const t0 = ((i / dashes) + this.animPhase * flowSpeed) % 1;
          const t1 = Math.min(1, t0 + 0.07);
          const x0 = a.x + (b.x - a.x) * t0;
          const y0 = a.y + (b.y - a.y) * t0;
          const x1 = a.x + (b.x - a.x) * t1;
          const y1 = a.y + (b.y - a.y) * t1;
          this.dynamicGfx.lineStyle(2, seg.flow_ok ? 0xe0f2fe : 0xfecaca, 0.95);
          this.dynamicGfx.lineBetween(x0, y0, x1, y1);
        }
      }
    }

    // 3. Crops sorted in painter's order
    const sortedCrops = Array.from(state.crops.values()).sort(
      (a, b) => a.gx + a.gy - (b.gx + b.gy)
    );
    for (const crop of sortedCrops) {
      const cell = this.store.getCell(crop.gx, crop.gy);
      if (!cell) continue;
      const cx = (crop.gx + 0.5) * cellSize;
      const cy = (crop.gy + 0.5) * cellSize;
      const iso = worldToIso(cx, cy, cell.elevation + 0.22, cellSize, DEFAULT_ISO_ORIGIN);
      this.drawCropSprite(crop, iso);
    }
  }

  private renderDraftLayer(state: FarmState): void {
    this.draftGfx.clear();
    const terrain = state.terrain;
    if (!terrain) return;
    const cellSize = terrain.cell_size_m;

    if (state.hoveredCell) {
      const c = state.hoveredCell;
      const unlocked = this.store.isCellUnlocked(c.gx, c.gy);
      const diamond = tileDiamond(c.gx, c.gy, c.elevation + 0.16, cellSize, DEFAULT_ISO_ORIGIN);
      this.draftGfx.lineStyle(2.2, unlocked ? 0xf8fafc : 0xfbbf24, 0.92);
      this.draftGfx.beginPath();
      this.draftGfx.moveTo(diamond[0].x, diamond[0].y);
      this.draftGfx.lineTo(diamond[1].x, diamond[1].y);
      this.draftGfx.lineTo(diamond[2].x, diamond[2].y);
      this.draftGfx.lineTo(diamond[3].x, diamond[3].y);
      this.draftGfx.closePath();
      this.draftGfx.strokePath();
    }

    if (state.draftPoints.length === 0) return;

    const isPolygon = state.activeTool === "parcel" || state.activeTool === "level";
    const strokeColor =
      state.activeTool === "canal"
        ? 0x38bdf8
        : state.activeTool === "level"
          ? 0xf59e0b
          : state.activeTool === "road"
            ? 0xe2e8f0
            : 0x34d399;

    const isoPts = state.draftPoints.map((pt) => {
      const z = this.sampleElevationAtWorld(state, pt) + 0.36;
      return worldToIso(pt.x, pt.y, z, cellSize, DEFAULT_ISO_ORIGIN);
    });

    const alpha = state.isCalculating
      ? 0.45 + Math.abs(Math.sin(this.animPhase * 6)) * 0.5
      : 0.96;

    if (isPolygon && isoPts.length >= 3) {
      this.draftGfx.fillStyle(strokeColor, 0.24);
      this.draftGfx.beginPath();
      isoPts.forEach((p, i) => {
        if (i === 0) this.draftGfx.moveTo(p.x, p.y);
        else this.draftGfx.lineTo(p.x, p.y);
      });
      this.draftGfx.closePath();
      this.draftGfx.fillPath();
    }

    this.draftGfx.lineStyle(2.8, strokeColor, alpha);
    this.draftGfx.beginPath();
    isoPts.forEach((p, i) => {
      if (i === 0) this.draftGfx.moveTo(p.x, p.y);
      else this.draftGfx.lineTo(p.x, p.y);
    });
    if (isPolygon && isoPts.length >= 3) {
      this.draftGfx.closePath();
    }
    this.draftGfx.strokePath();

    if (state.hoveredCell && !state.isCalculating) {
      const last = isoPts[isoPts.length - 1];
      const hoverIso = worldToIso(
        (state.hoveredCell.gx + 0.5) * cellSize,
        (state.hoveredCell.gy + 0.5) * cellSize,
        state.hoveredCell.elevation + 0.36,
        cellSize,
        DEFAULT_ISO_ORIGIN
      );
      this.draftGfx.lineStyle(1.8, strokeColor, 0.6);
      this.draftGfx.lineBetween(last.x, last.y, hoverIso.x, hoverIso.y);
    }

    for (const p of isoPts) {
      this.draftGfx.fillStyle(0x0f172a, 1);
      this.draftGfx.fillCircle(p.x, p.y, 5);
      this.draftGfx.fillStyle(strokeColor, 1);
      this.draftGfx.fillCircle(p.x, p.y, 3.3);
    }
  }
}

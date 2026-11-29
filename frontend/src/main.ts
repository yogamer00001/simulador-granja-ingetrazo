import Phaser from "phaser";
import { IngeTrazoClient } from "./api/ingeTrazoClient";
import { FarmScene } from "./game/FarmScene";
import { FarmStore } from "./state/farmStore";
import "./styles/main.css";
import { HudController } from "./ui/HudController";

function bootstrap(): void {
  const gameContainer = document.getElementById("game-container");
  const hudRoot = document.getElementById("hud-root");
  if (!gameContainer || !hudRoot) {
    throw new Error("Faltan contenedores DOM (#game-container o #hud-root).");
  }

  const client = new IngeTrazoClient();
  const store = new FarmStore(client);
  const scene = new FarmScene(store);

  new HudController(hudRoot, store);

  new Phaser.Game({
    type: Phaser.AUTO,
    parent: gameContainer,
    width: window.innerWidth,
    height: window.innerHeight,
    backgroundColor: "#0f172a",
    antialias: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  });

  void store.loadTerrain();
}

bootstrap();

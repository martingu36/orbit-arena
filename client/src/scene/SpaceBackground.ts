import { Container, Graphics } from "pixi.js";
import { ARENA } from "shared";
import { COLORS } from "./palette";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function range(random: () => number, min: number, max: number): number {
  return min + (max - min) * random();
}

export class SpaceBackground {
  readonly container = new Container();
  private readonly farLayer = new Container();
  private readonly nebulaLayer = new Container();
  private readonly nearLayer = new Container();

  constructor() {
    this.nebulaLayer.blendMode = "add";
    this.container.addChild(this.nebulaLayer, this.farLayer, this.nearLayer);
    this.container.eventMode = "none";

    this.buildNebulae();
    this.buildStars();
  }

  update(cameraX: number, cameraY: number, width: number, height: number): void {
    const p = ARENA.backgroundParallaxFactor;
    this.nebulaLayer.position.set(
      width * 0.5 - cameraX * p * 0.18,
      height * 0.5 - cameraY * p * 0.18,
    );
    this.farLayer.position.set(
      width * 0.5 - cameraX * p * 0.45,
      height * 0.5 - cameraY * p * 0.45,
    );
    this.nearLayer.position.set(
      width * 0.5 - cameraX * p,
      height * 0.5 - cameraY * p,
    );
  }

  private buildStars(): void {
    const far = new Graphics();
    const farRandom = mulberry32(1141);
    for (let i = 0; i < 320; i += 1) {
      const x = range(farRandom, -2600, 2600);
      const y = range(farRandom, -1700, 1700);
      const radius = range(farRandom, 0.4, 1.3);
      const alpha = range(farRandom, 0.14, 0.6);
      far.circle(x, y, radius).fill({ color: COLORS.star, alpha });
    }
    this.farLayer.addChild(far);

    const near = new Graphics();
    const nearRandom = mulberry32(7717);
    for (let i = 0; i < 160; i += 1) {
      const x = range(nearRandom, -2600, 2600);
      const y = range(nearRandom, -1700, 1700);
      const radius = range(nearRandom, 0.8, 2.3);
      const alpha = range(nearRandom, 0.35, 0.92);
      near.circle(x, y, radius).fill({ color: COLORS.star, alpha });
      if (radius > 1.8) {
        near
          .moveTo(x - radius * 3.2, y)
          .lineTo(x + radius * 3.2, y)
          .moveTo(x, y - radius * 3.2)
          .lineTo(x, y + radius * 3.2)
          .stroke({ width: 0.7, color: COLORS.star, alpha: alpha * 0.35 });
      }
    }
    this.nearLayer.addChild(near);
  }

  private buildNebulae(): void {
    const nebula = new Graphics();
    const random = mulberry32(90210);
    const blobs = [
      { x: -860, y: -460, radius: 700, color: COLORS.nebulaBlue },
      { x: 980, y: 380, radius: 760, color: COLORS.nebulaViolet },
      { x: 260, y: -820, radius: 560, color: COLORS.nebulaBlue },
      { x: -1120, y: 700, radius: 620, color: COLORS.nebulaViolet },
      { x: 40, y: 860, radius: 520, color: COLORS.nebulaBlue },
    ];

    for (const blob of blobs) {
      for (let i = 0; i < 16; i += 1) {
        const offsetX = range(random, -1, 1) * blob.radius * 0.55;
        const offsetY = range(random, -1, 1) * blob.radius * 0.55;
        const radius = blob.radius * range(random, 0.24, 0.6);
        nebula
          .circle(blob.x + offsetX, blob.y + offsetY, radius)
          .fill({ color: blob.color, alpha: range(random, 0.012, 0.03) });
      }
    }

    for (let i = 0; i < 12; i += 1) {
      const radius = range(random, 260, 860);
      nebula
        .circle(range(random, -1800, 1800), range(random, -1200, 1200), radius)
        .stroke({
          width: range(random, 0.6, 1.4),
          color: COLORS.star,
          alpha: 0.02,
        });
    }

    this.nebulaLayer.addChild(nebula);
  }
}

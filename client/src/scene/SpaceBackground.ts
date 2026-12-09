import { Container, Graphics } from "pixi.js";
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
    this.container.addChild(
      this.nebulaLayer,
      this.farLayer,
      this.nearLayer,
    );
    this.container.eventMode = "none";

    this.buildNebulae();
    this.buildStars();
  }

  update(cameraX: number, cameraY: number, width: number, height: number): void {
    this.nebulaLayer.position.set(
      width * 0.5 - cameraX * 0.015,
      height * 0.5 - cameraY * 0.015,
    );
    this.farLayer.position.set(
      width * 0.5 - cameraX * 0.04,
      height * 0.5 - cameraY * 0.04,
    );
    this.nearLayer.position.set(
      width * 0.5 - cameraX * 0.09,
      height * 0.5 - cameraY * 0.09,
    );
  }

  private buildStars(): void {
    const far = new Graphics();
    const farRandom = mulberry32(1141);
    for (let i = 0; i < 260; i += 1) {
      const x = range(farRandom, -2100, 2100);
      const y = range(farRandom, -1400, 1400);
      const radius = range(farRandom, 0.5, 1.4);
      const alpha = range(farRandom, 0.18, 0.62);
      far.circle(x, y, radius).fill({ color: COLORS.star, alpha });
    }
    this.farLayer.addChild(far);

    const near = new Graphics();
    const nearRandom = mulberry32(7717);
    for (let i = 0; i < 130; i += 1) {
      const x = range(nearRandom, -2100, 2100);
      const y = range(nearRandom, -1400, 1400);
      const radius = range(nearRandom, 0.9, 2.4);
      const alpha = range(nearRandom, 0.35, 0.9);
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
      { x: -760, y: -420, radius: 620, color: COLORS.nebulaBlue },
      { x: 920, y: 350, radius: 720, color: COLORS.nebulaViolet },
      { x: 260, y: -760, radius: 520, color: COLORS.nebulaBlue },
      { x: -1000, y: 640, radius: 580, color: COLORS.nebulaViolet },
    ];

    for (const blob of blobs) {
      for (let i = 0; i < 14; i += 1) {
        const offsetX = range(random, -1, 1) * blob.radius * 0.55;
        const offsetY = range(random, -1, 1) * blob.radius * 0.55;
        const radius = blob.radius * range(random, 0.24, 0.6);
        nebula
          .circle(blob.x + offsetX, blob.y + offsetY, radius)
          .fill({ color: blob.color, alpha: range(random, 0.012, 0.03) });
      }
    }

    for (let i = 0; i < 9; i += 1) {
      const radius = range(random, 260, 760);
      nebula
        .circle(range(random, -1500, 1500), range(random, -1000, 1000), radius)
        .stroke({
          width: range(random, 0.6, 1.4),
          color: COLORS.star,
          alpha: 0.025,
        });
    }

    this.nebulaLayer.addChild(nebula);
  }
}

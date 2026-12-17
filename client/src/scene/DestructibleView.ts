import { Container, Graphics } from "pixi.js";
import {
  DestructibleKind,
  clamp,
  type DestructibleState,
} from "shared";
import { COLORS } from "./palette";

export class DestructibleView {
  readonly container = new Container();
  private readonly gfx = new Graphics();
  private drawKey = "";
  private health = -1;
  private maxHealth = -1;
  private hitFlash = 0;

  constructor() {
    this.container.addChild(this.gfx);
    this.container.eventMode = "none";
  }

  sync(destructible: DestructibleState): void {
    this.container.position.set(destructible.x, destructible.y);
    this.container.visible = destructible.isAlive;

    const key = `${destructible.kind}:${destructible.radius}`;
    if (key !== this.drawKey) {
      this.drawKey = key;
      this.draw(destructible.kind as DestructibleKind, destructible.radius);
    }

    if (
      this.health !== destructible.health ||
      this.maxHealth !== destructible.maxHealth
    ) {
      if (this.health >= 0 && destructible.health < this.health) {
        this.hitFlash = 1;
      }
      this.health = destructible.health;
      this.maxHealth = destructible.maxHealth;
      this.updateDamage();
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private draw(kind: DestructibleKind, radius: number): void {
    const g = this.gfx;
    g.clear();

    if (kind === DestructibleKind.PlasmaBarrel) {
      g.circle(0, 0, radius + 8).fill({ color: 0xffa24d, alpha: 0.06 });
      g.circle(0, 0, radius)
        .fill({ color: 0x3a2418, alpha: 1 })
        .stroke({ width: 3, color: 0xff8a3d, alpha: 0.9 });
      g.circle(0, 0, radius * 0.6).stroke({
        width: 2,
        color: 0xffc861,
        alpha: 0.7,
      });
      g.poly([
        0,
        -radius * 0.42,
        radius * 0.44,
        radius * 0.34,
        -radius * 0.44,
        radius * 0.34,
      ])
        .fill({ color: 0xffd166, alpha: 0.85 })
        .stroke({ width: 1, color: 0x2a1608, alpha: 0.9 });
      g.moveTo(0, -radius * 0.22)
        .lineTo(0, radius * 0.12)
        .moveTo(0, radius * 0.2)
        .lineTo(0, radius * 0.26)
        .stroke({ width: 2, color: 0x2a1608, alpha: 0.9 });
    } else {
      const half = radius * 0.92;
      g.roundRect(-half, -half, half * 2, half * 2, 6)
        .fill({ color: 0x3b4350, alpha: 1 })
        .stroke({ width: 3, color: 0x8aa2ba, alpha: 0.55 });
      g.roundRect(-half * 0.62, -half * 0.62, half * 1.24, half * 1.24, 3).stroke({
        width: 1.5,
        color: COLORS.tactical,
        alpha: 0.35,
      });
      g.moveTo(-half * 0.62, 0)
        .lineTo(half * 0.62, 0)
        .moveTo(0, -half * 0.62)
        .lineTo(0, half * 0.62)
        .stroke({ width: 1.5, color: COLORS.tactical, alpha: 0.28 });
    }
  }

  animate(deltaSeconds: number): void {
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - deltaSeconds * 6);
      this.gfx.tint = 0xffffff;
      this.gfx.alpha = 0.7 + this.hitFlash * 0.3;
      return;
    }
    this.gfx.tint = 0xffffff;
    this.updateDamage();
  }

  private updateDamage(): void {
    if (this.maxHealth <= 0) {
      return;
    }
    const ratio = clamp(this.health / this.maxHealth, 0, 1);
    this.gfx.alpha = 0.55 + ratio * 0.45;
  }
}

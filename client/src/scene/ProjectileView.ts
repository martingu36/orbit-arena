import { Container, Graphics } from "pixi.js";
import {
  ProjectileKind,
  clamp,
  type ProjectileState,
} from "shared";
import { COLORS, weaponColor } from "./palette";

export class ProjectileView {
  readonly container = new Container();
  private readonly glow = new Graphics();
  private readonly core = new Graphics();
  private drawKey = "";
  private radiusValue = 4;

  constructor() {
    this.glow.blendMode = "add";
    this.container.addChild(this.glow, this.core);
    this.container.eventMode = "none";
  }

  get radius(): number {
    return this.radiusValue;
  }

  sync(projectile: ProjectileState): void {
    const key = `${projectile.weapon}:${projectile.kind}:${projectile.radius}`;
    this.radiusValue = Math.max(2, projectile.radius);

    if (key !== this.drawKey) {
      this.drawKey = key;
      this.draw(projectile.kind as ProjectileKind, projectile.weapon);
    }

    if (
      projectile.lifetimeRemainingSeconds > 0 &&
      projectile.lifetimeRemainingSeconds < 0.16
    ) {
      this.container.alpha = clamp(
        projectile.lifetimeRemainingSeconds / 0.16,
        0.12,
        1,
      );
    } else {
      this.container.alpha = 1;
    }
  }

  apply(x: number, y: number, vx: number, vy: number): void {
    this.container.position.set(x, y);
    if (Math.abs(vx) + Math.abs(vy) > 4) {
      this.container.rotation = Math.atan2(vy, vx);
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private draw(kind: ProjectileKind, weapon: number): void {
    const glow = this.glow;
    const core = this.core;
    const color = weaponColor(weapon);
    const radius = this.radiusValue;

    glow.clear();
    core.clear();

    switch (kind) {
      case ProjectileKind.Explosive:
      case ProjectileKind.Grenade: {
        glow.circle(0, 0, radius * 4.2).fill({ color, alpha: 0.16 });
        glow.circle(0, 0, radius * 2.4).fill({ color, alpha: 0.3 });
        core
          .circle(0, 0, radius * 1.7)
          .fill({ color: 0x1a1108, alpha: 1 })
          .stroke({ width: 2, color, alpha: 0.95 });
        core.circle(-radius * 0.3, -radius * 0.3, radius * 0.55).fill({
          color: COLORS.white,
          alpha: 0.8,
        });
        break;
      }
      case ProjectileKind.Beam: {
        const length = Math.max(44, radius * 22);
        glow.roundRect(-length, -radius * 1.8, length, radius * 3.6, radius).fill({
          color,
          alpha: 0.22,
        });
        core.roundRect(-length, -radius * 0.55, length, radius * 1.1, radius).fill({
          color,
          alpha: 0.95,
        });
        core.circle(0, 0, radius * 1.2).fill({ color: COLORS.white, alpha: 0.95 });
        break;
      }
      case ProjectileKind.Saw: {
        glow.circle(0, 0, radius * 3.4).fill({ color, alpha: 0.14 });
        core
          .circle(0, 0, radius * 1.8)
          .fill({ color: 0x1a1206, alpha: 1 })
          .stroke({ width: 2.5, color, alpha: 0.95 });
        for (let i = 0; i < 8; i += 1) {
          const angle = (i / 8) * Math.PI * 2;
          core
            .moveTo(Math.cos(angle) * radius * 1.5, Math.sin(angle) * radius * 1.5)
            .lineTo(Math.cos(angle) * radius * 2.5, Math.sin(angle) * radius * 2.5)
            .stroke({ width: 2, color, alpha: 0.9 });
        }
        break;
      }
      case ProjectileKind.Bullet:
      default: {
        const length = Math.max(16, radius * 5.2);
        glow.roundRect(-length, -radius * 1.6, length, radius * 3.2, radius).fill({
          color,
          alpha: 0.18,
        });
        core.circle(0, 0, radius * 2).fill({ color, alpha: 0.24 });
        core.circle(0, 0, radius).fill({ color: COLORS.white, alpha: 0.95 });
        break;
      }
    }
  }
}

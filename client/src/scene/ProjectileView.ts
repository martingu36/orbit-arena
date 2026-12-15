import { Container, Graphics } from "pixi.js";
import {
  ProjectileKind,
  WeaponId,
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
  private spin = 0;

  constructor() {
    this.glow.blendMode = "add";
    this.container.addChild(this.glow, this.core);
    this.container.eventMode = "none";
  }

  get radius(): number {
    return this.radiusValue;
  }

  sync(projectile: ProjectileState): void {
    const key = `${projectile.weapon}:${projectile.kind}:${projectile.radius}:${projectile.bouncesRemaining}`;
    this.radiusValue = Math.max(2, projectile.radius);
    if (key !== this.drawKey) {
      this.drawKey = key;
      this.draw(
        projectile.kind as ProjectileKind,
        projectile.weapon as WeaponId,
        projectile.bouncesRemaining,
      );
    }

    if (projectile.lifetimeRemainingSeconds > 0 && projectile.lifetimeRemainingSeconds < 0.16) {
      this.container.alpha = clamp(projectile.lifetimeRemainingSeconds / 0.16, 0.12, 1);
    } else {
      this.container.alpha = 1;
    }
  }

  apply(x: number, y: number, vx: number, vy: number): void {
    this.container.position.set(x, y);
    if (Math.abs(vx) + Math.abs(vy) > 4) {
      const angle = Math.atan2(vy, vx);
      // Saw spins visually; others orient by velocity.
      if (this.drawKey.startsWith(`${WeaponId.CircularSaw}:`)) {
        this.spin += 0.45;
        this.container.rotation = this.spin;
      } else {
        this.container.rotation = angle;
      }
    } else if (this.drawKey.startsWith(`${WeaponId.CircularSaw}:`)) {
      this.spin += 0.25;
      this.container.rotation = this.spin;
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private draw(kind: ProjectileKind, weapon: WeaponId, bouncesRemaining: number): void {
    const glow = this.glow;
    const core = this.core;
    const color = weaponColor(weapon);
    const radius = this.radiusValue;
    glow.clear();
    core.clear();

    // Weapon-specific visuals first (covers all 8 weapon identities clearly).
    switch (weapon) {
      case WeaponId.Shotgun: {
        const len = Math.max(10, radius * 3.4);
        glow.circle(0, 0, radius * 2.4).fill({ color, alpha: 0.16 });
        core.circle(0, 0, radius).fill({ color: COLORS.white, alpha: 0.95 });
        core.circle(-len * 0.6, 0, radius * 0.7).fill({ color, alpha: 0.8 });
        core.circle(-len * 1.1, 0, radius * 0.45).fill({ color, alpha: 0.45 });
        return;
      }
      case WeaponId.SniperRifle: {
        const len = Math.max(54, radius * 20);
        glow.roundRect(-len, -radius * 0.9, len, radius * 1.8, radius).fill({ color, alpha: 0.12 });
        core.roundRect(-len, -radius * 0.35, len, radius * 0.7, radius).fill({ color, alpha: 0.95 });
        core.circle(0, 0, radius * 0.9).fill({ color: COLORS.white, alpha: 1 });
        return;
      }
      case WeaponId.MissileLauncher: {
        const len = Math.max(18, radius * 3.2);
        glow.circle(0, 0, radius * 4.2).fill({ color, alpha: 0.14 });
        glow.roundRect(-len * 1.8, -radius * 1.4, len * 1.2, radius * 2.8, radius).fill({ color: 0xffa24d, alpha: 0.2 });
        core.roundRect(-len, -radius, len * 1.4, radius * 2, radius * 0.8)
          .fill({ color: 0x5b2b1f, alpha: 1 })
          .stroke({ width: 1.5, color, alpha: 0.95 });
        core.poly([len * 0.4, -radius, len * 1.2, 0, len * 0.4, radius]).fill({ color: 0xd7dde5, alpha: 0.9 });
        core.circle(-len * 0.9, 0, radius * 0.7).fill({ color: 0xffd166, alpha: 0.95 });
        return;
      }
      case WeaponId.GrenadeLauncher: {
        glow.circle(0, 0, radius * 4.6).fill({ color, alpha: 0.14 });
        core.circle(0, 0, radius * 1.7)
          .fill({ color: 0x33421f, alpha: 1 })
          .stroke({ width: 2, color, alpha: 0.95 });
        core.circle(-radius * 0.4, -radius * 0.5, radius * 0.45).fill({ color: COLORS.white, alpha: 0.35 });
        // bounce indicator ring
        core.circle(0, 0, radius * 2.5).stroke({ width: 1, color, alpha: 0.25 + bouncesRemaining * 0.1 });
        return;
      }
      case WeaponId.LaserCannon: {
        const len = Math.max(70, radius * 28);
        glow.roundRect(-len, -radius * 2.2, len, radius * 4.4, radius).fill({ color, alpha: 0.2 });
        glow.roundRect(-len, -radius * 1.1, len, radius * 2.2, radius).fill({ color: COLORS.white, alpha: 0.08 });
        core.roundRect(-len, -radius * 0.6, len, radius * 1.2, radius).fill({ color, alpha: 0.98 });
        core.roundRect(-len * 0.95, -radius * 0.2, len * 0.9, radius * 0.4, radius).fill({ color: COLORS.white, alpha: 0.85 });
        return;
      }
      case WeaponId.CircularSaw: {
        glow.circle(0, 0, radius * 3.6).fill({ color, alpha: 0.16 });
        core.circle(0, 0, radius * 1.9).fill({ color: 0x1a1206, alpha: 1 }).stroke({ width: 2.5, color, alpha: 0.95 });
        for (let i = 0; i < 10; i += 1) {
          const a = (i / 10) * Math.PI * 2;
          core
            .moveTo(Math.cos(a) * radius * 1.4, Math.sin(a) * radius * 1.4)
            .lineTo(Math.cos(a) * radius * 2.7, Math.sin(a) * radius * 2.7)
            .stroke({ width: 1.8, color, alpha: 0.95 });
        }
        core.circle(0, 0, radius * 0.55).fill({ color: COLORS.white, alpha: 0.8 });
        return;
      }
      case WeaponId.MachineGun: {
        const len = Math.max(14, radius * 4.2);
        glow.roundRect(-len, -radius * 1.2, len, radius * 2.4, radius).fill({ color, alpha: 0.18 });
        core.roundRect(-len * 0.8, -radius * 0.55, len * 0.8, radius * 1.1, radius).fill({ color, alpha: 0.95 });
        core.circle(0, 0, radius * 0.8).fill({ color: COLORS.white, alpha: 0.95 });
        return;
      }
      case WeaponId.BasePistol:
      default:
        break;
    }

    // Fallback by kind for safety/future weapons.
    switch (kind) {
      case ProjectileKind.Explosive:
      case ProjectileKind.Grenade:
        glow.circle(0, 0, radius * 4.2).fill({ color, alpha: 0.16 });
        core.circle(0, 0, radius * 1.7).fill({ color: 0x1a1108, alpha: 1 }).stroke({ width: 2, color, alpha: 0.95 });
        break;
      case ProjectileKind.Beam: {
        const length = Math.max(44, radius * 22);
        glow.roundRect(-length, -radius * 1.8, length, radius * 3.6, radius).fill({ color, alpha: 0.22 });
        core.roundRect(-length, -radius * 0.55, length, radius * 1.1, radius).fill({ color, alpha: 0.95 });
        break;
      }
      case ProjectileKind.Saw:
        glow.circle(0, 0, radius * 3.4).fill({ color, alpha: 0.14 });
        core.circle(0, 0, radius * 1.8).fill({ color: 0x1a1206, alpha: 1 }).stroke({ width: 2.5, color, alpha: 0.95 });
        break;
      case ProjectileKind.Bullet:
      default: {
        const length = Math.max(16, radius * 5.2);
        glow.roundRect(-length, -radius * 1.6, length, radius * 3.2, radius).fill({ color, alpha: 0.18 });
        core.circle(0, 0, radius * 2).fill({ color, alpha: 0.24 });
        core.circle(0, 0, radius).fill({ color: COLORS.white, alpha: 0.95 });
        break;
      }
    }
  }
}

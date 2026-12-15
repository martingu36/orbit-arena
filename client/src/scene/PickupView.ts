import { Container, Graphics } from "pixi.js";
import { PickupKind, PowerUpId, type PickupState } from "shared";
import { COLORS, powerUpColor, weaponColor } from "./palette";

const TAU = Math.PI * 2;

export class PickupView {
  readonly container = new Container();
  private readonly glow = new Graphics();
  private readonly body = new Graphics();
  private readonly icon = new Graphics();
  private drawKey = "";
  private phase = Math.random() * TAU;

  constructor() {
    this.glow.blendMode = "add";
    this.container.addChild(this.glow, this.body, this.icon);
    this.container.eventMode = "none";
  }

  sync(pickup: PickupState, timeSeconds: number): void {
    this.container.position.set(pickup.x, pickup.y);
    this.container.visible = pickup.isActive;
    this.phase += 0.016;

    const key = `${pickup.kind}:${pickup.itemId}:${Math.round(pickup.radius)}`;
    if (key !== this.drawKey) {
      this.drawKey = key;
      this.draw(pickup);
    }

    const bob = Math.sin(timeSeconds * 2.4 + this.phase) * 2.2;
    this.body.y = bob;
    this.icon.y = bob;
    this.glow.alpha = 0.7 + Math.sin(timeSeconds * 3.2 + this.phase) * 0.15;
    this.container.rotation = 0;

    if (pickup.lifetimeRemainingSeconds > 0 && pickup.lifetimeRemainingSeconds < 2) {
      const blink = 0.35 + Math.abs(Math.sin(timeSeconds * 10)) * 0.65;
      this.container.alpha = blink;
    } else {
      this.container.alpha = 1;
    }
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private draw(pickup: PickupState): void {
    const radius = Math.max(10, pickup.radius);
    const color = this.colorFor(pickup);
    this.glow.clear();
    this.body.clear();
    this.icon.clear();

    this.glow.circle(0, 0, radius * 2.1).fill({ color, alpha: 0.12 });
    this.glow.circle(0, 0, radius * 1.35).stroke({ width: 2, color, alpha: 0.35 });

    this.body
      .roundRect(-radius, -radius, radius * 2, radius * 2, radius * 0.45)
      .fill({ color: 0x121a24, alpha: 0.95 })
      .stroke({ width: 2, color, alpha: 0.9 });
    this.body
      .roundRect(-radius * 0.62, -radius * 0.62, radius * 1.24, radius * 1.24, radius * 0.25)
      .stroke({ width: 1, color: COLORS.white, alpha: 0.15 });

    this.drawIcon(pickup.kind as PickupKind, pickup.itemId, color, radius);
  }

  private drawIcon(kind: PickupKind, itemId: number, color: number, radius: number): void {
    const g = this.icon;
    if (kind === PickupKind.Weapon) {
      g.roundRect(-radius * 0.45, -radius * 0.12, radius * 0.9, radius * 0.24, 2).fill({ color, alpha: 0.95 });
      g.roundRect(-radius * 0.1, -radius * 0.35, radius * 0.2, radius * 0.35, 2).fill({ color, alpha: 0.95 });
      g.circle(radius * 0.36, 0, radius * 0.08).fill({ color: COLORS.white, alpha: 0.9 });
      return;
    }

    // Power-ups
    switch (itemId as PowerUpId) {
      case PowerUpId.Repair:
        g.roundRect(-radius * 0.42, -radius * 0.12, radius * 0.84, radius * 0.24, 2).fill({ color, alpha: 0.95 });
        g.roundRect(-radius * 0.12, -radius * 0.42, radius * 0.24, radius * 0.84, 2).fill({ color, alpha: 0.95 });
        break;
      case PowerUpId.Overdrive:
        g.poly([-radius * 0.1, -radius * 0.45, radius * 0.28, -radius * 0.05, radius * 0.02, -radius * 0.05, radius * 0.14, radius * 0.45, -radius * 0.3, radius * 0.02, -radius * 0.02, radius * 0.02])
          .fill({ color, alpha: 0.95 });
        break;
      case PowerUpId.MagneticShield:
        g.circle(0, 0, radius * 0.38).stroke({ width: 2.5, color, alpha: 0.95 });
        g.circle(0, 0, radius * 0.18).fill({ color, alpha: 0.8 });
        this.arc(g, radius * 0.52, -0.8, 0.8).stroke({ width: 2, color, alpha: 0.75 });
        this.arc(g, radius * 0.52, Math.PI - 0.8, Math.PI + 0.8).stroke({ width: 2, color, alpha: 0.75 });
        break;
      case PowerUpId.Multiplier:
        g.moveTo(-radius * 0.3, -radius * 0.3).lineTo(radius * 0.3, radius * 0.3)
          .moveTo(radius * 0.3, -radius * 0.3).lineTo(-radius * 0.3, radius * 0.3)
          .stroke({ width: 3, color, alpha: 0.95 });
        g.circle(0, -radius * 0.38, radius * 0.06).fill({ color: COLORS.white, alpha: 0.9 });
        g.circle(0, radius * 0.38, radius * 0.06).fill({ color: COLORS.white, alpha: 0.9 });
        break;
      default:
        g.circle(0, 0, radius * 0.24).fill({ color, alpha: 0.9 });
        break;
    }
  }

  private colorFor(pickup: PickupState): number {
    if (pickup.kind === PickupKind.Weapon) return weaponColor(pickup.itemId);
    if (pickup.kind === PickupKind.PowerUp) return powerUpColor(pickup.itemId);
    return COLORS.containment;
  }

  private arc(g: Graphics, radius: number, start: number, end: number): Graphics {
    g.moveTo(Math.cos(start) * radius, Math.sin(start) * radius);
    g.arc(0, 0, radius, start, end);
    return g;
  }
}

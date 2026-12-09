import { Container, Graphics, Text } from "pixi.js";
import {
  CHASSIS_SOCKET_SLOTS,
  CHASSIS_STATS,
  ChassisId,
  SocketSlot,
  clamp,
  type PlayerState,
} from "shared";
import { COLORS, rivalColor, weaponColor } from "./palette";

const TAU = Math.PI * 2;

function socketAngle(slot: SocketSlot): number {
  switch (slot) {
    case SocketSlot.Front:
      return 0;
    case SocketSlot.Right:
      return Math.PI / 2;
    case SocketSlot.Rear:
      return Math.PI;
    case SocketSlot.Left:
      return -Math.PI / 2;
  }
}

export class OrbiterView {
  readonly container = new Container();
  private readonly hull = new Container();
  private readonly body = new Graphics();
  private readonly socketLayer = new Container();
  private readonly healthGfx = new Graphics();
  private readonly label = new Text({
    text: "",
    style: {
      fontFamily: "ui-monospace, Consolas, monospace",
      fontSize: 12,
      fontWeight: "600",
      letterSpacing: 1,
      fill: 0xc7d9ea,
    },
  });

  private readonly id: string;
  private chassis: ChassisId = ChassisId.Standard;
  private radius = CHASSIS_STATS[ChassisId.Standard].radius;
  private sockets: number[] = [];
  private equippedWeapon = -1;
  private socketsKey = "";
  private health = -1;
  private maxHealth = -1;
  private shield = -1;
  private maxShield = -1;
  private isLocal = false;
  private color: number = COLORS.local;
  private placed = false;
  private alive = true;
  private displayName = "";

  constructor(id: string, isLocal: boolean) {
    this.id = id;
    this.isLocal = isLocal;
    this.color = isLocal ? COLORS.local : rivalColor(id);

    this.label.anchor.set(0.5, 1);
    this.hull.addChild(this.body, this.socketLayer);
    this.container.addChild(this.hull, this.healthGfx, this.label);
    this.container.eventMode = "none";

    this.drawBody();
    this.drawSockets();
    this.drawHealth();
    this.applyLabel();
  }

  get playerId(): string {
    return this.id;
  }

  get chassisId(): ChassisId {
    return this.chassis;
  }

  get chassisRadius(): number {
    return this.radius;
  }

  get isPlaced(): boolean {
    return this.placed;
  }

  setLocal(local: boolean): void {
    if (this.isLocal === local) {
      return;
    }
    this.isLocal = local;
    this.color = local ? COLORS.local : rivalColor(this.id);
    this.drawBody();
    this.applyLabel();
  }

  sync(player: PlayerState): void {
    if (this.chassis !== player.chassis) {
      this.chassis = player.chassis as ChassisId;
      this.radius = CHASSIS_STATS[this.chassis].radius;
      this.drawBody();
      this.drawHealth();
    }

    const nextSockets = Array.from(player.weaponSockets);
    const nextKey = `${player.chassis}:${player.equippedWeapon}:${nextSockets.join(",")}`;
    this.sockets = nextSockets;
    this.equippedWeapon = player.equippedWeapon;
    if (nextKey !== this.socketsKey) {
      this.socketsKey = nextKey;
      this.drawSockets();
    }

    if (
      this.health !== player.health ||
      this.maxHealth !== player.maxHealth ||
      this.shield !== player.shield ||
      this.maxShield !== player.maxShield
    ) {
      this.health = player.health;
      this.maxHealth = player.maxHealth;
      this.shield = player.shield;
      this.maxShield = player.maxShield;
      this.drawHealth();
    }

    this.setAlive(player.isAlive);

    const name = player.name.trim().length > 0 ? player.name : "ORBITER";
    if (name !== this.displayName) {
      this.displayName = name;
      this.applyLabel();
    }
  }

  applyPosition(x: number, y: number, deltaSeconds: number, isLocal: boolean): void {
    const dx = x - this.container.x;
    const dy = y - this.container.y;
    const jumpDistance = Math.hypot(dx, dy);

    if (!this.placed || jumpDistance > 320) {
      this.container.position.set(x, y);
      this.placed = true;
      return;
    }

    if (isLocal) {
      const smoothing = 1 - Math.exp(-30 * deltaSeconds);
      this.container.x += dx * smoothing;
      this.container.y += dy * smoothing;
    } else {
      this.container.position.set(x, y);
    }
  }

  setAim(angle: number): void {
    this.hull.rotation = angle;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }

  private setAlive(alive: boolean): void {
    if (this.alive === alive) {
      return;
    }
    this.alive = alive;
    this.container.alpha = alive ? 1 : 0.16;
  }

  private applyLabel(): void {
    this.label.text = this.displayName.length > 0 ? this.displayName : this.id.slice(0, 8);
    this.label.style.fill = this.isLocal ? COLORS.localAccent : 0xc7d9ea;
    this.label.alpha = this.isLocal ? 1 : 0.72;
    this.label.position.set(0, -this.radius - 20);
  }

  private drawBody(): void {
    const r = this.radius;
    const g = this.body;

    g.clear();
    g.circle(0, 0, r + 12).fill({ color: this.color, alpha: 0.06 });
    g.circle(0, 0, r + 6).stroke({ width: 2, color: this.color, alpha: 0.22 });
    g.circle(0, 0, r)
      .fill({ color: 0x131b25, alpha: 1 })
      .stroke({ width: 3, color: this.color, alpha: 0.95 });
    g.circle(0, 0, r * 0.74)
      .fill({ color: 0x223041, alpha: 1 })
      .stroke({ width: 1, color: 0x8aa2ba, alpha: 0.22 });

    g.poly([r * 0.2, -r * 0.38, r * 0.94, 0, r * 0.2, r * 0.38]).fill({
      color: this.color,
      alpha: 0.9,
    });

    for (let i = 0; i < 3; i += 1) {
      const angle = -0.9 + i * 0.9;
      g.moveTo(Math.cos(angle) * r * 0.34, Math.sin(angle) * r * 0.34)
        .lineTo(Math.cos(angle) * r * 0.66, Math.sin(angle) * r * 0.66)
        .stroke({ width: 2, color: 0x0b1119, alpha: 0.55 });
    }

    g.circle(0, 0, r * 0.29)
      .fill({ color: 0x0a0f16, alpha: 1 })
      .stroke({ width: 2, color: 0x7fe9ff, alpha: 0.6 });
    g.circle(0, 0, r * 0.12).fill({ color: COLORS.white, alpha: 0.92 });
  }

  private drawSockets(): void {
    for (const child of this.socketLayer.removeChildren()) {
      child.destroy();
    }

    const slots = CHASSIS_SOCKET_SLOTS[this.chassis];
    const frontCount = slots.filter((slot) => slot === SocketSlot.Front).length;
    let frontIndex = 0;

    for (let index = 0; index < slots.length; index += 1) {
      const slot = slots[index]!;
      const angle = socketAngle(slot);
      const weapon = this.sockets[index] ?? this.equippedWeapon;
      const color = weaponColor(weapon);
      const socket = new Graphics();
      const barrelLength =
        slot === SocketSlot.Front ? this.radius * 0.72 : this.radius * 0.46;

      socket
        .roundRect(-5.5, -5.5, 11, 11, 2.5)
        .fill({ color: COLORS.socket, alpha: 1 })
        .stroke({ width: 1.5, color: COLORS.socketRing, alpha: 0.9 });
      socket
        .roundRect(3, -2.6, barrelLength, 5.2, 2)
        .fill({ color, alpha: 0.92 });
      socket
        .roundRect(3 + barrelLength * 0.55, -1, barrelLength * 0.42, 2, 1)
        .fill({ color: COLORS.white, alpha: 0.5 });

      const offset = this.radius * 0.82;
      let offsetX = Math.cos(angle) * offset;
      let offsetY = Math.sin(angle) * offset;

      if (slot === SocketSlot.Front && frontCount > 1) {
        const spread = (frontIndex - (frontCount - 1) / 2) * 13;
        offsetX += Math.cos(angle + Math.PI / 2) * spread;
        offsetY += Math.sin(angle + Math.PI / 2) * spread;
        frontIndex += 1;
      }

      socket.position.set(offsetX, offsetY);
      socket.rotation = angle;
      this.socketLayer.addChild(socket);
    }
  }

  private drawHealth(): void {
    const g = this.healthGfx;
    const r = this.radius;
    g.clear();

    if (this.maxHealth <= 0) {
      return;
    }

    const ratio = clamp(this.health / this.maxHealth, 0, 1);
    g.circle(0, 0, r + 10).stroke({
      width: 3,
      color: 0x060a10,
      alpha: 0.78,
    });

    if (ratio > 0) {
      const color =
        ratio > 0.55
          ? COLORS.health
          : ratio > 0.28
            ? COLORS.healthMid
            : COLORS.healthLow;
      this.drawArc(g, r + 10, -Math.PI / 2, -Math.PI / 2 + TAU * ratio, {
        width: 4,
        color,
        alpha: 0.95,
      });
    }

    if (this.maxShield > 0 && this.shield > 0) {
      const shieldRatio = clamp(this.shield / this.maxShield, 0, 1);
      this.drawArc(
        g,
        r + 16,
        -Math.PI / 2,
        -Math.PI / 2 + TAU * shieldRatio,
        { width: 3, color: COLORS.shield, alpha: 0.85 },
      );
    }
  }

  private drawArc(
    g: Graphics,
    radius: number,
    startAngle: number,
    endAngle: number,
    style: { width: number; color: number; alpha: number },
  ): void {
    g.moveTo(
      Math.cos(startAngle) * radius,
      Math.sin(startAngle) * radius,
    );
    g.arc(0, 0, radius, startAngle, endAngle).stroke(style);
  }
}

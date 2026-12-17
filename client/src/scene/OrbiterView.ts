import { Container, Graphics, Text } from "pixi.js";
import {
  CHASSIS_SOCKET_SLOTS,
  CHASSIS_STATS,
  ChassisId,
  LASER_TUNING,
  WEAPON_STATS,
  PowerUpId,
  SocketSlot,
  TeamId,
  WeaponId,
  clamp,
  type PlayerState,
  formatPlayerName,
} from "shared";
import { COLORS, rivalColor, teamColor, weaponColor } from "./palette";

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
  /** Laser beam, drawn in hull space so it follows the (predicted) aim. */
  private readonly beam = new Graphics();
  private readonly shieldArc = new Graphics();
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
  private team: TeamId = TeamId.None;
  private color: number = COLORS.local;
  private placed = false;
  private alive = true;
  private displayName = "";
  private magneticShieldActive = false;
  private hitFlash = 0;
  private smokeCooldown = 0;
  private beamLength = 0;
  private beamPhase = 0;

  constructor(id: string, isLocal: boolean) {
    this.id = id;
    this.isLocal = isLocal;
    this.color = isLocal ? COLORS.local : rivalColor(id);

    this.label.anchor.set(0.5, 1);
    this.shieldArc.blendMode = "add";
    this.beam.blendMode = "add";
    this.hull.addChild(this.beam, this.body, this.socketLayer);
    this.container.addChild(this.shieldArc, this.hull, this.healthGfx, this.label);
    this.container.eventMode = "none";

    this.drawBody();
    this.drawSockets();
    this.drawHealth();
    this.drawShieldArc(0);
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
    this.refreshColor();
    this.drawBody();
    this.applyLabel();
  }

  sync(player: PlayerState, timeSeconds = 0): void {
    const nextTeam = player.team as TeamId;
    if (this.chassis !== player.chassis || this.team !== nextTeam) {
      this.chassis = player.chassis as ChassisId;
      this.team = nextTeam;
      this.radius = CHASSIS_STATS[this.chassis].radius;
      this.refreshColor();
      this.drawBody();
      this.drawHealth();
      this.applyLabel();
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
      const prevHealth = this.health;
      const prevShield = this.shield;
      this.health = player.health;
      this.maxHealth = player.maxHealth;
      this.shield = player.shield;
      this.maxShield = player.maxShield;
      this.drawHealth();
      if ((prevHealth >= 0 && player.health < prevHealth) || (prevShield >= 0 && player.shield < prevShield)) {
        this.triggerHitFlash();
      }
    }

    const hasMagnetic = this.hasPowerUp(player, PowerUpId.MagneticShield);
    this.magneticShieldActive = hasMagnetic;
    this.drawShieldArc(timeSeconds);

    this.setAlive(player.isAlive);
    this.beamLength = player.isAlive ? player.beamLength : 0;

    const name = formatPlayerName(player, "ORBITER");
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

  animate(deltaSeconds: number): void {
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - deltaSeconds * 5.5);
      const t = this.hitFlash;
      this.body.tint = t > 0.01 ? 0xffffff : 0xffffff;
      this.body.alpha = 0.55 + t * 0.45;
    } else {
      this.body.tint = 0xffffff;
      this.body.alpha = 1;
    }
    if (this.smokeCooldown > 0) this.smokeCooldown -= deltaSeconds;
    this.beamPhase += deltaSeconds;
    this.drawBeam();
  }

  /** Beam length this tick (0 when not firing the laser). */
  get activeBeamLength(): number {
    return this.beamLength;
  }

  /** True when the beam stopped on something before its maximum range. */
  get beamBlocked(): boolean {
    return this.beamLength > 0 && this.beamLength < LASER_TUNING.range - 1;
  }

  /** World-space distance from the chassis centre to the beam origin. */
  get beamOrigin(): number {
    return this.radius + LASER_TUNING.muzzleGap;
  }

  private drawBeam(): void {
    const g = this.beam;
    g.clear();
    if (this.beamLength <= 0) return;
    const color = weaponColor(WeaponId.LaserCannon);
    const x0 = this.beamOrigin;
    const len = this.beamLength;
    // Fast shimmer so the beam reads as live energy, not a static line.
    const flicker = 0.82 + 0.18 * Math.sin(this.beamPhase * 70);
    const width = WEAPON_STATS[WeaponId.LaserCannon].projectileRadius * (1.6 + 0.4 * flicker);
    g.rect(x0, -width * 3.2, len, width * 6.4).fill({ color, alpha: 0.16 * flicker });
    g.rect(x0, -width * 1.4, len, width * 2.8).fill({ color, alpha: 0.55 * flicker });
    g.rect(x0, -width * 0.45, len, width * 0.9).fill({ color: COLORS.white, alpha: 0.95 });
    g.circle(x0, 0, width * 2.6).fill({ color, alpha: 0.6 * flicker });
    if (this.beamBlocked) {
      g.circle(x0 + len, 0, width * (3.2 + 1.4 * flicker)).fill({ color, alpha: 0.5 });
      g.circle(x0 + len, 0, width * 1.6).fill({ color: COLORS.white, alpha: 0.9 });
    }
  }

  shouldEmitSmoke(): boolean {
    if (!this.alive || this.maxHealth <= 0) return false;
    const ratio = this.health / this.maxHealth;
    if (ratio > 0.3) return false;
    if (this.smokeCooldown > 0) return false;
    this.smokeCooldown = 0.07 + Math.random() * 0.06;
    return true;
  }

  get worldX(): number { return this.container.x; }
  get worldY(): number { return this.container.y; }
  get aimAngle(): number { return this.hull.rotation; }

  triggerHitFlash(): void {
    this.hitFlash = 1;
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
    this.label.position.set(0, -this.radius - 24);
  }

  private refreshColor(): void {
    const fallback = this.isLocal ? COLORS.local : rivalColor(this.id);
    this.color = teamColor(this.team, fallback);
  }

  private drawBody(): void {
    const r = this.radius;
    const g = this.body;
    g.clear();

    g.circle(0, 0, r + 13).fill({ color: this.color, alpha: 0.06 });
    g.circle(0, 0, r + 7).stroke({ width: 2, color: this.color, alpha: 0.22 });

    // Distinct chassis silhouettes
    if (this.chassis === ChassisId.Heavy) {
      const s = r * 1.15;
      g.roundRect(-s, -s, s * 2, s * 2, r * 0.45)
        .fill({ color: 0x141c26, alpha: 1 })
        .stroke({ width: 3.5, color: this.color, alpha: 0.95 });
      g.roundRect(-s * 0.72, -s * 0.72, s * 1.44, s * 1.44, r * 0.28)
        .fill({ color: 0x263447, alpha: 1 })
        .stroke({ width: 1.5, color: 0x8aa2ba, alpha: 0.22 });
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.circle(dx * s * 0.72, dy * s * 0.72, r * 0.18).fill({ color: 0x0c121a, alpha: 0.9 });
      }
      g.poly([r * 0.2, -r * 0.52, r * 1.15, 0, r * 0.2, r * 0.52]).fill({ color: this.color, alpha: 0.9 });
    } else if (this.chassis === ChassisId.Scout) {
      const p = this.polygonPoints(r * 1.05, 3, 0);
      g.poly(p, true)
        .fill({ color: 0x141c26, alpha: 1 })
        .stroke({ width: 3, color: this.color, alpha: 0.95 });
      const inner = this.polygonPoints(r * 0.68, 3, 0);
      g.poly(inner, true)
        .fill({ color: 0x223041, alpha: 1 })
        .stroke({ width: 1, color: 0x8aa2ba, alpha: 0.22 });
      g.poly([r * 0.15, -r * 0.34, r * 1.08, 0, r * 0.15, r * 0.34]).fill({ color: this.color, alpha: 0.92 });
      // rear thruster hint
      g.roundRect(-r * 1.0, -r * 0.22, r * 0.34, r * 0.44, 3).fill({ color: 0x66d9ff, alpha: 0.35 });
    } else {
      // Standard: rounded hex/sphere hybrid
      const hex = this.polygonPoints(r, 6, Math.PI / 6);
      g.poly(hex, true)
        .fill({ color: 0x131b25, alpha: 1 })
        .stroke({ width: 3, color: this.color, alpha: 0.95 });
      g.circle(0, 0, r * 0.72)
        .fill({ color: 0x223041, alpha: 1 })
        .stroke({ width: 1, color: 0x8aa2ba, alpha: 0.22 });
      g.poly([r * 0.2, -r * 0.38, r * 0.94, 0, r * 0.2, r * 0.38]).fill({ color: this.color, alpha: 0.9 });
    }

    // shared cockpit/core
    for (let i = 0; i < 3; i += 1) {
      const angle = -0.9 + i * 0.9;
      g.moveTo(Math.cos(angle) * r * 0.32, Math.sin(angle) * r * 0.32)
        .lineTo(Math.cos(angle) * r * 0.62, Math.sin(angle) * r * 0.62)
        .stroke({ width: 2, color: 0x0b1119, alpha: 0.55 });
    }
    g.circle(0, 0, r * 0.28)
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
      const baseLen = slot === SocketSlot.Front ? this.radius * 0.72 : this.radius * 0.46;
      this.drawWeaponMount(socket, weapon as WeaponId, color, baseLen);

      const offset = this.radius * 0.82;
      let offsetX = Math.cos(angle) * offset;
      let offsetY = Math.sin(angle) * offset;
      if (slot === SocketSlot.Front && frontCount > 1) {
        const spread = (frontIndex - (frontCount - 1) / 2) * 14;
        offsetX += Math.cos(angle + Math.PI / 2) * spread;
        offsetY += Math.sin(angle + Math.PI / 2) * spread;
        frontIndex += 1;
      }

      socket.position.set(offsetX, offsetY);
      socket.rotation = angle;
      this.socketLayer.addChild(socket);
    }
  }

  private drawWeaponMount(g: Graphics, weapon: WeaponId, color: number, barrelLength: number): void {
    g.roundRect(-5.5, -5.5, 11, 11, 2.5)
      .fill({ color: COLORS.socket, alpha: 1 })
      .stroke({ width: 1.5, color: COLORS.socketRing, alpha: 0.9 });

    switch (weapon) {
      case WeaponId.Shotgun:
        g.roundRect(3, -5.5, barrelLength, 4, 1.5).fill({ color, alpha: 0.92 });
        g.roundRect(3, 1.5, barrelLength, 4, 1.5).fill({ color, alpha: 0.92 });
        g.roundRect(2, -7, 8, 14, 2).fill({ color: 0x2a3442, alpha: 0.95 });
        break;
      case WeaponId.MachineGun:
        g.roundRect(3, -3.2, barrelLength * 1.1, 6.4, 2).fill({ color, alpha: 0.92 });
        for (let i = 0; i < 4; i += 1) {
          g.moveTo(8 + i * 5, -4).lineTo(8 + i * 5, 4).stroke({ width: 1, color: 0x0b1119, alpha: 0.5 });
        }
        break;
      case WeaponId.SniperRifle:
        g.roundRect(3, -2.2, barrelLength * 1.45, 4.4, 1.5).fill({ color, alpha: 0.95 });
        g.circle(10, -5, 3).stroke({ width: 1.5, color: color, alpha: 0.9 });
        break;
      case WeaponId.MissileLauncher:
        g.roundRect(2, -8, barrelLength * 0.9, 16, 3)
          .fill({ color: 0x2c3644, alpha: 1 })
          .stroke({ width: 1.5, color, alpha: 0.85 });
        g.circle(2 + barrelLength * 0.9, -4, 2.2).fill({ color: 0x0f141b, alpha: 1 }).stroke({ width: 1, color, alpha: 0.8 });
        g.circle(2 + barrelLength * 0.9, 4, 2.2).fill({ color: 0x0f141b, alpha: 1 }).stroke({ width: 1, color, alpha: 0.8 });
        break;
      case WeaponId.GrenadeLauncher:
        g.roundRect(3, -5, barrelLength, 10, 4)
          .fill({ color: 0x36422a, alpha: 1 })
          .stroke({ width: 1.5, color, alpha: 0.85 });
        g.circle(6 + barrelLength * 0.45, 0, 3.2).fill({ color, alpha: 0.35 });
        break;
      case WeaponId.LaserCannon:
        g.roundRect(3, -4.5, barrelLength * 0.95, 9, 2.5)
          .fill({ color: 0x2b2340, alpha: 1 })
          .stroke({ width: 1.5, color, alpha: 0.9 });
        g.roundRect(8, -1.8, barrelLength * 0.8, 3.6, 1.5).fill({ color, alpha: 0.95 });
        g.circle(6, 0, 3).stroke({ width: 1, color: COLORS.white, alpha: 0.45 });
        break;
      case WeaponId.CircularSaw:
        g.roundRect(2, -3, barrelLength * 0.55, 6, 2).fill({ color: 0x3a2e1c, alpha: 1 });
        g.circle(6 + barrelLength * 0.55, 0, 10)
          .fill({ color: 0x1a1208, alpha: 1 })
          .stroke({ width: 2, color, alpha: 0.95 });
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * TAU;
          g.moveTo(6 + barrelLength * 0.55 + Math.cos(a) * 7, Math.sin(a) * 7)
            .lineTo(6 + barrelLength * 0.55 + Math.cos(a) * 12, Math.sin(a) * 12)
            .stroke({ width: 1.5, color, alpha: 0.9 });
        }
        g.circle(6 + barrelLength * 0.55, 0, 2.5).fill({ color: COLORS.white, alpha: 0.7 });
        break;
      case WeaponId.BasePistol:
      default:
        g.roundRect(3, -2.8, barrelLength, 5.6, 2).fill({ color, alpha: 0.92 });
        g.roundRect(3 + barrelLength * 0.55, -1, barrelLength * 0.42, 2, 1).fill({ color: COLORS.white, alpha: 0.5 });
        break;
    }
  }

  private drawHealth(): void {
    const g = this.healthGfx;
    const r = this.radius;
    g.clear();
    if (this.maxHealth <= 0) return;

    const ratio = clamp(this.health / this.maxHealth, 0, 1);
    g.circle(0, 0, r + 10).stroke({ width: 3, color: 0x060a10, alpha: 0.78 });
    if (ratio > 0) {
      const color = ratio > 0.55 ? COLORS.health : ratio > 0.28 ? COLORS.healthMid : COLORS.healthLow;
      this.drawArc(g, r + 10, -Math.PI / 2, -Math.PI / 2 + TAU * ratio, { width: 4, color, alpha: 0.95 });
    }
    if (this.maxShield > 0 && this.shield > 0) {
      const shieldRatio = clamp(this.shield / this.maxShield, 0, 1);
      this.drawArc(g, r + 16, -Math.PI / 2, -Math.PI / 2 + TAU * shieldRatio, {
        width: 3,
        color: COLORS.shield,
        alpha: 0.85,
      });
    }
  }

  private drawShieldArc(timeSeconds: number): void {
    const g = this.shieldArc;
    g.clear();
    if (!this.magneticShieldActive && this.shield <= 0) return;
    const r = this.radius + 18;
    const pulse = 0.45 + (Math.sin(timeSeconds * 4.5) + 1) * 0.18;
    const span = this.magneticShieldActive ? TAU * 0.82 : TAU * clamp(this.shield / Math.max(1, this.maxShield), 0, 1);
    const start = -Math.PI / 2 - span / 2;
    this.drawArc(g, r, start, start + span, { width: 3.5, color: COLORS.shield, alpha: pulse });
    this.drawArc(g, r + 4, start + 0.08, start + span - 0.08, { width: 1.5, color: COLORS.white, alpha: pulse * 0.35 });
  }

  private drawArc(
    g: Graphics,
    radius: number,
    startAngle: number,
    endAngle: number,
    style: { width: number; color: number; alpha: number },
  ): void {
    g.moveTo(Math.cos(startAngle) * radius, Math.sin(startAngle) * radius);
    g.arc(0, 0, radius, startAngle, endAngle).stroke(style);
  }

  private polygonPoints(radius: number, sides: number, rotation: number): number[] {
    const points: number[] = [];
    for (let i = 0; i < sides; i += 1) {
      const angle = rotation + (i / sides) * TAU;
      points.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    return points;
  }

  private hasPowerUp(player: PlayerState, powerUp: PowerUpId): boolean {
    const map = player.activePowerUps as unknown as { get?: (key: string) => unknown; has?: (key: string) => boolean };
    const key = String(powerUp);
    if (typeof map?.get === "function") {
      const entry = map.get(key) as { remainingSeconds?: number } | undefined;
      return !!entry && (entry.remainingSeconds ?? 0) > 0;
    }
    if (typeof map?.has === "function") {
      return map.has(key);
    }
    return false;
  }
}

import {
  ARENA,
  ARENA_CONTENT,
  BOT_CONFIG,
  BOT_PREFERRED_RANGE,
  CHASSIS_STATS,
  DESTRUCTIBLE_STATS,
  DestructibleKind,
  PickupKind,
  PowerUpId,
  WeaponId,
  WEAPON_STATS,
  normalizeAngle,
  pillarPositions,
} from "shared";
import type { BotConfig, ChassisId, PlayerInput } from "shared";

/** Read-only views; the Colyseus schema objects satisfy these structurally. */
export interface BotActorView {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly team: number;
  readonly chassis: number;
  readonly isAlive: boolean;
  readonly connected: boolean;
  readonly health: number;
  readonly maxHealth: number;
  readonly equippedWeapon: number;
  readonly weaponHeat: number;
  readonly overheated: boolean;
  readonly skillCooldownSeconds: number;
}

export interface BotProjectileView {
  readonly ownerId: string;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
}

export interface BotDestructibleView {
  readonly kind: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly isAlive: boolean;
}

export interface BotPickupView {
  readonly kind: number;
  readonly itemId: number;
  readonly x: number;
  readonly y: number;
  readonly isActive: boolean;
}

export interface BotWorldView {
  readonly teamMode: boolean;
  /** Gun Game forbids weapon pickups mattering: the ladder owns the loadout. */
  readonly weaponPickupsUseful: boolean;
  readonly players: Iterable<BotActorView>;
  readonly projectiles: Iterable<BotProjectileView>;
  readonly destructibles: Iterable<BotDestructibleView>;
  readonly pickups: Iterable<BotPickupView>;
}

interface Vec {
  x: number;
  y: number;
}

interface Circle extends Vec {
  readonly r: number;
}

type Goal = "fight" | "retreat" | "pickup" | "crate" | "wander";

const PILLAR_CIRCLES: readonly Circle[] = pillarPositions().map((p) => ({
  x: p.x,
  y: p.y,
  r: ARENA_CONTENT.pillarRadius,
}));

/**
 * One AI opponent. Every tick `decide()` turns a snapshot of the room state into
 * a `PlayerInput` — the exact message a human client sends — so a bot is bound
 * by the same physics, cooldowns and heat as everyone else.
 *
 * Layers: a slow planner (target + goal, every `thinkIntervalSeconds`) and fast
 * steering (approach/kite/strafe, wall + obstacle avoidance, projectile dodge,
 * lead aim with turn-rate limit and drifting error, trigger discipline).
 */
export class BotBrain {
  private time = 0;
  private seq = 0;
  private thinkTimer = 0;
  private targetId: string | null = null;
  private targetSince = 0;
  private goal: Goal = "wander";
  private destination: Vec | null = null;
  private strafeSign = 1;
  private strafeTimer = 0;
  private aimNoise = 0;
  private noiseTimer = 0;
  private aim: number | null = null;
  private laserVenting = false;
  /** Stuck detection: where we last made progress, and for how long we have not. */
  private progressAnchor: Vec | null = null;
  private stuckSeconds = 0;
  private escape: Vec | null = null;
  private escapeSeconds = 0;

  constructor(
    readonly id: string,
    private readonly rng: () => number = Math.random,
    private readonly config: BotConfig = BOT_CONFIG,
  ) {}

  /** Forget everything tied to a life/match (called on respawn and rematch). */
  reset(): void {
    this.thinkTimer = 0;
    this.targetId = null;
    this.goal = "wander";
    this.destination = null;
    this.aim = null;
    this.laserVenting = false;
    this.progressAnchor = null;
    this.stuckSeconds = 0;
    this.escape = null;
    this.escapeSeconds = 0;
  }

  decide(view: BotWorldView, dt: number): PlayerInput {
    this.time += dt;
    this.seq = (this.seq + 1) >>> 0;

    const players = Array.from(view.players);
    const self = players.find((p) => p.id === this.id);
    if (!self || !self.isAlive) {
      this.reset();
      return this.idle();
    }

    const enemies = players.filter(
      (p) =>
        p.id !== self.id &&
        p.isAlive &&
        p.connected &&
        (!view.teamMode || p.team !== self.team),
    );
    const destructibles = Array.from(view.destructibles).filter((d) => d.isAlive);
    const blockers: Circle[] = [
      ...PILLAR_CIRCLES,
      ...destructibles.map((d) => ({ x: d.x, y: d.y, r: d.radius })),
    ];

    this.tickTimers(dt);

    let target = enemies.find((e) => e.id === this.targetId);
    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0 || !target) {
      this.plan(view, self, enemies, destructibles, blockers);
      this.thinkTimer = this.config.thinkIntervalSeconds;
      target = enemies.find((e) => e.id === this.targetId);
    }

    const weapon = self.equippedWeapon as WeaponId;
    const selfRadius = CHASSIS_STATS[self.chassis as ChassisId].radius;
    const targetVisible = target !== undefined && hasLineOfSight(self, target, blockers);

    // ---- Movement ----------------------------------------------------------
    const incoming = this.findThreat(view, self, selfRadius, players);
    let threat = incoming;
    const move: Vec = { x: 0, y: 0 };
    if (target && (this.goal === "fight" || this.goal === "retreat")) {
      const to = unit(target.x - self.x, target.y - self.y);
      if (threat && weapon !== WeaponId.CircularSaw) {
        // Dodge by committing the strafe to the safe side for a moment.
        const side = -to.y * threat.x + to.x * threat.y >= 0 ? 1 : -1;
        this.strafeSign = side;
        this.strafeTimer = Math.max(this.strafeTimer, this.config.dodgeCommitSeconds);
        threat = null;
      }
      const dist = Math.hypot(target.x - self.x, target.y - self.y);
      const range = BOT_PREFERRED_RANGE[weapon];
      let radial: number;
      if (this.goal === "retreat") radial = -1;
      else if (!targetVisible) radial = 1;
      else if (dist > range.max) radial = 1;
      else if (dist < range.min) radial = -1;
      else radial = 0;
      const strafe = weapon === WeaponId.CircularSaw ? 0 : this.config.strafeWeight * this.strafeSign;
      move.x += to.x * radial - to.y * strafe;
      move.y += to.y * radial + to.x * strafe;
    }
    if (this.destination && this.goal !== "fight") {
      const d = unit(this.destination.x - self.x, this.destination.y - self.y);
      move.x += d.x;
      move.y += d.y;
    }
    if (this.goal === "crate" && this.destination) {
      // At shooting distance: circle the crate instead of hugging it.
      const dist = Math.hypot(this.destination.x - self.x, this.destination.y - self.y);
      if (dist < BOT_PREFERRED_RANGE[weapon].min + this.config.arriveDistance) {
        const to = unit(this.destination.x - self.x, this.destination.y - self.y);
        move.x = -to.y * this.strafeSign;
        move.y = to.x * this.strafeSign;
      }
    }

    if (threat) {
      move.x += threat.x;
      move.y += threat.y;
    }
    normalizeInPlace(move);
    this.updateStuck(self, move, dt);
    if (this.escape) {
      move.x = this.escape.x;
      move.y = this.escape.y;
    }
    this.avoidObstacles(self, selfRadius, move, blockers);
    this.avoidWall(self, move);
    normalizeInPlace(move);
    const threatened = incoming !== null;

    // ---- Aim & trigger -------------------------------------------------------
    const aimPoint = this.chooseAimPoint(view, self, weapon, target, targetVisible, enemies, destructibles, blockers);
    let isFiring = false;
    if (aimPoint) {
      const ideal = Math.atan2(aimPoint.y - self.y, aimPoint.x - self.x);
      this.turnAimToward(ideal + this.aimNoise, dt);
      const error = Math.abs(angleDelta(this.aim!, ideal));
      const dist = Math.hypot(aimPoint.x - self.x, aimPoint.y - self.y);
      isFiring =
        error <= this.config.fireConeRadians &&
        dist <= effectiveRange(weapon) &&
        this.time - this.targetSince >= this.config.reactionSeconds &&
        this.triggerAllowed(self, weapon);
    } else if (move.x !== 0 || move.y !== 0) {
      this.turnAimToward(Math.atan2(move.y, move.x), dt);
    } else if (this.aim === null) {
      this.aim = Math.atan2(-self.y, -self.x);
    }

    // ---- Skill (Scout dash) --------------------------------------------------
    let useSkill = false;
    const traits = CHASSIS_STATS[self.chassis as ChassisId].traits;
    if (traits.dashImpulse > 0 && self.skillCooldownSeconds <= 0 && (move.x !== 0 || move.y !== 0)) {
      const targetDist = target ? Math.hypot(target.x - self.x, target.y - self.y) : Infinity;
      const range = BOT_PREFERRED_RANGE[weapon];
      useSkill =
        threatened ||
        (this.goal === "retreat" && targetDist < range.max) ||
        (this.goal === "fight" && targetVisible && targetDist > range.max && targetDist < range.max + 260 && range.max < 250);
    }

    return {
      seq: this.seq,
      moveX: move.x,
      moveY: move.y,
      aimAngle: normalizeAngle(this.aim ?? 0),
      isFiring,
      useSkill,
    };
  }

  // ---------------------------------------------------------------------------

  private idle(): PlayerInput {
    return { seq: this.seq, moveX: 0, moveY: 0, aimAngle: normalizeAngle(this.aim ?? 0), isFiring: false, useSkill: false };
  }

  /**
   * Wanting to move but going nowhere (pinned on a pillar, wedged against the
   * wall, strafe and avoidance cancelling out) triggers a short escape run
   * toward open space and flips the strafe direction.
   */
  private updateStuck(self: BotActorView, move: Vec, dt: number): void {
    if (this.escape) {
      this.escapeSeconds -= dt;
      if (this.escapeSeconds <= 0) this.escape = null;
      return;
    }
    const wantsToMove = Math.hypot(move.x, move.y) > 0.5;
    if (!wantsToMove || !this.progressAnchor) {
      this.progressAnchor = { x: self.x, y: self.y };
      this.stuckSeconds = 0;
      return;
    }
    if (Math.hypot(self.x - this.progressAnchor.x, self.y - this.progressAnchor.y) > this.config.stuckDistance) {
      this.progressAnchor = { x: self.x, y: self.y };
      this.stuckSeconds = 0;
      return;
    }
    this.stuckSeconds += dt;
    if (this.stuckSeconds < this.config.stuckSeconds) return;
    // Head toward the arena centre, rotated randomly so two bots do not mirror each other.
    const inward = Math.atan2(-self.y, -self.x) + (this.rng() * 2 - 1) * (Math.PI / 3);
    this.escape = { x: Math.cos(inward), y: Math.sin(inward) };
    this.escapeSeconds = this.config.escapeSeconds;
    this.strafeSign = -this.strafeSign;
    this.stuckSeconds = 0;
    this.progressAnchor = null;
  }

  private tickTimers(dt: number): void {
    this.strafeTimer -= dt;
    if (this.strafeTimer <= 0) {
      const [lo, hi] = this.config.strafeIntervalSeconds;
      this.strafeTimer = lo + (hi - lo) * this.rng();
      if (this.rng() < 0.6) this.strafeSign = -this.strafeSign;
    }
    this.noiseTimer -= dt;
    if (this.noiseTimer <= 0) {
      this.noiseTimer = this.config.aimNoiseIntervalSeconds;
      this.aimNoise = (this.rng() * 2 - 1) * this.config.aimNoiseRadians;
    }
  }

  private plan(
    view: BotWorldView,
    self: BotActorView,
    enemies: readonly BotActorView[],
    destructibles: readonly BotDestructibleView[],
    blockers: readonly Circle[],
  ): void {
    // Target: nearest enemy, visible ones preferred; keep the current target
    // unless a clearly better one shows up (no jittery switching).
    let best: BotActorView | null = null;
    let bestScore = Infinity;
    let currentScore = Infinity;
    for (const enemy of enemies) {
      const dist = Math.hypot(enemy.x - self.x, enemy.y - self.y);
      const score = hasLineOfSight(self, enemy, blockers) ? dist : dist * 1.6;
      if (enemy.id === this.targetId) currentScore = score;
      if (score < bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    const keepCurrent = currentScore !== Infinity && bestScore >= currentScore * this.config.targetSwitchRatio;
    const nextId = keepCurrent ? this.targetId : best?.id ?? null;
    if (nextId !== this.targetId) {
      this.targetId = nextId;
      this.targetSince = this.time;
    }
    const target = enemies.find((e) => e.id === this.targetId);
    const targetDist = target ? Math.hypot(target.x - self.x, target.y - self.y) : Infinity;
    const healthFraction = self.maxHealth > 0 ? self.health / self.maxHealth : 1;
    const weapon = self.equippedWeapon as WeaponId;

    const pickup = this.bestPickup(view, self, healthFraction);

    // Health never regenerates: retreating only makes sense toward a repair.
    const repair = healthFraction < this.config.retreatHealthFraction ? this.nearestRepair(view, self) : null;
    if (target && repair && targetDist < BOT_PREFERRED_RANGE[weapon].max + 300) {
      this.goal = "retreat";
      this.destination = repair;
      return;
    }
    if (pickup) {
      const pickupDist = Math.hypot(pickup.x - self.x, pickup.y - self.y);
      const engaged = target !== undefined && targetDist < BOT_PREFERRED_RANGE[weapon].max;
      if (!engaged || pickupDist < 200) {
        this.goal = "pickup";
        this.destination = pickup;
        return;
      }
    }
    if (target) {
      this.goal = "fight";
      this.destination = null;
      return;
    }
    const crate = nearest(
      self,
      destructibles.filter((d) => d.kind === DestructibleKind.SupplyCrate),
    );
    if (crate) {
      this.goal = "crate";
      this.destination = { x: crate.x, y: crate.y };
      return;
    }
    if (
      this.goal !== "wander" ||
      !this.destination ||
      Math.hypot(this.destination.x - self.x, this.destination.y - self.y) < this.config.arriveDistance
    ) {
      const angle = this.rng() * Math.PI * 2;
      const radius = Math.sqrt(this.rng()) * this.config.wanderRadius;
      this.destination = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    }
    this.goal = "wander";
  }

  private nearestRepair(view: BotWorldView, self: BotActorView): Vec | null {
    let best: Vec | null = null;
    let bestDist = this.config.pickupSeekRadius * 1.5;
    for (const pickup of view.pickups) {
      if (!pickup.isActive || pickup.kind !== PickupKind.PowerUp || pickup.itemId !== PowerUpId.Repair) continue;
      const dist = Math.hypot(pickup.x - self.x, pickup.y - self.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = { x: pickup.x, y: pickup.y };
      }
    }
    return best;
  }

  private bestPickup(view: BotWorldView, self: BotActorView, healthFraction: number): Vec | null {
    let best: Vec | null = null;
    let bestDist = this.config.pickupSeekRadius;
    for (const pickup of view.pickups) {
      if (!pickup.isActive) continue;
      if (pickup.kind === PickupKind.Weapon) {
        if (!view.weaponPickupsUseful) continue;
        // Any crate weapon beats the starting pistol; otherwise keep what we have.
        if (self.equippedWeapon !== WeaponId.BasePistol) continue;
      } else if (pickup.kind === PickupKind.PowerUp) {
        if (pickup.itemId === PowerUpId.Repair && healthFraction > 0.8) continue;
      } else {
        continue;
      }
      const dist = Math.hypot(pickup.x - self.x, pickup.y - self.y);
      // Repairs are worth a longer detour when hurt.
      const weighted = pickup.itemId === PowerUpId.Repair && pickup.kind === PickupKind.PowerUp
        ? dist * Math.max(0.4, healthFraction)
        : dist;
      if (weighted < bestDist) {
        bestDist = weighted;
        best = { x: pickup.x, y: pickup.y };
      }
    }
    return best;
  }

  private chooseAimPoint(
    view: BotWorldView,
    self: BotActorView,
    weapon: WeaponId,
    target: BotActorView | undefined,
    targetVisible: boolean,
    enemies: readonly BotActorView[],
    destructibles: readonly BotDestructibleView[],
    blockers: readonly Circle[],
  ): Vec | null {
    void view;
    // Plasma barrel bait: detonate a barrel an enemy is standing next to.
    if (weapon !== WeaponId.CircularSaw) {
      const blast = DESTRUCTIBLE_STATS[DestructibleKind.PlasmaBarrel].explosionRadius;
      for (const barrel of destructibles) {
        if (barrel.kind !== DestructibleKind.PlasmaBarrel) continue;
        const selfDist = Math.hypot(barrel.x - self.x, barrel.y - self.y);
        if (selfDist < blast + barrel.radius || selfDist > effectiveRange(weapon)) continue;
        const enemyNear = enemies.some(
          (e) => Math.hypot(e.x - barrel.x, e.y - barrel.y) < blast * this.config.barrelBaitFraction,
        );
        if (!enemyNear) continue;
        const others = blockers.filter((b) => b.x !== barrel.x || b.y !== barrel.y);
        if (hasLineOfSight(self, barrel, others)) {
          return { x: barrel.x, y: barrel.y };
        }
      }
    }

    if (target && targetVisible) {
      return this.leadPoint(self, target, weapon);
    }
    if (this.goal === "crate" && this.destination) {
      const crateBlockers = blockers.filter((b) => b.x !== this.destination!.x || b.y !== this.destination!.y);
      if (hasLineOfSight(self, this.destination, crateBlockers)) {
        return this.destination;
      }
    }
    return null;
  }

  /** First-order intercept, scaled by `leadAccuracy`. */
  private leadPoint(self: BotActorView, target: BotActorView, weapon: WeaponId): Vec {
    const speed = WEAPON_STATS[weapon].projectileSpeed;
    if (speed <= 0) return { x: target.x, y: target.y };
    const rx = target.x - self.x;
    const ry = target.y - self.y;
    const a = target.vx * target.vx + target.vy * target.vy - speed * speed;
    const b = 2 * (rx * target.vx + ry * target.vy);
    const c = rx * rx + ry * ry;
    let t = Math.sqrt(c) / speed;
    if (Math.abs(a) > 1e-6) {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const s = Math.sqrt(disc);
        const candidates = [(-b - s) / (2 * a), (-b + s) / (2 * a)].filter((x) => x > 0);
        if (candidates.length > 0) t = Math.min(...candidates);
      }
    }
    const k = t * this.config.leadAccuracy;
    return { x: target.x + target.vx * k, y: target.y + target.vy * k };
  }

  private turnAimToward(desired: number, dt: number): void {
    if (this.aim === null) {
      this.aim = desired;
      return;
    }
    const maxStep = this.config.aimTurnRateRadiansPerSecond * dt;
    const delta = angleDelta(this.aim, desired);
    this.aim += Math.max(-maxStep, Math.min(maxStep, delta));
  }

  private triggerAllowed(self: BotActorView, weapon: WeaponId): boolean {
    if (weapon !== WeaponId.LaserCannon) return true;
    const maxHeat = WEAPON_STATS[WeaponId.LaserCannon].maxHeat;
    if (self.overheated) {
      this.laserVenting = true;
      return false;
    }
    if (self.weaponHeat >= maxHeat * this.config.laserHeatStopFraction) this.laserVenting = true;
    else if (self.weaponHeat <= maxHeat * this.config.laserHeatResumeFraction) this.laserVenting = false;
    return !this.laserVenting;
  }

  /** Steers sideways around pillars/crates/barrels in the travel direction. */
  private avoidObstacles(self: BotActorView, selfRadius: number, move: Vec, blockers: readonly Circle[]): void {
    if (move.x === 0 && move.y === 0) return;
    const lookahead = this.config.avoidLookahead;
    let pushX = 0;
    let pushY = 0;
    for (const obstacle of blockers) {
      const ox = obstacle.x - self.x;
      const oy = obstacle.y - self.y;
      const dist = Math.hypot(ox, oy);
      const clearance = obstacle.r + selfRadius + this.config.avoidClearance;
      if (dist > clearance + lookahead || dist < 1e-6) continue;
      const ahead = (ox * move.x + oy * move.y) / dist;
      if (dist < clearance) {
        // Already too close: push straight out.
        const w = (clearance - dist) / clearance + 0.5;
        pushX -= (ox / dist) * w;
        pushY -= (oy / dist) * w;
        continue;
      }
      if (ahead <= 0.2) continue;
      // Lateral distance of the obstacle centre from our travel line.
      const lateral = move.x * oy - move.y * ox;
      if (Math.abs(lateral) > clearance) continue;
      const side = lateral >= 0 ? -1 : 1;
      const w = (1 - (dist - clearance) / lookahead) * ahead;
      pushX += -move.y * side * w;
      pushY += move.x * side * w;
    }
    move.x += pushX;
    move.y += pushY;
  }

  private avoidWall(self: BotActorView, move: Vec): void {
    const r = Math.hypot(self.x, self.y);
    const limit = ARENA.radius - this.config.wallMargin;
    if (r <= limit || r < 1e-6) return;
    const w = ((r - limit) / this.config.wallMargin) * 2;
    move.x -= (self.x / r) * w;
    move.y -= (self.y / r) * w;
  }

  /**
   * The most urgent enemy projectile that would pass through us shortly, as the
   * unit sidestep direction (perpendicular to the shot, on the side we already
   * lean to). One committed sidestep beats summing pushes from every bullet.
   */
  private findThreat(
    view: BotWorldView,
    self: BotActorView,
    selfRadius: number,
    players: readonly BotActorView[],
  ): Vec | null {
    const horizon = this.config.dodgeHorizonSeconds;
    let best: Vec | null = null;
    let bestTime = Infinity;
    for (const projectile of view.projectiles) {
      if (projectile.ownerId === self.id) continue;
      if (view.teamMode) {
        const owner = players.find((p) => p.id === projectile.ownerId);
        if (owner && owner.team === self.team) continue;
      }
      const speedSq = projectile.vx * projectile.vx + projectile.vy * projectile.vy;
      if (speedSq < 1) continue;
      const rx = self.x - projectile.x;
      const ry = self.y - projectile.y;
      const t = (rx * projectile.vx + ry * projectile.vy) / speedSq;
      if (t <= 0 || t > horizon || t >= bestTime) continue;
      const cx = rx - projectile.vx * t;
      const cy = ry - projectile.vy * t;
      if (Math.hypot(cx, cy) > selfRadius + projectile.radius + 18) continue;
      const speed = Math.sqrt(speedSq);
      let px = -projectile.vy / speed;
      let py = projectile.vx / speed;
      if (px * cx + py * cy < 0) {
        px = -px;
        py = -py;
      }
      best = { x: px, y: py };
      bestTime = t;
    }
    return best;
  }
}

// ---------------------------------------------------------------------------

function effectiveRange(weapon: WeaponId): number {
  const stats = WEAPON_STATS[weapon];
  if (weapon === WeaponId.CircularSaw) return BOT_PREFERRED_RANGE[weapon].max + 60;
  return stats.projectileSpeed * stats.projectileLifetimeSeconds * 0.9;
}

/** Segment from `a` to `b` misses every blocker (endpoints' own circles excluded by the caller). */
export function hasLineOfSight(a: Vec, b: Vec, blockers: readonly Circle[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return true;
  for (const c of blockers) {
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / lenSq));
    const px = a.x + dx * t - c.x;
    const py = a.y + dy * t - c.y;
    if (px * px + py * py < c.r * c.r) return false;
  }
  return true;
}

function unit(x: number, y: number): Vec {
  const len = Math.hypot(x, y);
  return len < 1e-6 ? { x: 0, y: 0 } : { x: x / len, y: y / len };
}

/** Bots either move at full throttle or stand still: half-throttle reads as dithering. */
function normalizeInPlace(v: Vec): void {
  const len = Math.hypot(v.x, v.y);
  if (len > 0.15) {
    v.x /= len;
    v.y /= len;
  } else {
    v.x = 0;
    v.y = 0;
  }
}

function angleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function nearest<T extends Vec>(from: Vec, items: readonly T[]): T | null {
  let best: T | null = null;
  let bestDist = Infinity;
  for (const item of items) {
    const d = Math.hypot(item.x - from.x, item.y - from.y);
    if (d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  return best;
}

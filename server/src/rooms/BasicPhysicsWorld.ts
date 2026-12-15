import {
  ARENA,
  CHASSIS_STATS,
  CHASSIS_SOCKET_SLOTS,
  DAMAGE,
  MATCH_CONFIG,
  PHYSICS,
  RECOIL_IMPULSE,
  STARTING_WEAPON_ID,
  WEAPON_STATS,
  ProjectileKind,
} from "shared";
import type {
  ChassisId,
  DamageEvent,
  EliminationEvent,
  IPhysicsWorld,
  PhysicsPlayerSnapshot,
  PhysicsTickResult,
  PlayerInput,
  PlayerSpawn,
  ProjectileSpawnRequest,
  RadialDamageRequest,
  TeamId,
  Vector2,
  WeaponId,
} from "shared";

interface SimPlayer {
  id: string;
  chassis: ChassisId;
  team: TeamId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  health: number;
  shield: number;
  isAlive: boolean;
  equippedWeapon: WeaponId;
  sockets: WeaponId[];
  fireCooldownSeconds: number;
  lastInput: PlayerInput | null;
}

export interface ProjectileSnapshot {
  readonly id: string;
  readonly ownerId: string;
  readonly weapon: WeaponId;
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly damage: number;
  readonly explosive: boolean;
  readonly explosionRadius: number;
  readonly explosionDamage: number;
  readonly bouncesRemaining: number;
  readonly pierceDestructibles: boolean;
  readonly lifetimeRemainingSeconds: number;
}

interface SimProjectile extends ProjectileSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bouncesRemaining: number;
  lifetimeRemainingSeconds: number;
}

interface SimLoadout {
  readonly weapon: WeaponId;
  readonly sockets: readonly WeaponId[];
}

interface DamageOutcome {
  readonly event: DamageEvent;
  readonly elimination: EliminationEvent | null;
}

/**
 * Lightweight deterministic physics implementation used until the dedicated
 * `/server/src/physics` agent's world is available. It intentionally implements
 * the shared `IPhysicsWorld` boundary so the room can swap it out via
 * `physicsFactory` without changing game-mode code.
 */
export class BasicPhysicsWorld implements IPhysicsWorld {
  readonly arenaRadius = ARENA.radius;

  private readonly players = new Map<string, SimPlayer>();
  private readonly projectiles = new Map<string, SimProjectile>();
  private readonly loadouts = new Map<string, SimLoadout>();
  private projectileCounter = 0;

  addPlayer(spawn: PlayerSpawn): void {
    const stats = CHASSIS_STATS[spawn.chassis];
    const loadout = this.loadouts.get(spawn.id);
    const sockets =
      loadout?.sockets ??
      CHASSIS_SOCKET_SLOTS[spawn.chassis].map(() => STARTING_WEAPON_ID);

    this.players.set(spawn.id, {
      id: spawn.id,
      chassis: spawn.chassis,
      team: spawn.team,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      aimAngle: spawn.facingAngle,
      health: stats.maxHealth,
      shield: 0,
      isAlive: true,
      equippedWeapon: loadout?.weapon ?? STARTING_WEAPON_ID,
      sockets: [...sockets],
      fireCooldownSeconds: 0,
      lastInput: null,
    });
  }

  removePlayer(playerId: string): void {
    this.players.delete(playerId);
    this.loadouts.delete(playerId);
  }

  setPlayerLoadout(
    playerId: string,
    weapon: WeaponId,
    sockets: readonly WeaponId[],
  ): void {
    this.loadouts.set(playerId, { weapon, sockets: [...sockets] });

    const player = this.players.get(playerId);
    if (player) {
      player.equippedWeapon = weapon;
      player.sockets = [...sockets];
    }
  }

  queueInput(playerId: string, input: PlayerInput): void {
    const player = this.players.get(playerId);
    if (!player) {
      return;
    }

    player.lastInput = input;
  }

  spawnProjectile(request: ProjectileSpawnRequest): string {
    this.projectileCounter += 1;
    const id = `prj_${this.projectileCounter}`;
    const speed = Math.hypot(request.direction.x, request.direction.y) || 1;
    const dirX = request.direction.x / speed;
    const dirY = request.direction.y / speed;

    this.projectiles.set(id, {
      id,
      ownerId: request.ownerId,
      weapon: request.weapon,
      kind: request.kind,
      x: request.origin.x,
      y: request.origin.y,
      vx: dirX * request.speed,
      vy: dirY * request.speed,
      radius: request.radius,
      damage: request.damage,
      explosive: request.explosive,
      explosionRadius: request.explosionRadius,
      explosionDamage: request.explosionDamage,
      bouncesRemaining: request.bounces,
      pierceDestructibles: request.pierceDestructibles,
      lifetimeRemainingSeconds: request.lifetimeSeconds,
    });

    return id;
  }

  applyRadialDamage(
    request: RadialDamageRequest,
  ): readonly DamageEvent[] {
    const events: DamageEvent[] = [];

    for (const player of this.players.values()) {
      if (!player.isAlive) {
        continue;
      }

      const dx = player.x - request.center.x;
      const dy = player.y - request.center.y;
      const distance = Math.hypot(dx, dy);
      if (distance > request.radius) {
        continue;
      }

      const falloff = Math.max(
        DAMAGE.minimumExplosionFalloff,
        1 - distance / Math.max(1, request.radius),
      );
      const amount = Math.round(request.damage * falloff);
      if (amount <= 0) {
        continue;
      }

      const normalX = distance > 0 ? dx / distance : 0;
      const normalY = distance > 0 ? dy / distance : 0;
      const mass = CHASSIS_STATS[player.chassis].mass;
      player.vx += (normalX * request.impulse * falloff) / mass;
      player.vy += (normalY * request.impulse * falloff) / mass;

      const outcome = this.damagePlayer(
        player,
        amount,
        request.sourcePlayerId,
        request.weapon,
      );
      events.push(outcome.event);
    }

    return events;
  }

  tick(deltaSeconds: number): PhysicsTickResult {
    const damageEvents: DamageEvent[] = [];
    const eliminations: EliminationEvent[] = [];

    for (const player of this.players.values()) {
      if (!player.isAlive) {
        continue;
      }

      player.fireCooldownSeconds = Math.max(
        0,
        player.fireCooldownSeconds - deltaSeconds,
      );
      this.stepPlayer(player, deltaSeconds, damageEvents, eliminations);
    }

    this.stepProjectiles(deltaSeconds, damageEvents, eliminations);

    return {
      damageEvents,
      eliminations,
      destroyedDestructibles: [],
      pickups: [],
      pickupCollections: [],
    };
  }

  getPlayerSnapshot(playerId: string): PhysicsPlayerSnapshot | undefined {
    const player = this.players.get(playerId);
    return player ? this.toSnapshot(player) : undefined;
  }

  getPlayerSnapshots(): readonly PhysicsPlayerSnapshot[] {
    return Array.from(this.players.values(), (player) =>
      this.toSnapshot(player),
    );
  }

  getProjectileSnapshots(): readonly ProjectileSnapshot[] {
    return Array.from(this.projectiles.values(), (projectile) => ({
      id: projectile.id,
      ownerId: projectile.ownerId,
      weapon: projectile.weapon,
      kind: projectile.kind,
      x: projectile.x,
      y: projectile.y,
      vx: projectile.vx,
      vy: projectile.vy,
      radius: projectile.radius,
      damage: projectile.damage,
      explosive: projectile.explosive,
      explosionRadius: projectile.explosionRadius,
      explosionDamage: projectile.explosionDamage,
      bouncesRemaining: projectile.bouncesRemaining,
      pierceDestructibles: projectile.pierceDestructibles,
      lifetimeRemainingSeconds: projectile.lifetimeRemainingSeconds,
    }));
  }

  dispose(): void {
    this.players.clear();
    this.projectiles.clear();
    this.loadouts.clear();
  }

  private stepPlayer(
    player: SimPlayer,
    deltaSeconds: number,
    damageEvents: DamageEvent[],
    eliminations: EliminationEvent[],
  ): void {
    const stats = CHASSIS_STATS[player.chassis];
    const input = player.lastInput;

    if (input) {
      player.aimAngle = input.aimAngle;

      const inputLength = Math.hypot(input.moveX, input.moveY);
      if (inputLength > 0) {
        player.vx += input.moveX * stats.acceleration * deltaSeconds;
        player.vy += input.moveY * stats.acceleration * deltaSeconds;
      }

      const speed = Math.hypot(player.vx, player.vy);
      if (speed > stats.maxSpeed) {
        const scale = stats.maxSpeed / speed;
        player.vx *= scale;
        player.vy *= scale;
      }

      if (input.isFiring) {
        this.tryFire(player, damageEvents, eliminations);
      }
    }

    const damping = Math.pow(
      PHYSICS.linearDampingPerSecond,
      deltaSeconds,
    );
    player.vx *= damping;
    player.vy *= damping;
    player.x += player.vx * deltaSeconds;
    player.y += player.vy * deltaSeconds;

    this.constrainPlayer(player);
  }

  private tryFire(
    player: SimPlayer,
    damageEvents: DamageEvent[],
    eliminations: EliminationEvent[],
  ): void {
    if (player.fireCooldownSeconds > 0) {
      return;
    }

    const stats = WEAPON_STATS[player.equippedWeapon];
    const chassis = CHASSIS_STATS[player.chassis];

    const cooldown =
      stats.fireRate > 0
        ? 1 / stats.fireRate
        : stats.tickRate > 0
          ? 1 / stats.tickRate
          : 1 / MATCH_CONFIG.tickRate;
    player.fireCooldownSeconds = cooldown;

    if (stats.pellets <= 0 || stats.projectileSpeed <= 0) {
      return;
    }

    const kind = stats.explosive
      ? stats.bounces > 0
        ? ProjectileKind.Grenade
        : ProjectileKind.Explosive
      : stats.continuous
        ? ProjectileKind.Beam
        : ProjectileKind.Bullet;

    const pellets = Math.max(1, stats.pellets);
    for (let index = 0; index < pellets; index += 1) {
      const spreadOffset =
        pellets > 1
          ? ((index / (pellets - 1)) - 0.5) * 2 * stats.spreadRadians
          : 0;
      const angle = player.aimAngle + spreadOffset;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);
      const muzzleDistance = chassis.radius + stats.projectileRadius + 2;

      this.spawnProjectile({
        ownerId: player.id,
        weapon: stats.id,
        kind,
        origin: {
          x: player.x + dirX * muzzleDistance,
          y: player.y + dirY * muzzleDistance,
        },
        direction: { x: dirX, y: dirY },
        speed: stats.projectileSpeed,
        damage: stats.damage,
        radius: stats.projectileRadius,
        lifetimeSeconds: stats.projectileLifetimeSeconds,
        explosive: stats.explosive,
        explosionRadius: stats.explosionRadius,
        explosionDamage: stats.explosionDamage,
        bounces: stats.bounces,
        pierceDestructibles: stats.pierceDestructibles,
      });
    }

    const recoil = RECOIL_IMPULSE[stats.recoil] / Math.max(0.1, chassis.mass);
    if (recoil > 0) {
      player.vx -= Math.cos(player.aimAngle) * recoil;
      player.vy -= Math.sin(player.aimAngle) * recoil;
    }

    // Keep the local reference explicit so future hit-scan weapons can reuse
    // the same damage pipeline.
    void damageEvents;
    void eliminations;
  }

  private stepProjectiles(
    deltaSeconds: number,
    damageEvents: DamageEvent[],
    eliminations: EliminationEvent[],
  ): void {
    for (const [id, projectile] of this.projectiles) {
      projectile.lifetimeRemainingSeconds -= deltaSeconds;
      if (projectile.lifetimeRemainingSeconds <= 0) {
        this.detonateOrRemove(
          id,
          projectile,
          damageEvents,
          eliminations,
          projectile.explosive,
        );
        continue;
      }

      projectile.x += projectile.vx * deltaSeconds;
      projectile.y += projectile.vy * deltaSeconds;

      const wall = this.bounceOffWall(projectile);
      if (wall === "bounced") {
        continue;
      }
      if (wall === "escaped") {
        this.detonateOrRemove(
          id,
          projectile,
          damageEvents,
          eliminations,
          projectile.explosive,
        );
        continue;
      }

      const hit = this.findPlayerHit(projectile);
      if (!hit) {
        continue;
      }

      if (projectile.damage > 0) {
        const outcome = this.damagePlayer(
          hit,
          projectile.damage,
          projectile.ownerId,
          projectile.weapon,
        );
        damageEvents.push(outcome.event);
        if (outcome.elimination) {
          eliminations.push(outcome.elimination);
        }
      }

      if (projectile.explosive) {
        this.detonateOrRemove(id, projectile, damageEvents, eliminations, true);
      } else {
        this.projectiles.delete(id);
      }
    }
  }

  private bounceOffWall(
    projectile: SimProjectile,
  ): "in-bounds" | "bounced" | "escaped" {
    const limit = this.arenaRadius - projectile.radius;
    const distance = Math.hypot(projectile.x, projectile.y);
    if (distance <= limit) {
      return "in-bounds";
    }

    if (projectile.bouncesRemaining <= 0) {
      return "escaped";
    }

    projectile.bouncesRemaining -= 1;
    const normalX = distance > 0 ? projectile.x / distance : 0;
    const normalY = distance > 0 ? projectile.y / distance : 0;
    const dot = projectile.vx * normalX + projectile.vy * normalY;
    const restitution = PHYSICS.projectileWallBounceRestitution;

    projectile.vx = (projectile.vx - 2 * dot * normalX) * restitution;
    projectile.vy = (projectile.vy - 2 * dot * normalY) * restitution;
    projectile.x = normalX * limit;
    projectile.y = normalY * limit;

    return "bounced";
  }

  private findPlayerHit(
    projectile: SimProjectile,
  ): SimPlayer | undefined {
    for (const player of this.players.values()) {
      if (!player.isAlive || player.id === projectile.ownerId) {
        continue;
      }

      const radius = CHASSIS_STATS[player.chassis].radius;
      const distance = Math.hypot(
        player.x - projectile.x,
        player.y - projectile.y,
      );
      if (distance <= radius + projectile.radius) {
        return player;
      }
    }

    return undefined;
  }

  private detonateOrRemove(
    id: string,
    projectile: SimProjectile,
    damageEvents: DamageEvent[],
    eliminations: EliminationEvent[],
    detonate: boolean,
  ): void {
    this.projectiles.delete(id);

    if (!detonate || projectile.explosionRadius <= 0) {
      return;
    }

    const events = this.applyRadialDamage({
      sourcePlayerId: projectile.ownerId,
      weapon: projectile.weapon,
      center: { x: projectile.x, y: projectile.y },
      radius: projectile.explosionRadius,
      damage: projectile.explosionDamage,
      impulse: PHYSICS.barrelExplosionImpulse,
    });

    for (const event of events) {
      damageEvents.push(event);
      if (event.fatal) {
        eliminations.push({
          killerId: projectile.ownerId,
          victimId: event.targetPlayerId,
          weapon: projectile.weapon,
          assistedBy: [],
        });
      }
    }
  }

  private damagePlayer(
    player: SimPlayer,
    amount: number,
    sourcePlayerId: string | null,
    weapon: WeaponId,
  ): DamageOutcome {
    let remaining = amount;

    if (player.shield > 0) {
      const absorbed = Math.min(player.shield, remaining);
      player.shield -= absorbed;
      remaining -= absorbed;
    }

    if (remaining > 0) {
      player.health -= remaining;
    }

    const fatal = player.isAlive && player.health <= 0;
    if (fatal) {
      player.health = 0;
      player.isAlive = false;
      player.vx = 0;
      player.vy = 0;
      player.lastInput = null;
    }

    return {
      event: {
        sourcePlayerId,
        targetPlayerId: player.id,
        amount,
        weapon,
        fatal,
      },
      elimination: fatal
        ? {
            killerId: sourcePlayerId ?? player.id,
            victimId: player.id,
            weapon,
            assistedBy: [],
          }
        : null,
    };
  }

  private constrainPlayer(player: SimPlayer): void {
    const radius = CHASSIS_STATS[player.chassis].radius;
    const limit = this.arenaRadius - radius;
    const distance = Math.hypot(player.x, player.y);
    if (distance <= limit) {
      return;
    }

    const normalX = distance > 0 ? player.x / distance : 0;
    const normalY = distance > 0 ? player.y / distance : 0;
    const dot = player.vx * normalX + player.vy * normalY;

    if (dot > 0) {
      player.vx = (player.vx - 2 * dot * normalX) * ARENA.wallRestitution;
      player.vy = (player.vy - 2 * dot * normalY) * ARENA.wallRestitution;
    }

    player.x = normalX * limit;
    player.y = normalY * limit;
  }

  private toSnapshot(player: SimPlayer): PhysicsPlayerSnapshot {
    return {
      id: player.id,
      chassis: player.chassis,
      team: player.team,
      position: { x: player.x, y: player.y } satisfies Vector2,
      velocity: { x: player.vx, y: player.vy } satisfies Vector2,
      aimAngle: player.aimAngle,
      health: player.health,
      shield: player.shield,
      isAlive: player.isAlive,
      equippedWeapon: player.equippedWeapon,
      weaponSockets: [...player.sockets],
    };
  }
}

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
      player.vx += input.moveX * stats.acceleration * deltaSeconds;
      player.vy += input.moveY * stats.acceleration * deltaSeconds;

      if (input.isFiring && player.fireCooldownSeconds <= 0) {
        this.fireWeapon(player, input);
      }
    }

    const speed = Math.hypot(player.vx, player.vy);
    const maxSpeed = stats.maxSpeed;
    if (speed > maxSpeed && speed > 0) {
      const scale = maxSpeed / speed;
      player.vx *= scale;
      player.vy *= scale;
    }

    player.x += player.vx * deltaSeconds;
    player.y += player.vy * deltaSeconds;

    this.applyArenaContainment(player);

    const damping = Math.max(0, 1 - PHYSICS.linearDampingPerSecond * deltaSeconds);
    player.vx *= damping;
    player.vy *= damping;
  }

  private fireWeapon(player: SimPlayer, input: PlayerInput): void {
    const weapon = WEAPON_STATS[player.equippedWeapon];
    if (weapon.fireRate <= 0) {
      return;
    }

    const dirX = Math.cos(input.aimAngle);
    const dirY = Math.sin(input.aimAngle);
    const muzzle = playerRadius(player) + weapon.projectileRadius + 2;

    this.spawnProjectile({
      ownerId: player.id,
      weapon: weapon.id,
      kind: ProjectileKind.Bullet,
      origin: { x: player.x + dirX * muzzle, y: player.y + dirY * muzzle },
      direction: { x: dirX, y: dirY },
      speed: weapon.projectileSpeed,
      damage: weapon.damage,
      radius: weapon.projectileRadius,
      lifetimeSeconds: weapon.projectileLifetimeSeconds,
      explosive: weapon.explosive,
      explosionRadius: weapon.explosionRadius,
      explosionDamage: weapon.explosionDamage,
      bounces: weapon.bounces,
      pierceDestructibles: weapon.pierceDestructibles,
    });

    const recoil = RECOIL_IMPULSE[weapon.recoil];
    const mass = CHASSIS_STATS[player.chassis].mass;
    player.vx -= (dirX * recoil) / Math.max(0.001, mass);
    player.vy -= (dirY * recoil) / Math.max(0.001, mass);
    player.fireCooldownSeconds = 1 / weapon.fireRate;
  }

  private stepProjectiles(
    deltaSeconds: number,
    damageEvents: DamageEvent[],
    eliminations: EliminationEvent[],
  ): void {
    for (const [id, projectile] of Array.from(this.projectiles.entries())) {
      projectile.lifetimeRemainingSeconds -= deltaSeconds;
      if (projectile.lifetimeRemainingSeconds <= 0) {
        this.projectiles.delete(id);
        continue;
      }

      projectile.x += projectile.vx * deltaSeconds;
      projectile.y += projectile.vy * deltaSeconds;

      const distanceFromCenter = Math.hypot(projectile.x, projectile.y);
      const maxDistance = ARENA.radius - projectile.radius;
      if (distanceFromCenter > maxDistance) {
        if (projectile.bouncesRemaining > 0 && distanceFromCenter > 0) {
          const nx = projectile.x / distanceFromCenter;
          const ny = projectile.y / distanceFromCenter;
          const dot = projectile.vx * nx + projectile.vy * ny;
          projectile.vx = (projectile.vx - 2 * dot * nx) * PHYSICS.projectileWallBounceRestitution;
          projectile.vy = (projectile.vy - 2 * dot * ny) * PHYSICS.projectileWallBounceRestitution;
          projectile.x = nx * maxDistance;
          projectile.y = ny * maxDistance;
          projectile.bouncesRemaining -= 1;
        } else {
          this.projectiles.delete(id);
          continue;
        }
      }

      let hit = false;
      for (const player of this.players.values()) {
        if (!player.isAlive || player.id === projectile.ownerId) {
          continue;
        }
        const dx = player.x - projectile.x;
        const dy = player.y - projectile.y;
        const minDistance = playerRadius(player) + projectile.radius;
        if (dx * dx + dy * dy > minDistance * minDistance) {
          continue;
        }

        const outcome = this.damagePlayer(
          player,
          projectile.damage,
          projectile.ownerId,
          projectile.weapon,
        );
        damageEvents.push(outcome.event);
        if (outcome.elimination) {
          eliminations.push(outcome.elimination);
        }
        hit = true;
        break;
      }

      if (hit) {
        this.projectiles.delete(id);
      }
    }
  }

  private applyArenaContainment(player: SimPlayer): void {
    const distance = Math.hypot(player.x, player.y);
    const maxDistance = ARENA.radius - playerRadius(player);
    if (distance <= maxDistance || distance === 0) {
      return;
    }
    const nx = player.x / distance;
    const ny = player.y / distance;
    player.x = nx * maxDistance;
    player.y = ny * maxDistance;
    const outward = player.vx * nx + player.vy * ny;
    if (outward > 0) {
      player.vx -= outward * (1 + ARENA.wallRestitution) * nx;
      player.vy -= outward * (1 + ARENA.wallRestitution) * ny;
    }
  }

  private damagePlayer(
    player: SimPlayer,
    amount: number,
    sourcePlayerId: string | null,
    weapon: WeaponId,
  ): DamageOutcome {
    if (!player.isAlive || amount <= 0) {
      return {
        event: {
          sourcePlayerId,
          targetPlayerId: player.id,
          amount: 0,
          weapon,
          fatal: false,
        },
        elimination: null,
      };
    }

    player.health = Math.max(0, player.health - amount);
    const fatal = player.health <= 0;
    if (fatal) {
      player.isAlive = false;
      player.vx = 0;
      player.vy = 0;
    }

    return {
      event: {
        sourcePlayerId,
        targetPlayerId: player.id,
        amount,
        weapon,
        fatal,
      },
      elimination:
        fatal && sourcePlayerId
          ? {
              killerId: sourcePlayerId,
              victimId: player.id,
              weapon,
              assistedBy: [],
            }
          : null,
    };
  }

  private toSnapshot(player: SimPlayer): PhysicsPlayerSnapshot {
    return {
      id: player.id,
      chassis: player.chassis,
      team: player.team,
      position: { x: player.x, y: player.y },
      velocity: { x: player.vx, y: player.vy },
      aimAngle: player.aimAngle,
      health: player.health,
      shield: player.shield,
      isAlive: player.isAlive,
      equippedWeapon: player.equippedWeapon,
      weaponSockets: [...player.sockets],
    };
  }
}

function playerRadius(player: SimPlayer): number {
  return CHASSIS_STATS[player.chassis].radius;
}

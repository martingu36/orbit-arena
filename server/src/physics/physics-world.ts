import * as RAPIER from "@dimforge/rapier2d-compat";
import {
  ARENA,
  CHASSIS_STATS,
  CHASSIS_SOCKET_SLOTS,
  DAMAGE,
  PHYSICS,
  RECOIL_IMPULSE,
  STARTING_WEAPON_ID,
  WEAPON_STATS,
  WeaponCategory,
  ProjectileKind,
  WeaponId,
  shouldAcceptInput,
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
  WeaponStats,
} from "shared";

const WALL_SEGMENT_COUNT = 96;
const WALL_SEGMENT_OVERLAP = 1.05;
const MAX_STEP_SECONDS = 0.1;
const INVALID_INPUT_SEQUENCE = -1;
const RNG_SEED = 0x9e3779b9;
const RNG_MULTIPLIER = 1664525;
const RNG_INCREMENT = 1013904223;
const UINT32_RANGE = 0x100000000;
const PLAYER_FRICTION = 0;
const PROJECTILE_ID_PREFIX = "projectile-";

interface PlayerRecord {
  readonly id: string;
  readonly chassis: ChassisId;
  readonly team: TeamId;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  health: number;
  readonly maxHealth: number;
  shield: number;
  isAlive: boolean;
  aimAngle: number;
  equippedWeapon: WeaponId;
  weaponSockets: WeaponId[];
  fireCooldownSeconds: number;
  input: PlayerInput | null;
  lastInputSeq: number;
}

interface ProjectileRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly weapon: WeaponId;
  readonly kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly radius: number;
  readonly damage: number;
  lifetimeSeconds: number;
  readonly explosive: boolean;
  readonly explosionRadius: number;
  readonly explosionDamage: number;
  bouncesRemaining: number;
  readonly pierceDestructibles: boolean;
}

let rapierReady: Promise<void> | null = null;

export function initRapier(): Promise<void> {
  if (rapierReady === null) {
    rapierReady = RAPIER.init();
  }
  return rapierReady;
}

export async function createPhysicsWorld(): Promise<PhysicsWorld> {
  return PhysicsWorld.create();
}

export class PhysicsWorld implements IPhysicsWorld {
  static async create(): Promise<PhysicsWorld> {
    await initRapier();
    return new PhysicsWorld();
  }

  private readonly world: RAPIER.World;
  private readonly players = new Map<string, PlayerRecord>();
  private readonly projectiles = new Map<string, ProjectileRecord>();
  private eliminations: EliminationEvent[] = [];
  private projectileSequence = 0;
  private rngState = RNG_SEED;

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: PHYSICS.gravity });
    this.world.numSolverIterations = PHYSICS.maxCollisionIterations;
    this.createContainmentWall();
  }

  get arenaRadius(): number {
    return ARENA.radius;
  }

  get projectileCount(): number {
    return this.projectiles.size;
  }

  addPlayer(spawn: PlayerSpawn): void {
    if (this.players.has(spawn.id)) {
      this.removePlayer(spawn.id);
    }

    const stats = CHASSIS_STATS[spawn.chassis];
    const damping = -Math.log(PHYSICS.linearDampingPerSecond);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y)
        .setLinearDamping(damping)
        .setCcdEnabled(true)
        .lockRotations()
        .setCanSleep(false),
    );

    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(stats.radius)
        .setMass(stats.mass)
        .setRestitution(PHYSICS.playerRestitution)
        .setFriction(PLAYER_FRICTION),
      body,
    );

    this.players.set(spawn.id, {
      id: spawn.id,
      chassis: spawn.chassis,
      team: spawn.team,
      body,
      collider,
      health: stats.maxHealth,
      maxHealth: stats.maxHealth,
      shield: 0,
      isAlive: true,
      aimAngle: spawn.facingAngle,
      equippedWeapon: STARTING_WEAPON_ID,
      weaponSockets: CHASSIS_SOCKET_SLOTS[spawn.chassis].map(
        () => STARTING_WEAPON_ID,
      ),
      fireCooldownSeconds: 0,
      input: null,
      lastInputSeq: INVALID_INPUT_SEQUENCE,
    });
  }

  removePlayer(playerId: string): void {
    const player = this.players.get(playerId);
    if (player === undefined) {
      return;
    }
    this.world.removeRigidBody(player.body);
    this.players.delete(playerId);
  }

  setPlayerLoadout(playerId: string, weapon: WeaponId, sockets: readonly WeaponId[]): void {
    const player = this.players.get(playerId);
    if (player === undefined) {
      return;
    }
    player.equippedWeapon = weapon;
    player.weaponSockets = [...sockets];
  }

  queueInput(playerId: string, input: PlayerInput): void {
    const player = this.players.get(playerId);
    if (player === undefined || !player.isAlive) {
      return;
    }
    if (player.input !== null && !shouldAcceptInput(input.seq, player.lastInputSeq)) {
      return;
    }
    player.input = input;
    player.lastInputSeq = input.seq;
  }

  spawnProjectile(request: ProjectileSpawnRequest): string {
    if (this.projectiles.size >= PHYSICS.maxProjectiles) {
      return "";
    }

    const id = `${PROJECTILE_ID_PREFIX}${this.projectileSequence}`;
    this.projectileSequence += 1;
    const directionLength = Math.hypot(request.direction.x, request.direction.y);
    const directionScale = directionLength > 0 ? 1 / directionLength : 0;

    this.projectiles.set(id, {
      id,
      ownerId: request.ownerId,
      weapon: request.weapon,
      kind: request.kind,
      x: request.origin.x,
      y: request.origin.y,
      vx: request.direction.x * directionScale * request.speed,
      vy: request.direction.y * directionScale * request.speed,
      radius: request.radius,
      damage: request.damage,
      lifetimeSeconds: request.lifetimeSeconds,
      explosive: request.explosive,
      explosionRadius: request.explosionRadius,
      explosionDamage: request.explosionDamage,
      bouncesRemaining: request.bounces,
      pierceDestructibles: request.pierceDestructibles,
    });

    return id;
  }

  applyRadialDamage(request: RadialDamageRequest): readonly DamageEvent[] {
    if (request.radius <= 0 || request.damage <= 0) {
      return [];
    }

    const damageEvents: DamageEvent[] = [];

    for (const player of this.players.values()) {
      if (!player.isAlive) {
        continue;
      }

      const position = player.body.translation();
      const deltaX = position.x - request.center.x;
      const deltaY = position.y - request.center.y;
      const distance = Math.hypot(deltaX, deltaY);
      const stats = CHASSIS_STATS[player.chassis];

      if (distance > request.radius + stats.radius) {
        continue;
      }

      const falloff = Math.max(
        DAMAGE.minimumExplosionFalloff,
        1 - distance / request.radius,
      );
      const event = this.dealDamage(
        player,
        request.damage * falloff,
        request.sourcePlayerId,
        request.weapon,
      );

      if (event !== null) {
        damageEvents.push(event);
      }

      if (request.impulse > 0 && distance > 0) {
        const impulseScale = (request.impulse * falloff) / distance;
        player.body.applyImpulse(
          {
            x: deltaX * impulseScale,
            y: deltaY * impulseScale,
          },
          true,
        );
      }
    }

    return damageEvents;
  }

  tick(deltaSeconds: number): PhysicsTickResult {
    const deltaTime = Math.min(Math.max(deltaSeconds, 0), MAX_STEP_SECONDS);
    const damageEvents: DamageEvent[] = [];

    if (deltaTime > 0) {
      this.world.timestep = deltaTime;

      for (const player of this.players.values()) {
        if (!player.isAlive) {
          continue;
        }

        if (player.fireCooldownSeconds > 0) {
          player.fireCooldownSeconds = Math.max(
            0,
            player.fireCooldownSeconds - deltaTime,
          );
        }

        const input = player.input;
        if (input === null) {
          continue;
        }

        player.aimAngle = input.aimAngle;
        const stats = CHASSIS_STATS[player.chassis];

        if (input.moveX !== 0 || input.moveY !== 0) {
          const impulse = stats.mass * stats.acceleration * deltaTime;
          player.body.applyImpulse(
            {
              x: input.moveX * impulse,
              y: input.moveY * impulse,
            },
            true,
          );
        }

        if (input.isFiring) {
          this.tryFire(player);
        }
      }

      this.world.step();

      for (const player of this.players.values()) {
        if (!player.isAlive) {
          continue;
        }
        this.clampPlayerSpeed(player);
      }

      this.updateProjectiles(deltaTime, damageEvents);
    }

    const eliminations = this.eliminations;
    this.eliminations = [];

    return {
      damageEvents,
      eliminations,
      destroyedDestructibles: [],
      pickups: [],
    };
  }

  getPlayerSnapshot(playerId: string): PhysicsPlayerSnapshot | undefined {
    const player = this.players.get(playerId);
    return player === undefined ? undefined : this.toSnapshot(player);
  }

  getPlayerSnapshots(): readonly PhysicsPlayerSnapshot[] {
    const snapshots: PhysicsPlayerSnapshot[] = [];
    for (const player of this.players.values()) {
      snapshots.push(this.toSnapshot(player));
    }
    return snapshots;
  }

  dispose(): void {
    this.world.free();
    this.players.clear();
    this.projectiles.clear();
    this.eliminations = [];
  }

  private createContainmentWall(): void {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const outerRadius = ARENA.radius + ARENA.wallThickness / 2;
    const segmentLength = (Math.PI * 2 * outerRadius) / WALL_SEGMENT_COUNT;
    const halfLength = (segmentLength * WALL_SEGMENT_OVERLAP) / 2;
    const halfThickness = ARENA.wallThickness / 2;

    for (let index = 0; index < WALL_SEGMENT_COUNT; index += 1) {
      const angle = (index / WALL_SEGMENT_COUNT) * Math.PI * 2;
      const collider = RAPIER.ColliderDesc.cuboid(halfLength, halfThickness)
        .setTranslation(Math.cos(angle) * outerRadius, Math.sin(angle) * outerRadius)
        .setRotation(angle + Math.PI / 2)
        .setRestitution(ARENA.wallRestitution)
        .setFriction(PLAYER_FRICTION);
      this.world.createCollider(collider, body);
    }
  }

  private clampPlayerSpeed(player: PlayerRecord): void {
    const stats = CHASSIS_STATS[player.chassis];
    const velocity = player.body.linvel();
    const speed = Math.hypot(velocity.x, velocity.y);

    if (speed > stats.maxSpeed) {
      const scale = stats.maxSpeed / speed;
      player.body.setLinvel(
        {
          x: velocity.x * scale,
          y: velocity.y * scale,
        },
        true,
      );
    }
  }

  private tryFire(player: PlayerRecord): void {
    if (player.fireCooldownSeconds > 0) {
      return;
    }

    const weapon = WEAPON_STATS[player.equippedWeapon];
    if (weapon.continuous || weapon.fireRate <= 0 || weapon.pellets <= 0) {
      return;
    }

    const position = player.body.translation();
    const stats = CHASSIS_STATS[player.chassis];
    const aimX = Math.cos(player.aimAngle);
    const aimY = Math.sin(player.aimAngle);

    for (let pellet = 0; pellet < weapon.pellets; pellet += 1) {
      const shotAngle = player.aimAngle + this.nextSpread(weapon.spreadRadians);
      const shotX = Math.cos(shotAngle);
      const shotY = Math.sin(shotAngle);
      const muzzleOffset = stats.radius + weapon.projectileRadius;

      this.spawnProjectile({
        ownerId: player.id,
        weapon: player.equippedWeapon,
        kind: projectileKindFor(weapon),
        origin: {
          x: position.x + shotX * muzzleOffset,
          y: position.y + shotY * muzzleOffset,
        },
        direction: { x: shotX, y: shotY },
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
    }

    const recoil = RECOIL_IMPULSE[weapon.recoil];
    if (recoil > 0) {
      player.body.applyImpulse(
        {
          x: -aimX * recoil,
          y: -aimY * recoil,
        },
        true,
      );
    }

    player.fireCooldownSeconds = 1 / weapon.fireRate;
  }

  private updateProjectiles(deltaTime: number, damageEvents: DamageEvent[]): void {
    const removals: string[] = [];

    for (const projectile of this.projectiles.values()) {
      projectile.lifetimeSeconds -= deltaTime;

      if (projectile.lifetimeSeconds <= 0) {
        if (projectile.explosive) {
          this.detonate(projectile, damageEvents);
        }
        removals.push(projectile.id);
        continue;
      }

      const fromX = projectile.x;
      const fromY = projectile.y;
      let nextX = fromX + projectile.vx * deltaTime;
      let nextY = fromY + projectile.vy * deltaTime;

      const wallLimit = ARENA.radius - projectile.radius;
      const distanceSquared = nextX * nextX + nextY * nextY;

      if (distanceSquared > wallLimit * wallLimit) {
        if (projectile.bouncesRemaining > 0 && distanceSquared > 0) {
          const distance = Math.sqrt(distanceSquared);
          const normalX = nextX / distance;
          const normalY = nextY / distance;
          const dot = projectile.vx * normalX + projectile.vy * normalY;
          projectile.vx =
            (projectile.vx - 2 * dot * normalX) *
            PHYSICS.projectileWallBounceRestitution;
          projectile.vy =
            (projectile.vy - 2 * dot * normalY) *
            PHYSICS.projectileWallBounceRestitution;
          nextX = normalX * wallLimit;
          nextY = normalY * wallLimit;
          projectile.bouncesRemaining -= 1;
        } else {
          removals.push(projectile.id);
          continue;
        }
      }

      const hitPlayer = this.findProjectileHit(
        projectile,
        fromX,
        fromY,
        nextX,
        nextY,
      );

      projectile.x = nextX;
      projectile.y = nextY;

      if (hitPlayer !== null) {
        if (projectile.damage > 0) {
          const event = this.dealDamage(
            hitPlayer,
            projectile.damage,
            projectile.ownerId,
            projectile.weapon,
          );
          if (event !== null) {
            damageEvents.push(event);
          }
        }

        if (projectile.explosive) {
          this.detonate(projectile, damageEvents);
        }

        removals.push(projectile.id);
      }
    }

    for (const projectileId of removals) {
      this.projectiles.delete(projectileId);
    }
  }

  private findProjectileHit(
    projectile: ProjectileRecord,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
  ): PlayerRecord | null {
    for (const player of this.players.values()) {
      if (!player.isAlive || player.id === projectile.ownerId) {
        continue;
      }

      const position = player.body.translation();
      const stats = CHASSIS_STATS[player.chassis];
      const combinedRadius = stats.radius + projectile.radius;

      if (
        segmentIntersectsCircle(
          fromX,
          fromY,
          toX,
          toY,
          position.x,
          position.y,
          combinedRadius,
        )
      ) {
        return player;
      }
    }

    return null;
  }

  private detonate(projectile: ProjectileRecord, damageEvents: DamageEvent[]): void {
    if (projectile.explosionRadius <= 0 || projectile.explosionDamage <= 0) {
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
    }
  }

  private dealDamage(
    target: PlayerRecord,
    rawAmount: number,
    sourcePlayerId: string | null,
    weapon: WeaponId,
  ): DamageEvent | null {
    if (!target.isAlive || rawAmount <= 0) {
      return null;
    }

    let remaining = rawAmount;

    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, remaining);
      target.shield -= absorbed;
      remaining -= absorbed;
    }

    target.health = Math.max(0, target.health - remaining);
    const fatal = target.health <= 0;

    if (fatal) {
      target.isAlive = false;
      target.body.setLinvel({ x: 0, y: 0 }, false);
      target.body.setEnabled(false);
      this.eliminations.push({
        killerId: sourcePlayerId ?? "",
        victimId: target.id,
        weapon,
        assistedBy: [],
      });
    }

    return {
      sourcePlayerId,
      targetPlayerId: target.id,
      amount: rawAmount,
      weapon,
      fatal,
    };
  }

  private toSnapshot(player: PlayerRecord): PhysicsPlayerSnapshot {
    const position = player.body.translation();
    const velocity = player.body.linvel();

    return {
      id: player.id,
      chassis: player.chassis,
      team: player.team,
      position: { x: position.x, y: position.y },
      velocity: { x: velocity.x, y: velocity.y },
      aimAngle: player.aimAngle,
      health: player.health,
      shield: player.shield,
      isAlive: player.isAlive,
      equippedWeapon: player.equippedWeapon,
      weaponSockets: [...player.weaponSockets],
    };
  }

  private nextSpread(spreadRadians: number): number {
    if (spreadRadians <= 0) {
      return 0;
    }
    this.rngState =
      (this.rngState * RNG_MULTIPLIER + RNG_INCREMENT) >>> 0;
    const unit = this.rngState / UINT32_RANGE;
    return (unit * 2 - 1) * spreadRadians;
  }
}

function projectileKindFor(weapon: WeaponStats): ProjectileKind {
  if (weapon.category === WeaponCategory.Melee) {
    return ProjectileKind.Saw;
  }
  if (weapon.category === WeaponCategory.Explosive) {
    return weapon.bounces > 0 ? ProjectileKind.Grenade : ProjectileKind.Explosive;
  }
  if (weapon.continuous) {
    return ProjectileKind.Beam;
  }
  return ProjectileKind.Bullet;
}

function segmentIntersectsCircle(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  centerX: number,
  centerY: number,
  radius: number,
): boolean {
  const deltaX = endX - startX;
  const deltaY = endY - startY;
  const lengthSquared = deltaX * deltaX + deltaY * deltaY;
  const rawT =
    lengthSquared > 0
      ? ((centerX - startX) * deltaX + (centerY - startY) * deltaY) / lengthSquared
      : 0;
  const t = Math.min(1, Math.max(0, rawT));
  const closestX = startX + deltaX * t;
  const closestY = startY + deltaY * t;
  const distanceX = closestX - centerX;
  const distanceY = closestY - centerY;

  return distanceX * distanceX + distanceY * distanceY <= radius * radius;
}

import * as RAPIER from "@dimforge/rapier2d-compat";
import {
  ARENA,
  ARENA_CONTENT,
  CHASSIS_STATS,
  CHASSIS_SOCKET_SLOTS,
  CRATE_DROP_TABLE,
  DAMAGE,
  DESTRUCTIBLE_STATS,
  PHYSICS,
  SAW_TUNING,
  SCORING,
  POWER_UP_STATS,
  RECOIL_IMPULSE,
  STARTING_WEAPON_ID,
  WEAPON_STATS,
  WeaponCategory,
  ProjectileKind,
  WeaponId,
  PickupKind,
  DestructibleKind,
  PowerUpId,
  capVelocity,
  dashVelocityDelta,
  fireIntervalSeconds,
  recoilVelocityDelta,
  settleIdleFireCooldown,
  speedMultiplierFor,
  steerVelocity,
  tickFireCooldown,
  destructiblePlacements,
  pillarPositions,
  shouldAcceptInput,
} from "shared";
import type {
  ChassisId,
  DamageEvent,
  DestructibleDestroyedEvent,
  EliminationEvent,
  IPhysicsWorld,
  PhysicsPlayerSnapshot,
  PhysicsTickResult,
  PickupCollectedEvent,
  PickupEvent,
  PlayerInput,
  PlayerSpawn,
  ProjectileSpawnRequest,
  RadialDamageRequest,
  TeamId,
  Vector2,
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
const PICKUP_ID_PREFIX = "pickup-";
const DESTRUCTIBLE_ID_PREFIX = "destructible-";

interface ActiveEffect {
  powerUp: PowerUpId;
  remainingSeconds: number;
  value: number;
}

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
  activeSocketIndex: number;
  fireCooldownSeconds: number;
  skillCooldownSeconds: number;
  dashTimeRemaining: number;
  weaponHeat: number;
  overheated: boolean;
  laserTickCooldown: number;
  sawTickCooldown: number;
  /** Attacker id -> sim time of their latest damage (assist credit). */
  damagedBy: Map<string, number>;
  input: PlayerInput | null;
  lastInputSeq: number;
  lastMoveDir: Vector2;
  effects: Map<PowerUpId, ActiveEffect>;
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

interface DestructibleRecord {
  readonly id: string;
  readonly kind: DestructibleKind;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  health: number;
  readonly maxHealth: number;
  isAlive: boolean;
  dropKind: PickupKind;
  dropId: number;
  body: RAPIER.RigidBody | null;
  collider: RAPIER.Collider | null;
}

interface PickupRecord {
  readonly id: string;
  readonly kind: PickupKind;
  readonly itemId: WeaponId | PowerUpId;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  lifetimeSeconds: number;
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

export interface DestructibleSnapshot {
  readonly id: string;
  readonly kind: DestructibleKind;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly isAlive: boolean;
  readonly dropKind: PickupKind;
  readonly dropId: number;
}

export interface PickupSnapshot {
  readonly id: string;
  readonly kind: PickupKind;
  readonly itemId: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly lifetimeRemainingSeconds: number;
}

export interface PlayerEffectSnapshot {
  readonly powerUp: PowerUpId;
  readonly remainingSeconds: number;
  readonly value: number;
}

export interface PlayerHudSnapshot {
  readonly id: string;
  readonly activeSocketIndex: number;
  readonly fireCooldownSeconds: number;
  readonly skillCooldownSeconds: number;
  readonly weaponHeat: number;
  readonly overheated: boolean;
  readonly activePowerUps: readonly PlayerEffectSnapshot[];
}

let rapierReady: Promise<void> | null = null;

export function initRapier(): Promise<void> {
  if (rapierReady === null) {
    rapierReady = RAPIER.init();
  }
  return rapierReady;
}

export interface PhysicsWorldOptions {
  readonly spawnContent?: boolean;
}

export async function createPhysicsWorld(options?: PhysicsWorldOptions): Promise<PhysicsWorld> {
  return PhysicsWorld.create(options);
}

export class PhysicsWorld implements IPhysicsWorld {
  static async create(options?: PhysicsWorldOptions): Promise<PhysicsWorld> {
    await initRapier();
    return new PhysicsWorld(options);
  }

  private readonly world: RAPIER.World;
  private readonly players = new Map<string, PlayerRecord>();
  private readonly projectiles = new Map<string, ProjectileRecord>();
  private readonly destructibles = new Map<string, DestructibleRecord>();
  /** Simulated seconds since the world was created (assist windows). */
  private simTime = 0;
  private readonly pickups = new Map<string, PickupRecord>();
  private eliminations: EliminationEvent[] = [];
  private destroyedDestructibles: DestructibleDestroyedEvent[] = [];
  private pickupCollections: PickupCollectedEvent[] = [];
  private legacyPickups: PickupEvent[] = [];
  private projectileSequence = 0;
  private pickupSequence = 0;
  private destructibleSequence = 0;
  private rngState = RNG_SEED;
  /** Per attacker>target ram cooldowns (seconds remaining). */
  private readonly ramCooldowns = new Map<string, number>();

  private readonly spawnContent: boolean;

  private constructor(options?: PhysicsWorldOptions) {
    this.spawnContent = options?.spawnContent !== false;
    this.world = new RAPIER.World({ x: 0, y: PHYSICS.gravity });
    this.world.numSolverIterations = PHYSICS.maxCollisionIterations;
    this.world.lengthUnit = PHYSICS.engineLengthUnit;
    this.createContainmentWall();
    if (this.spawnContent) {
      this.spawnArenaContent();
    }
  }

  get arenaRadius(): number {
    return ARENA.radius;
  }

  get projectileCount(): number {
    return this.projectiles.size;
  }

  get pickupCount(): number {
    return this.pickups.size;
  }

  addPlayer(spawn: PlayerSpawn): void {
    if (this.players.has(spawn.id)) {
      this.removePlayer(spawn.id);
    }

    const stats = CHASSIS_STATS[spawn.chassis];
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y)
        // Drag is applied by the shared movement model, not by Rapier.
        .setLinearDamping(0)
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

    const sockets = CHASSIS_SOCKET_SLOTS[spawn.chassis].map(() => STARTING_WEAPON_ID);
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
      equippedWeapon: sockets[0] ?? STARTING_WEAPON_ID,
      weaponSockets: sockets,
      activeSocketIndex: 0,
      fireCooldownSeconds: 0,
      skillCooldownSeconds: 0,
      dashTimeRemaining: 0,
      weaponHeat: 0,
      overheated: false,
      laserTickCooldown: 0,
      sawTickCooldown: 0,
      damagedBy: new Map(),
      input: null,
      lastInputSeq: INVALID_INPUT_SEQUENCE,
      lastMoveDir: { x: Math.cos(spawn.facingAngle), y: Math.sin(spawn.facingAngle) },
      effects: new Map(),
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
    player.weaponSockets = [...sockets];
    const active = sockets[player.activeSocketIndex] ?? weapon;
    player.equippedWeapon = active;
  }

  setActiveWeapon(playerId: string, socketIndex: number): void {
    const player = this.players.get(playerId);
    if (!player) return;
    const idx = Math.max(0, Math.min(socketIndex, player.weaponSockets.length - 1));
    player.activeSocketIndex = idx;
    player.equippedWeapon = player.weaponSockets[idx] ?? player.equippedWeapon;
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
    return this.applyRadialDamageInternal(request, true);
  }
  private applyRadialDamageInternal(
    request: RadialDamageRequest,
    includePlayers: boolean,
  ): DamageEvent[] {
    const damageEvents: DamageEvent[] = [];

    if (includePlayers) {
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
          1 - distance / Math.max(request.radius, 1),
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

        if (request.impulse > 0) {
          const nx = distance > 0 ? deltaX / distance : 0;
          const ny = distance > 0 ? deltaY / distance : -1;
          const impulseScale = request.impulse * falloff;
          player.body.applyImpulse({ x: nx * impulseScale, y: ny * impulseScale }, true);
        }
      }
    }

    // Destructibles take radial damage too (barrels chain handled by caller)
    for (const d of this.destructibles.values()) {
      if (!d.isAlive) continue;
      const dx = d.x - request.center.x;
      const dy = d.y - request.center.y;
      const distance = Math.hypot(dx, dy);
      if (distance > request.radius + d.radius) continue;
      const falloff = Math.max(
        DAMAGE.minimumExplosionFalloff,
        1 - distance / Math.max(request.radius, 1),
      );
      this.damageDestructible(d, request.damage * falloff, request.sourcePlayerId);
    }

    return damageEvents;
  }

  tick(deltaSeconds: number): PhysicsTickResult {
    const deltaTime = Math.min(Math.max(deltaSeconds, 0), MAX_STEP_SECONDS);
    const damageEvents: DamageEvent[] = [];
    // Eliminations / destructions caused between ticks (applyRadialDamage,
    // QA damage) are kept and reported by this tick.
    this.pickupCollections = [];
    this.legacyPickups = [];

    if (deltaTime > 0) {
      this.simTime += deltaTime;
      this.world.timestep = deltaTime;

      for (const player of this.players.values()) {
        if (!player.isAlive) continue;
        this.tickPlayerTimers(player, deltaTime);
        this.applyPlayerInput(player, deltaTime, damageEvents);
      }

      this.world.step();

      for (const player of this.players.values()) {
        if (!player.isAlive) continue;
        this.clampPlayerSpeed(player);
      }

      for (const [key, remaining] of this.ramCooldowns) {
        if (remaining - deltaTime <= 0) this.ramCooldowns.delete(key);
        else this.ramCooldowns.set(key, remaining - deltaTime);
      }
      this.resolveRamCollisions(damageEvents);
      this.updateProjectiles(deltaTime, damageEvents);
      this.updatePickups(deltaTime);
      this.collectPickups();
      this.resolveDestructionChain();
    }

    const eliminations = this.eliminations;
    this.eliminations = [];
    const destroyedDestructibles = this.destroyedDestructibles;
    this.destroyedDestructibles = [];

    return {
      damageEvents,
      eliminations,
      destroyedDestructibles,
      pickups: this.legacyPickups,
      pickupCollections: this.pickupCollections,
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

  getProjectileSnapshots(): readonly ProjectileSnapshot[] {
    return Array.from(this.projectiles.values(), (p) => ({
      id: p.id,
      ownerId: p.ownerId,
      weapon: p.weapon,
      kind: p.kind,
      x: p.x,
      y: p.y,
      vx: p.vx,
      vy: p.vy,
      radius: p.radius,
      damage: p.damage,
      explosive: p.explosive,
      explosionRadius: p.explosionRadius,
      explosionDamage: p.explosionDamage,
      bouncesRemaining: p.bouncesRemaining,
      pierceDestructibles: p.pierceDestructibles,
      lifetimeRemainingSeconds: p.lifetimeSeconds,
    }));
  }

  getDestructibleSnapshots(): readonly DestructibleSnapshot[] {
    return Array.from(this.destructibles.values(), (d) => ({
      id: d.id,
      kind: d.kind,
      x: d.x,
      y: d.y,
      radius: d.radius,
      health: d.health,
      maxHealth: d.maxHealth,
      isAlive: d.isAlive,
      dropKind: d.dropKind,
      dropId: d.dropId,
    }));
  }

  getPickupSnapshots(): readonly PickupSnapshot[] {
    return Array.from(this.pickups.values(), (p) => ({
      id: p.id,
      kind: p.kind,
      itemId: p.itemId,
      x: p.x,
      y: p.y,
      radius: p.radius,
      lifetimeRemainingSeconds: p.lifetimeSeconds,
    }));
  }

  getPlayerHudSnapshots(): readonly PlayerHudSnapshot[] {
    return Array.from(this.players.values(), (player) => ({
      id: player.id,
      activeSocketIndex: player.activeSocketIndex,
      fireCooldownSeconds: Math.max(0, player.fireCooldownSeconds),
      skillCooldownSeconds: player.skillCooldownSeconds,
      weaponHeat: player.weaponHeat,
      overheated: player.overheated,
      activePowerUps: Array.from(player.effects.values(), (effect) => ({
        powerUp: effect.powerUp,
        remainingSeconds: effect.remainingSeconds,
        value: effect.powerUp === PowerUpId.MagneticShield ? player.shield : effect.value,
      })),
    }));
  }

  grantWeapon(playerId: string, weapon: WeaponId): void {
    const player = this.players.get(playerId);
    if (!player) return;
    const sockets = CHASSIS_SOCKET_SLOTS[player.chassis].map(() => weapon);
    this.setPlayerLoadout(playerId, weapon, sockets);
  }

  grantPowerUp(playerId: string, powerUp: PowerUpId): void {
    const player = this.players.get(playerId);
    if (!player) return;
    this.applyPickup(player, {
      id: `qa-powerup-${powerUp}`,
      kind: PickupKind.PowerUp,
      itemId: powerUp,
      x: player.body.translation().x,
      y: player.body.translation().y,
      radius: 0,
      lifetimeSeconds: 0,
    });
  }

  dropPlayerItems(playerId: string): number {
    const player = this.players.get(playerId);
    if (!player) return 0;
    const position = player.body.translation();
    let dropped = 0;
    for (const weapon of player.weaponSockets) {
      if (weapon === STARTING_WEAPON_ID) continue;
      this.spawnPickup(PickupKind.Weapon, weapon, position.x + dropped * 12, position.y);
      dropped += 1;
    }
    for (const effect of player.effects.values()) {
      this.spawnPickup(PickupKind.PowerUp, effect.powerUp, position.x, position.y + dropped * 12);
      dropped += 1;
    }
    return dropped;
  }

  qaDamage(playerId: string, amount: number): void {
    const player = this.players.get(playerId);
    if (!player || amount <= 0) return;
    this.dealDamage(player, amount, null, player.equippedWeapon);
  }

  dispose(): void {
    this.world.free();
    this.players.clear();
    this.projectiles.clear();
    this.destructibles.clear();
    this.pickups.clear();
    this.eliminations = [];
    this.destroyedDestructibles = [];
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

  /**
   * Restores the match-start arena: every crate/barrel rebuilt at its layout
   * position, pickups and in-flight projectiles cleared. Pillars and the wall
   * are permanent. Called at the start of every match (incl. rematches).
   */
  resetArenaContent(): void {
    for (const destructible of this.destructibles.values()) {
      if (destructible.body) this.world.removeRigidBody(destructible.body);
    }
    this.destructibles.clear();
    this.pickups.clear();
    this.projectiles.clear();
    this.ramCooldowns.clear();
    this.eliminations = [];
    this.destroyedDestructibles = [];
    if (this.spawnContent) {
      for (const placement of destructiblePlacements()) {
        this.spawnDestructible(placement.kind, placement.x, placement.y);
      }
    }
  }

  private spawnArenaContent(): void {
    // Shared layout: the client draws exactly these placements.
    for (const p of pillarPositions()) {
      this.spawnPillar(p.x, p.y);
    }
    for (const placement of destructiblePlacements()) {
      this.spawnDestructible(placement.kind, placement.x, placement.y);
    }
  }

  private getPillarPositions(): readonly Vector2[] {
    return pillarPositions();
  }

  private spawnPillar(x: number, y: number): void {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y));
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(ARENA_CONTENT.pillarRadius)
        .setRestitution(ARENA.wallRestitution)
        .setFriction(PLAYER_FRICTION),
      body,
    );
    const id = `${DESTRUCTIBLE_ID_PREFIX}pillar-${this.destructibleSequence++}`;
    // Pillars are modeled as "destructibles" with huge HP but we never damage them
    // (and they block via rigid body). Not listed in destructibles map for damage.
    void id; void collider;
  }

  private spawnDestructible(kind: DestructibleKind, x: number, y: number): void {
    const stats = DESTRUCTIBLE_STATS[kind];
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y));
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(stats.radius)
        .setRestitution(ARENA.wallRestitution)
        .setFriction(PLAYER_FRICTION),
      body,
    );
    const id = `${DESTRUCTIBLE_ID_PREFIX}${this.destructibleSequence++}`;
    this.destructibles.set(id, {
      id,
      kind,
      x,
      y,
      radius: stats.radius,
      health: stats.maxHealth,
      maxHealth: stats.maxHealth,
      isAlive: true,
      dropKind: PickupKind.None,
      dropId: 0,
      body,
      collider,
    });
  }
  private tickPlayerTimers(player: PlayerRecord, dt: number): void {
    player.fireCooldownSeconds = tickFireCooldown(player.fireCooldownSeconds, dt);
    if (player.skillCooldownSeconds > 0) {
      player.skillCooldownSeconds = Math.max(0, player.skillCooldownSeconds - dt);
    }
    if (player.dashTimeRemaining > 0) {
      player.dashTimeRemaining = Math.max(0, player.dashTimeRemaining - dt);
    }
    if (player.laserTickCooldown > 0) {
      player.laserTickCooldown = Math.max(0, player.laserTickCooldown - dt);
    }
    if (player.sawTickCooldown > 0) {
      player.sawTickCooldown = Math.max(0, player.sawTickCooldown - dt);
    }

    // Tick power-up durations
    for (const [key, effect] of player.effects) {
      effect.remainingSeconds -= dt;
      if (effect.remainingSeconds <= 0) {
        if (effect.powerUp === PowerUpId.MagneticShield) {
          player.shield = 0;
        }
        player.effects.delete(key);
      }
    }

    // Laser heat cooling when not firing laser this frame (handled in applyPlayerInput)
  }

  private hasEffect(player: PlayerRecord, id: PowerUpId): boolean {
    const e = player.effects.get(id);
    return e !== undefined && e.remainingSeconds > 0;
  }

  private getSpeedMultiplier(player: PlayerRecord): number {
    return speedMultiplierFor(this.hasEffect(player, PowerUpId.Overdrive));
  }

  private applyPlayerInput(player: PlayerRecord, dt: number, damageEvents: DamageEvent[]): void {
    const input = player.input;
    const stats = CHASSIS_STATS[player.chassis];

    // Laser heat bleeds off whenever the laser is not being fired (or is locked out).
    if (!(input?.isFiring && player.equippedWeapon === WeaponId.LaserCannon) || player.overheated) {
      if (player.weaponHeat > 0) {
        const coolRate = WEAPON_STATS[WeaponId.LaserCannon].heatCooldownPerSecond;
        player.weaponHeat = Math.max(0, player.weaponHeat - coolRate * dt);
        if (player.overheated && player.weaponHeat <= 0) {
          player.overheated = false;
        }
      }
    }

    // Shared movement model (see shared/sim/motion.ts). Runs even without
    // input so an idle chassis coasts to a stop; the client predictor runs the
    // exact same steps, in the same order, for the local player.
    const moveX = input?.moveX ?? 0;
    const moveY = input?.moveY ?? 0;
    const current = player.body.linvel();
    const steered = steerVelocity(
      { vx: current.x, vy: current.y },
      moveX,
      moveY,
      stats,
      this.getSpeedMultiplier(player),
      dt,
    );
    player.body.setLinvel({ x: steered.vx, y: steered.vy }, true);

    if (input === null) {
      return;
    }

    player.aimAngle = input.aimAngle;

    const moveLen = Math.hypot(input.moveX, input.moveY);
    if (moveLen > 0) {
      player.lastMoveDir = { x: input.moveX / moveLen, y: input.moveY / moveLen };
    }

    if (input.useSkill) {
      this.tryUseSkill(player, input);
    }

    if (input.isFiring) {
      this.tryFire(player, damageEvents, dt);
    } else {
      player.fireCooldownSeconds = settleIdleFireCooldown(player.fireCooldownSeconds);
    }

    // Circular saw contact damage (always active while equipped, regardless of isFiring)
    if (player.equippedWeapon === WeaponId.CircularSaw) {
      this.applySawDamage(player, damageEvents, dt);
    }
  }

  /** Scout dash: an instant Δv toward the steering (or aim) direction. */
  private tryUseSkill(player: PlayerRecord, input: PlayerInput): void {
    const stats = CHASSIS_STATS[player.chassis];
    if (stats.traits.dashImpulse <= 0) return;
    if (player.skillCooldownSeconds > 0) return;
    const delta = dashVelocityDelta(stats, input.moveX, input.moveY, input.aimAngle);
    this.addVelocity(player, delta.vx, delta.vy);
    player.skillCooldownSeconds = stats.traits.dashCooldownSeconds;
    player.dashTimeRemaining = stats.traits.dashDurationSeconds;
  }

  private addVelocity(player: PlayerRecord, dvx: number, dvy: number): void {
    const v = player.body.linvel();
    player.body.setLinvel({ x: v.x + dvx, y: v.y + dvy }, true);
  }

  /**
   * Post-step safety cap only. Above-max-speed motion from knockback, recoil
   * and dashes is intentional and decays through the movement model.
   */
  private clampPlayerSpeed(player: PlayerRecord): void {
    const v = player.body.linvel();
    const capped = capVelocity(
      { vx: v.x, vy: v.y },
      CHASSIS_STATS[player.chassis],
      this.getSpeedMultiplier(player),
    );
    if (capped.vx !== v.x || capped.vy !== v.y) {
      player.body.setLinvel({ x: capped.vx, y: capped.vy }, true);
    }
  }
  private tryFire(player: PlayerRecord, damageEvents: DamageEvent[], dt: number): void {
    const weapon = WEAPON_STATS[player.equippedWeapon];

    if (weapon.id === WeaponId.CircularSaw) {
      // Saw is passive contact; no projectile spawn
      return;
    }

    if (weapon.id === WeaponId.LaserCannon) {
      this.fireLaser(player, weapon, damageEvents, dt);
      return;
    }

    if (player.fireCooldownSeconds > 0) {
      return;
    }

    if (weapon.continuous || weapon.fireRate <= 0 || weapon.pellets <= 0) {
      return;
    }

    const position = player.body.translation();
    const stats = CHASSIS_STATS[player.chassis];

    for (let pellet = 0; pellet < weapon.pellets; pellet += 1) {
      const shotAngle = player.aimAngle + this.nextSpread(weapon.spreadRadians);
      const shotX = Math.cos(shotAngle);
      const shotY = Math.sin(shotAngle);
      const muzzleOffset = stats.radius + weapon.projectileRadius + 2;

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

    const recoil = recoilVelocityDelta(weapon, stats, player.aimAngle);
    this.addVelocity(player, recoil.vx, recoil.vy);

    // `+=` keeps the sub-tick remainder (see tickFireCooldown).
    player.fireCooldownSeconds += fireIntervalSeconds(weapon, this.hasEffect(player, PowerUpId.Overdrive));
  }

  private fireLaser(player: PlayerRecord, weapon: WeaponStats, damageEvents: DamageEvent[], dt: number): void {
    if (player.overheated) return;

    // accumulate heat
    player.weaponHeat += weapon.heatPerSecond * dt;
    if (player.weaponHeat >= weapon.maxHeat) {
      player.weaponHeat = weapon.maxHeat;
      player.overheated = true;
      return;
    }

    // Apply damage ticks at weapon.tickRate
    const tickInterval = weapon.tickRate > 0 ? 1 / weapon.tickRate : 0.1;
    player.laserTickCooldown -= dt;
    if (player.laserTickCooldown > 0) {
      return;
    }
    player.laserTickCooldown = tickInterval;

    const pos = player.body.translation();
    const dir = { x: Math.cos(player.aimAngle), y: Math.sin(player.aimAngle) };
    const maxDist = weapon.projectileSpeed * weapon.projectileLifetimeSeconds;
    const start = { x: pos.x + dir.x * (CHASSIS_STATS[player.chassis].radius + 4), y: pos.y + dir.y * (CHASSIS_STATS[player.chassis].radius + 4) };

    // Find nearest hit among players and destructibles (beam stops on walls/pillars/players; crates block except sniper logic - laser is not sniper)
    let bestT = maxDist;
    let hitPlayer: PlayerRecord | null = null;
    let hitDestructible: DestructibleRecord | null = null;

    for (const other of this.players.values()) {
      if (!other.isAlive || other.id === player.id) continue;
      const t = rayCircleDistance(start, dir, other.body.translation(), CHASSIS_STATS[other.chassis].radius);
      if (t !== null && t < bestT) {
        bestT = t;
        hitPlayer = other;
        hitDestructible = null;
      }
    }

    // Destructibles (crates/barrels) block laser
    for (const d of this.destructibles.values()) {
      if (!d.isAlive) continue;
      const t = rayCircleDistance(start, dir, { x: d.x, y: d.y }, d.radius);
      if (t !== null && t < bestT) {
        bestT = t;
        hitDestructible = d;
        hitPlayer = null;
      }
    }

    // Pillars block laser
    for (const p of this.getPillarPositions()) {
      const t = rayCircleDistance(start, dir, p, ARENA_CONTENT.pillarRadius);
      if (t !== null && t < bestT) {
        bestT = t;
        hitPlayer = null;
        hitDestructible = null;
      }
    }

    // Arena wall
    const wallT = rayCircleDistance(start, dir, { x: 0, y: 0 }, ARENA.radius);
    // rayCircleDistance gives entry; for inside-circle wall hit compute exit
    const wallHitT = rayInsideCircleExit(start, dir, ARENA.radius);
    if (wallHitT !== null && wallHitT < bestT) {
      bestT = wallHitT;
      hitPlayer = null;
      hitDestructible = null;
    }

    if (hitPlayer) {
      const ev = this.dealDamage(hitPlayer, weapon.damage, player.id, weapon.id);
      if (ev) damageEvents.push(ev);
    } else if (hitDestructible) {
      this.damageDestructible(hitDestructible, weapon.damage, player.id);
    }

    // Spawn a short-lived visual beam projectile (no damage; just for sync/visuals)
    // We use spawnProjectile-like record directly so it doesn't re-damage.
    if (this.projectiles.size < PHYSICS.maxProjectiles) {
      const id = `${PROJECTILE_ID_PREFIX}${this.projectileSequence++}`;
      this.projectiles.set(id, {
        id,
        ownerId: player.id,
        weapon: weapon.id,
        kind: ProjectileKind.Beam,
        x: start.x,
        y: start.y,
        vx: dir.x * weapon.projectileSpeed,
        vy: dir.y * weapon.projectileSpeed,
        radius: weapon.projectileRadius,
        damage: 0,
        lifetimeSeconds: 0.06,
        explosive: false,
        explosionRadius: 0,
        explosionDamage: 0,
        bouncesRemaining: 0,
        pierceDestructibles: false,
      });
    }
    void wallT;
  }

  private applySawDamage(player: PlayerRecord, damageEvents: DamageEvent[], dt: number): void {
    const weapon = WEAPON_STATS[WeaponId.CircularSaw];
    void dt;
    // The cooldown is ticked once per step in tickPlayerTimers.
    if (player.sawTickCooldown > 0) return;
    player.sawTickCooldown = SAW_TUNING.damageIntervalSeconds;

    const pos = player.body.translation();
    const vel = player.body.linvel();
    const speed = Math.hypot(vel.x, vel.y);
    const speedFactor = Math.max(
      SAW_TUNING.minSpeedFactor,
      Math.min(SAW_TUNING.maxSpeedFactor, SAW_TUNING.minSpeedFactor + speed / SAW_TUNING.referenceSpeed),
    );
    const baseDamage = weapon.contactDamage * speedFactor;
    const reach = CHASSIS_STATS[player.chassis].radius + SAW_TUNING.reach;

    for (const other of this.players.values()) {
      if (!other.isAlive || other.id === player.id) continue;
      const op = other.body.translation();
      const dist = Math.hypot(op.x - pos.x, op.y - pos.y);
      const otherR = CHASSIS_STATS[other.chassis].radius;
      if (dist <= reach + otherR) {
        const ev = this.dealDamage(other, baseDamage, player.id, WeaponId.CircularSaw);
        if (ev) damageEvents.push(ev);
        // small knockback
        if (dist > 0) {
          const nx = (op.x - pos.x) / dist;
          const ny = (op.y - pos.y) / dist;
          other.body.applyImpulse({ x: nx * SAW_TUNING.knockbackImpulse, y: ny * SAW_TUNING.knockbackImpulse }, true);
        }
      }
    }

    // Saw can also damage destructibles on contact
    for (const d of this.destructibles.values()) {
      if (!d.isAlive) continue;
      const dist = Math.hypot(d.x - pos.x, d.y - pos.y);
      if (dist <= reach + d.radius) {
        this.damageDestructible(d, baseDamage, player.id);
      }
    }
  }
  private updateProjectiles(deltaTime: number, damageEvents: DamageEvent[]): void {
    const removals: string[] = [];

    for (const projectile of this.projectiles.values()) {
      projectile.lifetimeSeconds -= deltaTime;

      // Beam visuals have no damage and just expire
      if (projectile.damage <= 0 && !projectile.explosive && projectile.kind === ProjectileKind.Beam) {
        if (projectile.lifetimeSeconds <= 0) removals.push(projectile.id);
        else {
          projectile.x += projectile.vx * deltaTime;
          projectile.y += projectile.vy * deltaTime;
        }
        continue;
      }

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

      // Wall collision
      const wallLimit = ARENA.radius - projectile.radius;
      const distanceSquared = nextX * nextX + nextY * nextY;

      if (distanceSquared > wallLimit * wallLimit) {
        if (projectile.bouncesRemaining > 0 && distanceSquared > 0) {
          const distance = Math.sqrt(distanceSquared);
          const normalX = nextX / distance;
          const normalY = nextY / distance;
          const dot = projectile.vx * normalX + projectile.vy * normalY;
          projectile.vx = (projectile.vx - 2 * dot * normalX) * PHYSICS.projectileWallBounceRestitution;
          projectile.vy = (projectile.vy - 2 * dot * normalY) * PHYSICS.projectileWallBounceRestitution;
          nextX = normalX * wallLimit;
          nextY = normalY * wallLimit;
          projectile.bouncesRemaining -= 1;
        } else {
          // Grenade/explosive detonates on final wall impact? Spec says "bounces off containment walls ... before detonating"
          if (projectile.explosive) {
            projectile.x = nextX;
            projectile.y = nextY;
            this.detonate(projectile, damageEvents);
          }
          removals.push(projectile.id);
          continue;
        }
      }

      // Pillar collision (static circles)
      let hitPillar = false;
      for (const p of this.getPillarPositions()) {
        const px = p.x;
        const py = p.y;
        const r = ARENA_CONTENT.pillarRadius + projectile.radius;
        if (segmentIntersectsCircle(fromX, fromY, nextX, nextY, px, py, r)) {
          if (projectile.bouncesRemaining > 0) {
            // bounce off pillar
            const dx = nextX - px;
            const dy = nextY - py;
            const d = Math.hypot(dx, dy) || 1;
            const nx = dx / d;
            const ny = dy / d;
            const dot = projectile.vx * nx + projectile.vy * ny;
            projectile.vx = (projectile.vx - 2 * dot * nx) * PHYSICS.projectileWallBounceRestitution;
            projectile.vy = (projectile.vy - 2 * dot * ny) * PHYSICS.projectileWallBounceRestitution;
            nextX = px + nx * (r + 0.5);
            nextY = py + ny * (r + 0.5);
            projectile.bouncesRemaining -= 1;
            hitPillar = true;
            break;
          } else {
            if (projectile.explosive) {
              projectile.x = nextX;
              projectile.y = nextY;
              this.detonate(projectile, damageEvents);
            }
            removals.push(projectile.id);
            hitPillar = true;
            break;
          }
        }
      }
      if (hitPillar && !this.projectiles.has(projectile.id)) continue;
      if (hitPillar && removals.includes(projectile.id)) continue;

      // Destructible collision
      let hitDestructible: DestructibleRecord | null = null;
      for (const d of this.destructibles.values()) {
        if (!d.isAlive) continue;
        if (segmentIntersectsCircle(fromX, fromY, nextX, nextY, d.x, d.y, d.radius + projectile.radius)) {
          hitDestructible = d;
          break;
        }
      }

      if (hitDestructible) {
        // Sniper pierces crates (supply crates) but not plasma barrels? spec says "pierces crates"
        const pierce = projectile.pierceDestructibles && hitDestructible.kind === DestructibleKind.SupplyCrate;
        this.damageDestructible(hitDestructible, projectile.damage > 0 ? projectile.damage : projectile.explosionDamage, projectile.ownerId);
        if (projectile.explosive) {
          projectile.x = nextX;
          projectile.y = nextY;
          this.detonate(projectile, damageEvents);
          removals.push(projectile.id);
          continue;
        }
        if (!pierce) {
          projectile.x = nextX;
          projectile.y = nextY;
          removals.push(projectile.id);
          continue;
        }
        // pierce: continue flying
      }

      const hitPlayer = this.findProjectileHit(projectile, fromX, fromY, nextX, nextY);

      projectile.x = nextX;
      projectile.y = nextY;

      if (hitPlayer !== null) {
        if (projectile.damage > 0) {
          const event = this.dealDamage(hitPlayer, projectile.damage, projectile.ownerId, projectile.weapon);
          if (event !== null) damageEvents.push(event);
          // shotgun pushback
          if (projectile.weapon === WeaponId.Shotgun) {
            const len = Math.hypot(projectile.vx, projectile.vy) || 1;
            const push = 55;
            hitPlayer.body.applyImpulse({ x: (projectile.vx / len) * push, y: (projectile.vy / len) * push }, true);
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
      if (!player.isAlive || player.id === projectile.ownerId) continue;
      const position = player.body.translation();
      const stats = CHASSIS_STATS[player.chassis];
      const combinedRadius = stats.radius + projectile.radius;
      if (segmentIntersectsCircle(fromX, fromY, toX, toY, position.x, position.y, combinedRadius)) {
        return player;
      }
    }
    return null;
  }

  private detonate(projectile: ProjectileRecord, damageEvents: DamageEvent[]): void {
    if (projectile.explosionRadius <= 0 || projectile.explosionDamage <= 0) {
      return;
    }

    const events = this.applyRadialDamageInternal(
      {
        sourcePlayerId: projectile.ownerId,
        weapon: projectile.weapon,
        center: { x: projectile.x, y: projectile.y },
        radius: projectile.explosionRadius,
        damage: projectile.explosionDamage,
        impulse: PHYSICS.barrelExplosionImpulse,
      },
      true,
    );

    for (const event of events) {
      damageEvents.push(event);
    }
  }

  private damageDestructible(target: DestructibleRecord, amount: number, sourcePlayerId: string | null): void {
    if (!target.isAlive || amount <= 0) return;
    target.health = Math.max(0, target.health - amount);
    if (target.health <= 0) {
      this.destroyDestructible(target, sourcePlayerId);
    }
  }

  private destroyDestructible(target: DestructibleRecord, sourcePlayerId: string | null): void {
    if (!target.isAlive) return;
    target.isAlive = false;
    if (target.body) {
      this.world.removeRigidBody(target.body);
      target.body = null;
      target.collider = null;
    }

    const drop = this.rollDrop(target.kind);
    target.dropKind = drop?.kind ?? PickupKind.None;
    target.dropId = drop?.itemId ?? 0;
    const destroyedEvent: DestructibleDestroyedEvent = {
      destructibleId: target.id,
      kind: target.kind,
      sourcePlayerId,
      x: target.x,
      y: target.y,
      dropKind: target.dropKind,
    };
    if (drop?.kind === PickupKind.Weapon) {
      (destroyedEvent as { dropWeapon?: WeaponId }).dropWeapon = drop.itemId as WeaponId;
    } else if (drop?.kind === PickupKind.PowerUp) {
      (destroyedEvent as { dropPowerUp?: PowerUpId }).dropPowerUp = drop.itemId as PowerUpId;
    }
    this.destroyedDestructibles.push(destroyedEvent);

    // Barrel explosion
    if (target.kind === DestructibleKind.PlasmaBarrel) {
      const stats = DESTRUCTIBLE_STATS[DestructibleKind.PlasmaBarrel];
      const blast = this.applyRadialDamageInternal(
        {
          sourcePlayerId,
          weapon: WeaponId.MissileLauncher, // credited as explosive environment damage; weapon id is nominal
          center: { x: target.x, y: target.y },
          radius: stats.explosionRadius,
          damage: stats.explosionDamage,
          impulse: stats.explosionImpulse,
        },
        true,
      );
      // Lets the rules layer award the "barrel that damages an enemy" bonus.
      (destroyedEvent as { damagedPlayerIds?: readonly string[] }).damagedPlayerIds = blast
        .filter((event) => event.amount > 0)
        .map((event) => event.targetPlayerId);
    }

    // Spawn pickup for crates
    if (drop) {
      this.spawnPickup(drop.kind, drop.itemId, target.x, target.y);
    }
  }

  private resolveDestructionChain(): void {
    // Barrel explosions may have damaged other destructibles; process cascades
    let changed = true;
    let guard = 0;
    while (changed && guard < 10) {
      changed = false;
      guard += 1;
      for (const d of this.destructibles.values()) {
        if (d.isAlive && d.health <= 0) {
          this.destroyDestructible(d, null);
          changed = true;
        }
      }
    }
  }
  private rollDrop(kind: DestructibleKind): { kind: PickupKind; itemId: WeaponId | PowerUpId } | null {
    if (kind !== DestructibleKind.SupplyCrate) return null;
    // Always drop something from crate (keeps game lively); weights from CRATE_DROP_TABLE
    const total = CRATE_DROP_TABLE.reduce((s, e) => s + e.weight, 0);
    let roll = this.nextRandom() * total;
    for (const entry of CRATE_DROP_TABLE) {
      roll -= entry.weight;
      if (roll <= 0) {
        return { kind: entry.kind, itemId: entry.id };
      }
    }
    const last = CRATE_DROP_TABLE[CRATE_DROP_TABLE.length - 1];
    return last ? { kind: last.kind, itemId: last.id } : null;
  }

  private spawnPickup(kind: PickupKind, itemId: WeaponId | PowerUpId, x: number, y: number): void {
    const id = `${PICKUP_ID_PREFIX}${this.pickupSequence++}`;
    this.pickups.set(id, {
      id,
      kind,
      itemId,
      x,
      y,
      radius: ARENA_CONTENT.pickupRadius,
      lifetimeSeconds: ARENA_CONTENT.pickupLifetimeSeconds,
    });
  }

  private updatePickups(dt: number): void {
    const expired: string[] = [];
    for (const [id, p] of this.pickups) {
      p.lifetimeSeconds -= dt;
      if (p.lifetimeSeconds <= 0) expired.push(id);
    }
    for (const id of expired) this.pickups.delete(id);
  }

  private collectPickups(): void {
    for (const [id, pickup] of this.pickups) {
      for (const player of this.players.values()) {
        if (!player.isAlive) continue;
        const pos = player.body.translation();
        const dist = Math.hypot(pos.x - pickup.x, pos.y - pickup.y);
        const pr = CHASSIS_STATS[player.chassis].radius;
        if (dist <= pickup.radius + pr) {
          this.applyPickup(player, pickup);
          this.pickups.delete(id);
          const collected: PickupCollectedEvent = {
            playerId: player.id,
            pickupId: id,
            kind: pickup.kind,
          };
          if (pickup.kind === PickupKind.Weapon) {
            (collected as { weapon?: WeaponId }).weapon = pickup.itemId as WeaponId;
          } else if (pickup.kind === PickupKind.PowerUp) {
            (collected as { powerUp?: PowerUpId }).powerUp = pickup.itemId as PowerUpId;
          }
          this.pickupCollections.push(collected);
          if (pickup.kind === PickupKind.Weapon) {
            this.legacyPickups.push({ playerId: player.id, weapon: pickup.itemId as WeaponId });
          }
          break;
        }
      }
    }
  }

  private applyPickup(player: PlayerRecord, pickup: PickupRecord): void {
    if (pickup.kind === PickupKind.Weapon) {
      const weaponId = pickup.itemId as WeaponId;
      // Equip into active socket and also set as equipped
      player.equippedWeapon = weaponId;
      if (player.weaponSockets.length === 0) {
        player.weaponSockets.push(weaponId);
        player.activeSocketIndex = 0;
      } else {
        player.weaponSockets[player.activeSocketIndex] = weaponId;
      }
      // reset heat when switching weapons
      player.weaponHeat = 0;
      player.overheated = false;
      return;
    }

    if (pickup.kind === PickupKind.PowerUp) {
      const powerUp = pickup.itemId as PowerUpId;
      const stats = POWER_UP_STATS[powerUp];
      switch (powerUp) {
        case PowerUpId.Repair: {
          player.health = Math.min(player.maxHealth, player.health + player.maxHealth * stats.healthRestorePercent);
          break;
        }
        case PowerUpId.Overdrive: {
          player.effects.set(PowerUpId.Overdrive, {
            powerUp,
            remainingSeconds: stats.durationSeconds,
            value: stats.speedMultiplier,
          });
          break;
        }
        case PowerUpId.MagneticShield: {
          player.shield = Math.min(stats.shieldCapacity, stats.shieldCapacity);
          player.effects.set(PowerUpId.MagneticShield, {
            powerUp,
            remainingSeconds: stats.durationSeconds,
            value: player.shield,
          });
          break;
        }
        case PowerUpId.Multiplier: {
          player.effects.set(PowerUpId.Multiplier, {
            powerUp,
            remainingSeconds: stats.durationSeconds,
            value: stats.scoreMultiplier,
          });
          break;
        }
        default:
          break;
      }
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
    if (sourcePlayerId) {
      const source = this.players.get(sourcePlayerId);
      if (
        source &&
        source.team !== 0 &&
        target.team !== 0 &&
        source.team === target.team &&
        source.id !== target.id
      ) {
        return null;
      }
    }

    if (sourcePlayerId && sourcePlayerId !== target.id) {
      target.damagedBy.set(sourcePlayerId, this.simTime);
    }

    let remaining = rawAmount;

    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, remaining);
      target.shield -= absorbed;
      remaining -= absorbed;
      // keep shield effect value in sync
      const shieldEffect = target.effects.get(PowerUpId.MagneticShield);
      if (shieldEffect) {
        shieldEffect.value = target.shield;
        if (target.shield <= 0) {
          target.effects.delete(PowerUpId.MagneticShield);
        }
      }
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
        assistedBy: this.assistsFor(target, sourcePlayerId),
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

  /** Everyone else who damaged the victim within `SCORING.assistWindowSeconds`. */
  private assistsFor(victim: PlayerRecord, killerId: string | null): string[] {
    const assists: string[] = [];
    for (const [attackerId, at] of victim.damagedBy) {
      if (attackerId === killerId || !this.players.has(attackerId)) continue;
      if (this.simTime - at <= SCORING.assistWindowSeconds) assists.push(attackerId);
    }
    victim.damagedBy.clear();
    return assists;
  }

  private resolveRamCollisions(damageEvents: DamageEvent[]): void {
    // Apply Heavy ram bonus when a heavy collides with enough relative speed.
    // We use rapier contact pairs via narrow phase.
    const processed = new Set<string>();
    // Easier deterministic approach: pairwise proximity + relative speed check using rapier contacts
    const list = Array.from(this.players.values()).filter((p) => p.isAlive);
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i]!;
      for (let j = i + 1; j < list.length; j += 1) {
        const b = list[j]!;
        const pa = a.body.translation();
        const pb = b.body.translation();
        const ra = CHASSIS_STATS[a.chassis].radius;
        const rb = CHASSIS_STATS[b.chassis].radius;
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy);
        const minDist = ra + rb + 1;
        if (dist > minDist) continue;

        const va = a.body.linvel();
        const vb = b.body.linvel();
        const relVx = va.x - vb.x;
        const relVy = va.y - vb.y;
        const relSpeed = Math.hypot(relVx, relVy);
        if (relSpeed < PHYSICS.ramMinImpactSpeed) continue;

        const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (processed.has(pairKey)) continue;
        processed.add(pairKey);

        // Apply ramming bonus from Heavy to the other
        this.applyRam(a, b, relSpeed, damageEvents);
        this.applyRam(b, a, relSpeed, damageEvents);
      }
    }
  }

  private applyRam(attacker: PlayerRecord, target: PlayerRecord, relSpeed: number, damageEvents: DamageEvent[]): void {
    const t = CHASSIS_STATS[attacker.chassis].traits;
    if (t.ramBonusDamage <= 0) return;
    if (relSpeed < t.ramMinRelativeSpeed) return;
    const key = `${attacker.id}>${target.id}`;
    if ((this.ramCooldowns.get(key) ?? 0) > 0) return;
    this.ramCooldowns.set(key, t.ramCooldownSeconds);
    const damage = t.ramBonusDamage * t.ramDamageMultiplier;
    const ev = this.dealDamage(target, damage, attacker.id, attacker.equippedWeapon);
    if (ev) damageEvents.push(ev);
  }

  private toSnapshot(player: PlayerRecord): PhysicsPlayerSnapshot {
    const position = player.body.translation();
    const velocity = player.body.linvel();
    // Keep shield value in sync with effect
    const shieldEffect = player.effects.get(PowerUpId.MagneticShield);
    const shield = shieldEffect ? player.shield : (player.shield > 0 ? player.shield : 0);
    return {
      id: player.id,
      chassis: player.chassis,
      team: player.team,
      position: { x: position.x, y: position.y },
      velocity: { x: velocity.x, y: velocity.y },
      aimAngle: player.aimAngle,
      health: player.health,
      shield,
      isAlive: player.isAlive,
      equippedWeapon: player.equippedWeapon,
      weaponSockets: [...player.weaponSockets],
    };
  }

  private nextSpread(spreadRadians: number): number {
    if (spreadRadians <= 0) {
      return 0;
    }
    this.rngState = (this.rngState * RNG_MULTIPLIER + RNG_INCREMENT) >>> 0;
    const unit = this.rngState / UINT32_RANGE;
    return (unit * 2 - 1) * spreadRadians;
  }

  private nextRandom(): number {
    this.rngState = (this.rngState * RNG_MULTIPLIER + RNG_INCREMENT) >>> 0;
    return this.rngState / UINT32_RANGE;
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

// Returns distance t along ray (origin + dir*t) to first intersection with circle, or null.
function rayCircleDistance(
  origin: Vector2,
  dir: Vector2,
  center: Vector2,
  radius: number,
): number | null {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const b = 2 * (ox * dir.x + oy * dir.y);
  const c = ox * ox + oy * oy - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t1 = (-b - s) / 2;
  const t2 = (-b + s) / 2;
  // we want smallest non-negative t
  if (t1 >= 0) return t1;
  if (t2 >= 0) return t2;
  return null;
}

// For a point inside a circle, returns exit distance along dir.
function rayInsideCircleExit(origin: Vector2, dir: Vector2, radius: number): number | null {
  const ox = origin.x;
  const oy = origin.y;
  const b = 2 * (ox * dir.x + oy * dir.y);
  const c = ox * ox + oy * oy - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const t2 = (-b + s) / 2;
  return t2 >= 0 ? t2 : null;
}



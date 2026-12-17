import type {
  ChassisId,
  DestructibleKind,
  PickupKind,
  PowerUpId,
  ProjectileKind,
  TeamId,
  WeaponId,
} from "../enums.js";
import type { PlayerInput } from "../network/input.js";

export interface Vector2 {
  readonly x: number;
  readonly y: number;
}

export interface PlayerSpawn {
  readonly id: string;
  readonly chassis: ChassisId;
  readonly team: TeamId;
  readonly x: number;
  readonly y: number;
  readonly facingAngle: number;
}

export interface PhysicsPlayerSnapshot {
  readonly id: string;
  readonly chassis: ChassisId;
  readonly team: TeamId;
  readonly position: Vector2;
  readonly velocity: Vector2;
  readonly aimAngle: number;
  readonly health: number;
  readonly shield: number;
  readonly isAlive: boolean;
  readonly equippedWeapon: WeaponId;
  readonly weaponSockets: readonly WeaponId[];
}

export interface ProjectileSpawnRequest {
  readonly ownerId: string;
  readonly weapon: WeaponId;
  readonly kind: ProjectileKind;
  readonly origin: Vector2;
  readonly direction: Vector2;
  readonly speed: number;
  readonly damage: number;
  readonly radius: number;
  readonly lifetimeSeconds: number;
  readonly explosive: boolean;
  readonly explosionRadius: number;
  readonly explosionDamage: number;
  readonly bounces: number;
  readonly pierceDestructibles: boolean;
}

export interface DamageEvent {
  readonly sourcePlayerId: string | null;
  readonly targetPlayerId: string;
  readonly amount: number;
  readonly weapon: WeaponId;
  readonly fatal: boolean;
}

export interface EliminationEvent {
  readonly killerId: string;
  readonly victimId: string;
  readonly weapon: WeaponId;
  readonly assistedBy: readonly string[];
}

export interface DestructibleDestroyedEvent {
  readonly destructibleId: string;
  readonly kind: DestructibleKind;
  readonly sourcePlayerId: string | null;
  /** Position where the destructible was destroyed (for pickup spawn). */
  readonly x: number;
  readonly y: number;
  /** Suggested drop (server may override/roll). */
  readonly dropKind: PickupKind;
  readonly dropWeapon?: WeaponId;
  readonly dropPowerUp?: PowerUpId;
  /** Players damaged by this destructible's explosion (plasma barrels). */
  readonly damagedPlayerIds?: readonly string[];
}

export interface PickupCollectedEvent {
  readonly playerId: string;
  readonly pickupId: string;
  readonly kind: PickupKind;
  readonly weapon?: WeaponId;
  readonly powerUp?: PowerUpId;
}

/** @deprecated Prefer PickupCollectedEvent. Kept for Vertical Slice compatibility. */
export interface PickupEvent {
  readonly playerId: string;
  readonly weapon: WeaponId;
}

export interface RadialDamageRequest {
  readonly sourcePlayerId: string | null;
  readonly weapon: WeaponId;
  readonly center: Vector2;
  readonly radius: number;
  readonly damage: number;
  readonly impulse: number;
}

export interface PhysicsTickResult {
  readonly damageEvents: readonly DamageEvent[];
  readonly eliminations: readonly EliminationEvent[];
  readonly destroyedDestructibles: readonly DestructibleDestroyedEvent[];
  /** Legacy weapon-pickup events (Vertical Slice). */
  readonly pickups: readonly PickupEvent[];
  /** Full pickup collection events (weapons + power-ups). */
  readonly pickupCollections: readonly PickupCollectedEvent[];
}

/**
 * Module boundary between `/server/physics` and game-mode handlers. Physics
 * owns simulation and returns only events; scoring, respawns, and win
 * conditions stay in the game-mode layer.
 */
export interface IPhysicsWorld {
  readonly arenaRadius: number;

  addPlayer(spawn: PlayerSpawn): void;
  removePlayer(playerId: string): void;
  setPlayerLoadout(playerId: string, weapon: WeaponId, sockets: readonly WeaponId[]): void;
  /** Switch active socket/weapon for a player (server-validated). */
  setActiveWeapon?(playerId: string, socketIndex: number): void;
  queueInput(playerId: string, input: PlayerInput): void;

  spawnProjectile(request: ProjectileSpawnRequest): string;
  applyRadialDamage(request: RadialDamageRequest): readonly DamageEvent[];

  tick(deltaSeconds: number): PhysicsTickResult;

  getPlayerSnapshot(playerId: string): PhysicsPlayerSnapshot | undefined;
  getPlayerSnapshots(): readonly PhysicsPlayerSnapshot[];

  dispose(): void;
}

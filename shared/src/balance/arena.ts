import { DestructibleKind, PickupKind, PowerUpId, WeaponId } from "../enums.js";

/**
 * Arena dimensions are not specified numerically in CONTEXT.md. These are the
 * shared baselines used by the server and client so that neither hardcodes its
 * own copy. Tune here without touching gameplay code.
 */
export const ARENA = {
  radius: 1400,
  wallThickness: 48,
  wallRestitution: 0.7,
  spawnRadius: 1060,
  minSpawnSeparation: 160,
  floorInset: 24,
  backgroundParallaxFactor: 0.15,
} as const;

export interface DestructibleStats {
  readonly id: DestructibleKind;
  readonly displayName: string;
  readonly maxHealth: number;
  readonly radius: number;
  readonly blocksLineOfSight: boolean;
  readonly dropsPickup: boolean;
  readonly explosionDamage: number;
  readonly explosionRadius: number;
  /** Knockback impulse applied to nearby players on explosion. */
  readonly explosionImpulse: number;
}

export const DESTRUCTIBLE_STATS: Readonly<Record<DestructibleKind, DestructibleStats>> = {
  [DestructibleKind.SupplyCrate]: {
    id: DestructibleKind.SupplyCrate,
    displayName: "Supply Crate",
    maxHealth: 50,
    radius: 26,
    blocksLineOfSight: false,
    dropsPickup: true,
    explosionDamage: 0,
    explosionRadius: 0,
    explosionImpulse: 0,
  },
  [DestructibleKind.PlasmaBarrel]: {
    id: DestructibleKind.PlasmaBarrel,
    displayName: "Plasma Barrel",
    maxHealth: 40,
    radius: 24,
    blocksLineOfSight: false,
    dropsPickup: false,
    explosionDamage: 45,
    explosionRadius: 140,
    explosionImpulse: 220,
  },
};

export const ARENA_CONTENT = {
  supplyCrates: 18,
  plasmaBarrels: 8,
  indestructiblePillars: 14,
  pillarRadius: 42,
  pillarMaxHealth: 9999,
  pickupRadius: 28,
  pickupLifetimeSeconds: 18,
  weaponDropChance: 0.6,
  powerUpDropChance: 0.4,
} as const;

export interface PickupDropRule {
  readonly kind: PickupKind;
  readonly id: WeaponId | PowerUpId;
  readonly weight: number;
}

/** Supply crate drop table (weights are relative). */
export const CRATE_DROP_TABLE: readonly PickupDropRule[] = [
  { kind: PickupKind.Weapon, id: WeaponId.Shotgun, weight: 18 },
  { kind: PickupKind.Weapon, id: WeaponId.MachineGun, weight: 18 },
  { kind: PickupKind.Weapon, id: WeaponId.SniperRifle, weight: 10 },
  { kind: PickupKind.Weapon, id: WeaponId.MissileLauncher, weight: 8 },
  { kind: PickupKind.Weapon, id: WeaponId.GrenadeLauncher, weight: 10 },
  { kind: PickupKind.Weapon, id: WeaponId.LaserCannon, weight: 10 },
  { kind: PickupKind.Weapon, id: WeaponId.CircularSaw, weight: 6 },
  { kind: PickupKind.PowerUp, id: PowerUpId.Repair, weight: 22 },
  { kind: PickupKind.PowerUp, id: PowerUpId.Overdrive, weight: 14 },
  { kind: PickupKind.PowerUp, id: PowerUpId.MagneticShield, weight: 14 },
  { kind: PickupKind.PowerUp, id: PowerUpId.Multiplier, weight: 10 },
] as const;

export const PHYSICS = {
  gravity: 0,
  playerRestitution: 0.45,
  maxCollisionIterations: 4,
  /** Minimum relative speed for a chassis collision to count as a ram. */
  ramMinImpactSpeed: 30,
  maxProjectiles: 256,
  barrelExplosionImpulse: 220,
  projectileWallBounceRestitution: 0.8,
  /**
   * Rapier `lengthUnit`: the typical object size in world units. Rapier's
   * default (1, i.e. metres) silently caps linear velocity at 400 u/s and
   * mis-scales contact tolerances in this pixel-unit world.
   */
  engineLengthUnit: 30,
} as const;

export const DAMAGE = {
  minimumExplosionFalloff: 0.25,
} as const;

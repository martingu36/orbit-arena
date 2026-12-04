import { DestructibleKind } from "../enums.js";

/**
 * Arena dimensions are not specified numerically in CONTEXT.md. These are the
 * shared baselines used by the server and client so that neither hardcodes its
 * own copy. Tune here without touching gameplay code.
 */
export const ARENA = {
  radius: 900,
  wallThickness: 48,
  wallRestitution: 0.7,
  spawnRadius: 620,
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
  },
};

export const ARENA_CONTENT = {
  supplyCrates: 8,
  plasmaBarrels: 4,
  indestructiblePillars: 6,
  pillarRadius: 42,
} as const;

export const PHYSICS = {
  gravity: 0,
  playerRestitution: 0.45,
  linearDampingPerSecond: 0.92,
  maxCollisionIterations: 4,
  maxProjectiles: 256,
  barrelExplosionImpulse: 220,
  projectileWallBounceRestitution: 0.8,
} as const;

export const DAMAGE = {
  minimumExplosionFalloff: 0.25,
} as const;

import { RecoilLevel, WeaponCategory, WeaponId } from "../enums.js";

export interface WeaponStats {
  readonly id: WeaponId;
  readonly displayName: string;
  readonly category: WeaponCategory;
  /** Damage per projectile (or per pellet for multi-pellet weapons). */
  readonly damage: number;
  /** Number of projectiles spawned per shot. */
  readonly pellets: number;
  /** Shots per second. Continuous weapons use `tickRate` instead. */
  readonly fireRate: number;
  readonly recoil: RecoilLevel;
  readonly projectileSpeed: number;
  readonly projectileRadius: number;
  readonly projectileLifetimeSeconds: number;
  /** Half-angle of the firing cone in radians. 0 means perfectly accurate. */
  readonly spreadRadians: number;
  readonly infiniteAmmo: boolean;
  readonly explosive: boolean;
  readonly explosionRadius: number;
  readonly explosionDamage: number;
  /** Number of wall bounces before detonation/destruction. 0 means none. */
  readonly bounces: number;
  readonly pierceDestructibles: boolean;
  readonly continuous: boolean;
  /** Damage application rate for continuous weapons (ticks per second). */
  readonly tickRate: number;
  /** Melee/contact damage per hit tick. */
  readonly contactDamage: number;
  /** Heat gained per second while firing (continuous weapons). 0 = no heat. */
  readonly heatPerSecond: number;
  /** Heat dissipated per second while not overheated/firing. */
  readonly heatCooldownPerSecond: number;
  /** Heat level that triggers overheat lockout. */
  readonly maxHeat: number;
  /** Seconds weapon remains locked after overheating. */
  readonly overheatLockoutSeconds: number;
}

/**
 * Laser Cannon hitscan beam (it has no projectile). Traced every server tick;
 * damage is applied at the weapon's `tickRate`.
 */
export const LASER_TUNING = {
  /** Maximum beam length from the muzzle, in world units. */
  range: 330,
  /** Gap between the chassis hull and the beam origin. */
  muzzleGap: 4,
} as const;

/** Circular Saw contact model (it has no projectile). */
export const SAW_TUNING = {
  /** Reach beyond the wielder's chassis radius. */
  reach: 10,
  /** Contact damage is applied at most this often per wielder. */
  damageIntervalSeconds: 0.2,
  /** Damage scales with the wielder's speed: factor = clamp(min + speed / referenceSpeed, min, max). */
  referenceSpeed: 220,
  minSpeedFactor: 0.5,
  maxSpeedFactor: 2,
  /** Push applied to each victim per damage tick. */
  knockbackImpulse: 40,
} as const;

/** Physical impulse applied to the firing chassis, opposite to the shot. */
export const RECOIL_IMPULSE: Readonly<Record<RecoilLevel, number>> = {
  [RecoilLevel.None]: 0,
  [RecoilLevel.Low]: 45,
  [RecoilLevel.Medium]: 90,
  [RecoilLevel.High]: 160,
};

/**
 * Section 4.2 baselines plus the projectile/impulse values required to make
 * combat deterministic. Values not present in the spec are implementation
 * baselines and are listed in CONTRACTS.md.
 */
export const WEAPON_STATS: Readonly<Record<WeaponId, WeaponStats>> = {
  [WeaponId.BasePistol]: {
    id: WeaponId.BasePistol,
    displayName: "Base Pistol",
    category: WeaponCategory.Ballistic,
    damage: 15,
    pellets: 1,
    fireRate: 3.0,
    recoil: RecoilLevel.Low,
    projectileSpeed: 950,
    projectileRadius: 4,
    projectileLifetimeSeconds: 1.6,
    spreadRadians: 0.015,
    infiniteAmmo: true,
    explosive: false,
    explosionRadius: 0,
    explosionDamage: 0,
    bounces: 0,
    pierceDestructibles: false,
    continuous: false,
    tickRate: 0,
    contactDamage: 0,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
  [WeaponId.Shotgun]: {
    id: WeaponId.Shotgun,
    displayName: "Shotgun",
    category: WeaponCategory.Ballistic,
    damage: 10,
    pellets: 5,
    fireRate: 1.1,
    recoil: RecoilLevel.High,
    projectileSpeed: 820,
    projectileRadius: 4,
    projectileLifetimeSeconds: 0.55,
    spreadRadians: 0.38,
    infiniteAmmo: false,
    explosive: false,
    explosionRadius: 0,
    explosionDamage: 0,
    bounces: 0,
    pierceDestructibles: false,
    continuous: false,
    tickRate: 0,
    contactDamage: 0,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
  [WeaponId.MachineGun]: {
    id: WeaponId.MachineGun,
    displayName: "Machine Gun",
    category: WeaponCategory.Ballistic,
    damage: 8,
    pellets: 1,
    fireRate: 8.5,
    recoil: RecoilLevel.Medium,
    projectileSpeed: 1050,
    projectileRadius: 4,
    projectileLifetimeSeconds: 1.2,
    spreadRadians: 0.08,
    infiniteAmmo: false,
    explosive: false,
    explosionRadius: 0,
    explosionDamage: 0,
    bounces: 0,
    pierceDestructibles: false,
    continuous: false,
    tickRate: 0,
    contactDamage: 0,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
  [WeaponId.SniperRifle]: {
    id: WeaponId.SniperRifle,
    displayName: "Sniper Rifle",
    category: WeaponCategory.Ballistic,
    damage: 65,
    pellets: 1,
    fireRate: 0.7,
    recoil: RecoilLevel.High,
    projectileSpeed: 1900,
    projectileRadius: 3,
    projectileLifetimeSeconds: 2.0,
    spreadRadians: 0,
    infiniteAmmo: false,
    explosive: false,
    explosionRadius: 0,
    explosionDamage: 0,
    bounces: 0,
    pierceDestructibles: true,
    continuous: false,
    tickRate: 0,
    contactDamage: 0,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
  [WeaponId.MissileLauncher]: {
    id: WeaponId.MissileLauncher,
    displayName: "Missile Launcher",
    category: WeaponCategory.Explosive,
    damage: 0,
    pellets: 1,
    fireRate: 0.8,
    recoil: RecoilLevel.Medium,
    projectileSpeed: 520,
    projectileRadius: 7,
    projectileLifetimeSeconds: 3.0,
    spreadRadians: 0.02,
    infiniteAmmo: false,
    explosive: true,
    explosionRadius: 130,
    explosionDamage: 55,
    bounces: 0,
    pierceDestructibles: false,
    continuous: false,
    tickRate: 0,
    contactDamage: 0,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
  [WeaponId.GrenadeLauncher]: {
    id: WeaponId.GrenadeLauncher,
    displayName: "Grenade Launcher",
    category: WeaponCategory.Explosive,
    damage: 0,
    pellets: 1,
    fireRate: 1.0,
    recoil: RecoilLevel.Low,
    projectileSpeed: 560,
    projectileRadius: 8,
    projectileLifetimeSeconds: 3.0,
    spreadRadians: 0.02,
    infiniteAmmo: false,
    explosive: true,
    explosionRadius: 120,
    explosionDamage: 45,
    bounces: 3,
    pierceDestructibles: false,
    continuous: false,
    tickRate: 0,
    contactDamage: 0,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
  [WeaponId.LaserCannon]: {
    id: WeaponId.LaserCannon,
    displayName: "Laser Cannon",
    category: WeaponCategory.Special,
    damage: 4,
    pellets: 1,
    fireRate: 0,
    recoil: RecoilLevel.None,
    projectileSpeed: 2200,
    projectileRadius: 2,
    projectileLifetimeSeconds: 0.15,
    spreadRadians: 0,
    infiniteAmmo: true,
    explosive: false,
    explosionRadius: 0,
    explosionDamage: 0,
    bounces: 0,
    pierceDestructibles: false,
    continuous: true,
    tickRate: 10,
    contactDamage: 0,
    heatPerSecond: 35,
    heatCooldownPerSecond: 28,
    maxHeat: 100,
    overheatLockoutSeconds: 1.8,
  },
  [WeaponId.CircularSaw]: {
    id: WeaponId.CircularSaw,
    displayName: "Circular Saw",
    category: WeaponCategory.Melee,
    damage: 25,
    pellets: 0,
    fireRate: 0,
    recoil: RecoilLevel.None,
    projectileSpeed: 0,
    projectileRadius: 0,
    projectileLifetimeSeconds: 0,
    spreadRadians: 0,
    infiniteAmmo: true,
    explosive: false,
    explosionRadius: 0,
    explosionDamage: 0,
    bounces: 0,
    pierceDestructibles: false,
    continuous: true,
    tickRate: 0,
    contactDamage: 25,
    heatPerSecond: 0,
    heatCooldownPerSecond: 0,
    maxHeat: 0,
    overheatLockoutSeconds: 0,
  },
};

/** Gun Game progression: first player to a kill with the final weapon wins. */
export const GUN_GAME_SEQUENCE: readonly WeaponId[] = [
  WeaponId.BasePistol,
  WeaponId.Shotgun,
  WeaponId.MachineGun,
  WeaponId.LaserCannon,
  WeaponId.MissileLauncher,
  WeaponId.CircularSaw,
];

export const STARTING_WEAPON_ID = WeaponId.BasePistol;
export const BASE_PISTOL: WeaponStats = WEAPON_STATS[WeaponId.BasePistol];

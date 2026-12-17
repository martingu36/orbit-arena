import { ChassisId, SocketSlot } from "../enums.js";

/**
 * Number of physical attachment points by slot for each chassis. Socket slots
 * are ordered deterministically by the server when a loadout is created.
 */
export interface SocketLayout {
  readonly front: number;
  readonly left: number;
  readonly right: number;
  readonly rear: number;
}

export interface ChassisTraitStats {
  /** Scout: short dash impulse applied in movement direction. */
  readonly dashImpulse: number;
  /** Scout: dash cooldown in seconds. */
  readonly dashCooldownSeconds: number;
  /** Scout: dash duration/lock window in seconds (movement assist). */
  readonly dashDurationSeconds: number;
  /** Heavy: extra collision impulse multiplier when ramming lighter targets. */
  readonly ramDamageMultiplier: number;
  /** Heavy: minimum relative speed required to apply ram bonus damage. */
  readonly ramMinRelativeSpeed: number;
  /** Heavy: flat bonus damage applied on qualifying ram collisions. */
  readonly ramBonusDamage: number;
  /** Heavy: minimum seconds between ram hits on the same target (sustained contact is not a new ram). */
  readonly ramCooldownSeconds: number;
}

export interface ChassisStats {
  readonly id: ChassisId;
  readonly displayName: string;
  readonly maxHealth: number;
  readonly maxSpeed: number;
  readonly mass: number;
  /**
   * Linear acceleration in world units per second squared. Together with
   * `maxSpeed` it sets how snappy the chassis feels: the movement time
   * constant is `maxSpeed / acceleration` (Scout ≈0.17 s, Standard ≈0.28 s,
   * Heavy ≈0.40 s to cover ~63% of a speed change).
   */
  readonly acceleration: number;
  /** Collision radius in world units. */
  readonly radius: number;
  readonly sockets: SocketLayout;
  readonly trait: string;
  readonly traits: ChassisTraitStats;
}

const NO_TRAITS: ChassisTraitStats = {
  dashImpulse: 0,
  dashCooldownSeconds: 0,
  dashDurationSeconds: 0,
  ramDamageMultiplier: 1,
  ramMinRelativeSpeed: 0,
  ramBonusDamage: 0,
  ramCooldownSeconds: 0,
};

/**
 * Section 4.1 baselines. Values in world units (pixels in the client scene).
 * `acceleration`, `radius`, and the trait copy are implementation baselines
 * derived from the spec; they are documented in CONTRACTS.md.
 */
export const CHASSIS_STATS: Readonly<Record<ChassisId, ChassisStats>> = {
  [ChassisId.Standard]: {
    id: ChassisId.Standard,
    displayName: "Standard",
    maxHealth: 100,
    maxSpeed: 250,
    mass: 1.0,
    acceleration: 900,
    radius: 28,
    sockets: { front: 1, left: 1, right: 1, rear: 0 },
    trait: "Balanced stats",
    traits: NO_TRAITS,
  },
  [ChassisId.Scout]: {
    id: ChassisId.Scout,
    displayName: "Scout",
    maxHealth: 75,
    maxSpeed: 340,
    mass: 0.7,
    acceleration: 2000,
    radius: 24,
    sockets: { front: 1, left: 0, right: 0, rear: 1 },
    trait: "Higher acceleration and short dash",
    traits: {
      ...NO_TRAITS,
      dashImpulse: 420,
      dashCooldownSeconds: 4,
      dashDurationSeconds: 0.18,
    },
  },
  [ChassisId.Heavy]: {
    id: ChassisId.Heavy,
    displayName: "Heavy",
    maxHealth: 160,
    maxSpeed: 180,
    mass: 1.8,
    acceleration: 450,
    radius: 34,
    sockets: { front: 2, left: 1, right: 1, rear: 0 },
    trait: "High durability and ramming impact",
    traits: {
      ...NO_TRAITS,
      ramDamageMultiplier: 1.35,
      ramMinRelativeSpeed: 120,
      ramBonusDamage: 12,
      ramCooldownSeconds: 0.6,
    },
  },
};

/**
 * Deterministic ordered socket list for a chassis. Duplicate `Front` entries
 * represent the Heavy chassis's two separate front hardpoints.
 */
export const CHASSIS_SOCKET_SLOTS: Readonly<Record<ChassisId, readonly SocketSlot[]>> = {
  [ChassisId.Standard]: [SocketSlot.Front, SocketSlot.Left, SocketSlot.Right],
  [ChassisId.Scout]: [SocketSlot.Front, SocketSlot.Rear],
  [ChassisId.Heavy]: [
    SocketSlot.Front,
    SocketSlot.Front,
    SocketSlot.Left,
    SocketSlot.Right,
  ],
};

export const DEFAULT_CHASSIS_ID = ChassisId.Standard;
export const STANDARD_CHASSIS: ChassisStats = CHASSIS_STATS[ChassisId.Standard];

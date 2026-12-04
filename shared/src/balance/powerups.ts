import { PowerUpId } from "../enums.js";

export interface PowerUpStats {
  readonly id: PowerUpId;
  readonly displayName: string;
  readonly source: string;
  readonly instant: boolean;
  readonly durationSeconds: number;
  /** Fraction of max health restored; 0 for non-healing power-ups. */
  readonly healthRestorePercent: number;
  /** Multiplier applied to weapon fire rate; 1 for no change. */
  readonly fireRateMultiplier: number;
  /** Multiplier applied to chassis max speed; 1 for no change. */
  readonly speedMultiplier: number;
  /** Shield capacity granted; 0 for no shield. */
  readonly shieldCapacity: number;
  /** Score multiplier; 1 for no change. */
  readonly scoreMultiplier: number;
}

/** Section 4.3 baselines. */
export const POWER_UP_STATS: Readonly<Record<PowerUpId, PowerUpStats>> = {
  [PowerUpId.Repair]: {
    id: PowerUpId.Repair,
    displayName: "Repair",
    source: "Crates / Map",
    instant: true,
    durationSeconds: 0,
    healthRestorePercent: 0.35,
    fireRateMultiplier: 1,
    speedMultiplier: 1,
    shieldCapacity: 0,
    scoreMultiplier: 1,
  },
  [PowerUpId.Overdrive]: {
    id: PowerUpId.Overdrive,
    displayName: "Overdrive",
    source: "Crates / Map",
    instant: false,
    durationSeconds: 8,
    healthRestorePercent: 0,
    fireRateMultiplier: 1.3,
    speedMultiplier: 1.2,
    shieldCapacity: 0,
    scoreMultiplier: 1,
  },
  [PowerUpId.MagneticShield]: {
    id: PowerUpId.MagneticShield,
    displayName: "Magnetic Shield",
    source: "Crates / Map",
    instant: false,
    durationSeconds: 6,
    healthRestorePercent: 0,
    fireRateMultiplier: 1,
    speedMultiplier: 1,
    shieldCapacity: 60,
    scoreMultiplier: 1,
  },
  [PowerUpId.Multiplier]: {
    id: PowerUpId.Multiplier,
    displayName: "Multiplier",
    source: "Center of map",
    instant: false,
    durationSeconds: 10,
    healthRestorePercent: 0,
    fireRateMultiplier: 1,
    speedMultiplier: 1,
    shieldCapacity: 0,
    scoreMultiplier: 2,
  },
};

export const REPAIR_HEAL_PERCENT = POWER_UP_STATS[PowerUpId.Repair].healthRestorePercent;
export const OVERDRIVE_DURATION_SECONDS = POWER_UP_STATS[PowerUpId.Overdrive].durationSeconds;
export const MAGNETIC_SHIELD_DURATION_SECONDS =
  POWER_UP_STATS[PowerUpId.MagneticShield].durationSeconds;
export const MULTIPLIER_DURATION_SECONDS = POWER_UP_STATS[PowerUpId.Multiplier].durationSeconds;

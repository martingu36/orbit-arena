import { WeaponId } from "../enums.js";

/**
 * Server-side AI opponents ("bots") that fill quick matches so a lone player
 * never waits in an empty lobby. Bots are regular `PlayerState` entries with
 * `isBot = true`; they feed the same `PlayerInput` pipeline as humans, so they
 * obey every physics/cooldown/heat rule and cannot cheat.
 */
export interface BotConfig {
  /** Seconds a lone human waits in a quick-match lobby before bots join. */
  readonly fillDelaySeconds: number;
  /** Quick matches are topped up with bots to this many participants. */
  readonly fillTargetPlayers: number;
  /** Seconds between full re-plans (target, destination); steering runs every tick. */
  readonly thinkIntervalSeconds: number;
  /** Delay before opening fire on a newly acquired target. */
  readonly reactionSeconds: number;
  /** Max aim rotation speed (rad/s): bots track, they do not snap. */
  readonly aimTurnRateRadiansPerSecond: number;
  /** Std-dev-like amplitude of the slowly drifting aim error (radians). */
  readonly aimNoiseRadians: number;
  /** Seconds between aim-error re-rolls. */
  readonly aimNoiseIntervalSeconds: number;
  /** Fraction of the ideal target lead applied (1 = perfect intercept). */
  readonly leadAccuracy: number;
  /** Bots only pull the trigger while the aim error is inside this cone. */
  readonly fireConeRadians: number;
  /** A new target must be this much closer (ratio) to replace the current one. */
  readonly targetSwitchRatio: number;
  /** Strafe direction flips after a random interval in this range. */
  readonly strafeIntervalSeconds: readonly [number, number];
  /** Strafe weight relative to the approach/retreat component. */
  readonly strafeWeight: number;
  /** Keep this far from the containment wall. */
  readonly wallMargin: number;
  /** Look-ahead distance for obstacle avoidance. */
  readonly avoidLookahead: number;
  /** Extra clearance kept around pillars/crates/barrels. */
  readonly avoidClearance: number;
  /** Below this health fraction the bot disengages and looks for repairs. */
  readonly retreatHealthFraction: number;
  /** Pickups farther than this are ignored. */
  readonly pickupSeekRadius: number;
  /** Seconds ahead an incoming projectile is checked for a dodge. */
  readonly dodgeHorizonSeconds: number;
  /** A dodge commits the strafe direction for at least this long. */
  readonly dodgeCommitSeconds: number;
  /** Laser: stop firing at this heat fraction, resume below the second one. */
  readonly laserHeatStopFraction: number;
  readonly laserHeatResumeFraction: number;
  /** Shoot a plasma barrel when an enemy stands within this fraction of its blast radius. */
  readonly barrelBaitFraction: number;
  /** Moving less than `stuckDistance` for `stuckSeconds` while trying to move = stuck. */
  readonly stuckDistance: number;
  readonly stuckSeconds: number;
  /** Length of the escape run once stuck. */
  readonly escapeSeconds: number;
  /** Arrival distance for wander/pickup destinations. */
  readonly arriveDistance: number;
  /** Wander destinations are picked inside this radius. */
  readonly wanderRadius: number;
  readonly names: readonly string[];
}

export const BOT_CONFIG: BotConfig = {
  fillDelaySeconds: 4,
  fillTargetPlayers: 4,
  thinkIntervalSeconds: 0.25,
  reactionSeconds: 0.35,
  aimTurnRateRadiansPerSecond: 7,
  aimNoiseRadians: 0.05,
  aimNoiseIntervalSeconds: 0.6,
  leadAccuracy: 0.92,
  fireConeRadians: 0.14,
  targetSwitchRatio: 0.65,
  strafeIntervalSeconds: [0.7, 1.9],
  strafeWeight: 0.85,
  wallMargin: 140,
  avoidLookahead: 150,
  avoidClearance: 26,
  retreatHealthFraction: 0.3,
  pickupSeekRadius: 520,
  dodgeHorizonSeconds: 0.45,
  dodgeCommitSeconds: 0.35,
  laserHeatStopFraction: 0.85,
  laserHeatResumeFraction: 0.35,
  barrelBaitFraction: 0.7,
  stuckDistance: 30,
  stuckSeconds: 0.6,
  escapeSeconds: 0.5,
  arriveDistance: 60,
  wanderRadius: 520,
  names: ["Vega", "Rigel", "Atlas", "Nova", "Orion", "Lyra", "Pulsar", "Quasar", "Zenith", "Cygnus"],
};

/** Engagement band per weapon: bots try to hold the distance between min and max. */
export interface BotRange {
  readonly min: number;
  readonly max: number;
}

export const BOT_PREFERRED_RANGE: Readonly<Record<WeaponId, BotRange>> = {
  [WeaponId.BasePistol]: { min: 260, max: 520 },
  [WeaponId.Shotgun]: { min: 70, max: 200 },
  [WeaponId.MachineGun]: { min: 200, max: 440 },
  [WeaponId.SniperRifle]: { min: 520, max: 900 },
  [WeaponId.MissileLauncher]: { min: 300, max: 600 },
  [WeaponId.GrenadeLauncher]: { min: 240, max: 480 },
  [WeaponId.LaserCannon]: { min: 140, max: 280 },
  [WeaponId.CircularSaw]: { min: 0, max: 40 },
};

/** Prefix shown before bot names in lobby lists, leaderboards and the kill feed. */
export const BOT_NAME_TAG = "BOT";

/** Display name with the bot tag, e.g. "BOT Vega". Use everywhere a name is shown. */
export function formatPlayerName(
  player: { readonly name: string; readonly isBot?: boolean } | undefined,
  fallback = "Pilot",
): string {
  const name = player && player.name.trim().length > 0 ? player.name : fallback;
  return player?.isBot ? `${BOT_NAME_TAG} ${name}` : name;
}

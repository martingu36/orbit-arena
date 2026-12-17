import { PowerUpId, SCORING } from "shared";
import type { PlayerState } from "shared";

/** True while the Multiplier power-up (x2 points) is active. */
export function hasScoreMultiplier(player: PlayerState): boolean {
  return player.activePowerUps.has(String(PowerUpId.Multiplier));
}

/** Applies the Multiplier power-up to any points the player earns. */
export function applyMultiplier(player: PlayerState, base: number): number {
  return hasScoreMultiplier(player) ? base * SCORING.multiplierPowerUp : base;
}

/**
 * Points for a kill: `SCORING.kill` plus the progressive streak bonus
 * (+25 per consecutive kill after the first), all doubled by Multiplier.
 * `killStreak` must already include this kill.
 */
export function killPoints(player: PlayerState, killStreak: number): number {
  const streakBonus = Math.max(0, killStreak - 1) * SCORING.killStreakBonusPerKill;
  return applyMultiplier(player, SCORING.kill + streakBonus);
}

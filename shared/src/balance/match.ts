import { GameMode } from "../enums.js";
import { GUN_GAME_SEQUENCE } from "./weapons.js";

export interface ModeRules {
  readonly id: GameMode;
  readonly displayName: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly killLimit: number;
  readonly scoreLimit: number;
  readonly matchDurationSeconds: number;
  readonly suddenDeathSeconds: number;
  readonly friendlyFire: boolean;
}

/** Section 5 baselines. */
export const MODE_RULES: Readonly<Record<GameMode, ModeRules>> = {
  [GameMode.FFA]: {
    id: GameMode.FFA,
    displayName: "Free For All",
    minPlayers: 2,
    maxPlayers: 8,
    killLimit: 20,
    scoreLimit: 2000,
    matchDurationSeconds: 240,
    suddenDeathSeconds: 30,
    friendlyFire: true,
  },
  [GameMode.TDM]: {
    id: GameMode.TDM,
    displayName: "Team Deathmatch",
    minPlayers: 2,
    maxPlayers: 8,
    killLimit: 40,
    scoreLimit: 4000,
    matchDurationSeconds: 240,
    suddenDeathSeconds: 30,
    friendlyFire: false,
  },
  [GameMode.GunGame]: {
    id: GameMode.GunGame,
    displayName: "Gun Game",
    minPlayers: 2,
    maxPlayers: 8,
    killLimit: GUN_GAME_SEQUENCE.length,
    scoreLimit: 0,
    matchDurationSeconds: 240,
    suddenDeathSeconds: 30,
    friendlyFire: true,
  },
};

/** Section 5.2 points table. */
export const SCORING = {
  kill: 100,
  assist: 40,
  destructibleDamage: 20,
  killStreakBonusPerKill: 25,
  multiplierPowerUp: 2,
} as const;

export interface MatchConfig {
  readonly tickRate: number;
  readonly minTickRate: number;
  readonly maxTickRate: number;
  readonly defaultMatchDurationSeconds: number;
  readonly suddenDeathSeconds: number;
  readonly forfeitTimeoutSeconds: number;
  readonly disconnectGracePeriodSeconds: number;
  readonly respawnDelaySeconds: number;
  readonly interpolationDelayMs: number;
  readonly inputHistorySize: number;
  readonly maxInputsPerTick: number;
  readonly quickMatchRoomPrefix: string;
}

export const MATCH_CONFIG: MatchConfig = {
  tickRate: 20,
  minTickRate: 20,
  maxTickRate: 30,
  defaultMatchDurationSeconds: 240,
  suddenDeathSeconds: 30,
  forfeitTimeoutSeconds: 10,
  disconnectGracePeriodSeconds: 3,
  respawnDelaySeconds: 3,
  interpolationDelayMs: 100,
  inputHistorySize: 32,
  maxInputsPerTick: 4,
  quickMatchRoomPrefix: "quick_",
};

export const TIE_BREAKER_ORDER = [
  "totalScore",
  "kda",
  "scoreTimestamp",
  "suddenDeath",
] as const;

export type TieBreakerStep = (typeof TIE_BREAKER_ORDER)[number];

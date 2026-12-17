import { GameMode, TeamId } from "../enums.js";
import { GUN_GAME_SEQUENCE } from "./weapons.js";

export interface ModeRules {
  readonly id: GameMode;
  readonly displayName: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  /** Kills (FFA/TDM) or weapon-tier kills needed (Gun Game). */
  readonly killLimit: number;
  readonly scoreLimit: number;
  readonly matchDurationSeconds: number;
  readonly suddenDeathSeconds: number;
  readonly friendlyFire: boolean;
  readonly usesTeams: boolean;
  /** Target team sizes used by matchmaking/lobby UI (TDM). */
  readonly preferredTeamSizes: readonly number[];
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
    usesTeams: false,
    preferredTeamSizes: [],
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
    usesTeams: true,
    preferredTeamSizes: [3, 4],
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
    usesTeams: false,
    preferredTeamSizes: [],
  },
};

export const TDM_TEAMS = [TeamId.Blue, TeamId.Red] as const;
export type TdmTeamId = (typeof TDM_TEAMS)[number];

/** Section 5.2 points table. */
export const SCORING = {
  kill: 100,
  assist: 40,
  /** Damage dealt within this many seconds before a kill earns an assist. */
  assistWindowSeconds: 5,
  destructibleDamage: 20,
  killStreakBonusPerKill: 25,
  multiplierPowerUp: 2,
} as const;

export const SCORE_EVENTS = {
  PLAYER_KILL: SCORING.kill,
  KILL_ASSIST: SCORING.assist,
  DESTRUCTIBLE_DAMAGE_ASSIST: SCORING.destructibleDamage,
  KILL_STREAK_BONUS_PER_KILL: SCORING.killStreakBonusPerKill,
} as const;

export interface MatchConfig {
  readonly tickRate: number;
  readonly minTickRate: number;
  readonly maxTickRate: number;
  readonly defaultMatchDurationSeconds: number;
  readonly suddenDeathSeconds: number;
  /** Lobby warm-up countdown once the minimum player count is reached. */
  readonly warmupSeconds: number;
  /** 1v1 disconnect forfeit timer. */
  readonly forfeitTimeoutSeconds: number;
  /** >2 players disconnect grace period before removing player. */
  readonly disconnectGracePeriodSeconds: number;
  /** Grace timer when only one active player/team remains. */
  readonly lastPlayerStandingTimeoutSeconds: number;
  readonly respawnDelaySeconds: number;
  readonly interpolationDelayMs: number;
  readonly inputHistorySize: number;
  /** Max queued inputs per player before the oldest are dropped (≈ backlog × tick of extra latency). */
  readonly maxInputBacklog: number;
  readonly quickMatchRoomPrefix: string;
  readonly maxKillFeedEntries: number;
  readonly killFeedLifetimeSeconds: number;
}

export const MATCH_CONFIG: MatchConfig = {
  tickRate: 20,
  minTickRate: 20,
  maxTickRate: 30,
  defaultMatchDurationSeconds: 240,
  suddenDeathSeconds: 30,
  warmupSeconds: 3,
  forfeitTimeoutSeconds: 10,
  disconnectGracePeriodSeconds: 3,
  lastPlayerStandingTimeoutSeconds: 10,
  respawnDelaySeconds: 3,
  interpolationDelayMs: 100,
  inputHistorySize: 32,
  maxInputBacklog: 4,
  quickMatchRoomPrefix: "quick_",
  maxKillFeedEntries: 6,
  killFeedLifetimeSeconds: 3,
};

export const TIE_BREAKER_ORDER = [
  "totalScore",
  "kda",
  "scoreTimestamp",
  "suddenDeath",
] as const;

export type TieBreakerStep = (typeof TIE_BREAKER_ORDER)[number];

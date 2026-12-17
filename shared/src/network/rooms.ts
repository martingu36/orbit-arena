import { MATCH_CONFIG } from "../balance/match.js";
import { ALL_GAME_MODES, GameMode } from "../enums.js";

/**
 * Room / matchmaking protocol shared by the server (room registration), the
 * client (join calls) and the headless QA bots. Never hardcode these names or
 * code rules elsewhere.
 */

/** Generic room used for private (code) rooms; mode is passed as a join option. */
export const ARENA_ROOM_NAME = "arena";

/** Quick-match room name registered for each mode. */
export const QUICK_MATCH_ROOM_NAMES: Readonly<Record<GameMode, string>> = {
  [GameMode.FFA]: `${MATCH_CONFIG.quickMatchRoomPrefix}ffa`,
  [GameMode.TDM]: `${MATCH_CONFIG.quickMatchRoomPrefix}tdm`,
  [GameMode.GunGame]: `${MATCH_CONFIG.quickMatchRoomPrefix}gungame`,
};

export function quickMatchRoomName(mode: GameMode): string {
  return QUICK_MATCH_ROOM_NAMES[mode] ?? QUICK_MATCH_ROOM_NAMES[GameMode.FFA];
}

/** Every room name the server registers. */
export const ALL_ROOM_NAMES: readonly string[] = [
  ARENA_ROOM_NAME,
  ...ALL_GAME_MODES.map((mode) => QUICK_MATCH_ROOM_NAMES[mode]),
];

/** Private room codes double as the Colyseus `roomId`. */
export const ROOM_CODE = {
  /** No 0/O/1/I to avoid ambiguity when read aloud or typed. */
  alphabet: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
  length: 6,
  minLength: 4,
  maxLength: 10,
} as const;

const ROOM_CODE_PATTERN = new RegExp(
  `^[A-Z0-9]{${ROOM_CODE.minLength},${ROOM_CODE.maxLength}}$`,
);

/** Generates a fresh private room code. `random` is injectable for tests. */
export function generateRoomCode(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < ROOM_CODE.length; i += 1) {
    const index = Math.floor(random() * ROOM_CODE.alphabet.length);
    out += ROOM_CODE.alphabet[index] ?? ROOM_CODE.alphabet[0];
  }
  return out;
}

/** Uppercases and strips everything but A-Z/0-9, truncated to the max length. */
export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, ROOM_CODE.maxLength);
}

/** Returns the normalized code, or `null` if it is not a valid room code. */
export function parseRoomCode(raw: unknown): string | null {
  const code = normalizeRoomCode(raw);
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}

/** Accepts a numeric `GameMode` or a name (`ffa`, `tdm`, `gungame`, `gun_game`, `gun-game`). */
export function parseGameMode(raw: unknown): GameMode | null {
  if (typeof raw === "number") {
    return (ALL_GAME_MODES as readonly number[]).includes(raw) ? (raw as GameMode) : null;
  }
  if (typeof raw !== "string") return null;
  switch (raw.trim().toLowerCase()) {
    case "ffa":
      return GameMode.FFA;
    case "tdm":
      return GameMode.TDM;
    case "gungame":
    case "gun_game":
    case "gun-game":
      return GameMode.GunGame;
    default:
      return null;
  }
}

/** Nickname rules applied by the landing form and re-enforced by the server. */
export const PLAYER_NAME = {
  maxLength: 16,
  fallback: "Orbiter",
} as const;

/** Strips control characters, trims and truncates; falls back when empty. */
export function sanitizePlayerName(raw: unknown): string {
  if (typeof raw !== "string") return PLAYER_NAME.fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, PLAYER_NAME.maxLength);
  return cleaned.length > 0 ? cleaned : PLAYER_NAME.fallback;
}

/** Client → server: request a rematch from the results screen. */
export const REMATCH_MESSAGE = "rematch";

/** Server → client informational broadcasts (authoritative data lives in state). */
export const SERVER_BROADCASTS = {
  lobbyWarmup: "lobby-warmup",
  matchStarted: "match-started",
  matchEnded: "match-ended",
  suddenDeath: "sudden-death",
  rematchReady: "rematch-ready",
} as const;

export const ALL_SERVER_BROADCASTS: readonly string[] = Object.values(SERVER_BROADCASTS);

/** Server → single client messages (not broadcast). */
export const SERVER_MESSAGES = {
  /** Sent to an attacker once per tick in which they dealt damage. */
  hitConfirm: "hit-confirm",
} as const;

export interface HitConfirmEntry {
  readonly targetId: string;
  /** Health + shield removed this tick (rounded). */
  readonly amount: number;
  readonly fatal: boolean;
}

export interface HitConfirmMessage {
  readonly hits: readonly HitConfirmEntry[];
}

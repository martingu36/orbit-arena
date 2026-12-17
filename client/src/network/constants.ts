import { PLAYER_NAME } from "shared";

type ViteImportMeta = ImportMeta & {
  readonly env?: { readonly VITE_SERVER_URL?: string };
};

export const DEFAULT_SERVER_URL = (() => {
  const fromEnv = (import.meta as ViteImportMeta).env?.VITE_SERVER_URL;
  return typeof fromEnv === "string" && fromEnv.length > 0
    ? fromEnv
    : "ws://localhost:2567";
})();

export const DEFAULT_PLAYER_NAME = PLAYER_NAME.fallback;

/**
 * Minimum time a room must have been joined before the SDK attempts automatic
 * reconnection after a dropped socket. The SDK default (5000 ms) would skip
 * reconnection for drops right after joining or a match starting, so those
 * players would forfeit even though the server holds their seat for
 * `MATCH_CONFIG.forfeitTimeoutSeconds` / `disconnectGracePeriodSeconds`.
 * Kept above zero to avoid tight reconnect loops if a room rejects us on join.
 */
export const RECONNECT_MIN_UPTIME_MS = 1000;

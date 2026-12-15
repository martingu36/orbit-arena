type ViteImportMeta = ImportMeta & {
  readonly env?: { readonly VITE_SERVER_URL?: string };
};

export const DEFAULT_SERVER_URL = (() => {
  const fromEnv = (import.meta as ViteImportMeta).env?.VITE_SERVER_URL;
  return typeof fromEnv === "string" && fromEnv.length > 0
    ? fromEnv
    : "ws://localhost:2567";
})();

export const DEFAULT_ROOM_NAME = "ffa";
export const QUICK_MATCH_ROOM_NAME = "quick";
export const DEFAULT_PLAYER_NAME = "Orbiter";

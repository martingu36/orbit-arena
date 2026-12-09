import { GameMode } from "shared";
import { FFAMode } from "./ffa.js";
import type { IGameMode } from "./types.js";

export { FFAMode } from "./ffa.js";
export type { IGameMode, WinnerResolution } from "./types.js";

/**
 * Vertical slice: FFA is the only fully implemented mode. TDM and Gun Game
 * have shared contracts but no rule engine yet.
 */
export function createGameMode(mode: GameMode): IGameMode {
  switch (mode) {
    case GameMode.FFA:
      return new FFAMode();

    default:
      throw new Error(
        `Game mode ${mode} is not implemented in the vertical slice.`,
      );
  }
}

import { GameMode } from "shared";
import { FFAMode } from "./ffa.js";
import { TDMode } from "./tdm.js";
import { GunGameMode } from "./gungame.js";
import type { IGameMode } from "./types.js";

export { FFAMode } from "./ffa.js";
export { TDMode } from "./tdm.js";
export { GunGameMode } from "./gungame.js";
export type { IGameMode, WinnerResolution } from "./types.js";

export function createGameMode(mode: GameMode): IGameMode {
  switch (mode) {
    case GameMode.FFA:
      return new FFAMode();
    case GameMode.TDM:
      return new TDMode();
    case GameMode.GunGame:
      return new GunGameMode();
    default:
      return new FFAMode();
  }
}

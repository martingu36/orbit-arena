import { GameMode, parseGameMode } from "shared";
import { ArenaRoom } from "./ArenaRoom.js";

/**
 * Quick-match room: filters by mode and auto-creates if none available.
 * Options carry `mode` so Colyseus filterBy can separate FFA/TDM/GunGame lobbies.
 */
export class QuickMatchRoom extends ArenaRoom {
  static async onAuth(_token: unknown, _req: unknown): Promise<boolean> {
    return true;
  }

  async onCreate(options: unknown): Promise<void> {
    const opts = (typeof options === "object" && options !== null ? options : {}) as Record<string, unknown>;
    await super.onCreate({
      ...opts,
      mode: parseGameMode(opts["mode"]) ?? GameMode.FFA,
    });
  }
}

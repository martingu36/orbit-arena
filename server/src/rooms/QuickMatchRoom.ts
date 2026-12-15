import type { Client } from "@colyseus/core";
import { GameMode } from "shared";
import { ArenaRoom } from "./ArenaRoom.js";

interface QuickMatchOptions {
  readonly name?: string;
  readonly chassis?: number;
  readonly mode?: unknown;
  readonly private?: boolean;
  readonly code?: string;
}

function normalizeMode(raw: unknown): "ffa" | "tdm" | "gungame" {
  if (raw === GameMode.TDM || raw === "tdm") return "tdm";
  if (raw === GameMode.GunGame || raw === "gungame" || raw === "gun_game" || raw === "gun-game") return "gungame";
  return "ffa";
}

function modeId(mode: "ffa" | "tdm" | "gungame"): GameMode {
  switch (mode) {
    case "tdm": return GameMode.TDM;
    case "gungame": return GameMode.GunGame;
    default: return GameMode.FFA;
  }
}

/**
 * Quick-match room: filters by mode and auto-creates if none available.
 * Options carry `mode` so Colyseus filterBy can separate FFA/TDM/GunGame lobbies.
 */
export class QuickMatchRoom extends ArenaRoom {
  static async onAuth(_token: unknown, _req: unknown): Promise<boolean> {
    return true;
  }

  async onCreate(options: unknown): Promise<void> {
    const opts = (typeof options === "object" && options !== null ? options : {}) as QuickMatchOptions;
    const mode = normalizeMode(opts.mode);
    await super.onCreate({
      ...opts,
      mode: modeId(mode),
    });
  }
}

export function makeRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 5; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

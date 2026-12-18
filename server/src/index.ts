import { Server, matchMaker } from "@colyseus/core";
import { env, exit, stderr, stdout } from "node:process";
import {
  ALL_GAME_MODES,
  ALL_ROOM_NAMES,
  ARENA_ROOM_NAME,
  GameMode,
  MATCH_CONFIG,
  QUICK_MATCH_ROOM_NAMES,
  generateRoomCode,
  parseGameMode,
} from "shared";
import { ArenaRoom } from "./rooms/ArenaRoom.js";
import { QuickMatchRoom } from "./rooms/QuickMatchRoom.js";

const DEFAULT_PORT = 2567;
const parsedPort = Number.parseInt(env["PORT"] ?? "", 10);
const port = Number.isFinite(parsedPort) ? parsedPort : DEFAULT_PORT;

const gameServer = new Server({
  express: (app) => {
    app.get("/health", (_request, response) => {
      response.json({
        ok: true,
        game: "orbit-arena",
        modes: ALL_GAME_MODES,
        tickRate: MATCH_CONFIG.tickRate,
      });
    });

    app.get("/", (_request, response) => {
      response.json({
        name: "Orbit Arena server",
        rooms: ALL_ROOM_NAMES,
        websocket: true,
      });
    });

    // Private room creation endpoint (returns room code/id).
    app.post("/rooms/private/:mode", async (request, response) => {
      try {
        const mode = parseGameMode(request.params["mode"]) ?? GameMode.FFA;
        const room = await matchMaker.createRoom(ARENA_ROOM_NAME, {
          mode,
          code: generateRoomCode(),
          private: true,
        });
        response.json({ roomId: room.roomId, mode });
      } catch (error) {
        response.status(400).json({ error: String(error) });
      }
    });
  },
});

// Generic room (used for private/code joins with explicit mode option).
gameServer.define(ARENA_ROOM_NAME, ArenaRoom).enableRealtimeListing();

// Quick match rooms per mode (automatic matchmaking).
for (const mode of ALL_GAME_MODES) {
  gameServer
    .define(QUICK_MATCH_ROOM_NAMES[mode], QuickMatchRoom)
    // Players who switched bots off never land in a bot-filled lobby (and vice versa).
    .filterBy(["mode", "fillBots"])
    .enableRealtimeListing();
}

async function main(): Promise<void> {
  await gameServer.listen(port);
  stdout.write(
    `Orbit Arena server listening on ws://localhost:${port} (${MATCH_CONFIG.tickRate} Hz)\n`,
  );
}

main().catch((error: unknown) => {
  stderr.write(`Failed to start Orbit Arena server: ${String(error)}\n`);
  exit(1);
});

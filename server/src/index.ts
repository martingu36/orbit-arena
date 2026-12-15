import { Server, matchMaker } from "@colyseus/core";
import { env, exit, stderr, stdout } from "node:process";
import { ALL_GAME_MODES, GameMode, MATCH_CONFIG } from "shared";
import { ArenaRoom } from "./rooms/ArenaRoom.js";
import { QuickMatchRoom, makeRoomCode } from "./rooms/QuickMatchRoom.js";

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
        rooms: ["arena", "quick_ffa", "quick_tdm", "quick_gungame"],
        websocket: true,
      });
    });

    // Private room creation endpoint (returns room code/id).
    app.post("/rooms/private/:mode", async (request, response) => {
      try {
        const mode = parseModeParam(request.params["mode"]);
        const room = await matchMaker.createRoom("arena", {
          mode,
          code: makeRoomCode(),
          private: true,
        });
        response.json({ roomId: room.roomId, mode });
      } catch (error) {
        response.status(400).json({ error: String(error) });
      }
    });
  },
});

function parseModeParam(raw: string | undefined): GameMode {
  switch ((raw ?? "").toLowerCase()) {
    case "tdm":
      return GameMode.TDM;
    case "gungame":
    case "gun_game":
    case "gun-game":
      return GameMode.GunGame;
    case "ffa":
    default:
      return GameMode.FFA;
  }
}

// Generic room (used for private/code joins with explicit mode option).
gameServer.define("arena", ArenaRoom).enableRealtimeListing();

// Quick match rooms per mode (automatic matchmaking).
gameServer
  .define("quick_ffa", QuickMatchRoom)
  .filterBy(["mode"])
  .enableRealtimeListing();
gameServer
  .define("quick_tdm", QuickMatchRoom)
  .filterBy(["mode"])
  .enableRealtimeListing();
gameServer
  .define("quick_gungame", QuickMatchRoom)
  .filterBy(["mode"])
  .enableRealtimeListing();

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

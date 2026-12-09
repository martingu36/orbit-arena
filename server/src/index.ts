import { Server } from "@colyseus/core";
import { env, exit, stderr, stdout } from "node:process";
import { MATCH_CONFIG } from "shared";
import { FFARoom } from "./rooms/FFARoom.js";

const DEFAULT_PORT = 2567;
const parsedPort = Number.parseInt(env["PORT"] ?? "", 10);
const port = Number.isFinite(parsedPort) ? parsedPort : DEFAULT_PORT;

const gameServer = new Server({
  express: (app) => {
    app.get("/health", (_request, response) => {
      response.json({
        ok: true,
        game: "orbit-arena",
        mode: "ffa",
        tickRate: MATCH_CONFIG.tickRate,
      });
    });

    app.get("/", (_request, response) => {
      response.json({
        name: "Orbit Arena server",
        rooms: ["ffa", "quick_ffa"],
        websocket: true,
      });
    });
  },
});

gameServer.define("ffa", FFARoom);
gameServer.define("quick_ffa", FFARoom);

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

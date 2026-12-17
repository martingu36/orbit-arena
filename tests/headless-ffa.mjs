// Headless vertical-slice verification for Orbit Arena.
//
// Boots two SDK clients against a running FFA server, waits for the match to
// become Active, sends one movement input, and asserts that the authoritative
// state is being stepped and synchronized back to the clients.
//
// Usage: node tests/headless-ffa.mjs [ws://localhost:2567]

import { Client } from "@colyseus/sdk";
import { GameMode, INPUT_MESSAGE, MatchPhase, quickMatchRoomName } from "shared";

const ENDPOINT = process.argv[2] || process.env.ORBIT_SERVER_URL || "ws://localhost:2567";
const ROOM_NAME = quickMatchRoomName(GameMode.FFA);
const TIMEOUT_MS = 15000;

function log(...args) {
  console.log("[headless-ffa]", ...args);
}

function fail(message) {
  console.error("[headless-ffa] FAIL:", message);
  process.exit(1);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, label, timeoutMs = TIMEOUT_MS) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await delay(50);
  }
  fail(`timed out waiting for ${label}`);
}

function playersOf(room) {
  return room?.state?.players ?? null;
}

function playerOf(room, sessionId) {
  const players = playersOf(room);
  if (!players) return null;
  return typeof players.get === "function"
    ? players.get(sessionId)
    : (players[sessionId] ?? null);
}

async function connect(name, chassis) {
  const client = new Client(ENDPOINT);
  const room = await client.joinOrCreate(ROOM_NAME, { name, chassis, mode: GameMode.FFA });
  log(`joined ${ROOM_NAME} as ${name} (session ${room.sessionId})`);
  return { client, room };
}

let first = null;
let second = null;

try {
  first = await connect("HeadlessAlpha", 0);

  await waitFor(
    () => playerOf(first.room, first.room.sessionId) != null,
    "local player to appear in state",
  );

  second = await connect("HeadlessBravo", 1);

  await waitFor(
    () => (playersOf(second.room)?.size ?? 0) === 2,
    "both players to be present",
  );

  await waitFor(
    () => first.room.state?.phase === MatchPhase.Active,
    "match phase to become Active",
  );
  log("match is Active");

  const startTick = first.room.state.tick;
  await delay(300);
  if (first.room.state.tick <= startTick) {
    fail(`server tick did not advance (still ${first.room.state.tick})`);
  }
  log(`server tick advanced ${startTick} -> ${first.room.state.tick}`);

  const alphaBefore = playerOf(first.room, first.room.sessionId);
  if (!alphaBefore) fail("alpha player missing from state before input");
  const beforeX = alphaBefore.x;
  const beforeY = alphaBefore.y;

  first.room.send(INPUT_MESSAGE, {
    seq: 1,
    moveX: 1,
    moveY: 0,
    aimAngle: 0,
    isFiring: false,
    useSkill: false,
  });

  await waitFor(() => {
    const p = playerOf(first.room, first.room.sessionId);
    if (!p) return false;
    return Math.hypot(p.x - beforeX, p.y - beforeY) > 5;
  }, "player position to change after movement input");

  const alphaAfter = playerOf(first.room, first.room.sessionId);
  log(
    `alpha moved (${beforeX.toFixed(1)}, ${beforeY.toFixed(1)}) -> ` +
      `(${alphaAfter.x.toFixed(1)}, ${alphaAfter.y.toFixed(1)})`,
  );

  log("PASS: 2 clients joined, match Active, tick advancing, input applied");
  process.exitCode = 0;
} catch (error) {
  console.error("[headless-ffa] FAIL:", error?.message ?? error);
  process.exitCode = 1;
} finally {
  try {
    await first?.room.leave(true);
  } catch {}
  try {
    await second?.room.leave(true);
  } catch {}
  await delay(100);
  process.exit(process.exitCode ?? 0);
}

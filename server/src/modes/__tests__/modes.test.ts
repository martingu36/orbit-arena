import assert from "node:assert/strict";
import test from "node:test";
import { GameMode, GUN_GAME_SEQUENCE, MODE_RULES, PlayerState, GameState, STARTING_WEAPON_ID, TeamId } from "shared";
import { GunGameMode } from "../gungame.js";
import { FFAMode } from "../ffa.js";
import { TDMode } from "../tdm.js";

function makeState(mode: GameMode): GameState {
  const state = new GameState();
  state.mode = mode;
  return state;
}

function addPlayer(state: GameState, id: string, team: TeamId = TeamId.None): PlayerState {
  const p = new PlayerState();
  p.id = id;
  p.name = id;
  p.team = team;
  p.equippedWeapon = STARTING_WEAPON_ID;
  p.weaponSockets.push(STARTING_WEAPON_ID);
  state.players.set(id, p);
  return p;
}

test("Gun Game progresses weapon on each kill and wins on final-weapon kill", () => {
  const mode = new GunGameMode();
  const state = makeState(GameMode.GunGame);
  mode.configure(state);
  const killer = addPlayer(state, "k");
  const victim = addPlayer(state, "v");

  for (let i = 0; i < GUN_GAME_SEQUENCE.length - 1; i += 1) {
    mode.recordElimination(state, "k", "v", []);
    assert.equal(killer.gunGameLevel, i + 1);
    assert.equal(killer.equippedWeapon, GUN_GAME_SEQUENCE[i + 1]);
  }

  // Next kill is with the final weapon -> should mark win.
  const finalLevelBefore = killer.gunGameLevel;
  assert.equal(finalLevelBefore, GUN_GAME_SEQUENCE.length - 1);
  mode.recordElimination(state, "k", "v", []);
  assert.equal(mode.reachedLimit(state), true);
  const resolution = mode.resolveWinner(state);
  assert.equal(resolution.kind, "winner");
  if (resolution.kind === "winner") {
    assert.equal(resolution.winnerId, "k");
  }
  assert.equal(MODE_RULES[GameMode.GunGame].killLimit, GUN_GAME_SEQUENCE.length);
});

test("TDM friendly fire gives no score/kill credit and mode uses teams", () => {
  const mode = new TDMode();
  const state = makeState(GameMode.TDM);
  mode.configure(state);
  const blue1 = addPlayer(state, "b1", TeamId.Blue);
  const blue2 = addPlayer(state, "b2", TeamId.Blue);
  addPlayer(state, "r1", TeamId.Red);

  mode.recordElimination(state, "b1", "b2", []);

  assert.equal(blue1.kills, 0);
  assert.equal(blue1.score, 0);
  assert.equal(blue2.deaths, 1);
  assert.equal(MODE_RULES[GameMode.TDM].friendlyFire, false);
});

test("TDM team score limit resolves to winning team", () => {
  const mode = new TDMode();
  const state = makeState(GameMode.TDM);
  mode.configure(state);
  const blue = addPlayer(state, "b1", TeamId.Blue);
  const red = addPlayer(state, "r1", TeamId.Red);
  blue.score = MODE_RULES[GameMode.TDM].scoreLimit;
  blue.kills = 10;
  red.score = 100;
  const res = mode.resolveWinner(state);
  assert.equal(res.kind, "winner");
  if (res.kind === "winner") {
    assert.equal(res.winnerTeam, TeamId.Blue);
  }
});

test("FFA tie-breaker falls back to earlier lastScoreTick", () => {
  const mode = new FFAMode();
  const state = makeState(GameMode.FFA);
  mode.configure(state);
  const a = addPlayer(state, "a");
  const b = addPlayer(state, "b");
  a.score = 500; b.score = 500;
  a.kills = 5; b.kills = 5;
  a.deaths = 2; b.deaths = 2;
  a.assists = 1; b.assists = 1;
  a.lastScoreTick = 10;
  b.lastScoreTick = 20;
  const res = mode.resolveWinner(state);
  assert.equal(res.kind, "winner");
  if (res.kind === "winner") {
    assert.equal(res.winnerId, "a");
  }
});

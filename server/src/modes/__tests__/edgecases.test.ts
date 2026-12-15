import assert from "node:assert/strict";
import test from "node:test";
import { GameMode, GameState, MODE_RULES, MatchPhase, PlayerState, TeamId } from "shared";
import { createGameMode } from "../index.js";

test("FFA exact tie returns tie (sudden death trigger condition)", () => {
  const mode = createGameMode(GameMode.FFA);
  const state = new GameState();
  state.mode = GameMode.FFA;
  mode.configure(state);
  const a = new PlayerState(); a.id = "a"; a.score = 100; a.kills = 1; a.lastScoreTick = 5; state.players.set("a", a);
  const b = new PlayerState(); b.id = "b"; b.score = 100; b.kills = 1; b.lastScoreTick = 5; state.players.set("b", b);
  const res = mode.resolveWinner(state);
  assert.equal(res.kind, "tie");
});

test("1v1 forfeit constant is 10s and disconnect grace is 3s (>2 players)", async () => {
  // Contract-level edge case values used by ArenaRoom.
  assert.equal(MODE_RULES[GameMode.FFA].minPlayers, 2);
  const { MATCH_CONFIG } = await import("shared");
  assert.equal(MATCH_CONFIG.forfeitTimeoutSeconds, 10);
  assert.equal(MATCH_CONFIG.disconnectGracePeriodSeconds, 3);
  assert.equal(MATCH_CONFIG.lastPlayerStandingTimeoutSeconds, 10);
});

test("TDM ranking gives winner by team totals not individual", () => {
  const mode = createGameMode(GameMode.TDM);
  const state = new GameState();
  state.mode = GameMode.TDM;
  mode.configure(state);
  const b1 = new PlayerState(); b1.id = "b1"; b1.team = TeamId.Blue; b1.score = 100; b1.kills = 1; b1.lastScoreTick = 1; state.players.set(b1.id, b1);
  const b2 = new PlayerState(); b2.id = "b2"; b2.team = TeamId.Blue; b2.score = 100; b2.kills = 1; b2.lastScoreTick = 2; state.players.set(b2.id, b2);
  const r1 = new PlayerState(); r1.id = "r1"; r1.team = TeamId.Red; r1.score = 150; r1.kills = 2; r1.lastScoreTick = 1; state.players.set(r1.id, r1);
  const res = mode.resolveWinner(state);
  assert.equal(res.kind, "winner");
  if (res.kind === "winner") {
    assert.equal(res.winnerTeam, TeamId.Blue);
  }
});

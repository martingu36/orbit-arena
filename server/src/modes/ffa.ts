import { GameMode, MODE_RULES, SCORING } from "shared";
import type { GameState, PlayerState } from "shared";
import type { IGameMode, WinnerResolution } from "./types.js";

/**
 * Free-For-All rule engine.
 *
 * A kill is worth `SCORING.kill` (100) plus the progressive kill-streak
 * bonus (25 per consecutive kill after the first). Deaths and streaks are
 * tracked here; the room is responsible for the actual respawn/physics reset.
 */
export class FFAMode implements IGameMode {
  readonly mode = GameMode.FFA;

  private readonly lastScoreAt = new Map<string, number>();
  private actionCounter = 0;

  configure(state: GameState): void {
    const rules = MODE_RULES[GameMode.FFA];

    state.killLimit = rules.killLimit;
    state.scoreLimit = rules.scoreLimit;
    state.timeRemainingSeconds = rules.matchDurationSeconds;

    this.lastScoreAt.clear();
    this.actionCounter = 0;
  }

  recordElimination(
    state: GameState,
    killerId: string,
    victimId: string,
    assistedBy: readonly string[],
  ): void {
    const victim = state.players.get(victimId);
    if (victim) {
      victim.deaths += 1;
      victim.killStreak = 0;
    }

    const killer = state.players.get(killerId);
    if (killer && killer.id !== victimId) {
      killer.kills += 1;
      killer.killStreak += 1;
      killer.score += this.killPoints(killer.killStreak);
      this.markScore(killerId);
    }

    for (const assistantId of assistedBy) {
      if (assistantId === killerId || assistantId === victimId) {
        continue;
      }

      const assistant = state.players.get(assistantId);
      if (!assistant) {
        continue;
      }

      assistant.assists += 1;
      assistant.score += SCORING.assist;
      this.markScore(assistantId);
    }
  }

  recordDestructibleScore(state: GameState, sourcePlayerId: string): void {
    const source = state.players.get(sourcePlayerId);
    if (!source) {
      return;
    }

    source.score += SCORING.destructibleDamage;
    this.markScore(sourcePlayerId);
  }

  reachedLimit(state: GameState): boolean {
    for (const [, player] of state.players) {
      if (player.kills >= state.killLimit) {
        return true;
      }

      if (state.scoreLimit > 0 && player.score >= state.scoreLimit) {
        return true;
      }
    }

    return false;
  }

  rankPlayers(state: GameState): readonly PlayerState[] {
    return Array.from(state.players.values()).sort((a, b) => {
      if (a.score !== b.score) {
        return b.score - a.score;
      }

      if (a.kills !== b.kills) {
        return b.kills - a.kills;
      }

      if (a.deaths !== b.deaths) {
        return a.deaths - b.deaths;
      }

      if (a.assists !== b.assists) {
        return b.assists - a.assists;
      }

      return this.scoreTimestamp(a.id) - this.scoreTimestamp(b.id);
    });
  }

  resolveWinner(state: GameState): WinnerResolution {
    const ranked = this.rankPlayers(state);
    const first = ranked[0];

    if (!first) {
      return { kind: "none" };
    }

    const second = ranked[1];
    if (second && this.isExactTie(first, second)) {
      return { kind: "tie" };
    }

    return { kind: "winner", winnerId: first.id };
  }

  private killPoints(killStreak: number): number {
    const streakBonus =
      Math.max(0, killStreak - 1) * SCORING.killStreakBonusPerKill;

    return SCORING.kill + streakBonus;
  }

  private markScore(playerId: string): void {
    this.actionCounter += 1;
    this.lastScoreAt.set(playerId, this.actionCounter);
  }

  private isExactTie(a: PlayerState, b: PlayerState): boolean {
    return (
      a.score === b.score &&
      a.kills === b.kills &&
      a.deaths === b.deaths &&
      a.assists === b.assists &&
      this.scoreTimestamp(a.id) === this.scoreTimestamp(b.id)
    );
  }

  private scoreTimestamp(playerId: string): number {
    return this.lastScoreAt.get(playerId) ?? Number.MAX_SAFE_INTEGER;
  }
}

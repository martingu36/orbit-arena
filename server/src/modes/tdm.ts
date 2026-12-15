import { SCORING, TEAM_IDS } from "shared";
import type { GameState, PlayerState, TeamId } from "shared";
import { MODE_RULES } from "shared";
import { GameMode } from "shared";
import type { IGameMode, WinnerResolution } from "./types.js";

export class TDMode implements IGameMode {
  readonly mode = GameMode.TDM;

  configure(state: GameState): void {
    const rules = MODE_RULES[GameMode.TDM];
    state.killLimit = rules.killLimit;
    state.scoreLimit = rules.scoreLimit;
    state.timeRemainingSeconds = rules.matchDurationSeconds;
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
    const isFriendly = !!(
      killer &&
      victim &&
      killer.id !== victim.id &&
      killer.team !== 0 &&
      killer.team === victim.team
    );

    if (killer && killer.id !== victimId && !isFriendly) {
      killer.kills += 1;
      killer.killStreak += 1;
      killer.score += this.killPoints(killer.killStreak, killer);
      killer.lastScoreTick = state.tick;
    }

    for (const assistantId of assistedBy) {
      if (assistantId === killerId || assistantId === victimId) {
        continue;
      }
      const assistant = state.players.get(assistantId);
      if (!assistant || isFriendly) {
        continue;
      }
      // no friendly assist credit
      if (killer && assistant.team !== 0 && assistant.team === killer.team) {
        assistant.assists += 1;
        assistant.score += this.applyMultiplier(assistant, SCORING.assist);
        assistant.lastScoreTick = state.tick;
      } else if (!killer) {
        // ignore
      }
    }
  }

  recordDestructibleScore(state: GameState, sourcePlayerId: string): void {
    const source = state.players.get(sourcePlayerId);
    if (!source) {
      return;
    }
    source.score += this.applyMultiplier(source, SCORING.destructibleDamage);
    source.lastScoreTick = state.tick;
  }

  reachedLimit(state: GameState): boolean {
    for (const team of TEAM_IDS) {
      const totals = this.teamTotals(state, team);
      if (totals.kills >= state.killLimit) {
        return true;
      }
      if (state.scoreLimit > 0 && totals.score >= state.scoreLimit) {
        return true;
      }
    }
    return false;
  }

  rankPlayers(state: GameState): readonly PlayerState[] {
    return Array.from(state.players.values()).sort((a, b) => this.compare(a, b));
  }

  resolveWinner(state: GameState): WinnerResolution {
    const rankedTeams = TEAM_IDS.map((team) => ({
      team,
      ...this.teamTotals(state, team),
      lastScoreTick: this.teamLastScoreTick(state, team),
    })).sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      if (a.kills !== b.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      if (a.assists !== b.assists) return b.assists - a.assists;
      return a.lastScoreTick - b.lastScoreTick;
    });

    const first = rankedTeams[0];
    const second = rankedTeams[1];
    if (!first) {
      return { kind: "none" };
    }
    if (
      second &&
      first.score === second.score &&
      first.kills === second.kills &&
      first.deaths === second.deaths &&
      first.assists === second.assists &&
      first.lastScoreTick === second.lastScoreTick
    ) {
      return { kind: "tie" };
    }
    return { kind: "winner", winnerId: "", winnerTeam: first.team };
  }

  private teamTotals(state: GameState, team: TeamId): { kills: number; deaths: number; assists: number; score: number } {
    let kills = 0;
    let deaths = 0;
    let assists = 0;
    let score = 0;
    for (const player of state.players.values()) {
      if (player.team !== team) continue;
      kills += player.kills;
      deaths += player.deaths;
      assists += player.assists;
      score += player.score;
    }
    return { kills, deaths, assists, score };
  }

  private teamLastScoreTick(state: GameState, team: TeamId): number {
    let tick = Number.MAX_SAFE_INTEGER;
    for (const player of state.players.values()) {
      if (player.team !== team) continue;
      const t = player.lastScoreTick > 0 ? player.lastScoreTick : Number.MAX_SAFE_INTEGER;
      if (t < tick) tick = t;
    }
    return tick;
  }

  private killPoints(killStreak: number, player: PlayerState): number {
    const streakBonus = Math.max(0, killStreak - 1) * SCORING.killStreakBonusPerKill;
    return this.applyMultiplier(player, SCORING.kill + streakBonus);
  }

  private applyMultiplier(player: PlayerState, base: number): number {
    const multEntry = (player.activePowerUps as unknown as { get?: (k: string) => { value: number } | undefined })?.get?.("3");
    const factor = (multEntry?.value ?? 0) > 1 ? SCORING.multiplierPowerUp : 1;
    return base * factor;
  }

  private compare(a: PlayerState, b: PlayerState): number {
    if (a.score !== b.score) return b.score - a.score;
    if (a.kills !== b.kills) return b.kills - a.kills;
    if (a.deaths !== b.deaths) return a.deaths - b.deaths;
    if (a.assists !== b.assists) return b.assists - a.assists;
    const at = a.lastScoreTick > 0 ? a.lastScoreTick : Number.MAX_SAFE_INTEGER;
    const bt = b.lastScoreTick > 0 ? b.lastScoreTick : Number.MAX_SAFE_INTEGER;
    return at - bt;
  }
}

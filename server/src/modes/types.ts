import type { GameMode, GameState, PlayerState, TeamId } from "shared";

export type WinnerResolution =
  | { readonly kind: "winner"; readonly winnerId: string; readonly winnerTeam?: TeamId }
  | { readonly kind: "tie" }
  | { readonly kind: "none" };

/**
 * Game-mode rule engine. Physics owns simulation; this layer owns scoring,
 * win conditions and any mode-specific progression. The room forwards physics
 * events to the active mode after every simulation tick.
 */
export interface IGameMode {
  readonly mode: GameMode;

  /** Applies the shared `MODE_RULES` limits/duration to the room state. */
  configure(state: GameState): void;

  recordElimination(
    state: GameState,
    killerId: string,
    victimId: string,
    assistedBy: readonly string[],
  ): void;

  recordDestructibleScore(state: GameState, sourcePlayerId: string): void;

  /** True when any player/team has reached the configured kill/score limit. */
  reachedLimit(state: GameState): boolean;

  /** Ranking order: mode-specific (score/K/D/A/lastScoreTick). */
  rankPlayers(state: GameState): readonly PlayerState[];

  resolveWinner(state: GameState): WinnerResolution;
}

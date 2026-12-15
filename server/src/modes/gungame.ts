import { GUN_GAME_SEQUENCE, GameMode, MODE_RULES, SCORING } from "shared";
import type { GameState, PlayerState, WeaponId } from "shared";
import type { IGameMode, WinnerResolution } from "./types.js";

/**
 * Gun Game: each kill advances the killer one weapon tier. First player to
 * score a kill with the final weapon wins immediately.
 */
export class GunGameMode implements IGameMode {
  readonly mode = GameMode.GunGame;

  configure(state: GameState): void {
    const rules = MODE_RULES[GameMode.GunGame];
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
    if (killer && killer.id !== victimId) {
      const wasFinalWeaponKill = this.isFinalTier(killer.gunGameLevel);
      killer.kills += 1;
      killer.killStreak += 1;
      killer.score += this.killPoints(killer.killStreak, killer);
      killer.lastScoreTick = state.tick;

      if (!wasFinalWeaponKill) {
        killer.gunGameLevel = Math.min(
          killer.gunGameLevel + 1,
          GUN_GAME_SEQUENCE.length - 1,
        );
        this.syncWeaponToLevel(killer);
      } else {
        // Sentinel: scored a kill on the final weapon.
        killer.gunGameLevel = GUN_GAME_SEQUENCE.length;
      }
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
      assistant.score += this.applyMultiplier(assistant, SCORING.assist);
      assistant.lastScoreTick = state.tick;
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
    for (const player of state.players.values()) {
      if (player.gunGameLevel >= GUN_GAME_SEQUENCE.length) {
        return true;
      }
    }
    return false;
  }

  rankPlayers(state: GameState): readonly PlayerState[] {
    return Array.from(state.players.values()).sort((a, b) => {
      if (a.gunGameLevel !== b.gunGameLevel) return b.gunGameLevel - a.gunGameLevel;
      if (a.score !== b.score) return b.score - a.score;
      if (a.kills !== b.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      if (a.assists !== b.assists) return b.assists - a.assists;
      const at = a.lastScoreTick > 0 ? a.lastScoreTick : Number.MAX_SAFE_INTEGER;
      const bt = b.lastScoreTick > 0 ? b.lastScoreTick : Number.MAX_SAFE_INTEGER;
      return at - bt;
    });
  }

  resolveWinner(state: GameState): WinnerResolution {
    const ranked = this.rankPlayers(state);
    const first = ranked[0];
    if (!first) {
      return { kind: "none" };
    }
    const second = ranked[1];
    if (
      second &&
      first.gunGameLevel === second.gunGameLevel &&
      first.score === second.score &&
      first.kills === second.kills &&
      first.deaths === second.deaths &&
      first.assists === second.assists &&
      ((first.lastScoreTick > 0 ? first.lastScoreTick : Number.MAX_SAFE_INTEGER) ===
        (second.lastScoreTick > 0 ? second.lastScoreTick : Number.MAX_SAFE_INTEGER))
    ) {
      return { kind: "tie" };
    }
    return { kind: "winner", winnerId: first.id };
  }

  weaponForLevel(level: number): WeaponId {
    const clamped = Math.max(0, Math.min(level, GUN_GAME_SEQUENCE.length - 1));
    return GUN_GAME_SEQUENCE[clamped]!;
  }

  private syncWeaponToLevel(player: PlayerState): void {
    const weapon = this.weaponForLevel(player.gunGameLevel);
    player.equippedWeapon = weapon;
    for (let i = 0; i < player.weaponSockets.length; i += 1) {
      player.weaponSockets[i] = weapon;
    }
  }

  private isFinalTier(level: number): boolean {
    return level >= GUN_GAME_SEQUENCE.length - 1;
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
}

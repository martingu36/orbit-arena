import { CHASSIS_STATS, ChassisId, GameMode, MatchPhase, MODE_RULES } from "shared";
import type { GameState, PlayerState } from "shared";
import { clamp, clear, el, formatClock } from "./dom";
import type { SessionSnapshot } from "./session";

export interface HudView {
  element: HTMLElement;
  update(snapshot: SessionSnapshot): void;
  setVisible(visible: boolean): void;
}

const PHASE_LABEL: Record<MatchPhase, string> = {
  [MatchPhase.Waiting]: "Waiting",
  [MatchPhase.Warmup]: "Warmup",
  [MatchPhase.Active]: "Active",
  [MatchPhase.SuddenDeath]: "Sudden death",
  [MatchPhase.Results]: "Results",
};

const MODE_LABEL: Record<GameMode, string> = {
  [GameMode.FFA]: "FFA",
  [GameMode.TDM]: "TDM",
  [GameMode.GunGame]: "Gun Game",
};

function modeLabelFor(mode: number): string {
  return MODE_LABEL[mode as GameMode] ?? "FFA";
}

function phaseLabelFor(phase: number): string {
  return PHASE_LABEL[phase as MatchPhase] ?? "Active";
}

function rulesFor(mode: number) {
  return MODE_RULES[mode as GameMode];
}

function chassisName(chassis: number): string {
  return CHASSIS_STATS[chassis as ChassisId]?.displayName ?? "Standard";
}

function sortedPlayers(state: GameState): PlayerState[] {
  const players: PlayerState[] = [];
  state.players.forEach((player) => players.push(player));
  return players.sort(
    (a, b) =>
      b.score - a.score ||
      b.kills - a.kills ||
      a.deaths - b.deaths ||
      a.name.localeCompare(b.name),
  );
}

function findLocalPlayer(state: GameState, sessionId: string): PlayerState | undefined {
  if (!sessionId) return undefined;
  return state.players.get(sessionId);
}

function createLeaderboardRow(
  player: PlayerState,
  rank: number,
  local: boolean,
): HTMLElement {
  const row = el(
    "div",
    "leaderboard-row grid grid-cols-[1.3rem_1fr_2rem_3.6rem] items-center gap-1 rounded-md px-2 py-1 text-[0.68rem]",
  );
  if (local) row.classList.add("is-local");
  if (!player.connected) row.classList.add("is-out");

  const rankNode = el(
    "span",
    `font-mono font-bold ${rank === 1 ? "text-gold-300" : "text-slate-500"}`,
    String(rank),
  );
  const name = el(
    "span",
    `truncate font-semibold ${local ? "text-ion-200" : "text-slate-200"}`,
    player.name || "Pilot",
  );
  name.title = player.name || "Pilot";
  const kills = el("span", "text-right font-mono font-bold text-ion-300", String(player.kills));
  const score = el("span", "text-right font-mono font-bold text-white", String(player.score));

  row.append(rankNode, name, kills, score);
  return row;
}

export function createHudView(): HudView {
  const root = el("div", "absolute inset-0 z-10 hidden");

  const timerWrap = el("div", "absolute left-1/2 top-4 -translate-x-1/2");
  const timerCard = el(
    "div",
    "hud-panel scanlines relative min-w-[10.5rem] rounded-2xl px-6 py-2.5 text-center",
  );
  const timerMeta = el(
    "div",
    "flex items-center justify-center gap-2 text-[0.58rem] font-bold uppercase tracking-[0.28em] text-ion-200",
  );
  const modeLabel = el("span", "", "FFA");
  const phaseLabel = el("span", "text-slate-500", "Warmup");
  timerMeta.append(modeLabel, el("span", "text-slate-600", "·"), phaseLabel);

  const timerText = el(
    "div",
    "mt-0.5 font-mono text-3xl font-black tracking-[0.12em] text-white",
    "00:00",
  );
  timerCard.append(timerMeta, timerText);

  const waitingChip = el(
    "div",
    "waiting-chip mx-auto mt-2 hidden w-fit rounded-full border border-gold-400/25 bg-gold-400/10 px-3 py-1 text-[0.6rem] font-bold uppercase tracking-[0.22em] text-gold-200",
    "Waiting for rivals…",
  );
  timerWrap.append(timerCard, waitingChip);

  const leaderboard = el(
    "section",
    "hud-panel absolute right-4 top-4 w-[15.5rem] max-w-[calc(100vw-2rem)] rounded-2xl px-3 py-2.5",
  );
  const leaderboardHeader = el("div", "flex items-center justify-between px-1 pb-2");
  leaderboardHeader.append(
    el("span", "text-[0.6rem] font-bold uppercase tracking-[0.24em] text-ion-200", "Top pilots"),
    el("span", "rounded-full bg-white/5 px-2 py-0.5 font-mono text-[0.6rem] text-slate-400", "0/8"),
  );
  const playerCount = leaderboardHeader.lastElementChild as HTMLElement;

  const leaderboardTitles = el(
    "div",
    "grid grid-cols-[1.3rem_1fr_2rem_3.6rem] gap-1 border-b border-white/5 px-2 pb-1 text-[0.52rem] font-bold uppercase tracking-[0.18em] text-slate-600",
  );
  leaderboardTitles.append(
    el("span", "", "#"),
    el("span", "", "Pilot"),
    el("span", "text-right", "K"),
    el("span", "text-right", "Score"),
  );
  const leaderboardRows = el("div", "mt-1 space-y-1");
  leaderboard.append(leaderboardHeader, leaderboardTitles, leaderboardRows);

  const vitals = el(
    "section",
    "hud-panel absolute bottom-5 left-5 w-[19rem] max-w-[calc(100vw-2.5rem)] rounded-2xl px-4 py-3",
  );
  const vitalsHeader = el("div", "flex items-end justify-between gap-3");
  const identity = el("div", "min-w-0");
  const callsign = el("p", "truncate text-sm font-black uppercase tracking-[0.12em] text-white", "Pilot");
  const chassis = el(
    "p",
    "mt-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-slate-500",
    "Standard",
  );
  identity.append(callsign, chassis);
  const healthText = el("p", "shrink-0 font-mono text-sm font-black text-ion-200", "0 / 0");
  vitalsHeader.append(identity, healthText);

  const healthTrack = el(
    "div",
    "health-track mt-2 h-3 overflow-hidden rounded-full border border-white/10",
  );
  const healthFill = el("div", "health-fill h-full w-full rounded-full");
  healthTrack.append(healthFill);

  const shieldRow = el("div", "mt-1.5 hidden items-center gap-2");
  shieldRow.append(
    el("span", "text-[0.52rem] font-bold uppercase tracking-[0.18em] text-plasma-400", "Shield"),
    (() => {
      const track = el(
        "div",
        "health-track h-1.5 flex-1 overflow-hidden rounded-full border border-white/10",
      );
      const fill = el("div", "shield-fill h-full w-0 rounded-full");
      track.append(fill);
      return track;
    })(),
    (() => {
      const text = el("span", "w-6 text-right font-mono text-[0.6rem] font-bold text-plasma-400", "0");
      text.dataset.role = "shield-text";
      return text;
    })(),
  );
  const shieldFill = shieldRow.querySelector<HTMLElement>(".shield-fill")!;
  const shieldText = shieldRow.querySelector<HTMLElement>("[data-role='shield-text']")!;

  const respawn = el(
    "p",
    "mt-1.5 hidden text-[0.62rem] font-bold uppercase tracking-[0.2em] text-alert-400",
    "Respawning…",
  );

  vitals.append(vitalsHeader, healthTrack, shieldRow, respawn);

  root.append(timerWrap, leaderboard, vitals);

  function updateTimer(state: GameState | null): void {
    if (!state) {
      timerText.textContent = "00:00";
      modeLabel.textContent = "FFA";
      phaseLabel.textContent = "Connecting";
      timerCard.classList.remove("hud-timer-critical");
      timerText.classList.remove("hud-timer-critical");
      waitingChip.classList.add("hidden");
      return;
    }

    timerText.textContent = formatClock(state.timeRemainingSeconds);
    modeLabel.textContent = modeLabelFor(state.mode);
    phaseLabel.textContent = phaseLabelFor(state.phase);

    const live = state.phase === MatchPhase.Active || state.phase === MatchPhase.SuddenDeath;
    const critical = live && state.timeRemainingSeconds <= 15;
    timerCard.classList.toggle("hud-timer-critical", critical);
    timerText.classList.toggle("hud-timer-critical", critical);

    const rules = rulesFor(state.mode);
    const waiting =
      state.phase === MatchPhase.Waiting ||
      state.phase === MatchPhase.Warmup ||
      state.players.size < (rules?.minPlayers ?? 2);
    waitingChip.classList.toggle("hidden", !waiting);
  }

  function updateLeaderboard(state: GameState | null, sessionId: string): void {
    clear(leaderboardRows);
    if (!state) {
      playerCount.textContent = "0/8";
      return;
    }

    const players = sortedPlayers(state);
    const limit = rulesFor(state.mode)?.maxPlayers ?? 8;
    playerCount.textContent = `${state.players.size}/${limit}`;

    for (const [index, player] of players.slice(0, 5).entries()) {
      leaderboardRows.append(createLeaderboardRow(player, index + 1, player.id === sessionId));
    }
  }

  function updateVitals(state: GameState | null, sessionId: string): void {
    if (!state) {
      callsign.textContent = "Connecting…";
      chassis.textContent = "Standard";
      healthText.textContent = "0 / 0";
      healthFill.style.width = "0%";
      healthFill.classList.remove("is-low");
      shieldRow.classList.add("hidden");
      shieldRow.classList.remove("flex");
      respawn.classList.add("hidden");
      return;
    }

    const player = findLocalPlayer(state, sessionId);
    if (!player) {
      callsign.textContent = "Observer";
      chassis.textContent = "Awaiting spawn";
      healthText.textContent = "0 / 0";
      healthFill.style.width = "0%";
      healthFill.classList.remove("is-low");
      shieldRow.classList.add("hidden");
      shieldRow.classList.remove("flex");
      respawn.classList.add("hidden");
      return;
    }

    const maxHealth = Math.max(1, player.maxHealth);
    const health = clamp(player.health, 0, maxHealth);
    const healthRatio = health / maxHealth;

    callsign.textContent = player.name || "Pilot";
    chassis.textContent = chassisName(player.chassis);
    healthText.textContent = `${Math.max(0, Math.ceil(health))} / ${maxHealth}`;
    healthFill.style.width = `${healthRatio * 100}%`;
    healthFill.classList.toggle("is-low", healthRatio <= 0.3 && player.isAlive);

    const hasShield = player.maxShield > 0;
    shieldRow.classList.toggle("hidden", !hasShield);
    shieldRow.classList.toggle("flex", hasShield);
    if (hasShield) {
      const shieldRatio = clamp(player.shield / Math.max(1, player.maxShield), 0, 1);
      shieldFill.style.width = `${shieldRatio * 100}%`;
      shieldText.textContent = String(Math.max(0, Math.ceil(player.shield)));
    }

    const showRespawn = !player.isAlive;
    respawn.classList.toggle("hidden", !showRespawn);
    if (showRespawn) {
      respawn.textContent = `Respawning in ${Math.max(0, Math.ceil(player.respawnTimerSeconds))}s`;
    }
  }

  return {
    element: root,
    update: (snapshot) => {
      updateTimer(snapshot.state);
      updateLeaderboard(snapshot.state, snapshot.sessionId);
      updateVitals(snapshot.state, snapshot.sessionId);
    },
    setVisible: (visible) => {
      root.classList.toggle("hidden", !visible);
    },
  };
}

import { CHASSIS_STATS, ChassisId, MatchPhase } from "shared";
import type { GameState, PlayerState } from "shared";
import { clear, el } from "./dom";
import type { SessionSnapshot } from "./session";

export interface ResultsView {
  element: HTMLElement;
  update(snapshot: SessionSnapshot): void;
}

export interface ResultsCallbacks {
  onRematch: () => boolean;
  onExit: () => void;
}

const RANK_STYLES: Record<number, string> = {
  1: "border-gold-400/40 bg-gold-400/10 text-gold-200",
  2: "border-slate-300/25 bg-slate-300/10 text-slate-200",
  3: "border-orange-400/25 bg-orange-400/10 text-orange-200",
};

function rankPlayers(state: GameState): PlayerState[] {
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

function standingRow(player: PlayerState, rank: number, local: boolean): HTMLElement {
  const row = el(
    "div",
    `flex items-center gap-3 rounded-xl border px-3 py-2 ${
      RANK_STYLES[rank] ?? "border-white/5 bg-white/5 text-slate-300"
    } ${local ? "ring-1 ring-ion-400/40" : ""}`,
  );

  const place = el(
    "span",
    "grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-void-950/50 font-mono text-xs font-black",
    String(rank),
  );
  const identity = el("div", "min-w-0 flex-1");
  const name = el(
    "p",
    `truncate text-sm font-bold ${local ? "text-ion-200" : "text-white"}`,
    player.name || "Pilot",
  );
  const meta = el(
    "p",
    "text-[0.58rem] font-semibold uppercase tracking-[0.18em] text-slate-500",
    `${CHASSIS_STATS[player.chassis as ChassisId]?.displayName ?? "Standard"} · ${player.kills}K / ${player.deaths}D`,
  );
  identity.append(name, meta);

  const score = el(
    "span",
    "shrink-0 text-right font-mono text-sm font-black text-white",
    String(player.score),
  );

  row.append(place, identity, score);
  return row;
}

export function createResultsView(callbacks: ResultsCallbacks): ResultsView {
  const root = el(
    "section",
    "results-overlay absolute inset-0 z-40 hidden items-center justify-center bg-void-950/70 px-4 backdrop-blur-md ui-interactive",
  );

  const card = el(
    "div",
    "results-card hud-panel scanlines relative w-full max-w-3xl overflow-hidden rounded-[2rem]",
  );
  const inner = el(
    "div",
    "relative rounded-[1.9rem] border border-white/5 bg-gradient-to-b from-void-800/95 via-void-900/95 to-void-950/95 p-6 sm:p-8",
  );

  const header = el("header", "text-center");
  const kicker = el(
    "p",
    "text-[0.62rem] font-bold uppercase tracking-[0.34em] text-ion-200",
    "Match complete",
  );
  const winner = el("h2", "mt-2 text-4xl font-black uppercase tracking-[0.12em] text-white", "Match complete");
  const subtitle = el(
    "p",
    "mt-2 text-sm font-semibold uppercase tracking-[0.18em] text-slate-400",
    "",
  );
  header.append(kicker, winner, subtitle);

  const grid = el("div", "mt-6 grid gap-5 md:grid-cols-[1.05fr_0.95fr]");

  const standingsPanel = el(
    "div",
    "rounded-2xl border border-white/5 bg-void-950/45 p-4",
  );
  standingsPanel.append(
    el(
      "p",
      "mb-3 text-[0.6rem] font-bold uppercase tracking-[0.24em] text-slate-400",
      "Final standings",
    ),
  );
  const standings = el("div", "max-h-64 space-y-2 overflow-y-auto pr-1");
  standingsPanel.append(standings);

  const localPanel = el(
    "div",
    "flex flex-col rounded-2xl border border-ion-400/15 bg-ion-400/5 p-4",
  );
  localPanel.append(
    el(
      "p",
      "text-[0.6rem] font-bold uppercase tracking-[0.24em] text-ion-200",
      "Your performance",
    ),
  );
  const localName = el(
    "p",
    "mt-1 truncate text-lg font-black uppercase tracking-[0.1em] text-white",
    "Pilot",
  );

  const statsGrid = el("div", "mt-4 grid grid-cols-4 gap-2 text-center");
  const statValues: HTMLElement[] = [];
  for (const label of ["Kills", "Deaths", "Assists", "Score"]) {
    const stat = el(
      "div",
      "rounded-xl border border-white/5 bg-void-950/45 px-1 py-2",
    );
    const value = el("p", "font-mono text-lg font-black text-white", "0");
    stat.append(value, el("p", "mt-0.5 text-[0.5rem] font-bold uppercase tracking-[0.14em] text-slate-500", label));
    statValues.push(value);
    statsGrid.append(stat);
  }

  const rematchButton = el(
    "button",
    "mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-ion-300 px-5 py-3 text-sm font-black uppercase tracking-[0.16em] text-void-950 transition hover:bg-ion-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-200/60 disabled:cursor-wait disabled:opacity-60",
    "Rematch",
  );
  rematchButton.type = "button";

  const exitButton = el(
    "button",
    "mt-2 flex w-full items-center justify-center rounded-2xl border border-white/10 bg-white/5 px-5 py-2.5 text-xs font-bold uppercase tracking-[0.16em] text-slate-300 transition hover:border-white/20 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20",
    "Exit to landing",
  );
  exitButton.type = "button";

  const status = el(
    "p",
    "mt-3 min-h-4 text-center text-[0.62rem] font-semibold tracking-wide text-slate-500",
    "",
  );
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  localPanel.append(localName, statsGrid, rematchButton, exitButton, status);
  grid.append(standingsPanel, localPanel);
  inner.append(header, grid);
  card.append(inner);
  root.append(card);

  let rematchPending = false;

  rematchButton.addEventListener("click", () => {
    if (rematchPending) return;
    const requested = callbacks.onRematch();
    if (!requested) {
      status.textContent = "Not connected to a match.";
      return;
    }
    rematchPending = true;
    rematchButton.disabled = true;
    rematchButton.textContent = "Rematch requested…";
    status.textContent = "Waiting for the arena to reset.";
  });

  exitButton.addEventListener("click", () => {
    callbacks.onExit();
  });

  function resetRematchState(): void {
    if (!rematchPending) return;
    rematchPending = false;
    rematchButton.disabled = false;
    rematchButton.textContent = "Rematch";
    status.textContent = "";
  }

  return {
    element: root,
    update: (snapshot) => {
      const state = snapshot.state;
      const visible = snapshot.status === "connected" && state?.phase === MatchPhase.Results;
      root.classList.toggle("hidden", !visible);
      root.classList.toggle("flex", visible);
      if (!visible || !state) {
        resetRematchState();
        return;
      }

      const players = rankPlayers(state);
      const champion =
        players.find((player) => player.id === state.winnerId) ?? players[0];
      const isLocalWinner = champion?.id === snapshot.sessionId;

      kicker.textContent = isLocalWinner ? "Victory secured" : "Match complete";
      winner.textContent = isLocalWinner ? "VICTORY" : "FINAL RESULTS";
      subtitle.textContent = champion
        ? isLocalWinner
          ? "You topped the arena."
          : `${champion.name || "Pilot"} takes the ring.`
        : "No pilots survived the arena.";

      clear(standings);
      players.slice(0, 5).forEach((player, index) => {
        standings.append(standingRow(player, index + 1, player.id === snapshot.sessionId));
      });

      const local = players.find((player) => player.id === snapshot.sessionId);
      localName.textContent = local?.name || "Pilot";
      const values = local
        ? [local.kills, local.deaths, local.assists, local.score]
        : [0, 0, 0, 0];
      statValues.forEach((node, index) => {
        node.textContent = String(values[index] ?? 0);
      });
    },
  };
}

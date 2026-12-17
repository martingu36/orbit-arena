import {
  CHASSIS_STATS,
  ChassisId,
  GameMode,
  MatchPhase,
  MODE_RULES,
  type GameState,
  type PlayerState,
  formatPlayerName,
} from "shared";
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
  state.players.forEach((p) => players.push(p));
  return players.sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
}

function podiumSlot(player: PlayerState | undefined, rank: number): HTMLElement {
  const wrap = el("div", `flex flex-col items-center justify-end ${rank === 1 ? "order-2" : rank === 2 ? "order-1" : "order-3"}`);
  const avatar = el("div", `mb-2 grid h-12 w-12 place-items-center rounded-full border font-black ${rank === 1 ? "border-gold-400/50 bg-gold-400/15 text-gold-200 h-14 w-14" : rank === 2 ? "border-slate-300/30 bg-slate-300/10 text-slate-200" : "border-orange-400/30 bg-orange-400/10 text-orange-200"}`, player ? (player.name || "?").slice(0, 1).toUpperCase() : "—");
  const name = el("p", "max-w-[8rem] truncate text-center text-xs font-bold text-white", player ? formatPlayerName(player) : "—");
  const score = el("p", "mt-0.5 font-mono text-[0.65rem] font-semibold text-slate-400", player ? `${player.score} pts` : "");
  const barH = rank === 1 ? "h-24" : rank === 2 ? "h-16" : "h-12";
  const bar = el("div", `podium-bar mt-2 flex w-full max-w-[8rem] items-start justify-center rounded-t-xl border border-b-0 px-2 pt-2 ${barH} ${RANK_STYLES[rank] ?? "border-white/10 bg-white/5 text-slate-300"}`);
  bar.append(el("span", "font-mono text-lg font-black", `#${rank}`));
  wrap.append(avatar, name, score, bar);
  return wrap;
}

function scoreRow(player: PlayerState, rank: number, local: boolean): HTMLElement {
  const row = el("div", `grid grid-cols-[2rem_1fr_3.2rem_3.2rem_3.2rem_4rem] items-center gap-2 rounded-xl border px-3 py-2 text-sm ${local ? "border-ion-400/30 bg-ion-400/[0.07]" : "border-white/5 bg-white/[0.03]"}`);
  row.append(
    el("span", `font-mono text-xs font-black ${rank <= 3 ? "text-gold-300" : "text-slate-500"}`, String(rank)),
    (() => {
      const name = el("div", "min-w-0");
      name.append(
        el("p", `truncate font-bold ${local ? "text-ion-200" : "text-white"}`, formatPlayerName(player)),
        el("p", "text-[0.55rem] font-semibold uppercase tracking-[0.14em] text-slate-500", CHASSIS_STATS[player.chassis as ChassisId]?.displayName ?? "Standard"),
      );
      return name;
    })(),
    el("span", "text-right font-mono font-bold text-slate-200", String(player.kills)),
    el("span", "text-right font-mono text-slate-400", String(player.deaths)),
    el("span", "text-right font-mono text-slate-400", String(player.assists)),
    el("span", "text-right font-mono font-black text-white", String(player.score)),
  );
  return row;
}

export function createResultsView(callbacks: ResultsCallbacks): ResultsView {
  const root = el("section", "results-overlay absolute inset-0 z-40 hidden items-center justify-center bg-void-950/75 px-4 py-6 backdrop-blur-md ui-interactive overflow-y-auto");
  const card = el("div", "results-card hud-panel scanlines relative my-auto w-full max-w-5xl overflow-hidden rounded-[2rem]");
  const inner = el("div", "relative rounded-[1.9rem] border border-white/5 bg-gradient-to-b from-void-800/95 via-void-900/95 to-void-950/95 p-6 sm:p-8");

  const header = el("header", "text-center");
  const kicker = el("p", "text-[0.62rem] font-bold uppercase tracking-[0.34em] text-ion-200", "Match complete");
  const winner = el("h2", "mt-2 text-4xl font-black uppercase tracking-[0.12em] text-white", "Final Results");
  const subtitle = el("p", "mt-2 text-sm font-semibold uppercase tracking-[0.14em] text-slate-400", "");
  header.append(kicker, winner, subtitle);

  const content = el("div", "mt-6 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]");
  const podiumPanel = el("div", "rounded-2xl border border-white/5 bg-void-950/45 p-4");
  podiumPanel.append(el("p", "mb-4 text-[0.6rem] font-bold uppercase tracking-[0.24em] text-slate-400", "Podium"));
  const podium = el("div", "grid grid-cols-3 items-end gap-3");
  podiumPanel.append(podium);
  const teamBox = el("div", "mt-4 hidden grid-cols-2 gap-2");
  const blueBox = el("div", "rounded-xl border border-sky-400/20 bg-sky-400/10 px-3 py-2 text-center");
  blueBox.append(el("p", "text-[0.55rem] font-bold uppercase tracking-[0.16em] text-sky-200", "Blue"), el("p", "mt-1 font-mono text-xl font-black text-white", "0"));
  const redBox = el("div", "rounded-xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-center");
  redBox.append(el("p", "text-[0.55rem] font-bold uppercase tracking-[0.16em] text-rose-200", "Red"), el("p", "mt-1 font-mono text-xl font-black text-white", "0"));
  teamBox.append(blueBox, redBox);
  podiumPanel.append(teamBox);

  const tablePanel = el("div", "rounded-2xl border border-white/5 bg-void-950/45 p-4");
  tablePanel.append(el("p", "mb-3 text-[0.6rem] font-bold uppercase tracking-[0.24em] text-slate-400", "Scoreboard"));
  const tableHead = el("div", "grid grid-cols-[2rem_1fr_3.2rem_3.2rem_3.2rem_4rem] gap-2 px-3 pb-2 text-[0.52rem] font-bold uppercase tracking-[0.16em] text-slate-600");
  tableHead.append(el("span", "", "#"), el("span", "", "Pilot"), el("span", "text-right", "K"), el("span", "text-right", "D"), el("span", "text-right", "A"), el("span", "text-right", "Score"));
  const rows = el("div", "max-h-[18rem] space-y-2 overflow-y-auto pr-1");
  tablePanel.append(tableHead, rows);

  content.append(podiumPanel, tablePanel);

  const footer = el("div", "mt-6 flex flex-col gap-3 border-t border-white/5 pt-5 sm:flex-row sm:items-center sm:justify-between");
  const localSummary = el("p", "text-sm font-semibold text-slate-300", "");
  const actions = el("div", "flex flex-col gap-2 sm:flex-row");
  const rematchButton = el("button", "rounded-2xl bg-ion-300 px-5 py-3 text-sm font-black uppercase tracking-[0.16em] text-void-950 transition hover:bg-ion-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-200/60 disabled:cursor-wait disabled:opacity-60", "Rematch") as HTMLButtonElement;
  rematchButton.type = "button";
  const exitButton = el("button", "rounded-2xl border border-white/10 bg-white/5 px-5 py-3 text-sm font-bold uppercase tracking-[0.16em] text-slate-300 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/20", "Exit") as HTMLButtonElement;
  exitButton.type = "button";
  actions.append(rematchButton, exitButton);
  footer.append(localSummary, actions);

  const status = el("p", "mt-3 min-h-4 text-center text-[0.62rem] font-semibold tracking-wide text-slate-500", "");
  status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");

  inner.append(header, content, footer, status);
  card.append(inner); root.append(card);

  let rematchPending = false;

  rematchButton.addEventListener("click", () => {
    if (rematchPending) return;
    const requested = callbacks.onRematch();
    if (!requested) { status.textContent = "Not connected to a match."; return; }
    rematchPending = true;
    rematchButton.disabled = true;
    rematchButton.textContent = "Rematch requested...";
    status.textContent = "Waiting for the arena to reset.";
  });
  exitButton.addEventListener("click", () => callbacks.onExit());

  function resetRematchState(): void {
    if (!rematchPending) return;
    rematchPending = false;
    rematchButton.disabled = false;
    rematchButton.textContent = "Rematch";
    status.textContent = "";
  }

  return {
    element: root,
    update(snapshot) {
      const state = snapshot.state;
      const visible = snapshot.status === "connected" && state?.phase === MatchPhase.Results;
      root.classList.toggle("hidden", !visible);
      root.classList.toggle("flex", visible);
      if (!visible || !state) { resetRematchState(); return; }

      const players = rankPlayers(state);
      const champion = players.find((p) => p.id === state.winnerId) ?? players[0];
      const local = players.find((p) => p.id === snapshot.sessionId);
      const isLocalWinner = !!champion && champion.id === snapshot.sessionId;
      const isTdm = state.mode === GameMode.TDM;

      kicker.textContent = isLocalWinner ? "Victory secured" : "Match complete";
      if (isTdm) {
        const blue = players.filter((p) => p.team === 1).reduce((s, p) => s + p.score, 0);
        const red = players.filter((p) => p.team === 2).reduce((s, p) => s + p.score, 0);
        const winnerName = state.winnerTeam === 1 ? "Blue Team" : state.winnerTeam === 2 ? "Red Team" : blue === red ? "Draw" : blue > red ? "Blue Team" : "Red Team";
        winner.textContent = winnerName === "Draw" ? "DRAW" : winnerName.toUpperCase();
        subtitle.textContent = `Blue ${blue} — Red ${red} • ${MODE_RULES[GameMode.TDM].displayName}`;
        teamBox.classList.remove("hidden"); teamBox.classList.add("grid");
        (blueBox.lastElementChild as HTMLElement).textContent = String(blue);
        (redBox.lastElementChild as HTMLElement).textContent = String(red);
      } else {
        winner.textContent = isLocalWinner ? "VICTORY" : "FINAL RESULTS";
        subtitle.textContent = champion ? (isLocalWinner ? "You topped the arena." : `${formatPlayerName(champion)} takes the ring.`) : "No pilots survived the arena.";
        teamBox.classList.add("hidden"); teamBox.classList.remove("grid");
      }

      clear(podium);
      [1, 2, 3].forEach((rank) => podium.append(podiumSlot(players[rank - 1], rank)));

      clear(rows);
      players.forEach((p, i) => rows.append(scoreRow(p, i + 1, p.id === snapshot.sessionId)));

      if (local) {
        const place = players.findIndex((p) => p.id === local.id) + 1;
        localSummary.textContent = `Your result: #${place} • ${local.kills}K / ${local.deaths}D / ${local.assists}A • ${local.score} pts`;
      } else {
        localSummary.textContent = "You were not in this match.";
      }

      // reset rematch state when a fresh results screen appears after a rematch cycle
      if (!rematchPending) {
        status.textContent = state.suddenDeath ? "Match ended after sudden death." : "Rematch returns everyone to the lobby.";
      }
    },
  };
}


import { ChassisId, GameMode, MatchPhase, TeamId, formatPlayerName, type GameState, type PlayerState } from "shared";
import { chassisSvg } from "./chassis-art";
import { clear, el, formatClock } from "./dom";
import { modeName, teamName } from "./i18n";
import type { SessionSnapshot } from "./session";

export interface ResultsView {
  element: HTMLElement;
  update(snapshot: SessionSnapshot): void;
}

export interface ResultsCallbacks {
  onRematch: () => boolean;
  onExit: () => void;
}

const HAZARD = "#ffb020";
const SIGNAL = "#3fe0f0";
const MUTED = "#a9b5c3";
const ALLY = "#3d9bff";
const RIVAL = "#ff8a2a";

const LABEL = "font-display text-sm font-bold uppercase tracking-[0.16em]";
const TABLE_COLS = "grid grid-cols-[2rem_minmax(0,1fr)_3.5rem_3.5rem_3.5rem_4.5rem] gap-2";

function rankPlayers(state: GameState): PlayerState[] {
  const players: PlayerState[] = [];
  state.players.forEach((p) => players.push(p));
  return players.sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
}

function teamColor(team: number): string {
  return team === TeamId.Blue ? ALLY : team === TeamId.Red ? RIVAL : MUTED;
}

interface Award {
  title: string;
  who: string;
  value: string;
}

/** Awards built only from stats the server tracks (kills, deaths, assists). */
function buildAwards(players: PlayerState[]): Award[] {
  if (players.length === 0) return [];
  const honoured = new Set<string>();
  // Highest score wins; on a tie, prefer a pilot without an award yet.
  const best = (score: (p: PlayerState) => number): PlayerState => {
    const top = players.reduce((acc, p) => Math.max(acc, score(p)), -Infinity);
    const tied = players.filter((p) => score(p) === top);
    const pick = tied.find((p) => !honoured.has(p.id)) ?? tied[0];
    honoured.add(pick.id);
    return pick;
  };
  const awards: Award[] = [];

  const killer = best((p) => p.kills);
  if (killer.kills > 0) awards.push({ title: "Más bajas", who: formatPlayerName(killer), value: `${killer.kills} ${killer.kills === 1 ? "baja" : "bajas"}` });

  const helper = best((p) => p.assists);
  if (helper.assists > 0) awards.push({ title: "Más asistencias", who: formatPlayerName(helper), value: `${helper.assists} ${helper.assists === 1 ? "asistencia" : "asistencias"}` });

  const ratio = (p: PlayerState): number => p.kills / Math.max(1, p.deaths);
  const sharp = best(ratio);
  if (sharp.kills > 0) awards.push({ title: "Mejor ratio", who: formatPlayerName(sharp), value: `${ratio(sharp).toFixed(1)} bajas por derribo` });

  const survivor = best((p) => -p.deaths);
  awards.push({ title: "Superviviente", who: formatPlayerName(survivor), value: survivor.deaths === 0 ? "Sin derribos" : `${survivor.deaths} ${survivor.deaths === 1 ? "derribo" : "derribos"}` });

  return awards.slice(0, 4);
}

function podiumSlot(player: PlayerState | undefined, place: number, localId: string, isTdm: boolean): HTMLElement {
  const order = place === 1 ? "order-2" : place === 2 ? "order-1" : "order-3";
  const wrap = el("div", `flex min-w-0 flex-col items-center gap-2 ${order}`);
  if (!player) {
    wrap.append(el("div", "w-full border-t-4 border-edge bg-panel/60 h-16"));
    return wrap;
  }
  const local = player.id === localId;
  const color = isTdm ? teamColor(player.team) : place === 1 ? HAZARD : local ? SIGNAL : MUTED;
  const nameColor = place === 1 ? "text-hazard" : local ? "text-signal" : "text-ink";
  const size = place === 1 ? "h-28 w-28 sm:h-40 sm:w-40" : place === 2 ? "h-24 w-24 sm:h-32 sm:w-32" : "h-20 w-20 sm:h-28 sm:w-28";
  const robot = el("div", size);
  robot.innerHTML = chassisSvg(player.chassis as ChassisId, color);
  const name = el("p", `max-w-full truncate font-display text-xl font-extrabold tracking-[0.04em] sm:text-2xl ${nameColor}`, formatPlayerName(player));
  const height = place === 1 ? "h-28 sm:h-36" : place === 2 ? "h-20 sm:h-28" : "h-16 sm:h-20";
  const bar = el("div", `flex w-full flex-col items-center justify-center gap-1 bg-panel ${height}`);
  bar.style.borderTop = `4px solid ${color}`;
  const placeText = el("span", "numeric text-4xl font-bold leading-none sm:text-5xl", String(place));
  placeText.style.color = color;
  bar.append(placeText, el("span", "numeric text-sm text-muted sm:text-base", `${player.score} pts`));
  wrap.append(robot, name, bar);
  return wrap;
}

function awardCard(award: Award): HTMLElement {
  const card = el("div", "flex min-w-0 flex-col gap-1 border border-edge bg-panel px-4 py-3");
  card.append(
    el("p", `${LABEL} text-hazard`, award.title),
    el("p", "truncate text-lg font-bold text-ink", award.who),
    el("p", "numeric text-sm text-muted", award.value),
  );
  return card;
}

function scoreRow(player: PlayerState, rank: number, local: boolean, isTdm: boolean): HTMLElement {
  const row = el("div", `${TABLE_COLS} items-center px-4 py-2 numeric text-base ${local ? "bg-signal/[0.08]" : ""}`);
  const nameCell = el("span", `flex min-w-0 items-center gap-2 font-sans font-semibold ${local ? "text-signal" : "text-ink"}`);
  if (isTdm) {
    const dot = el("span", "h-2 w-2 shrink-0");
    dot.style.background = teamColor(player.team);
    nameCell.append(dot);
  }
  nameCell.append(el("span", "truncate", formatPlayerName(player)));
  row.append(
    el("span", "text-dim", String(rank)),
    nameCell,
    el("span", "text-right", String(player.kills)),
    el("span", "text-right text-muted", String(player.deaths)),
    el("span", "text-right text-muted", String(player.assists)),
    el("span", "text-right font-bold", String(player.score)),
  );
  return row;
}

export function createResultsView(callbacks: ResultsCallbacks): ResultsView {
  const root = el("section", "absolute inset-0 z-40 hidden overflow-y-auto bg-void/95 ui-interactive");
  root.setAttribute("aria-label", "Resultados de la partida");
  const page = el("div", "mx-auto flex min-h-full w-full max-w-[90rem] flex-col gap-7 px-5 py-8 sm:px-14 sm:py-10");

  // ── Header ──
  const header = el("header", "flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between");
  const titleBlock = el("div", "min-w-0");
  const kicker = el("p", "font-display text-base font-bold uppercase tracking-[0.22em] text-dim", "");
  const headline = el("h2", "mt-1.5 font-display text-5xl font-extrabold uppercase leading-none tracking-[0.04em] text-ink sm:text-6xl");
  const subline = el("p", "mt-2 hidden text-base text-muted", "");
  titleBlock.append(kicker, headline, subline);

  const actions = el("div", "flex flex-wrap gap-2.5");
  const exitButton = el(
    "button",
    "h-14 border border-edge px-6 font-display text-xl font-bold uppercase tracking-[0.12em] text-ink-soft transition-colors hover:border-edge-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
    "Salir al hangar",
  ) as HTMLButtonElement;
  exitButton.type = "button";
  const rematchButton = el(
    "button",
    "chamfer h-14 bg-hazard px-8 font-display text-[1.375rem] font-extrabold uppercase tracking-[0.1em] text-void transition-colors hover:bg-hazard-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hazard disabled:cursor-wait disabled:opacity-60",
    "Revancha",
  ) as HTMLButtonElement;
  rematchButton.type = "button";
  actions.append(exitButton, rematchButton);
  header.append(titleBlock, actions);

  // ── Podium ──
  const podium = el("div", "grid grid-cols-[1fr_1.15fr_1fr] items-end gap-3 sm:gap-4");

  // ── Awards + table ──
  const lower = el("div", "grid gap-6 lg:grid-cols-[1fr_1.6fr]");
  const awards = el("div", "grid grid-cols-1 content-start gap-2.5 sm:grid-cols-2");
  const table = el("div", "min-w-0 border border-edge bg-panel");
  const tableHead = el("div", `${TABLE_COLS} border-b border-edge px-4 py-2.5 ${LABEL} text-dim`);
  tableHead.append(
    el("span", "", "#"),
    el("span", "", "Piloto"),
    el("span", "text-right", "Bajas"),
    el("span", "text-right", "Muertes"),
    el("span", "text-right", "Asist."),
    el("span", "text-right", "Puntos"),
  );
  const rows = el("div", "max-h-[19rem] overflow-y-auto");
  table.append(tableHead, rows);
  lower.append(awards, table);

  const status = el("p", "min-h-5 text-sm text-dim", "");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  page.append(header, podium, lower, status);
  root.append(page);

  let rematchPending = false;
  let signature = "";

  rematchButton.addEventListener("click", () => {
    if (rematchPending) return;
    if (!callbacks.onRematch()) {
      status.textContent = "No estás conectado a ninguna partida.";
      return;
    }
    rematchPending = true;
    rematchButton.disabled = true;
    rematchButton.textContent = "Revancha pedida…";
    status.textContent = "Esperando a que la arena se reinicie.";
  });
  exitButton.addEventListener("click", () => callbacks.onExit());

  function resetRematchState(): void {
    if (!rematchPending) return;
    rematchPending = false;
    rematchButton.disabled = false;
    rematchButton.textContent = "Revancha";
  }

  return {
    element: root,
    update(snapshot) {
      const state = snapshot.state;
      const visible = snapshot.status === "connected" && state?.phase === MatchPhase.Results;
      root.classList.toggle("hidden", !visible);
      if (!visible || !state) {
        resetRematchState();
        signature = "";
        return;
      }

      const players = rankPlayers(state);
      const sig = [state.mode, state.winnerId, state.winnerTeam, state.suddenDeath, snapshot.sessionId, ...players.map((p) => `${p.id}:${p.name}:${p.team}:${p.chassis}:${p.kills}:${p.deaths}:${p.assists}:${p.score}`)].join("|");
      if (sig === signature) return;
      signature = sig;

      const isTdm = state.mode === GameMode.TDM;
      const localId = snapshot.sessionId;
      const champion = players.find((p) => p.id === state.winnerId) ?? players[0];

      kicker.textContent = ["Fin de la partida", modeName(state.mode), formatClock(state.elapsedSeconds)].join(" · ");
      clear(headline);
      if (isTdm) {
        const blue = players.filter((p) => p.team === TeamId.Blue).reduce((s, p) => s + p.score, 0);
        const red = players.filter((p) => p.team === TeamId.Red).reduce((s, p) => s + p.score, 0);
        const team = state.winnerTeam !== TeamId.None ? state.winnerTeam : blue === red ? TeamId.None : blue > red ? TeamId.Blue : TeamId.Red;
        if (team === TeamId.None) {
          headline.append("Empate");
        } else {
          const name = el("span", "", `equipo ${teamName(team).toLowerCase()}`);
          name.style.color = teamColor(team);
          headline.append("Gana el ", name);
        }
        subline.textContent = `Azul ${blue} · Naranja ${red}`;
        subline.classList.remove("hidden");
      } else if (champion) {
        headline.append(champion.id === localId ? "¡Has ganado!" : "Gana ");
        if (champion.id !== localId) headline.append(el("span", "text-hazard", formatPlayerName(champion)));
        subline.classList.add("hidden");
      } else {
        headline.append("Sin ganador");
        subline.classList.add("hidden");
      }

      clear(podium);
      [1, 2, 3].forEach((place) => podium.append(podiumSlot(players[place - 1], place, localId, isTdm)));

      clear(awards);
      buildAwards(players).forEach((award) => awards.append(awardCard(award)));

      clear(rows);
      players.forEach((p, i) => rows.append(scoreRow(p, i + 1, p.id === localId, isTdm)));

      if (!rematchPending) {
        const local = players.find((p) => p.id === localId);
        const place = local ? players.indexOf(local) + 1 : 0;
        const parts: string[] = [];
        if (local) parts.push(`Terminaste ${place}.º de ${players.length}.`);
        if (state.suddenDeath) parts.push("Decidida en muerte súbita.");
        parts.push("La revancha devuelve a todos a la sala de espera.");
        status.textContent = parts.join(" ");
      }
    },
  };
}

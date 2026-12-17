import {
  CHASSIS_SOCKET_SLOTS,
  CHASSIS_STATS,
  ChassisId,
  GameMode,
  GUN_GAME_SEQUENCE,
  MATCH_CONFIG,
  MatchPhase,
  MODE_RULES,
  POWER_UP_STATS,
  PowerUpId,

  WEAPON_STATS,
  WeaponId,
  formatPlayerName,
  type ActivePowerUpState,
  type GameState,
  type KillFeedEntryState,
  type PlayerState,
} from "shared";
import { clamp, clear, el, formatClock, pct } from "./dom";
import type { SessionSnapshot } from "./session";

export interface HudView {
  element: HTMLElement;
  update(snapshot: SessionSnapshot): void;
  setVisible(visible: boolean): void;
}

const PHASE_LABEL: Record<number, string> = {
  [MatchPhase.Waiting]: "Waiting",
  [MatchPhase.Warmup]: "Warmup",
  [MatchPhase.Active]: "Active",
  [MatchPhase.SuddenDeath]: "Sudden Death",
  [MatchPhase.Results]: "Results",
};
const MODE_LABEL: Record<number, string> = {
  [GameMode.FFA]: "FFA",
  [GameMode.TDM]: "TDM",
  [GameMode.GunGame]: "Gun Game",
};
const TEAM_LABEL: Record<number, string> = { 0: "Solo", 1: "Blue", 2: "Red" };

function modeLabel(mode: number): string { return MODE_LABEL[mode] ?? "FFA"; }
function phaseLabel(phase: number): string { return PHASE_LABEL[phase] ?? "Active"; }
function rulesFor(mode: number) { return MODE_RULES[mode as GameMode]; }
function chassisName(chassis: number): string { return CHASSIS_STATS[chassis as ChassisId]?.displayName ?? "Standard"; }
function weaponName(id: number): string { return WEAPON_STATS[id as WeaponId]?.displayName ?? `Weapon ${id}`; }
function shortWeapon(id: number): string {
  const n = weaponName(id);
  return n.replace(" Launcher", "").replace(" Cannon", "").replace(" Rifle", "").replace("Circular ", "");
}

function sortedPlayers(state: GameState): PlayerState[] {
  const players: PlayerState[] = [];
  state.players.forEach((p) => players.push(p));
  return players.sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
}

function scoreKey(player: PlayerState): string {
  return `${player.score}|${player.kills}|${player.deaths}|${player.assists}|${player.connected ? 1 : 0}`;
}

interface FeedItem { id: string; key: string; born: number; killer: string; victim: string; weapon: number; isAssist: boolean; }
function feedKey(entry: KillFeedEntryState): string {
  return `${entry.id}|${entry.killerId}|${entry.victimId}|${entry.weapon}|${entry.tick}|${entry.isAssist}`;
}

export function createHudView(): HudView {
  const root = el("div", "absolute inset-0 z-10 hidden");

  // Timer
  const timerWrap = el("div", "absolute left-1/2 top-4 -translate-x-1/2");
  const timerCard = el("div", "hud-panel scanlines relative min-w-[11.5rem] rounded-2xl px-6 py-2.5 text-center");
  const timerMeta = el("div", "flex items-center justify-center gap-2 text-[0.58rem] font-bold uppercase tracking-[0.28em] text-ion-200");
  const modeEl = el("span", "", "FFA");
  const phaseEl = el("span", "text-slate-500", "Warmup");
  timerMeta.append(modeEl, el("span", "text-slate-600", "•"), phaseEl);
  const timerText = el("div", "mt-0.5 font-mono text-3xl font-black tracking-[0.12em] text-white", "00:00");
  const timerSub = el("div", "mt-1 min-h-4 text-[0.56rem] font-bold uppercase tracking-[0.18em] text-slate-500", "");
  timerCard.append(timerMeta, timerText, timerSub);
  const waitingChip = el("div", "waiting-chip mx-auto mt-2 hidden w-fit rounded-full border border-gold-400/25 bg-gold-400/10 px-3 py-1 text-[0.6rem] font-bold uppercase tracking-[0.22em] text-gold-200", "Waiting for rivals...");
  timerWrap.append(timerCard, waitingChip);

  // Leaderboard
  const leaderboard = el("section", "hud-panel absolute right-4 top-4 w-[17rem] max-w-[calc(100vw-2rem)] rounded-2xl px-3 py-2.5");
  const lbHeader = el("div", "flex items-center justify-between px-1 pb-2");
  lbHeader.append(el("span", "text-[0.6rem] font-bold uppercase tracking-[0.24em] text-ion-200", "Top pilots"));
  const playerCount = el("span", "rounded-full bg-white/5 px-2 py-0.5 font-mono text-[0.6rem] text-slate-400", "0/8");
  lbHeader.append(playerCount);
  const teamTotals = el("div", "mb-2 hidden grid-cols-2 gap-2");
  const blueTotal = el("div", "rounded-lg border border-sky-400/20 bg-sky-400/10 px-2 py-1 text-[0.58rem] font-bold uppercase tracking-[0.14em] text-sky-200", "Blue 0");
  const redTotal = el("div", "rounded-lg border border-rose-400/20 bg-rose-400/10 px-2 py-1 text-[0.58rem] font-bold uppercase tracking-[0.14em] text-rose-200", "Red 0");
  teamTotals.append(blueTotal, redTotal);
  const lbTitles = el("div", "grid grid-cols-[1.2rem_1fr_1.8rem_1.8rem_3.2rem] gap-1 border-b border-white/5 px-2 pb-1 text-[0.5rem] font-bold uppercase tracking-[0.16em] text-slate-600");
  lbTitles.append(el("span", "", "#"), el("span", "", "Pilot"), el("span", "text-right", "K"), el("span", "text-right", "D"), el("span", "text-right", "Score"));
  const lbRows = el("div", "mt-1 space-y-1");
  const lbEmpty = el("div", "px-2 py-3 text-center text-[0.62rem] text-slate-500", "No pilots yet.");
  leaderboard.append(lbHeader, teamTotals, lbTitles, lbRows, lbEmpty);

  // Kill feed
  const feed = el("div", "pointer-events-none absolute left-4 top-24 flex w-[20rem] max-w-[calc(100vw-2rem)] flex-col gap-1.5");

  // Vitals
  const vitals = el("section", "hud-panel absolute bottom-5 left-5 w-[20rem] max-w-[calc(100vw-2.5rem)] rounded-2xl px-4 py-3");
  const vitalsHeader = el("div", "flex items-end justify-between gap-3");
  const identity = el("div", "min-w-0");
  const callsign = el("p", "truncate text-sm font-black uppercase tracking-[0.12em] text-white", "Pilot");
  const chassis = el("p", "mt-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-slate-500", "Standard");
  identity.append(callsign, chassis);
  const healthText = el("p", "shrink-0 font-mono text-sm font-black text-ion-200", "0 / 0");
  vitalsHeader.append(identity, healthText);
  const healthTrack = el("div", "health-track mt-2 h-3 overflow-hidden rounded-full border border-white/10");
  const healthFill = el("div", "health-fill h-full w-full rounded-full");
  healthTrack.append(healthFill);
  const shieldRow = el("div", "mt-1.5 hidden items-center gap-2");
  shieldRow.append(el("span", "text-[0.52rem] font-bold uppercase tracking-[0.18em] text-plasma-400", "Shield"));
  const shieldTrack = el("div", "health-track h-1.5 flex-1 overflow-hidden rounded-full border border-white/10");
  const shieldFill = el("div", "shield-fill h-full w-0 rounded-full");
  shieldTrack.append(shieldFill);
  const shieldText = el("span", "w-8 text-right font-mono text-[0.6rem] font-bold text-plasma-400", "0");
  shieldRow.append(shieldTrack, shieldText);
  const statusLine = el("p", "mt-1.5 min-h-4 text-[0.6rem] font-bold uppercase tracking-[0.18em] text-slate-500", "");
  vitals.append(vitalsHeader, healthTrack, shieldRow, statusLine);

  // Weapons / sockets
  const loadout = el("section", "hud-panel absolute bottom-5 left-1/2 w-[28rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-2xl px-4 py-3");
  const loadoutHeader = el("div", "flex items-center justify-between gap-3");
  loadoutHeader.append(el("span", "text-[0.6rem] font-bold uppercase tracking-[0.24em] text-ion-200", "Loadout"));
  const weaponMeta = el("span", "font-mono text-[0.6rem] font-semibold uppercase tracking-[0.12em] text-slate-400", "Ready");
  loadoutHeader.append(weaponMeta);
  const socketsRow = el("div", "mt-2 flex flex-wrap items-stretch justify-center gap-2");
  const powerupsRow = el("div", "mt-2 flex min-h-5 flex-wrap items-center gap-1.5");
  const gunGameWrap = el("div", "mt-2 hidden");
  const gunGameLabel = el("div", "mb-1 flex items-center justify-between text-[0.54rem] font-bold uppercase tracking-[0.16em] text-slate-500");
  gunGameLabel.append(el("span", "", "Gun Game"), el("span", "", "Tier 1/6"));
  const gunGameLabelRight = gunGameLabel.lastElementChild as HTMLElement;
  const gunGameTrack = el("div", "flex gap-1");
  gunGameWrap.append(gunGameLabel, gunGameTrack);
  loadout.append(loadoutHeader, socketsRow, powerupsRow, gunGameWrap);

  // Directional enemy sensor
  const sensor = el("div", "pointer-events-none absolute inset-0");
  const sensorRing = el("div", "absolute left-1/2 top-1/2 h-[22rem] w-[22rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.03]");
  const sensorArrows = el("div", "absolute inset-0");
  sensor.append(sensorRing, sensorArrows);

  root.append(sensor, timerWrap, leaderboard, feed, vitals, loadout);

  let lastPlayersSig = "";
  let lastFeedSig = "";
  const feedItems: FeedItem[] = [];
  let feedSeq = 0;

  function setTimer(state: GameState | null): void {
    if (!state) {
      timerText.textContent = "00:00"; modeEl.textContent = "FFA"; phaseEl.textContent = "Connecting"; timerSub.textContent = "";
      timerCard.classList.remove("hud-timer-critical"); timerText.classList.remove("hud-timer-critical");
      waitingChip.classList.add("hidden");
      return;
    }
    const live = state.phase === MatchPhase.Active || state.phase === MatchPhase.SuddenDeath;
    const critical = live && state.timeRemainingSeconds <= 15;
    timerText.textContent = formatClock(state.timeRemainingSeconds);
    modeEl.textContent = modeLabel(state.mode);
    phaseEl.textContent = state.suddenDeath ? "Sudden Death" : phaseLabel(state.phase);
    timerCard.classList.toggle("hud-timer-critical", critical);
    timerText.classList.toggle("hud-timer-critical", critical);

    const rules = rulesFor(state.mode);
    const minPlayers = rules?.minPlayers ?? 2;
    const waiting = state.phase === MatchPhase.Waiting || state.phase === MatchPhase.Warmup || state.players.size < minPlayers;
    waitingChip.classList.toggle("hidden", !waiting);
    if (state.phase === MatchPhase.SuddenDeath) {
      timerSub.textContent = "First decisive score wins";
      timerSub.className = "mt-1 min-h-4 text-[0.56rem] font-bold uppercase tracking-[0.18em] text-gold-200";
    } else if (waiting) {
      timerSub.textContent = `Need ${Math.max(0, minPlayers - state.players.size)} more pilot(s)`;
      timerSub.className = "mt-1 min-h-4 text-[0.56rem] font-bold uppercase tracking-[0.18em] text-gold-200";
    } else if (state.timeRemainingSeconds <= 0 && live) {
      timerSub.textContent = "Tie-breaker active";
      timerSub.className = "mt-1 min-h-4 text-[0.56rem] font-bold uppercase tracking-[0.18em] text-alert-400";
    } else {
      timerSub.textContent = rules?.usesTeams ? "Team score race" : modeLabel(state.mode) === "Gun Game" ? "Weapon race" : "Score race";
      timerSub.className = "mt-1 min-h-4 text-[0.56rem] font-bold uppercase tracking-[0.18em] text-slate-500";
    }
  }

  function setLeaderboard(state: GameState | null, sessionId: string): void {
    if (!state) {
      lastPlayersSig = ""; playerCount.textContent = "0/8"; clear(lbRows); lbEmpty.classList.remove("hidden"); teamTotals.classList.add("hidden"); teamTotals.classList.remove("grid");
      return;
    }
    const players = sortedPlayers(state);
    const rules = rulesFor(state.mode);
    playerCount.textContent = `${state.players.size}/${rules?.maxPlayers ?? 8}`;
    const isTdm = state.mode === GameMode.TDM;
    teamTotals.classList.toggle("hidden", !isTdm);
    teamTotals.classList.toggle("grid", isTdm);
    if (isTdm) {
      let blue = 0; let red = 0;
      for (const p of players) { if (p.team === 1) blue += p.score; if (p.team === 2) red += p.score; }
      blueTotal.textContent = `Blue ${blue}`;
      redTotal.textContent = `Red ${red}`;
    }

    const sig = `${state.mode}|${sessionId}|${players.map((p) => p.id + ":" + scoreKey(p)).join(",")}`;
    if (sig === lastPlayersSig) return;
    lastPlayersSig = sig;
    clear(lbRows);
    lbEmpty.classList.toggle("hidden", players.length > 0);
    players.slice(0, 5).forEach((p, index) => {
      const row = el("div", "leaderboard-row grid grid-cols-[1.2rem_1fr_1.8rem_1.8rem_3.2rem] items-center gap-1 rounded-md px-2 py-1 text-[0.68rem]");
      if (p.id === sessionId) row.classList.add("is-local");
      if (!p.connected) row.classList.add("is-out");
      const rank = el("span", `font-mono font-bold ${index === 0 ? "text-gold-300" : "text-slate-500"}`, String(index + 1));
      const name = el("span", `truncate font-semibold ${p.id === sessionId ? "text-ion-200" : "text-slate-200"}`, formatPlayerName(p));
      name.title = formatPlayerName(p);
      row.append(rank, name, el("span", "text-right font-mono font-bold text-ion-300", String(p.kills)), el("span", "text-right font-mono text-slate-400", String(p.deaths)), el("span", "text-right font-mono font-bold text-white", String(p.score)));
      lbRows.append(row);
    });
  }

  function setVitals(state: GameState | null, sessionId: string): void {
    if (!state) {
      callsign.textContent = "Connecting..."; chassis.textContent = "Standard"; healthText.textContent = "0 / 0";
      healthFill.style.width = "0%"; healthFill.classList.remove("is-low"); shieldRow.classList.add("hidden"); shieldRow.classList.remove("flex");
      statusLine.textContent = ""; statusLine.className = "mt-1.5 min-h-4 text-[0.6rem] font-bold uppercase tracking-[0.18em] text-slate-500";
      return;
    }
    const player = sessionId ? state.players.get(sessionId) : undefined;
    if (!player) {
      callsign.textContent = "Observer"; chassis.textContent = "Awaiting spawn"; healthText.textContent = "0 / 0";
      healthFill.style.width = "0%"; shieldRow.classList.add("hidden"); shieldRow.classList.remove("flex");
      statusLine.textContent = "Spectating"; return;
    }
    const maxHealth = Math.max(1, player.maxHealth);
    const health = clamp(player.health, 0, maxHealth);
    const ratio = health / maxHealth;
    callsign.textContent = player.name || "Pilot";
    const team = state.mode === GameMode.TDM ? ` • ${TEAM_LABEL[player.team] ?? "Solo"}` : "";
    chassis.textContent = `${chassisName(player.chassis)}${team}`;
    healthText.textContent = `${Math.max(0, Math.ceil(health))} / ${maxHealth}`;
    healthFill.style.width = `${ratio * 100}%`;
    healthFill.classList.toggle("is-low", ratio <= 0.3 && player.isAlive);
    const hasShield = player.maxShield > 0 || player.shield > 0;
    shieldRow.classList.toggle("hidden", !hasShield);
    shieldRow.classList.toggle("flex", hasShield);
    if (hasShield) {
      shieldFill.style.width = `${pct(player.shield, Math.max(1, player.maxShield || player.shield))}%`;
      shieldText.textContent = String(Math.max(0, Math.ceil(player.shield)));
    }
    if (!player.isAlive) {
      statusLine.textContent = `Respawning in ${Math.max(0, Math.ceil(player.respawnTimerSeconds))}s`;
      statusLine.className = "mt-1.5 min-h-4 text-[0.6rem] font-bold uppercase tracking-[0.18em] text-alert-400";
    } else if (player.overheated) {
      statusLine.textContent = "Weapon overheated";
      statusLine.className = "mt-1.5 min-h-4 text-[0.6rem] font-bold uppercase tracking-[0.18em] text-gold-200";
    } else {
      statusLine.textContent = player.connected ? "Systems nominal" : "Signal lost";
      statusLine.className = "mt-1.5 min-h-4 text-[0.6rem] font-bold uppercase tracking-[0.18em] text-slate-500";
    }
  }

  function setLoadout(state: GameState | null, sessionId: string): void {
    clear(socketsRow); clear(powerupsRow); clear(gunGameTrack);
    gunGameWrap.classList.add("hidden");
    if (!state) { weaponMeta.textContent = "Ready"; return; }
    const player = sessionId ? state.players.get(sessionId) : undefined;
    const slots = player ? (CHASSIS_SOCKET_SLOTS[player.chassis as ChassisId] ?? CHASSIS_SOCKET_SLOTS[ChassisId.Standard]) : CHASSIS_SOCKET_SLOTS[ChassisId.Standard];
    const weapons = player?.weaponSockets;
    const activeIndex = player?.activeSocketIndex ?? 0;
    slots.forEach((slot, i) => {
      const weaponId = (weapons && weapons.length > i ? weapons[i] : (player?.equippedWeapon ?? WeaponId.BasePistol)) as number;
      const active = i === activeIndex;
      const card = el("div", `min-w-[5.8rem] flex-1 rounded-xl border px-2.5 py-2 ${active ? "border-ion-400/45 bg-ion-400/10" : "border-white/8 bg-white/[0.03]"}`);
      card.append(
        el("div", "text-[0.5rem] font-bold uppercase tracking-[0.18em] text-slate-500", slot === 0 ? "Front" : slot === 1 ? "Left" : slot === 2 ? "Right" : "Rear"),
        el("div", `mt-1 truncate text-[0.68rem] font-black uppercase tracking-[0.08em] ${active ? "text-white" : "text-slate-300"}`, shortWeapon(weaponId)),
      );
      socketsRow.append(card);
    });

    if (player) {
      const stats = WEAPON_STATS[player.equippedWeapon as WeaponId];
      const parts: string[] = [weaponName(player.equippedWeapon)];
      if (player.fireCooldownSeconds > 0) parts.push(`CD ${player.fireCooldownSeconds.toFixed(1)}s`);
      if (stats && stats.maxHeat > 0) parts.push(`Heat ${Math.round(player.weaponHeat)}/${stats.maxHeat}`);
      if (player.overheated) parts.push("OVERHEATED");
      weaponMeta.textContent = parts.join(" • ");
    } else {
      weaponMeta.textContent = "Ready";
    }

    if (player?.activePowerUps && player.activePowerUps.size > 0) {
      player.activePowerUps.forEach((pu: ActivePowerUpState) => {
        const def = POWER_UP_STATS[pu.powerUp as PowerUpId];
        const label = def ? def.displayName : `Power ${pu.powerUp}`;
        const chip = el("span", "rounded-full border border-plasma-400/25 bg-plasma-400/10 px-2 py-1 text-[0.56rem] font-bold uppercase tracking-[0.12em] text-plasma-400", pu.remainingSeconds > 0 ? `${label} ${Math.ceil(pu.remainingSeconds)}s` : label);
        powerupsRow.append(chip);
      });
    } else {
      powerupsRow.append(el("span", "text-[0.58rem] uppercase tracking-[0.14em] text-slate-600", "No active power-ups"));
    }

    if (state.mode === GameMode.GunGame) {
      gunGameWrap.classList.remove("hidden");
      const level = clamp(player?.gunGameLevel ?? 0, 0, GUN_GAME_SEQUENCE.length);
      gunGameLabelRight.textContent = `Tier ${Math.min(level + 1, GUN_GAME_SEQUENCE.length)}/${GUN_GAME_SEQUENCE.length}`;
      GUN_GAME_SEQUENCE.forEach((weaponId, idx) => {
        const done = idx < level;
        const current = idx === level;
        const seg = el("div", `group relative h-2 flex-1 rounded-full ${done ? "bg-ion-300" : current ? "bg-gold-300 animate-pulse" : "bg-white/10"}`);
        seg.title = weaponName(weaponId);
        gunGameTrack.append(seg);
      });
    }
  }

  function setFeed(state: GameState | null): void {
    if (!state) { feedItems.length = 0; lastFeedSig = ""; clear(feed); return; }
    const sigParts: string[] = [];
    state.killFeed.forEach((entry) => sigParts.push(feedKey(entry)));
    const sig = sigParts.join("||");
    if (sig !== lastFeedSig) {
      lastFeedSig = sig;
      const seen = new Set(feedItems.map((f) => f.key));
      state.killFeed.forEach((entry) => {
        const key = feedKey(entry);
        if (seen.has(key)) return;
        seen.add(key);
        // Copy now: schema entries are reused/shifted by later patches.
        feedItems.push({
          id: String(++feedSeq),
          key,
          born: performance.now(),
          killer: entry.killerId ? formatPlayerName({ name: entry.killerName, isBot: state.players.get(entry.killerId)?.isBot }) : "Arena",
          victim: formatPlayerName({ name: entry.victimName, isBot: state.players.get(entry.victimId)?.isBot }),
          weapon: entry.weapon,
          isAssist: entry.isAssist,
        });
      });
      while (feedItems.length > MATCH_CONFIG.maxKillFeedEntries) feedItems.shift();
    }
    const now = performance.now();
    const ttl = MATCH_CONFIG.killFeedLifetimeSeconds * 1000;
    for (let i = feedItems.length - 1; i >= 0; i--) {
      if (now - feedItems[i].born > ttl) feedItems.splice(i, 1);
    }
    clear(feed);
    for (const item of feedItems.slice(-4)) {
      const age = now - item.born;
      const opacity = age > ttl - 500 ? Math.max(0, (ttl - age) / 500) : 1;
      const row = el("div", "kill-feed-item hud-panel rounded-xl px-3 py-2 text-[0.66rem] font-semibold text-slate-200");
      row.style.opacity = String(opacity);
      const killer = el("span", "text-ion-200", item.killer);
      const sep = el("span", "mx-1.5 text-slate-500", item.isAssist ? "assist" : "→");
      const victim = el("span", "text-alert-400", item.victim);
      const weapon = el("span", "ml-2 text-[0.56rem] uppercase tracking-[0.12em] text-slate-500", shortWeapon(item.weapon));
      row.append(killer, sep, victim, weapon);
      feed.append(row);
    }
  }

  function setSensor(state: GameState | null, sessionId: string): void {
    clear(sensorArrows);
    if (!state || !sessionId) return;
    const local = state.players.get(sessionId);
    if (!local || !local.isAlive) return;
    const rivals: { dx: number; dy: number; dist: number }[] = [];
    state.players.forEach((p) => {
      if (p.id === sessionId || !p.isAlive || !p.connected) return;
      const dx = p.x - local.x;
      const dy = p.y - local.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      rivals.push({ dx, dy, dist });
    });
    rivals.sort((a, b) => a.dist - b.dist);
    const maxDist = 1200;
    for (const r of rivals.slice(0, 6)) {
      const angle = Math.atan2(r.dy, r.dx);
      const proximity = 1 - clamp(r.dist / maxDist, 0, 1);
      const size = 10 + proximity * 10;
      const alpha = 0.18 + proximity * 0.72;
      const radius = 140;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      const arrow = el("div", "enemy-sensor-arrow absolute left-1/2 top-1/2");
      arrow.style.width = `${size}px`;
      arrow.style.height = `${size}px`;
      arrow.style.opacity = String(alpha);
      arrow.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) rotate(${angle + Math.PI / 2}rad)`;
      arrow.style.borderLeft = `${size * 0.45}px solid transparent`;
      arrow.style.borderRight = `${size * 0.45}px solid transparent`;
      arrow.style.borderBottom = `${size}px solid rgba(251, 113, 133, ${0.65 + proximity * 0.35})`;
      arrow.style.filter = `drop-shadow(0 0 ${4 + proximity * 8}px rgba(251,113,133,${0.5 + proximity * 0.4}))`;
      sensorArrows.append(arrow);
    }
  }

  // periodic feed fade refresh
  window.setInterval(() => {
    if (root.classList.contains("hidden")) return;
    // just re-render feed opacities by trimming expired items; state is re-applied on next update
    const now = performance.now();
    const ttl = MATCH_CONFIG.killFeedLifetimeSeconds * 1000;
    let changed = false;
    for (let i = feedItems.length - 1; i >= 0; i--) {
      if (now - feedItems[i].born > ttl) { feedItems.splice(i, 1); changed = true; }
    }
    if (changed) { lastFeedSig = ""; }
  }, 250);

  return {
    element: root,
    update(snapshot) {
      setTimer(snapshot.state);
      setLeaderboard(snapshot.state, snapshot.sessionId);
      setVitals(snapshot.state, snapshot.sessionId);
      setLoadout(snapshot.state, snapshot.sessionId);
      setFeed(snapshot.state);
      setSensor(snapshot.state, snapshot.sessionId);
    },
    setVisible(visible) {
      root.classList.toggle("hidden", !visible);
    },
  };
}


import {
  CHASSIS_SOCKET_SLOTS,
  ChassisId,
  GameMode,
  GUN_GAME_SEQUENCE,
  MATCH_CONFIG,
  MatchPhase,
  MODE_RULES,
  TeamId,
  WEAPON_STATS,
  WeaponId,
  formatPlayerName,
  type ActivePowerUpState,
  type GameState,
  type KillFeedEntryState,
  type PlayerState,
} from "shared";
import { clamp, clear, el, formatClock } from "./dom";
import { modeName, phaseName, pilots, powerUpName, slotName, weaponName, weaponShort } from "./i18n";
import type { SessionSnapshot } from "./session";
import { cameraView } from "../scene/viewport";

export interface HudView {
  element: HTMLElement;
  update(snapshot: SessionSnapshot): void;
  setVisible(visible: boolean): void;
}

const PANEL = "hud-panel";
const SEGMENTS = 10;
const LOW_HEALTH = 0.3;
const STREAK_BANNER_MIN = 3;
const STREAK_BANNER_MS = 2600;
const SENSOR_RANGE = 1200;
/** Distance from the screen edge where sensor arrows sit (px). */
const SENSOR_EDGE_INSET = 56;
/** A rival this far inside the screen edge is visible; no arrow needed (px). */
const SENSOR_ONSCREEN_MARGIN = 24;

function sortedPlayers(state: GameState): PlayerState[] {
  const players: PlayerState[] = [];
  state.players.forEach((p) => players.push(p));
  return players.sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
}

interface FeedItem {
  key: string;
  born: number;
  node: HTMLElement;
}

function feedKey(entry: KillFeedEntryState): string {
  return `${entry.id}|${entry.killerId}|${entry.victimId}|${entry.weapon}|${entry.tick}|${entry.isAssist}`;
}

export function createHudView(): HudView {
  const root = el("div", "absolute inset-0 z-10 hidden");

  // Screen-edge feedback: red vignette at low armour, brief flash on damage.
  const vignette = el("div", "hud-vignette pointer-events-none absolute inset-0 opacity-0");
  const hitFlash = el("div", "hud-hit-flash pointer-events-none absolute inset-0 opacity-0");

  // ── Broadcast scoreboard (top centre) ────────────────────────────────────
  const scoreboard = el("div", "absolute left-1/2 top-5 flex -translate-x-1/2 flex-col items-center gap-1.5");
  const bug = el("div", `${PANEL} flex items-stretch`);
  const modeEl = el("div", "text-label flex items-center px-4", "");
  const clock = el("div", "hud-clock numeric flex items-center bg-hazard px-5 text-[2rem] font-bold leading-[2.75rem] text-void", "00:00");
  const limitEl = el("div", "text-label flex items-center gap-1.5 px-4", "");
  bug.append(modeEl, clock, limitEl);
  const subline = el("div", "font-display hidden bg-void/85 px-3 py-0.5 text-sm font-bold uppercase tracking-[0.16em]", "");
  scoreboard.append(bug, subline);

  // ── Kill feed (top left) ─────────────────────────────────────────────────
  const feed = el("div", "pointer-events-none absolute left-6 top-6 flex w-[22.5rem] max-w-[calc(100vw-3rem)] flex-col gap-1.5");
  feed.setAttribute("aria-live", "polite");

  // ── Leaderboard (top right) ──────────────────────────────────────────────
  const leaderboard = el("section", `${PANEL} absolute right-6 top-6 w-[18.75rem] max-w-[calc(100vw-3rem)]`);
  leaderboard.setAttribute("aria-label", "Clasificación");
  const teamTotals = el("div", "hidden grid-cols-2 border-b border-edge");
  const blueTotal = el("div", "numeric flex items-center justify-between border-t-4 border-t-ally px-3 py-1.5 text-lg font-bold");
  const orangeTotal = el("div", "numeric flex items-center justify-between border-t-4 border-t-rival px-3 py-1.5 text-lg font-bold");
  teamTotals.append(blueTotal, orangeTotal);
  const LB_COLS = "grid grid-cols-[1.75rem_1fr_2.1rem_2.1rem_3.6rem] items-center";
  const lbHead = el("div", `${LB_COLS} text-label border-b border-edge px-3 py-2 text-[0.8rem]`);
  lbHead.append(el("span", "", "#"), el("span", "", "Piloto"), el("span", "text-right", "B"), el("span", "text-right", "M"), el("span", "text-right", "Pts"));
  const lbRows = el("div");
  leaderboard.append(teamTotals, lbHead, lbRows);

  // ── Streak lower third ───────────────────────────────────────────────────
  const banner = el("div", "chamfer-banner pointer-events-none absolute left-1/2 top-36 hidden -translate-x-1/2 items-stretch");
  const bannerTag = el("div", "text-display bg-rival px-6 py-1.5 text-xl text-void", "");
  const bannerText = el("div", "font-display bg-void/90 px-6 py-1.5 text-xl font-bold tracking-[0.06em] text-ink", "");
  banner.append(bannerTag, bannerText);

  // ── Down / respawn notice (centre) ───────────────────────────────────────
  const downNotice = el("div", "pointer-events-none absolute left-1/2 top-[58%] hidden -translate-x-1/2 flex-col items-center gap-1");
  const downTitle = el("div", "text-display bg-damage px-6 py-1 text-3xl text-void", "Derribado");
  const downText = el("div", "font-display bg-void/90 px-4 py-1 text-lg font-bold tracking-[0.08em] text-ink", "");
  downNotice.append(downTitle, downText);

  // ── Armour panel (bottom left) ───────────────────────────────────────────
  const vitals = el("section", `${PANEL} absolute bottom-6 left-6 flex w-[23.75rem] max-w-[calc(100vw-3rem)] flex-col gap-2.5 px-4 py-3.5`);
  vitals.setAttribute("aria-label", "Blindaje");
  const vitalsHead = el("div", "flex items-baseline justify-between");
  const armourLabel = el("span", "text-label", "Blindaje");
  const armourValue = el("span", "numeric text-[1.6rem] font-bold leading-none");
  const armourNow = el("span", "", "0");
  const armourMax = el("span", "text-base text-dim", " / 0");
  armourValue.append(armourNow, armourMax);
  vitalsHead.append(armourLabel, armourValue);
  const segments = el("div", "grid grid-cols-10 gap-[3px]");
  const segmentEls: HTMLElement[] = [];
  for (let i = 0; i < SEGMENTS; i += 1) {
    const seg = el("span", "h-3 bg-line");
    segmentEls.push(seg);
    segments.append(seg);
  }
  const shieldRow = el("div", "hidden items-center gap-2.5");
  const shieldTrack = el("span", "relative h-1.5 flex-1 bg-line");
  const shieldFill = el("span", "absolute inset-y-0 left-0 bg-signal-soft");
  shieldTrack.append(shieldFill);
  const shieldText = el("span", "numeric w-9 text-right text-sm font-bold text-signal-soft", "0");
  shieldRow.append(el("span", "text-label text-[0.8rem] text-signal-soft", "Escudo"), shieldTrack, shieldText);
  const effects = el("div", "flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1");
  vitals.append(vitalsHead, segments, shieldRow, effects);

  // ── Loadout (bottom centre) ──────────────────────────────────────────────
  const loadout = el("section", "absolute bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2");
  loadout.setAttribute("aria-label", "Armas");
  const gunGame = el("div", `${PANEL} hidden items-center gap-1 px-2 py-1.5`);
  const sockets = el("div", "flex items-end gap-2");
  loadout.append(gunGame, sockets);

  // ── Off-screen rival sensor ──────────────────────────────────────────────
  const sensor = el("div", "pointer-events-none absolute inset-0");

  root.append(vignette, hitFlash, sensor, scoreboard, feed, leaderboard, banner, downNotice, vitals, loadout);

  // ── Render state (signatures avoid rebuilding DOM 20×/s) ─────────────────
  let boardSig = "";
  let loadoutSig = "";
  let effectsSig = "";
  let gunGameSig = "";
  let lastHealth = -1;
  let bannerTimer = 0;
  const streaks = new Map<string, number>();
  const feedItems: FeedItem[] = [];
  const feedSeen = new Set<string>();

  function setScoreboard(state: GameState): void {
    const live = state.phase === MatchPhase.Active || state.phase === MatchPhase.SuddenDeath;
    const critical = live && state.timeRemainingSeconds <= 15;
    clock.textContent = formatClock(state.timeRemainingSeconds);
    clock.classList.toggle("bg-hazard", !critical);
    clock.classList.toggle("bg-damage", critical);
    clock.classList.toggle("hud-timer-critical", critical);
    modeEl.textContent = modeName(state.mode);
    const rules = MODE_RULES[state.mode as GameMode];
    clear(limitEl);
    limitEl.append(
      document.createTextNode(state.mode === GameMode.GunGame ? "Armas" : "Límite"),
      el("span", "numeric text-ink", String(state.mode === GameMode.GunGame ? GUN_GAME_SEQUENCE.length : rules?.killLimit ?? 0)),
    );

    const minPlayers = rules?.minPlayers ?? 2;
    let text = "";
    let tone = "text-hazard";
    if (state.suddenDeath || state.phase === MatchPhase.SuddenDeath) {
      text = "Muerte súbita · la próxima baja decide";
      tone = "text-damage";
    } else if (state.players.size < minPlayers) {
      text = `Esperando rivales · falta ${pilots(minPlayers - state.players.size)}`;
    } else if (!live) {
      text = phaseName(state.phase);
    } else if (state.timeRemainingSeconds <= 0) {
      text = "Desempate en curso";
      tone = "text-damage";
    }
    subline.textContent = text;
    subline.className = `font-display bg-void/85 px-3 py-0.5 text-sm font-bold uppercase tracking-[0.16em] ${tone} ${text ? "" : "hidden"}`;
  }

  function setLeaderboard(state: GameState, sessionId: string): void {
    const players = sortedPlayers(state);
    const isTdm = state.mode === GameMode.TDM;
    const sig = `${state.mode}|${sessionId}|${players.map((p) => `${p.id}:${p.name}:${p.score}:${p.kills}:${p.deaths}:${p.team}:${p.connected ? 1 : 0}`).join(",")}`;
    if (sig === boardSig) return;
    boardSig = sig;

    teamTotals.classList.toggle("hidden", !isTdm);
    teamTotals.classList.toggle("grid", isTdm);
    if (isTdm) {
      let blue = 0;
      let orange = 0;
      for (const p of players) {
        if (p.team === TeamId.Blue) blue += p.score;
        if (p.team === TeamId.Red) orange += p.score;
      }
      clear(blueTotal);
      blueTotal.append(el("span", "text-label text-ally", "Azul"), document.createTextNode(String(blue)));
      clear(orangeTotal);
      orangeTotal.append(el("span", "text-label text-rival", "Naranja"), document.createTextNode(String(orange)));
    }

    clear(lbRows);
    const top = players.slice(0, 5);
    const local = players.findIndex((p) => p.id === sessionId);
    const rows = local >= 5 ? [...top.slice(0, 4), players[local]!] : top;
    rows.forEach((p) => {
      const rank = players.indexOf(p) + 1;
      const isLocal = p.id === sessionId;
      const nameColor = isLocal ? "text-signal" : isTdm ? (p.team === TeamId.Blue ? "text-ally" : "text-rival") : "text-ink";
      const row = el("div", `${LB_COLS} numeric px-3 py-1.5 text-[0.95rem] ${isLocal ? "bg-signal/10" : ""} ${p.connected ? "" : "opacity-50"}`);
      const name = el("span", `truncate font-sans font-semibold ${nameColor}`, formatPlayerName(p));
      name.title = formatPlayerName(p);
      row.append(
        el("span", rank === 1 ? "text-hazard" : "text-dim", String(rank)),
        name,
        el("span", "text-right", String(p.kills)),
        el("span", "text-right text-dim", String(p.deaths)),
        el("span", "text-right font-bold", String(p.score)),
      );
      lbRows.append(row);
    });
  }

  function setVitals(state: GameState, player: PlayerState | undefined): void {
    vitals.classList.toggle("hidden", !player);
    if (!player) {
      vignette.style.opacity = "0";
      return;
    }
    const maxHealth = Math.max(1, player.maxHealth);
    const health = clamp(player.health, 0, maxHealth);
    const ratio = health / maxHealth;
    const low = ratio <= LOW_HEALTH && player.isAlive;
    armourNow.textContent = String(Math.ceil(health));
    armourMax.textContent = ` / ${maxHealth}`;
    armourNow.className = low ? "text-damage" : "";
    const filled = ratio * SEGMENTS;
    segmentEls.forEach((seg, i) => {
      const amount = clamp(filled - i, 0, 1);
      seg.style.background = amount > 0 ? (low ? "var(--color-damage)" : "var(--color-signal)") : "";
      seg.style.opacity = amount > 0 && amount < 1 ? String(0.35 + amount * 0.5) : "1";
    });
    vignette.style.opacity = low ? String(0.55 + (1 - ratio / LOW_HEALTH) * 0.45) : "0";
    if (lastHealth >= 0 && health < lastHealth && player.isAlive) {
      hitFlash.classList.remove("is-hit");
      void hitFlash.offsetWidth; // restart the CSS animation
      hitFlash.classList.add("is-hit");
    }
    lastHealth = player.isAlive ? health : -1;

    const hasShield = player.maxShield > 0 || player.shield > 0;
    shieldRow.classList.toggle("hidden", !hasShield);
    shieldRow.classList.toggle("flex", hasShield);
    if (hasShield) {
      const max = Math.max(1, player.maxShield || player.shield);
      shieldFill.style.width = `${clamp((player.shield / max) * 100, 0, 100)}%`;
      shieldText.textContent = String(Math.max(0, Math.ceil(player.shield)));
    }

    const fx: string[] = [];
    player.activePowerUps?.forEach((pu: ActivePowerUpState) => fx.push(`${pu.powerUp}:${Math.ceil(pu.remainingSeconds)}`));
    const sig = fx.join(",");
    if (sig !== effectsSig) {
      effectsSig = sig;
      clear(effects);
      player.activePowerUps?.forEach((pu: ActivePowerUpState) => {
        const chip = el("span", "flex items-center gap-2");
        chip.append(
          el("span", "h-2.5 w-2.5 rotate-45 bg-hazard"),
          el("span", "font-display text-sm font-bold uppercase tracking-[0.14em] text-hazard", powerUpName(pu.powerUp)),
        );
        if (pu.remainingSeconds > 0) chip.append(el("span", "numeric text-sm text-ink", `${Math.ceil(pu.remainingSeconds)} s`));
        effects.append(chip);
      });
    }

    downNotice.classList.toggle("hidden", player.isAlive);
    downNotice.classList.toggle("flex", !player.isAlive);
    if (!player.isAlive) {
      downText.textContent = `Reapareces en ${Math.max(0, Math.ceil(player.respawnTimerSeconds))} s`;
    }
    void state;
  }

  function setLoadout(state: GameState, player: PlayerState | undefined): void {
    loadout.classList.toggle("hidden", !player);
    if (!player) return;
    const slots = CHASSIS_SOCKET_SLOTS[player.chassis as ChassisId] ?? CHASSIS_SOCKET_SLOTS[ChassisId.Standard];
    const weapons = Array.from(player.weaponSockets ?? []);
    const active = player.activeSocketIndex ?? 0;
    const equipped = player.equippedWeapon as WeaponId;
    const stats = WEAPON_STATS[equipped];
    const heat = stats && stats.maxHeat > 0 ? clamp(player.weaponHeat / stats.maxHeat, 0, 1) : -1;
    const sig = `${player.chassis}|${weapons.join(",")}|${active}|${equipped}|${heat >= 0 ? Math.round(heat * 50) : -1}|${player.overheated ? 1 : 0}`;
    if (sig !== loadoutSig) {
      loadoutSig = sig;
      clear(sockets);
      slots.forEach((slot, i) => {
        const weapon = (weapons.length > i ? weapons[i] : equipped) as WeaponId;
        if (i === active) {
          const big = el("div", `chamfer flex w-[16rem] flex-col gap-2 border bg-void/90 px-3.5 py-3 ${heat >= 0 ? "border-laser" : "border-signal"}`);
          const head = el("div", "flex items-center justify-between gap-2");
          head.append(el("span", "text-display truncate text-[1.35rem] leading-none", weaponName(equipped)), el("span", "text-label text-[0.75rem]", slotName(slot)));
          big.append(head);
          if (heat >= 0) {
            const row = el("div", "flex items-center gap-2");
            const track = el("span", "relative h-2 flex-1 bg-line");
            const fill = el("span", `absolute inset-y-0 left-0 ${player.overheated ? "bg-damage" : "bg-gradient-to-r from-laser to-rival"}`);
            fill.style.width = `${Math.round(heat * 100)}%`;
            track.append(fill);
            row.append(
              el("span", `text-label text-[0.75rem] ${player.overheated ? "text-damage" : ""}`, player.overheated ? "Sobrecalentado" : "Calor"),
              track,
              el("span", "numeric w-10 text-right text-sm font-bold", `${Math.round(heat * 100)}%`),
            );
            big.append(row);
          }
          sockets.append(big);
        } else {
          const small = el("div", `${PANEL} flex h-[3.75rem] w-[9.5rem] flex-col justify-center px-3`);
          small.append(
            el("span", "font-display truncate text-[1.05rem] font-bold uppercase text-ink-soft", weaponName(weapon)),
            el("span", "text-label text-[0.7rem]", slotName(slot)),
          );
          sockets.append(small);
        }
      });
    }

    const isGunGame = state.mode === GameMode.GunGame;
    gunGame.classList.toggle("hidden", !isGunGame);
    gunGame.classList.toggle("flex", isGunGame);
    if (isGunGame) {
      const level = clamp(player.gunGameLevel ?? 0, 0, GUN_GAME_SEQUENCE.length - 1);
      const gsig = String(level);
      if (gsig !== gunGameSig) {
        gunGameSig = gsig;
        clear(gunGame);
        GUN_GAME_SEQUENCE.forEach((weaponId, idx) => {
          const done = idx < level;
          const current = idx === level;
          const tone = current ? "bg-hazard text-void" : done ? "bg-signal-deep text-signal" : "text-dim";
          gunGame.append(el("span", `font-display px-2 py-0.5 text-xs font-bold uppercase tracking-[0.12em] ${tone}`, weaponShort(weaponId)));
        });
      }
    }
  }

  function setFeed(state: GameState, sessionId: string): void {
    const now = performance.now();
    if (feedSeen.size > 256) {
      // Only entries still in the synced feed can reappear; forget the rest.
      const live = new Set<string>();
      state.killFeed.forEach((entry) => live.add(feedKey(entry)));
      for (const key of feedSeen) if (!live.has(key)) feedSeen.delete(key);
    }
    state.killFeed.forEach((entry) => {
      const key = feedKey(entry);
      if (feedSeen.has(key)) return;
      feedSeen.add(key);
      const isLocalKiller = entry.killerId === sessionId;
      const isLocalVictim = entry.victimId === sessionId;
      const edge = isLocalKiller ? "border-l-signal" : isLocalVictim ? "border-l-damage" : entry.killerId ? "border-l-rival" : "border-l-edge";
      const node = el("div", `kill-feed-item flex h-9 items-center gap-2.5 border-l-[3px] ${edge} bg-void/85 px-3 text-base font-semibold`);
      const killer = entry.killerId ? formatPlayerName({ name: entry.killerName, isBot: state.players.get(entry.killerId)?.isBot }) : "La arena";
      const victim = formatPlayerName({ name: entry.victimName, isBot: state.players.get(entry.victimId)?.isBot });
      node.append(
        el("span", `truncate ${isLocalKiller ? "text-signal" : "text-ink"}`, killer),
        el("span", "font-display shrink-0 border border-edge px-1.5 text-[0.8rem] font-bold uppercase tracking-[0.12em] text-dim", entry.isAssist ? "Asist." : weaponShort(entry.weapon)),
        el("span", `truncate ${isLocalVictim ? "text-damage" : "text-ink"}`, victim),
      );
      feedItems.push({ key, born: now, node });
      feed.append(node);
    });
    pruneFeed(now);
  }

  function pruneFeed(now: number): void {
    const ttl = MATCH_CONFIG.killFeedLifetimeSeconds * 1000;
    while (feedItems.length > MATCH_CONFIG.maxKillFeedEntries || (feedItems[0] && now - feedItems[0].born > ttl)) {
      feedItems.shift()!.node.remove();
    }
    for (const item of feedItems) {
      const age = now - item.born;
      item.node.style.opacity = age > ttl - 500 ? String(clamp((ttl - age) / 500, 0, 1)) : "1";
    }
  }

  function setStreaks(state: GameState, sessionId: string): void {
    state.players.forEach((p) => {
      const prev = streaks.get(p.id) ?? 0;
      streaks.set(p.id, p.killStreak);
      if (p.killStreak > prev && p.killStreak >= STREAK_BANNER_MIN) {
        bannerTag.textContent = `Racha ×${p.killStreak}`;
        bannerText.textContent = p.id === sessionId ? "¡Estás imparable!" : `${formatPlayerName(p)} está imparable`;
        bannerTag.className = `text-display px-6 py-1.5 text-xl text-void ${p.id === sessionId ? "bg-signal" : "bg-rival"}`;
        banner.classList.remove("hidden");
        banner.classList.add("flex");
        window.clearTimeout(bannerTimer);
        bannerTimer = window.setTimeout(() => {
          banner.classList.add("hidden");
          banner.classList.remove("flex");
        }, STREAK_BANNER_MS);
      }
    });
  }

  function setSensor(state: GameState, player: PlayerState | undefined, sessionId: string): void {
    clear(sensor);
    if (!player || !player.isAlive) return;
    const rivals: { x: number; y: number; proximity: number; ally: boolean }[] = [];
    const isTdm = state.mode === GameMode.TDM;
    state.players.forEach((p) => {
      if (p.id === sessionId || !p.isAlive || !p.connected) return;
      const dx = p.x - player.x;
      const dy = p.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      rivals.push({ x: p.x, y: p.y, proximity: 1 - clamp(dist / SENSOR_RANGE, 0, 1), ally: isTdm && p.team === player.team });
    });
    rivals.sort((a, b) => b.proximity - a.proximity);
    const w = window.innerWidth;
    const h = window.innerHeight;
    const camX = cameraView.ready ? cameraView.x : player.x;
    const camY = cameraView.ready ? cameraView.y : player.y;
    const inset = SENSOR_EDGE_INSET;
    for (const r of rivals.slice(0, 6)) {
      if (r.ally) continue;
      // Screen position of the rival relative to the screen centre.
      const sx = r.x - camX;
      const sy = r.y - camY;
      if (Math.abs(sx) < w / 2 - SENSOR_ONSCREEN_MARGIN && Math.abs(sy) < h / 2 - SENSOR_ONSCREEN_MARGIN) continue;
      const angle = Math.atan2(sy, sx);
      // Slide along the ray from the centre until it meets the inset frame.
      const halfW = w / 2 - inset;
      const halfH = h / 2 - inset;
      const t = Math.min(halfW / Math.max(Math.abs(Math.cos(angle)), 1e-6), halfH / Math.max(Math.abs(Math.sin(angle)), 1e-6));
      const size = 12 + r.proximity * 12;
      const arrow = el("div", "absolute left-1/2 top-1/2 h-0 w-0");
      arrow.style.transform = `translate(-50%, -50%) translate(${Math.cos(angle) * t}px, ${Math.sin(angle) * t}px) rotate(${angle + Math.PI / 2}rad)`;
      arrow.style.borderLeft = `${size * 0.5}px solid transparent`;
      arrow.style.borderRight = `${size * 0.5}px solid transparent`;
      arrow.style.borderBottom = `${size}px solid var(--color-rival)`;
      arrow.style.opacity = String(0.35 + r.proximity * 0.65);
      sensor.append(arrow);
    }
  }

  // Fade/expire kill-feed rows between state patches.
  window.setInterval(() => {
    if (!root.classList.contains("hidden")) pruneFeed(performance.now());
  }, 200);

  return {
    element: root,
    update(snapshot) {
      const state = snapshot.state;
      if (!state) return;
      const player = snapshot.sessionId ? state.players.get(snapshot.sessionId) : undefined;
      setScoreboard(state);
      setLeaderboard(state, snapshot.sessionId);
      setVitals(state, player);
      setLoadout(state, player);
      setFeed(state, snapshot.sessionId);
      setStreaks(state, snapshot.sessionId);
      setSensor(state, player, snapshot.sessionId);
    },
    setVisible(visible) {
      root.classList.toggle("hidden", !visible);
      if (!visible) {
        lastHealth = -1;
        vignette.style.opacity = "0";
      }
    },
  };
}

import {
  ALL_CHASSIS_IDS,
  ALL_GAME_MODES,
  CHASSIS_STATS,
  ChassisId,
  GameMode,
  MATCH_CONFIG,
  MatchPhase,
  MODE_RULES,
  PLAYER_NAME,
  ROOM_CODE,
  generateRoomCode,
  normalizeRoomCode,
  parseRoomCode,
  type PlayerState,
  formatPlayerName,
} from "shared";
import { audioEngine } from "../audio/index";
import { chassisSvg } from "./chassis-art";
import { clear, copyText, el } from "./dom";
import { HOTKEYS } from "./hotkeys";
import { CHASSIS_ROLE, CHASSIS_TRAIT, MODE_NAME, modeName, modeSummary, pilots, socketSummary, teamName } from "./i18n";
import { iconHolder, keyCap, logoSvg, mouseSvg, soundSvg, wasdCluster } from "./icons";
import { session, type JoinOptions, type SessionSnapshot } from "./session";

export interface EntryView {
  element: HTMLElement;
  setBusy(busy: boolean): void;
  setError(message: string | null): void;
  focus(): void;
  showLobby(snapshot: SessionSnapshot): void;
  hideLobby(): void;
}

const STORAGE_KEY = "orbit-arena.nickname";
const CHASSIS_KEY = "orbit-arena.chassis";
const MODE_KEY = "orbit-arena.mode";
const BOTS_KEY = "orbit-arena.bots";

function readStored(key: string): string {
  try { return window.localStorage.getItem(key) ?? ""; } catch { return ""; }
}
function writeStored(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}
function readStoredChassis(): ChassisId {
  const n = Number(readStored(CHASSIS_KEY));
  return ALL_CHASSIS_IDS.includes(n as ChassisId) ? (n as ChassisId) : ChassisId.Standard;
}
function readStoredMode(): GameMode {
  const n = Number(readStored(MODE_KEY));
  return ALL_GAME_MODES.includes(n as GameMode) ? (n as GameMode) : GameMode.FFA;
}
function randomCallsign(): string {
  return `Piloto-${Math.floor(100 + Math.random() * 900)}`;
}

/** Stat bars are relative to the best chassis in each column. */
const STAT_MAX = {
  hp: Math.max(...ALL_CHASSIS_IDS.map((id) => CHASSIS_STATS[id].maxHealth)),
  speed: Math.max(...ALL_CHASSIS_IDS.map((id) => CHASSIS_STATS[id].maxSpeed)),
  accel: Math.max(...ALL_CHASSIS_IDS.map((id) => CHASSIS_STATS[id].acceleration)),
  mass: Math.max(...ALL_CHASSIS_IDS.map((id) => CHASSIS_STATS[id].mass)),
};

const MODE_DOT: Record<GameMode, string> = {
  [GameMode.FFA]: "bg-signal",
  [GameMode.TDM]: "bg-rival",
  [GameMode.GunGame]: "bg-hazard",
};

const BTN_GHOST = "h-11 border border-edge px-4 font-display text-[0.95rem] font-bold uppercase tracking-[0.12em] text-ink-soft transition hover:border-edge-strong hover:text-ink disabled:cursor-wait disabled:opacity-50";
const BTN_OUTLINE_SIGNAL = "h-11 border border-signal px-4 font-display text-[0.95rem] font-bold uppercase tracking-[0.12em] text-signal transition hover:bg-signal/10 disabled:cursor-not-allowed disabled:opacity-40";
const FIELD = "w-full border border-edge bg-panel text-ink outline-none transition placeholder:text-dim focus:border-signal disabled:opacity-60";

/** Decorative octagonal arena behind the hangar (the live scene appears in the lobby). */
function arenaBackdrop(): HTMLElement {
  const wrap = el("div", "pointer-events-none absolute inset-0 hidden overflow-hidden lg:block");
  wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML = `<svg class="absolute left-[36rem] top-1/2 h-[118%] -translate-y-1/2" viewBox="-400 -400 800 800" fill="none">
    <circle r="392" stroke="#3fe0f0" stroke-opacity="0.12" stroke-width="18"/>
    <polygon points="-160,-380 160,-380 380,-160 380,160 160,380 -160,380 -380,160 -380,-160" fill="#121821" stroke="#2a3644" stroke-width="2"/>
    <polygon points="-105,-250 105,-250 250,-105 250,105 105,250 -105,250 -250,105 -250,-105" stroke="#1f2833" stroke-width="2"/>
    <path d="M0 -380V380M-380 0H380" stroke="#1a222d" stroke-width="2"/>
    <circle r="392" stroke="#3fe0f0" stroke-opacity="0.55" stroke-width="2"/>
    <circle r="402" stroke="#3fe0f0" stroke-opacity="0.18" stroke-dasharray="4 10"/>
    <circle cx="-180" cy="-170" r="22" fill="#19212c" stroke="#2a3644" stroke-width="2"/>
    <circle cx="180" cy="170" r="22" fill="#19212c" stroke="#2a3644" stroke-width="2"/>
    <circle cx="195" cy="-185" r="16" fill="#3a1d17" stroke="#ff8a2a" stroke-opacity="0.7" stroke-width="2"/>
  </svg>`;
  return wrap;
}

/** One "Cómo se juega" row: the input drawn as icons, then what it does. */
function controlKeys(...parts: Array<HTMLElement | string>): HTMLElement {
  const keys = el("span", "flex items-center gap-1.5 text-dim");
  for (const part of parts) keys.append(typeof part === "string" ? el("span", "text-xs font-bold", part) : part);
  return keys;
}

function controlsPanel(onClose: () => void): HTMLElement {
  const panel = el("div", "absolute right-6 top-20 z-20 hidden w-[24rem] max-w-[calc(100vw-3rem)] border border-edge bg-panel p-5 shadow-2xl");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Cómo se juega");
  const head = el("div", "mb-3 flex items-center justify-between");
  head.append(el("h2", "text-display m-0 text-xl", "Cómo se juega"));
  const close = el("button", "grid h-9 w-9 place-items-center border border-edge text-ink-soft hover:text-ink", "✕") as HTMLButtonElement;
  close.type = "button";
  close.setAttribute("aria-label", "Cerrar");
  close.addEventListener("click", onClose);
  head.append(close);
  const list = el("dl", "m-0 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm");
  const mouse = (button: "left" | "right" | "move", label: string) => {
    const icon = iconHolder(mouseSvg(button), "inline-grid place-items-center text-ink-soft");
    icon.setAttribute("role", "img");
    icon.setAttribute("aria-label", label);
    return icon;
  };
  const rows: Array<[HTMLElement, string]> = [
    [controlKeys(wasdCluster()), "Mover el robot"],
    [controlKeys(mouse("move", "Mover el ratón")), "Apuntar"],
    [controlKeys(mouse("left", "Clic izquierdo")), "Disparar"],
    [controlKeys(keyCap("Espacio", true), "/", mouse("right", "Clic derecho")), "Habilidad (impulso del Scout)"],
    [controlKeys(keyCap(HOTKEYS.toggleHud.label)), "Ocultar / mostrar el HUD"],
    [controlKeys(keyCap(HOTKEYS.leaveMatch.label, true)), "Salir de la partida"],
  ];
  for (const [keys, what] of rows) {
    const dt = el("dt", "flex min-h-8 items-center");
    dt.append(keys);
    list.append(dt, el("dd", "m-0 text-ink-soft", what));
  }
  panel.append(
    head,
    list,
    el("p", "mt-4 mb-0 text-sm leading-relaxed text-muted", "Cada choque cuenta: la masa decide quién sale despedido. Rompe cajas para conseguir armas y revienta barriles cerca de tus rivales."),
  );
  return panel;
}

export function createEntryView(onJoin: (options: JoinOptions) => void): EntryView {
  const root = el("section", "absolute inset-0 z-30 overflow-y-auto bg-void ui-interactive");
  root.setAttribute("aria-label", "Hangar");
  const backdrop = arenaBackdrop();

  // ── Top bar ──────────────────────────────────────────────────────────────
  const topBar = el("header", "relative z-10 flex min-h-[4.5rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-void/85 px-6 py-3 lg:px-10");
  const brand = el("div", "flex items-center gap-4");
  const mark = iconHolder(logoSvg(40), "grid h-10 w-10 shrink-0 place-items-center");
  const title = el("h1", "text-display m-0 whitespace-nowrap text-[1.75rem] leading-none");
  title.append(document.createTextNode("Orbit "), el("span", "text-signal", "Arena"));
  brand.append(mark, title, el("span", "text-label hidden border-l border-edge pl-4 sm:inline", "Liga orbital"));
  const tools = el("div", "flex gap-2");
  const helpBtn = el("button", BTN_GHOST, "Cómo se juega") as HTMLButtonElement;
  helpBtn.type = "button";
  helpBtn.setAttribute("aria-expanded", "false");
  const soundBtn = el("button", `${BTN_GHOST} grid w-11 place-items-center px-0`) as HTMLButtonElement;
  soundBtn.type = "button";
  tools.append(helpBtn, soundBtn);
  topBar.append(brand, tools);

  const help = controlsPanel(() => toggleHelp(false));
  function toggleHelp(open: boolean): void {
    help.classList.toggle("hidden", !open);
    helpBtn.setAttribute("aria-expanded", String(open));
  }
  helpBtn.addEventListener("click", () => toggleHelp(help.classList.contains("hidden")));

  function syncSound(): void {
    const muted = audioEngine.isMuted;
    soundBtn.innerHTML = soundSvg(muted);
    soundBtn.classList.toggle("text-dim", muted);
    const label = muted ? "Activar el sonido" : "Silenciar el sonido";
    soundBtn.title = label;
    soundBtn.setAttribute("aria-label", label);
    soundBtn.setAttribute("aria-pressed", String(!muted));
  }
  soundBtn.addEventListener("click", () => { audioEngine.toggleMuted(); syncSound(); });
  syncSound();

  // ── Hangar: setup column ─────────────────────────────────────────────────
  const hangar = el("div", "relative z-10 grid grid-cols-[minmax(0,1fr)] gap-8 px-6 py-8 lg:grid-cols-[32.5rem_minmax(0,1fr)] lg:px-10");
  const setup = el("div", "flex flex-col gap-6");

  const nickField = el("div");
  const nickLabel = el("label", "text-label mb-2 block", "Piloto");
  nickLabel.htmlFor = "orbit-nickname";
  const nickname = el("input", `${FIELD} chamfer numeric h-[3.25rem] px-4 text-lg font-bold`) as HTMLInputElement;
  nickname.id = "orbit-nickname";
  nickname.type = "text";
  nickname.maxLength = PLAYER_NAME.maxLength;
  nickname.placeholder = "Tu nombre de piloto";
  nickname.value = readStored(STORAGE_KEY) || randomCallsign();
  nickname.spellcheck = false;
  nickname.autocomplete = "off";
  nickField.append(nickLabel, nickname);

  const chassisField = el("div");
  chassisField.append(el("p", "text-label mb-2 mt-0", "Chasis"));
  const chassisGrid = el("div", "grid grid-cols-3 gap-2");
  chassisGrid.setAttribute("role", "group");
  chassisGrid.setAttribute("aria-label", "Chasis");
  chassisField.append(chassisGrid);

  const modeField = el("div");
  modeField.append(el("p", "text-label mb-2 mt-0", "Modo"));
  const modeList = el("div", "flex flex-col gap-1.5");
  modeList.setAttribute("role", "group");
  modeList.setAttribute("aria-label", "Modo de juego");
  modeField.append(modeList);

  // Bots fill the lobby while a lone pilot waits (quick match and created rooms).
  const botsField = el("div", "flex flex-wrap items-center justify-between gap-3 border border-line px-4 py-2.5");
  const botsText = el("div", "min-w-0");
  botsText.append(
    el("p", "text-label m-0", "Bots de relleno"),
    el("p", "m-0 text-sm text-dim", "Entran si esperas solo en la sala."),
  );
  const botsSwitch = el("div", "flex shrink-0");
  botsSwitch.setAttribute("role", "group");
  botsSwitch.setAttribute("aria-label", "Bots de relleno");
  botsField.append(botsText, botsSwitch);

  const quickBtn = el("button", "chamfer-lg flex h-[4.75rem] items-center justify-between bg-hazard px-7 text-void transition hover:bg-hazard-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-hazard disabled:cursor-wait disabled:opacity-70") as HTMLButtonElement;
  quickBtn.type = "button";
  const quickLabel = el("span", "text-display text-[2.1rem] leading-none", "Partida rápida");
  quickBtn.append(quickLabel);
  quickBtn.insertAdjacentHTML("beforeend", `<svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M5 12h13M13 6l6 6-6 6"/></svg>`);

  const privateRow = el("div", "flex flex-wrap items-center gap-2.5");
  const codeLabel = el("label", "text-label whitespace-nowrap", "Sala privada");
  codeLabel.htmlFor = "orbit-room-code";
  const roomCodeInput = el("input", `${FIELD} numeric h-11 min-w-0 flex-1 px-3.5 text-base uppercase tracking-[0.3em]`) as HTMLInputElement;
  roomCodeInput.id = "orbit-room-code";
  roomCodeInput.placeholder = "CÓDIGO";
  roomCodeInput.maxLength = ROOM_CODE.maxLength;
  roomCodeInput.autocomplete = "off";
  roomCodeInput.spellcheck = false;
  const joinCodeBtn = el("button", BTN_OUTLINE_SIGNAL, "Unirse") as HTMLButtonElement;
  joinCodeBtn.type = "button";
  const createBtn = el("button", BTN_GHOST, "Crear") as HTMLButtonElement;
  createBtn.type = "button";
  privateRow.append(codeLabel, roomCodeInput, joinCodeBtn, createBtn);

  const statusLine = el("p", "m-0 min-h-5 text-sm font-semibold text-muted");
  statusLine.setAttribute("role", "status");
  statusLine.setAttribute("aria-live", "polite");

  setup.append(nickField, chassisField, modeField, botsField, quickBtn, privateRow, statusLine);

  // ── Hangar: chassis showcase ─────────────────────────────────────────────
  const showcase = el("div", "relative flex min-h-[30rem] flex-col items-center justify-center gap-6 lg:min-h-[44rem]");
  const robot = el("div", "grid h-[16rem] w-[16rem] place-items-center sm:h-[22rem] sm:w-[22rem] lg:-translate-x-16 lg:-translate-y-20");
  const card = el("div", "w-full max-w-[22rem] border border-edge bg-panel/95 px-5 py-5 lg:absolute lg:bottom-6 lg:right-0");
  showcase.append(robot, card);
  hangar.append(setup, showcase);

  // ── Lobby ────────────────────────────────────────────────────────────────
  const lobby = el("div", "relative z-10 mx-auto hidden w-full max-w-5xl px-6 py-8");
  const lobbyHead = el("div", "flex flex-wrap items-end justify-between gap-4");
  const lobbyTitles = el("div");
  const lobbyKicker = el("p", "text-label m-0", "Sala de espera");
  const lobbyTitle = el("h2", "text-display m-0 mt-1 text-5xl leading-none", "");
  lobbyTitles.append(lobbyKicker, lobbyTitle);
  const roomBox = el("div", "hidden items-center gap-3 border border-edge bg-panel px-4 py-2.5");
  const roomCodeValue = el("span", "numeric text-xl font-bold tracking-[0.25em] text-ink", "—");
  const roomCopyBtn = el("button", `${BTN_GHOST} h-9 text-sm`, "Copiar") as HTMLButtonElement;
  roomCopyBtn.type = "button";
  roomBox.append(el("span", "text-label", "Código"), roomCodeValue, roomCopyBtn);
  lobbyHead.append(lobbyTitles, roomBox);

  const lobbyStatus = el("div", "mt-6 flex flex-wrap items-center justify-between gap-4 border border-edge bg-panel/95 px-5 py-4");
  const statusMain = el("div", "flex items-center gap-4");
  const countdown = el("div", "numeric hidden min-w-[4rem] bg-hazard px-3 py-1 text-center text-4xl font-bold text-void", "3");
  const statusTexts = el("div");
  const lobbyState = el("p", "text-display m-0 text-2xl", "");
  const lobbyDetail = el("p", "m-0 mt-0.5 text-sm text-muted", "");
  statusTexts.append(lobbyState, lobbyDetail);
  statusMain.append(countdown, statusTexts);
  const lobbyLeave = el("button", BTN_GHOST, "Abandonar sala") as HTMLButtonElement;
  lobbyLeave.type = "button";
  lobbyStatus.append(statusMain, lobbyLeave);
  lobbyStatus.setAttribute("aria-live", "polite");

  const roster = el("div", "mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4");
  lobby.append(lobbyHead, lobbyStatus, roster);

  root.append(backdrop, topBar, help, hangar, lobby);

  // ── State ────────────────────────────────────────────────────────────────
  let selectedChassis = readStoredChassis();
  let selectedMode = readStoredMode();
  let fillBots = readStored(BOTS_KEY) !== "0";
  let busy = false;
  let rosterSig = "";
  let rosterShown = new Set<string>();
  let lobbyVisible = false;
  let warmupEndsAt = 0;
  let countdownTimer = 0;

  function renderChassis(): void {
    clear(chassisGrid);
    for (const id of ALL_CHASSIS_IDS) {
      const on = id === selectedChassis;
      const btn = el("button", `chamfer flex h-16 flex-col items-start justify-center border px-3.5 text-left transition ${on ? "border-signal bg-signal-deep" : "border-edge bg-panel hover:border-edge-strong"}`) as HTMLButtonElement;
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(on));
      btn.disabled = busy;
      btn.append(
        el("span", `text-display text-[1.35rem] leading-tight ${on ? "text-signal" : "text-ink"}`, CHASSIS_STATS[id].displayName),
        el("span", "text-[0.8rem] text-dim", CHASSIS_ROLE[id]),
      );
      btn.addEventListener("click", () => {
        selectedChassis = id;
        writeStored(CHASSIS_KEY, String(id));
        renderChassis();
      });
      chassisGrid.append(btn);
    }
    renderShowcase();
  }

  function renderShowcase(): void {
    const stats = CHASSIS_STATS[selectedChassis];
    robot.innerHTML = chassisSvg(selectedChassis);
    clear(card);
    const head = el("div", "flex items-baseline justify-between");
    head.append(
      el("h3", "text-display m-0 text-4xl leading-none", stats.displayName),
      el("span", "font-display text-[0.95rem] font-bold uppercase tracking-[0.16em] text-hazard", CHASSIS_ROLE[selectedChassis]),
    );
    const bars = el("div", "mt-4 flex flex-col gap-3");
    const bar = (label: string, value: number, max: number, text: string) => {
      const row = el("div", "grid grid-cols-[6rem_1fr_3.25rem] items-center gap-2.5");
      const track = el("span", "relative h-2 bg-line");
      const fill = el("span", "absolute inset-y-0 left-0 bg-signal");
      fill.style.width = `${Math.round((value / max) * 100)}%`;
      track.append(fill);
      row.append(el("span", "text-label text-[0.8rem]", label), track, el("span", "numeric text-right text-sm font-bold", text));
      return row;
    };
    bars.append(
      bar("Blindaje", stats.maxHealth, STAT_MAX.hp, String(stats.maxHealth)),
      bar("Velocidad", stats.maxSpeed, STAT_MAX.speed, String(stats.maxSpeed)),
      bar("Reacción", stats.acceleration, STAT_MAX.accel, String(stats.acceleration)),
      bar("Masa", stats.mass, STAT_MAX.mass, stats.mass.toFixed(1)),
    );
    const sockets = el("p", "m-0 mt-4 border-t border-edge pt-3 text-sm text-dim");
    sockets.append(document.createTextNode("Anclajes: "), el("span", "text-ink", socketSummary(selectedChassis)));
    card.append(head, el("p", "m-0 mt-3 text-[0.95rem] leading-snug text-muted", CHASSIS_TRAIT[selectedChassis]), bars, sockets);
  }

  function renderModes(): void {
    clear(modeList);
    for (const mode of ALL_GAME_MODES) {
      const on = mode === selectedMode;
      const btn = el("button", `flex h-14 items-center justify-between gap-3 border px-4 text-left transition ${on ? "border-edge-strong bg-raised" : "border-line hover:border-edge"}`) as HTMLButtonElement;
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(on));
      btn.disabled = busy;
      const left = el("span", "flex items-center gap-3");
      left.append(el("span", `h-2.5 w-2.5 rotate-45 ${on ? MODE_DOT[mode] : "bg-edge-strong"}`), el("span", "text-display text-xl font-bold", MODE_NAME[mode]));
      btn.append(left, el("span", "hidden text-right text-sm text-dim sm:block", modeSummary(mode)));
      btn.addEventListener("click", () => {
        selectedMode = mode;
        writeStored(MODE_KEY, String(mode));
        renderModes();
      });
      modeList.append(btn);
    }
  }

  function renderBots(): void {
    clear(botsSwitch);
    for (const [value, label] of [[true, "Sí"], [false, "No"]] as const) {
      const on = fillBots === value;
      const btn = el("button", `h-9 min-w-[3.5rem] border px-3 font-display text-[0.95rem] font-bold uppercase tracking-[0.12em] transition ${on ? "border-signal bg-signal-deep text-signal" : "border-edge text-dim hover:text-ink"} disabled:cursor-wait disabled:opacity-50`, label) as HTMLButtonElement;
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(on));
      btn.disabled = busy;
      btn.addEventListener("click", () => {
        fillBots = value;
        writeStored(BOTS_KEY, value ? "1" : "0");
        renderBots();
      });
      botsSwitch.append(btn);
    }
  }

  function syncPrivateUi(): void {
    joinCodeBtn.disabled = busy || normalizeRoomCode(roomCodeInput.value).length === 0;
  }

  function setBusy(next: boolean): void {
    busy = next;
    nickname.disabled = next;
    quickBtn.disabled = next;
    createBtn.disabled = next;
    roomCodeInput.disabled = next;
    quickLabel.textContent = next ? "Conectando…" : "Partida rápida";
    syncPrivateUi();
    renderChassis();
    renderModes();
    renderBots();
    if (next) {
      statusLine.textContent = "Abriendo canal con la arena…";
      statusLine.className = "m-0 min-h-5 text-sm font-semibold text-signal";
    }
  }

  function setError(message: string | null): void {
    if (!message) {
      if (!busy) {
        statusLine.textContent = "";
        statusLine.className = "m-0 min-h-5 text-sm font-semibold text-muted";
      }
      return;
    }
    statusLine.textContent = message;
    statusLine.className = "m-0 min-h-5 text-sm font-semibold text-damage";
  }

  function normalizedName(): string {
    const name = nickname.value.trim().slice(0, PLAYER_NAME.maxLength) || randomCallsign();
    nickname.value = name;
    writeStored(STORAGE_KEY, name);
    return name;
  }

  function submit(intent: JoinOptions["intent"]): void {
    if (busy) return;
    const name = normalizedName();
    const code = normalizeRoomCode(roomCodeInput.value);
    if (intent === "join" && !parseRoomCode(code)) {
      setError(`El código de sala tiene entre ${ROOM_CODE.minLength} y ${ROOM_CODE.maxLength} letras o números.`);
      return;
    }
    if (intent === "create" && !parseRoomCode(code)) {
      roomCodeInput.value = generateRoomCode();
    }
    setError(null);
    onJoin({ name, chassis: selectedChassis, mode: selectedMode, intent, roomCode: normalizeRoomCode(roomCodeInput.value), fillBots });
  }

  quickBtn.addEventListener("click", () => submit("quick"));
  createBtn.addEventListener("click", () => submit("create"));
  joinCodeBtn.addEventListener("click", () => submit("join"));
  roomCodeInput.addEventListener("input", () => { roomCodeInput.value = normalizeRoomCode(roomCodeInput.value); syncPrivateUi(); });
  roomCodeInput.addEventListener("keydown", (e) => { if (e.key === "Enter" && !joinCodeBtn.disabled) { e.preventDefault(); submit("join"); } });
  nickname.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit("quick"); } });
  nickname.addEventListener("change", () => { normalizedName(); });
  roomCopyBtn.addEventListener("click", async () => {
    const ok = await copyText(roomCodeValue.textContent ?? "");
    roomCopyBtn.textContent = ok ? "Copiado" : "No se pudo copiar";
    window.setTimeout(() => { roomCopyBtn.textContent = "Copiar"; }, 1600);
  });
  lobbyLeave.addEventListener("click", () => { void session.leave(); });

  // ── Lobby rendering ──────────────────────────────────────────────────────
  function tickCountdown(): void {
    const left = Math.max(0, Math.ceil((warmupEndsAt - performance.now()) / 1000));
    countdown.textContent = String(left);
    if (left <= 0) { window.clearInterval(countdownTimer); countdownTimer = 0; }
  }

  function pilotCard(p: PlayerState, isLocal: boolean, usesTeams: boolean, isNew: boolean): HTMLElement {
    const accent = usesTeams ? (p.team === 1 ? "border-t-ally" : p.team === 2 ? "border-t-rival" : "border-t-edge") : isLocal ? "border-t-signal" : "border-t-rival";
    const cardEl = el("div", `${isNew ? "kill-feed-item " : ""}flex items-center gap-3 border border-edge border-t-4 ${accent} bg-panel/95 px-3 py-3`);
    const art = el("div", "h-14 w-14 shrink-0");
    art.innerHTML = chassisSvg(p.chassis as ChassisId, isLocal ? "#3fe0f0" : p.team === 1 ? "#3d9bff" : "#ff8a2a");
    const info = el("div", "min-w-0 flex-1");
    info.append(
      el("p", `m-0 truncate text-base font-bold ${isLocal ? "text-signal" : "text-ink"}`, formatPlayerName(p)),
      el("p", "m-0 text-sm text-dim", `${CHASSIS_STATS[p.chassis as ChassisId]?.displayName ?? "Standard"}${usesTeams ? ` · ${teamName(p.team)}` : ""}`),
    );
    const tag = p.isBot ? ["IA", "text-dim border-edge"] : p.connected ? ["Listo", "text-signal border-signal/50"] : ["Sin señal", "text-damage border-damage/50"];
    cardEl.append(art, info, el("span", `font-display shrink-0 border px-2 py-0.5 text-xs font-bold uppercase tracking-[0.14em] ${tag[1]}`, tag[0]));
    return cardEl;
  }

  function renderLobby(snapshot: SessionSnapshot): void {
    const state = snapshot.state;
    const mode = (state?.mode ?? snapshot.mode) as GameMode;
    const rules = MODE_RULES[mode];
    lobbyTitle.textContent = modeName(mode);
    const code = snapshot.requestedRoomCode;
    roomBox.classList.toggle("hidden", !code);
    roomBox.classList.toggle("flex", !!code);
    roomCodeValue.textContent = code || "—";

    const count = state?.players.size ?? 0;
    const warmup = state?.phase === MatchPhase.Warmup;
    if (warmup && warmupEndsAt === 0) {
      warmupEndsAt = performance.now() + MATCH_CONFIG.warmupSeconds * 1000;
      tickCountdown();
      countdownTimer = window.setInterval(tickCountdown, 200);
    } else if (!warmup && warmupEndsAt !== 0) {
      warmupEndsAt = 0;
      window.clearInterval(countdownTimer);
      countdownTimer = 0;
    }
    countdown.classList.toggle("hidden", !warmup);
    if (!state) {
      lobbyState.textContent = "Conectando…";
      lobbyDetail.textContent = "Sincronizando la sala.";
    } else if (warmup) {
      lobbyState.textContent = "¡A la arena!";
      lobbyDetail.textContent = `${pilots(count)} listos · ${Math.round(rules.matchDurationSeconds / 60)} min de combate`;
    } else {
      const missing = Math.max(0, rules.minPlayers - count);
      lobbyState.textContent = `Esperando pilotos · ${count}/${rules.maxPlayers}`;
      lobbyDetail.textContent = missing > 0
        ? `Falta ${pilots(missing)} para empezar.`
        : "Mínimo alcanzado: el servidor arrancará la partida.";
    }

    // State patches arrive 20×/s: rebuild the cards only when they would change,
    // and play the entry animation only for pilots who just arrived.
    const players: PlayerState[] = [];
    state?.players.forEach((p) => players.push(p));
    players.sort((a, b) => Number(b.id === snapshot.sessionId) - Number(a.id === snapshot.sessionId) || a.team - b.team || a.name.localeCompare(b.name));
    const sig = `${snapshot.sessionId}|${rules.usesTeams}|${players.map((p) => `${p.id}:${p.name}:${p.chassis}:${p.team}:${p.isBot ? 1 : 0}:${p.connected ? 1 : 0}`).join(",")}`;
    if (sig === rosterSig) return;
    rosterSig = sig;
    clear(roster);
    const shown = new Set<string>();
    for (const p of players) {
      roster.append(pilotCard(p, p.id === snapshot.sessionId, rules.usesTeams, !rosterShown.has(p.id)));
      shown.add(p.id);
    }
    rosterShown = shown;
  }

  function setLobbyMode(on: boolean): void {
    lobbyVisible = on;
    lobby.classList.toggle("hidden", !on);
    hangar.classList.toggle("hidden", on);
    backdrop.classList.toggle("lg:block", !on);
    // In the lobby the live arena scene shows through.
    root.classList.toggle("bg-void", !on);
    root.classList.toggle("bg-void/55", on);
    if (on) toggleHelp(false);
  }

  syncPrivateUi();
  renderChassis();
  renderModes();
  renderBots();

  return {
    element: root,
    setBusy,
    setError,
    focus: () => { if (!lobbyVisible) { nickname.focus(); nickname.select(); } },
    showLobby: (snapshot) => { if (!lobbyVisible) setLobbyMode(true); renderLobby(snapshot); },
    hideLobby: () => {
      if (!lobbyVisible) return;
      setLobbyMode(false);
      rosterSig = "";
      rosterShown = new Set();
      warmupEndsAt = 0;
      window.clearInterval(countdownTimer);
      countdownTimer = 0;
    },
  };
}

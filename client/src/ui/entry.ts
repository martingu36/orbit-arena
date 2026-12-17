import {
  ALL_CHASSIS_IDS,
  ALL_GAME_MODES,
  CHASSIS_SOCKET_SLOTS,
  CHASSIS_STATS,
  ChassisId,
  GameMode,
  MODE_RULES,
  PLAYER_NAME,
  ROOM_CODE,
  generateRoomCode,
  normalizeRoomCode,
  parseRoomCode,
  type PlayerState,
  formatPlayerName,
} from "shared";
import { clear, copyText, el } from "./dom";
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
const STEP_LANDING = 0;
const STEP_MODE = 1;

function readStoredNickname(): string {
  try { return window.localStorage.getItem(STORAGE_KEY) ?? ""; } catch { return ""; }
}
function writeStoredNickname(value: string): void {
  try { window.localStorage.setItem(STORAGE_KEY, value); } catch { /* noop */ }
}
function readStoredChassis(): ChassisId {
  try {
    const n = Number(window.localStorage.getItem(CHASSIS_KEY));
    return ALL_CHASSIS_IDS.includes(n as ChassisId) ? (n as ChassisId) : ChassisId.Standard;
  } catch { return ChassisId.Standard; }
}
function writeStoredChassis(value: ChassisId): void {
  try { window.localStorage.setItem(CHASSIS_KEY, String(value)); } catch { /* noop */ }
}
function randomCallsign(): string {
  return `Pilot-${Math.floor(100 + Math.random() * 900)}`;
}
function modeBlurb(mode: GameMode): string {
  const r = MODE_RULES[mode];
  if (mode === GameMode.TDM) return `${r.minPlayers}-${r.maxPlayers} players • Blue vs Red • ${r.killLimit} kills`;
  if (mode === GameMode.GunGame) return `${r.minPlayers}-${r.maxPlayers} players • weapon race • ${r.killLimit} tiers`;
  return `${r.minPlayers}-${r.maxPlayers} players • every Orbiter for itself • ${r.killLimit} kills`;
}
function chassisRole(id: ChassisId): string {
  if (id === ChassisId.Scout) return "Agile";
  if (id === ChassisId.Heavy) return "Tank";
  return "Balanced";
}
function socketLabel(id: ChassisId): string {
  const slots = CHASSIS_SOCKET_SLOTS[id];
  const counts = { Front: 0, Side: 0, Rear: 0 };
  for (const s of slots) {
    if (s === 0) counts.Front += 1;
    else if (s === 1 || s === 2) counts.Side += 1;
    else counts.Rear += 1;
  }
  const parts: string[] = [];
  if (counts.Front) parts.push(`${counts.Front} Front`);
  if (counts.Side) parts.push(`${counts.Side} Side`);
  if (counts.Rear) parts.push(`${counts.Rear} Rear`);
  return parts.join(" · ");
}

export function createEntryView(onJoin: (options: JoinOptions) => void): EntryView {
  const root = el("section", "entry-backdrop absolute inset-0 z-30 flex items-center justify-center px-4 py-6 ui-interactive overflow-y-auto");
  const panel = el("div", "entry-panel scanlines relative my-auto w-full max-w-[58rem] overflow-hidden rounded-[2rem] border border-ion-400/20 bg-void-900/85 p-1");
  const inner = el("div", "rounded-[1.8rem] border border-white/5 bg-gradient-to-b from-void-800/90 via-void-900/95 to-void-950/95 px-6 pb-6 pt-7 sm:px-8");

  const header = el("div", "flex flex-wrap items-start justify-between gap-4");
  const titleBlock = el("div");
  titleBlock.append(
    el("div", "mb-3 inline-flex items-center gap-2 rounded-full border border-ion-400/20 bg-ion-400/10 px-3 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.28em] text-ion-200", "Orbital broadcast live"),
  );
  const title = el("h1", "text-4xl font-black uppercase tracking-[0.1em] text-white sm:text-5xl");
  title.append(el("span", "text-ion-300", "Orbit"), document.createTextNode(" Arena"));
  titleBlock.append(title, el("p", "mt-2 max-w-xl text-sm leading-relaxed text-slate-400", "Pick a chassis, choose a mode, and enter The Ring. Server-authoritative. No excuses."));
  const mark = el("div", "orbit-mark mt-1 grid h-14 w-14 shrink-0 place-items-center rounded-full border border-ion-300/40 bg-ion-400/10 text-xl font-black text-ion-200", "O");
  header.append(titleBlock, mark);

  // stepper
  const stepper = el("div", "mt-5 flex flex-wrap items-center gap-2 text-[0.6rem] font-bold uppercase tracking-[0.2em]");
  const stepPills = ["Callsign & Chassis", "Mode Selection", "Lobby"].map((label, i) => {
    const pill = el("div", "rounded-full border px-3 py-1 transition", label);
    pill.dataset.step = String(i);
    stepper.append(pill);
    if (i < 2) stepper.append(el("span", "text-slate-700", "→"));
    return pill;
  });

  const statusLine = el("p", "mt-4 min-h-5 text-xs font-semibold tracking-wide text-slate-500", "");
  statusLine.setAttribute("role", "status");
  statusLine.setAttribute("aria-live", "polite");

  // landing step
  const landing = el("div", "mt-5 grid gap-5 lg:grid-cols-[0.95fr_1.45fr]");
  const nickCol = el("div", "space-y-4");
  const nicknameLabel = el("label", "mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400", "Callsign");
  nicknameLabel.htmlFor = "orbit-nickname";
  const nickname = el("input", "w-full rounded-2xl border border-white/10 bg-void-950/70 px-4 py-3 text-base font-semibold text-white outline-none transition placeholder:text-slate-600 focus:border-ion-400/60 focus:ring-2 focus:ring-ion-400/20") as HTMLInputElement;
  nickname.id = "orbit-nickname"; nickname.type = "text"; nickname.maxLength = PLAYER_NAME.maxLength; nickname.placeholder = "Enter your callsign";
  nickname.value = readStoredNickname() || randomCallsign();
  nickname.spellcheck = false; nickname.autocomplete = "name";
  const nickField = el("div"); nickField.append(nicknameLabel, nickname);
  const nextBtn = el("button", "group flex w-full items-center justify-center gap-3 rounded-2xl bg-ion-300 px-5 py-3.5 text-sm font-black uppercase tracking-[0.18em] text-void-950 transition hover:bg-ion-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-200/60", "Choose mode");
  nextBtn.type = "button";
  nextBtn.append(el("span", "text-base transition group-hover:translate-x-0.5", "→"));
  nickCol.append(nickField, nextBtn, el("p", "text-[0.65rem] leading-relaxed text-slate-500", "Your callsign and chassis are sent to the server on join. Stats come from shared contracts."));

  const chassisCol = el("div");
  chassisCol.append(el("p", "mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400", "Base chassis"));
  const chassisGrid = el("div", "grid gap-3 sm:grid-cols-3");
  const chassisCards = new Map<ChassisId, HTMLButtonElement>();
  let selectedChassis = readStoredChassis();

  function renderChassisCards(): void {
    clear(chassisGrid);
    chassisCards.clear();
    for (const id of ALL_CHASSIS_IDS) {
      const stats = CHASSIS_STATS[id];
      const selected = id === selectedChassis;
      const btn = el("button", `group relative rounded-2xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-300/50 ${selected ? "border-ion-400/60 bg-ion-400/10 shadow-[0_0_28px_-10px_rgba(34,211,238,0.55)]" : "border-white/8 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]"}`) as HTMLButtonElement;
      btn.type = "button";
      const top = el("div", "flex items-start justify-between gap-2");
      top.append(
        el("div", "", ""),
      );
      const nameWrap = top.firstElementChild as HTMLElement;
      nameWrap.append(
        el("span", "block text-sm font-black uppercase tracking-[0.12em] text-white", stats.displayName),
        el("span", "mt-0.5 block text-[0.58rem] font-bold uppercase tracking-[0.18em] text-ion-200", chassisRole(id)),
      );
      top.append(el("span", `grid h-5 w-5 place-items-center rounded-full text-[0.65rem] font-black ${selected ? "bg-ion-300 text-void-950" : "border border-white/10 text-transparent"}`, "✓"));
      const statGrid = el("div", "mt-3 grid grid-cols-2 gap-x-2 gap-y-1 text-[0.6rem]");
      const stat = (label: string, value: string) => {
        const row = el("div", "flex items-baseline justify-between gap-2 border-b border-white/5 pb-1");
        row.append(el("span", "uppercase tracking-[0.12em] text-slate-500", label), el("span", "font-mono font-bold text-slate-200", value));
        return row;
      };
      statGrid.append(stat("HP", String(stats.maxHealth)), stat("Speed", String(stats.maxSpeed)), stat("Mass", stats.mass.toFixed(1)), stat("Sockets", String(CHASSIS_SOCKET_SLOTS[id].length)));
      const sockets = el("p", "mt-2 text-[0.58rem] font-semibold uppercase tracking-[0.14em] text-slate-500", socketLabel(id));
      const trait = el("p", "mt-2 text-[0.65rem] leading-relaxed text-slate-400", stats.trait);
      btn.append(top, statGrid, sockets, trait);
      btn.addEventListener("click", () => { selectedChassis = id; writeStoredChassis(id); renderChassisCards(); });
      chassisCards.set(id, btn);
      chassisGrid.append(btn);
    }
  }
  renderChassisCards();
  chassisCol.append(chassisGrid);
  landing.append(nickCol, chassisCol);

  // mode step
  const modeStep = el("div", "mt-5 hidden");
  const modeGrid = el("div", "grid gap-3 md:grid-cols-3");
  let selectedMode: GameMode = GameMode.FFA;
  const modeCards = new Map<GameMode, HTMLButtonElement>();
  function renderModeCards(): void {
    clear(modeGrid); modeCards.clear();
    for (const mode of ALL_GAME_MODES) {
      const rules = MODE_RULES[mode];
      const selected = mode === selectedMode;
      const btn = el("button", `rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-300/50 ${selected ? "border-gold-400/50 bg-gold-400/10 shadow-[0_0_28px_-10px_rgba(251,191,36,0.35)]" : "border-white/8 bg-white/[0.03] hover:border-white/20"}`) as HTMLButtonElement;
      btn.type = "button";
      btn.append(
        el("div", "flex items-center justify-between gap-2", ""),
      );
      const top = btn.firstElementChild as HTMLElement;
      top.append(el("span", "text-sm font-black uppercase tracking-[0.14em] text-white", rules.displayName), el("span", `h-2.5 w-2.5 rounded-full ${selected ? "bg-gold-300 shadow-[0_0_10px_rgba(251,191,36,0.9)]" : "bg-white/10"}`, ""));
      btn.append(el("p", "mt-2 text-[0.68rem] leading-relaxed text-slate-400", modeBlurb(mode)));
      btn.append(el("p", "mt-3 text-[0.58rem] font-semibold uppercase tracking-[0.16em] text-slate-500", `Limit ${rules.scoreLimit || rules.killLimit} • ${Math.floor(rules.matchDurationSeconds / 60)}:${String(rules.matchDurationSeconds % 60).padStart(2, "0")}`));
      btn.addEventListener("click", () => { selectedMode = mode; renderModeCards(); syncPrivateUi(); });
      modeCards.set(mode, btn);
      modeGrid.append(btn);
    }
  }
  renderModeCards();

  const actionRow = el("div", "mt-5 grid gap-4 lg:grid-cols-[1fr_1fr]");
  const quickCard = el("div", "rounded-2xl border border-ion-400/20 bg-ion-400/[0.06] p-4");
  quickCard.append(
    el("p", "text-xs font-black uppercase tracking-[0.2em] text-ion-200", "Quick match"),
    el("p", "mt-1 text-[0.68rem] leading-relaxed text-slate-400", "Jump into automatic matchmaking for the selected mode."),
  );
  const quickBtn = el("button", "mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-ion-300 px-5 py-3 text-sm font-black uppercase tracking-[0.16em] text-void-950 transition hover:bg-ion-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-200/60 disabled:cursor-wait disabled:opacity-60", "Quick match") as HTMLButtonElement;
  quickBtn.type = "button";
  quickCard.append(quickBtn);

  const privateCard = el("div", "rounded-2xl border border-white/10 bg-white/[0.03] p-4");
  privateCard.append(
    el("p", "text-xs font-black uppercase tracking-[0.2em] text-white", "Private room"),
    el("p", "mt-1 text-[0.68rem] leading-relaxed text-slate-400", "Create a room code or join an existing private lobby."),
  );
  const codeRow = el("div", "mt-3 flex gap-2");
  const roomCodeInput = el("input", "min-w-0 flex-1 rounded-xl border border-white/10 bg-void-950/70 px-3 py-2 font-mono text-sm uppercase tracking-[0.18em] text-white outline-none placeholder:text-slate-600 focus:border-ion-400/50") as HTMLInputElement;
  roomCodeInput.placeholder = "ROOM CODE"; roomCodeInput.maxLength = ROOM_CODE.maxLength;
  const copyBtn = el("button", "rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-slate-300 hover:bg-white/10", "Copy") as HTMLButtonElement;
  copyBtn.type = "button";
  codeRow.append(roomCodeInput, copyBtn);
  const privateBtns = el("div", "mt-3 grid grid-cols-2 gap-2");
  const createBtn = el("button", "rounded-xl border border-gold-400/30 bg-gold-400/10 px-3 py-2.5 text-[0.68rem] font-black uppercase tracking-[0.14em] text-gold-200 transition hover:bg-gold-400/20 disabled:cursor-wait disabled:opacity-60", "Create room") as HTMLButtonElement;
  createBtn.type = "button";
  const joinCodeBtn = el("button", "rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-[0.68rem] font-black uppercase tracking-[0.14em] text-white transition hover:bg-white/10 disabled:cursor-wait disabled:opacity-60", "Join code") as HTMLButtonElement;
  joinCodeBtn.type = "button";
  privateBtns.append(createBtn, joinCodeBtn);
  const privateHint = el("p", "mt-2 min-h-4 text-[0.6rem] font-semibold tracking-wide text-slate-500", "");
  privateCard.append(codeRow, privateBtns, privateHint);

  actionRow.append(quickCard, privateCard);
  const backRow = el("div", "mt-4 flex items-center justify-between gap-3");
  const backBtn = el("button", "text-[0.68rem] font-bold uppercase tracking-[0.16em] text-slate-400 hover:text-white", "← Back") as HTMLButtonElement;
  backBtn.type = "button";
  backRow.append(backBtn, el("span", "text-[0.6rem] font-semibold uppercase tracking-[0.2em] text-slate-600", "WASD move • mouse aim • click fire"));
  modeStep.append(modeGrid, actionRow, backRow);

  // lobby step
  const lobby = el("div", "mt-5 hidden");
  const lobbyTop = el("div", "flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-white/8 bg-white/[0.03] p-4");
  const lobbyInfo = el("div");
  const lobbyTitle = el("p", "text-sm font-black uppercase tracking-[0.14em] text-white", "Waiting lobby");
  const lobbyMeta = el("p", "mt-1 text-[0.68rem] leading-relaxed text-slate-400", "");
  lobbyInfo.append(lobbyTitle, lobbyMeta);
  const roomBox = el("div", "rounded-xl border border-ion-400/20 bg-ion-400/[0.06] px-3 py-2");
  roomBox.append(el("p", "text-[0.52rem] font-bold uppercase tracking-[0.2em] text-ion-200", "Room code"));
  const roomCodeRow = el("div", "mt-1 flex items-center gap-2");
  const roomCodeValue = el("span", "font-mono text-sm font-black tracking-[0.18em] text-white", "—");
  const roomCopyBtn = el("button", "rounded-md border border-white/10 px-2 py-1 text-[0.55rem] font-bold uppercase tracking-[0.12em] text-slate-300 hover:bg-white/10", "Copy") as HTMLButtonElement;
  roomCopyBtn.type = "button";
  roomCodeRow.append(roomCodeValue, roomCopyBtn);
  roomBox.append(roomCodeRow);
  lobbyTop.append(lobbyInfo, roomBox);

  const lobbyGrid = el("div", "mt-4 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]");
  const rosterCard = el("div", "rounded-2xl border border-white/8 bg-void-950/35 p-4");
  rosterCard.append(el("p", "mb-3 text-[0.6rem] font-bold uppercase tracking-[0.24em] text-slate-400", "Connected pilots"));
  const rosterList = el("div", "space-y-2");
  rosterCard.append(rosterList);
  const lobbyStatusCard = el("div", "rounded-2xl border border-gold-400/15 bg-gold-400/[0.05] p-4");
  lobbyStatusCard.append(el("p", "text-[0.6rem] font-bold uppercase tracking-[0.24em] text-gold-200", "Match status"));
  const lobbyStatus = el("p", "mt-2 text-lg font-black uppercase tracking-[0.08em] text-white", "Connecting...");
  const lobbyDetail = el("p", "mt-2 text-[0.68rem] leading-relaxed text-slate-400", "");
  const lobbyLeave = el("button", "mt-5 w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-slate-300 hover:bg-white/10", "Leave lobby") as HTMLButtonElement;
  lobbyLeave.type = "button";
  lobbyStatusCard.append(lobbyStatus, lobbyDetail, lobbyLeave);
  lobbyGrid.append(rosterCard, lobbyStatusCard);
  lobby.append(lobbyTop, lobbyGrid);

  inner.append(header, stepper, statusLine, landing, modeStep, lobby);
  panel.append(inner);
  root.append(panel);

  let busy = false;
  let step = STEP_LANDING;
  let lobbyVisible = false;

  function setStep(next: number): void {
    step = next;
    landing.classList.toggle("hidden", step !== STEP_LANDING);
    modeStep.classList.toggle("hidden", step !== STEP_MODE);
    lobby.classList.toggle("hidden", !lobbyVisible);
    stepPills.forEach((pill, i) => {
      const active = (lobbyVisible ? 2 : step) === i;
      const done = (lobbyVisible ? 2 : step) > i;
      pill.className = `rounded-full border px-3 py-1 transition ${active ? "border-ion-400/50 bg-ion-400/10 text-ion-200" : done ? "border-white/10 bg-white/5 text-slate-300" : "border-transparent text-slate-600"}`;
    });
  }

  function syncPrivateUi(): void {
    const code = normalizeRoomCode(roomCodeInput.value);
    joinCodeBtn.disabled = busy || code.length === 0;
    privateHint.textContent = code ? `Join code: ${code}` : "Create generates a shareable room code.";
  }

  function setBusy(next: boolean): void {
    busy = next;
    nickname.disabled = next;
    nextBtn.disabled = next;
    quickBtn.disabled = next;
    createBtn.disabled = next;
    joinCodeBtn.disabled = next || roomCodeInput.value.trim().length === 0;
    backBtn.disabled = next;
    roomCodeInput.disabled = next;
    quickBtn.textContent = next ? "Connecting..." : "Quick match";
    createBtn.textContent = next ? "Connecting..." : "Create room";
    joinCodeBtn.textContent = next ? "Connecting..." : "Join code";
    if (next) {
      statusLine.textContent = "Opening a channel to the arena...";
      statusLine.className = "mt-4 min-h-5 text-xs font-semibold tracking-wide text-ion-200";
    }
  }

  function setError(message: string | null): void {
    if (!message) {
      if (!busy) {
        statusLine.textContent = "";
        statusLine.className = "mt-4 min-h-5 text-xs font-semibold tracking-wide text-slate-500";
      }
      return;
    }
    statusLine.textContent = message;
    statusLine.className = "mt-4 min-h-5 text-xs font-semibold tracking-wide text-alert-400";
  }

  function normalizedName(): string {
    const name = nickname.value.trim().slice(0, PLAYER_NAME.maxLength) || randomCallsign();
    nickname.value = name;
    writeStoredNickname(name);
    return name;
  }

  function submit(intent: JoinOptions["intent"]): void {
    if (busy) return;
    const name = normalizedName();
    const code = normalizeRoomCode(roomCodeInput.value);
    if (intent === "join" && !code) {
      setError("Enter a room code to join a private room.");
      return;
    }
    if (intent === "join" && !parseRoomCode(code)) {
      setError(`Room codes are ${ROOM_CODE.minLength}-${ROOM_CODE.maxLength} letters or numbers.`);
      return;
    }
    if (intent === "create" && !parseRoomCode(code)) {
      roomCodeInput.value = generateRoomCode();
    }
    setError(null);
    onJoin({
      name,
      chassis: selectedChassis,
      mode: selectedMode,
      intent,
      roomCode: normalizeRoomCode(roomCodeInput.value),
    });
  }

  nextBtn.addEventListener("click", () => { normalizedName(); setStep(STEP_MODE); setError(null); });
  backBtn.addEventListener("click", () => { if (!busy) { setStep(STEP_LANDING); setError(null); } });
  quickBtn.addEventListener("click", () => submit("quick"));
  createBtn.addEventListener("click", () => submit("create"));
  joinCodeBtn.addEventListener("click", () => submit("join"));
  roomCodeInput.addEventListener("input", () => { roomCodeInput.value = normalizeRoomCode(roomCodeInput.value); syncPrivateUi(); });
  copyBtn.addEventListener("click", async () => {
    const code = roomCodeInput.value.trim();
    if (!code) { roomCodeInput.value = generateRoomCode(); syncPrivateUi(); }
    const ok = await copyText(roomCodeInput.value.trim());
    privateHint.textContent = ok ? "Room code copied." : "Could not copy room code.";
  });
  roomCopyBtn.addEventListener("click", async () => {
    const ok = await copyText(roomCodeValue.textContent ?? "");
    lobbyDetail.textContent = ok ? "Room code copied. Share it with other pilots." : lobbyDetail.textContent;
  });
  lobbyLeave.addEventListener("click", () => { void session.leave(); });
  nickname.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); nextBtn.click(); } });

  function renderLobby(snapshot: SessionSnapshot): void {
    const state = snapshot.state;
    const roomCode = snapshot.requestedRoomCode || snapshot.roomId || "—";
    roomCodeValue.textContent = roomCode;
    const mode = (state?.mode ?? snapshot.mode) as GameMode;
    const rules = MODE_RULES[mode];
    lobbyTitle.textContent = rules.displayName + " Lobby";
    const count = state?.players.size ?? 0;
    lobbyMeta.textContent = `${count}/${rules.maxPlayers} pilots connected • ${rules.minPlayers} needed to start • ${Math.floor(rules.matchDurationSeconds / 60)} min match`;
    lobbyStatus.textContent = state ? (state.phase === 1 ? "Warm-up" : "Waiting for pilots") : "Connecting...";
    lobbyDetail.textContent = state
      ? count < rules.minPlayers
        ? `Waiting for ${rules.minPlayers - count} more pilot(s). Match starts when minimum players are reached.`
        : "Minimum players reached. The server will start the match."
      : "Syncing room state...";

    clear(rosterList);
    if (!state) {
      rosterList.append(el("p", "text-[0.68rem] text-slate-500", "No state yet."));
      return;
    }
    const players: PlayerState[] = [];
    state.players.forEach((p) => players.push(p));
    players.sort((a, b) => a.name.localeCompare(b.name));
    for (const p of players) {
      const row = el("div", "flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2");
      const left = el("div", "min-w-0");
      left.append(
        el("p", "truncate text-sm font-bold text-white", formatPlayerName(p)),
        el("p", "text-[0.58rem] font-semibold uppercase tracking-[0.14em] text-slate-500", `${CHASSIS_STATS[p.chassis as ChassisId]?.displayName ?? "Standard"}${rules.usesTeams ? ` • ${p.team === 1 ? "Blue" : p.team === 2 ? "Red" : "Unassigned"}` : ""}`),
      );
      const right = el("span", `rounded-full px-2 py-1 text-[0.55rem] font-bold uppercase tracking-[0.14em] ${p.isBot ? "bg-white/5 text-slate-400" : p.connected ? "bg-ion-400/10 text-ion-200" : "bg-alert-400/10 text-alert-400"}`, p.isBot ? "AI" : p.connected ? "Ready" : "Link lost");
      row.append(left, right);
      rosterList.append(row);
    }
  }

  syncPrivateUi();
  setStep(STEP_LANDING);

  return {
    element: root,
    setBusy,
    setError,
    focus: () => { nickname.focus(); nickname.select(); },
    showLobby: (snapshot) => { lobbyVisible = true; renderLobby(snapshot); setStep(step); lobby.classList.remove("hidden"); landing.classList.add("hidden"); modeStep.classList.add("hidden"); },
    hideLobby: () => { lobbyVisible = false; lobby.classList.add("hidden"); setStep(step); },
  };
}




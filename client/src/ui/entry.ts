import { ChassisId, CHASSIS_STATS } from "shared";
import { el } from "./dom";
import type { JoinOptions } from "./session";

export interface EntryView {
  element: HTMLElement;
  setBusy(busy: boolean): void;
  setError(message: string | null): void;
  focus(): void;
}

const STORAGE_KEY = "orbit-arena.nickname";

function readStoredNickname(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeStoredNickname(value: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    /* storage may be blocked; the nickname is optional */
  }
}

function randomCallsign(): string {
  return `Pilot-${Math.floor(100 + Math.random() * 900)}`;
}

function chassisCard(chassisId: ChassisId, locked: boolean): HTMLElement {
  const stats = CHASSIS_STATS[chassisId];
  const card = el(
    "div",
    locked
      ? "relative rounded-2xl border border-white/5 bg-white/5 p-3 text-left opacity-45"
      : "relative rounded-2xl border border-ion-400/50 bg-ion-400/10 p-3 text-left shadow-[0_0_28px_-10px_rgba(34,211,238,0.55)]",
  );

  const top = el("div", "flex items-center justify-between gap-2");
  top.append(
    el("span", "text-xs font-black uppercase tracking-[0.14em] text-white", stats.displayName),
    locked
      ? el("span", "text-[0.55rem] font-bold uppercase tracking-[0.16em] text-slate-500", "Locked")
      : el(
          "span",
          "grid h-5 w-5 place-items-center rounded-full bg-ion-300 text-[0.65rem] font-black text-void-950",
          "✓",
        ),
  );

  const meta = el(
    "p",
    "mt-1.5 text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-slate-400",
    locked ? "Next patch" : `${stats.maxHealth} HP · ${stats.maxSpeed} spd`,
  );

  card.append(top, meta);
  if (!locked) card.dataset.selected = "true";
  return card;
}

export function createEntryView(onJoin: (options: JoinOptions) => void): EntryView {
  const root = el("section", "entry-backdrop absolute inset-0 z-30 flex items-center justify-center px-4 ui-interactive");

  const panel = el(
    "div",
    "entry-panel scanlines relative w-full max-w-[30rem] overflow-hidden rounded-[2rem] border border-ion-400/20 bg-void-900/85 p-1",
  );

  const inner = el(
    "div",
    "rounded-[1.8rem] border border-white/5 bg-gradient-to-b from-void-800/90 via-void-900/95 to-void-950/95 px-7 pb-7 pt-8 sm:px-9",
  );

  const header = el("div", "flex items-start justify-between gap-4");
  const titleBlock = el("div");
  titleBlock.append(
    el(
      "div",
      "mb-3 inline-flex items-center gap-2 rounded-full border border-ion-400/20 bg-ion-400/10 px-3 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.28em] text-ion-200",
      "Vertical slice",
    ),
  );
  const title = el("h1", "text-4xl font-black uppercase tracking-[0.1em] text-white");
  title.append(el("span", "text-ion-300", "Orbit"), document.createTextNode(" Arena"));
  titleBlock.append(
    title,
    el(
      "p",
      "mt-2 max-w-xs text-sm leading-relaxed text-slate-400",
      "Step into the ring. Outgun rival Orbiters in a server-authoritative free-for-all.",
    ),
  );

  const mark = el(
    "div",
    "orbit-mark mt-1 grid h-14 w-14 shrink-0 place-items-center rounded-full border border-ion-300/40 bg-ion-400/10 text-xl font-black text-ion-200",
    "O",
  );
  header.append(titleBlock, mark);

  const form = el("form", "mt-7 space-y-4");
  form.noValidate = true;

  const nicknameLabel = el(
    "label",
    "mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400",
    "Callsign",
  );
  nicknameLabel.htmlFor = "orbit-nickname";

  const nickname = el(
    "input",
    "w-full rounded-2xl border border-white/10 bg-void-950/70 px-4 py-3 text-base font-semibold text-white outline-none transition placeholder:text-slate-600 focus:border-ion-400/60 focus:ring-2 focus:ring-ion-400/20",
  );
  nickname.id = "orbit-nickname";
  nickname.name = "nickname";
  nickname.type = "text";
  nickname.setAttribute("autocomplete", "nickname");
  nickname.spellcheck = false;
  nickname.maxLength = 16;
  nickname.placeholder = "Enter your callsign";
  nickname.value = readStoredNickname() || randomCallsign();

  const nicknameField = el("div");
  nicknameField.append(nicknameLabel, nickname);

  const fieldset = el("fieldset");
  fieldset.append(
    el(
      "legend",
      "mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400",
      "Chassis",
    ),
  );
  const chassisGrid = el("div", "grid grid-cols-3 gap-2");
  chassisGrid.append(
    chassisCard(ChassisId.Standard, false),
    chassisCard(ChassisId.Scout, true),
    chassisCard(ChassisId.Heavy, true),
  );
  fieldset.append(chassisGrid);

  const joinButton = el(
    "button",
    "group flex w-full items-center justify-center gap-3 rounded-2xl bg-ion-300 px-5 py-3.5 text-sm font-black uppercase tracking-[0.18em] text-void-950 transition hover:bg-ion-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ion-200/60 disabled:cursor-wait disabled:opacity-60",
  );
  joinButton.type = "submit";
  joinButton.id = "orbit-join";
  const joinLabel = el("span", "", "Join FFA Match");
  joinLabel.dataset.joinLabel = "true";
  joinButton.append(joinLabel, el("span", "text-base transition group-hover:translate-x-0.5", "→"));

  const statusLine = el(
    "p",
    "min-h-5 text-center text-xs font-semibold tracking-wide text-slate-500",
    "",
  );
  statusLine.id = "orbit-entry-status";
  statusLine.setAttribute("role", "status");
  statusLine.setAttribute("aria-live", "polite");

  form.append(nicknameField, fieldset, joinButton, statusLine);

  const footer = el(
    "div",
    "mt-5 flex items-center justify-center gap-2 text-[0.6rem] font-semibold uppercase tracking-[0.22em] text-slate-600",
  );
  footer.append(
    el("span", "h-1.5 w-1.5 rounded-full bg-ion-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]"),
    el("span", "", "Standard · Base Pistol · Free For All"),
  );

  inner.append(header, form, footer);
  panel.append(inner);
  root.append(panel);

  let busy = false;

  function setBusy(next: boolean): void {
    busy = next;
    nickname.disabled = next;
    joinButton.disabled = next;
    joinLabel.textContent = next ? "Connecting…" : "Join FFA Match";
    if (next) {
      statusLine.textContent = "Opening a channel to the arena…";
      statusLine.className =
        "min-h-5 text-center text-xs font-semibold tracking-wide text-ion-200";
    }
  }

  function setError(message: string | null): void {
    if (!message) {
      if (!busy) {
        statusLine.textContent = "";
        statusLine.className =
          "min-h-5 text-center text-xs font-semibold tracking-wide text-slate-500";
      }
      return;
    }
    statusLine.textContent = message;
    statusLine.className =
      "min-h-5 text-center text-xs font-semibold tracking-wide text-alert-400";
  }

  function submit(): void {
    if (busy) return;
    const name = nickname.value.trim().slice(0, 16) || randomCallsign();
    nickname.value = name;
    writeStoredNickname(name);
    setError(null);
    onJoin({ name, chassis: ChassisId.Standard });
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });

  return {
    element: root,
    setBusy,
    setError,
    focus: () => {
      nickname.focus();
      nickname.select();
    },
  };
}

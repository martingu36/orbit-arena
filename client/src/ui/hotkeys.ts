/**
 * In-match hotkeys handled by the UI layer (movement/fire/skill live in
 * `network/InputController`). Every key here must also appear in the
 * "Cómo se juega" panel (entry.ts), which reads its labels from this table.
 */
export const HOTKEYS = {
  /** Hide / show the in-match HUD. */
  toggleHud: { code: "KeyH", label: "H" },
  /** Ask to leave the match in progress (opens a confirmation). */
  leaveMatch: { code: "Escape", label: "Esc" },
} as const;

/** True when the key event comes from a text field, where hotkeys must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT";
}

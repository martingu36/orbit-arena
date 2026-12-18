/**
 * Inline SVG icons for the "Liga orbital" UI: flat strokes, hard corners,
 * `currentColor` so Tailwind text colours tint them. All are decorative
 * (aria-hidden); the control that holds one carries the accessible name.
 */

/** Game logo: the same mark as `public/favicon.svg` (ring + Orbiter + orb). */
export function logoSvg(size = 32): string {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="-140 -140 280 280" fill="none">
  <circle r="130" stroke="#3FE0F0" stroke-width="9" stroke-dasharray="700 116" transform="rotate(-19.4)"/>
  <circle r="106" stroke="#3FE0F0" stroke-width="2" stroke-dasharray="2 11" stroke-linecap="round" opacity="0.45"/>
  <g transform="rotate(-45)" fill="#3FE0F0">
    <rect x="40" y="-8" width="40" height="16"/>
    <rect x="72" y="-11" width="10" height="22"/>
    <rect x="-10" y="46" width="20" height="14" fill="#1C8A96"/>
    <rect x="-10" y="-60" width="20" height="14" fill="#1C8A96"/>
    <rect x="-60" y="-10" width="14" height="20" fill="#1C8A96"/>
  </g>
  <circle r="41.5" stroke="#3FE0F0" stroke-width="21"/>
  <circle r="11" fill="#FFB020"/>
  <circle cx="91.9" cy="-91.9" r="13" fill="#FFB020"/>
  <circle cx="91.9" cy="-91.9" r="22" stroke="#FFB020" stroke-width="2" opacity="0.55"/>
</svg>`;
}

/** Speaker with sound waves, or crossed out when muted. */
export function soundSvg(muted: boolean, size = 22): string {
  const body = `<path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor" stroke="none"/>`;
  const waves = muted
    ? `<path d="M16 9l5 6M21 9l-5 6"/>`
    : `<path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18.3 6.4a8 8 0 0 1 0 11.2"/>`;
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square">${body}${waves}</svg>`;
}

/** A single keyboard key cap. `wide` is for Space / Esc. */
export function keyCap(label: string, wide = false): HTMLElement {
  const cap = document.createElement("kbd");
  cap.className = `numeric inline-grid h-7 ${wide ? "min-w-[3.25rem] px-2" : "w-7"} place-items-center border border-edge-strong border-b-[3px] bg-raised text-[0.75rem] font-bold leading-none text-ink`;
  cap.textContent = label;
  return cap;
}

/** W / A S D cluster laid out like the keyboard. */
export function wasdCluster(): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "inline-grid grid-cols-3 gap-0.5";
  wrap.setAttribute("aria-label", "W A S D");
  const blank = () => document.createElement("span");
  wrap.append(blank(), keyCap("W"), blank(), keyCap("A"), keyCap("S"), keyCap("D"));
  return wrap;
}

/** Mouse with the given button highlighted ("move" lights up the body). */
export function mouseSvg(highlight: "left" | "right" | "move", size = 30): string {
  const left = highlight === "left" ? `<path d="M12 3a6 6 0 0 0-6 6v1h6z" fill="var(--color-signal)" stroke="none"/>` : "";
  const right = highlight === "right" ? `<path d="M12 3a6 6 0 0 1 6 6v1h-6z" fill="var(--color-signal)" stroke="none"/>` : "";
  const move = highlight === "move"
    ? `<path d="M2 12h2M20 12h2M12 23v-1" stroke="var(--color-signal)"/>`
    : "";
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">${left}${right}<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M6 10h12M12 3v7"/>${move}</svg>`;
}

export function iconHolder(svg: string, className = "inline-grid place-items-center text-ink-soft"): HTMLElement {
  const span = document.createElement("span");
  span.className = className;
  span.innerHTML = svg;
  return span;
}

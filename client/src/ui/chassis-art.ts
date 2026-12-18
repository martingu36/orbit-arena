import { CHASSIS_SOCKET_SLOTS, CHASSIS_STATS, ChassisId, SocketSlot } from "shared";

/**
 * SVG portrait of a chassis for menus, mirroring the in-game silhouettes drawn
 * by scene/OrbiterView (Standard hexagon, Scout triangle, Heavy armoured
 * square). Drawn at the real collision radius so relative sizes match the
 * arena. Facing +x, like the robot at aim angle 0.
 */

const SIGNAL = "#3fe0f0";
const HULL = "#141c26";
const PLATE = "#223041";
const BOLT = "#0c121a";

const VIEW = 64; // viewBox half-size; the Heavy (radius 34 ×1.15) still fits with its mounts.

function polygon(radius: number, sides: number, rotation: number): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i += 1) {
    const a = rotation + (i / sides) * Math.PI * 2;
    pts.push(`${(Math.cos(a) * radius).toFixed(2)},${(Math.sin(a) * radius).toFixed(2)}`);
  }
  return pts.join(" ");
}

function slotAngle(slot: SocketSlot): number {
  switch (slot) {
    case SocketSlot.Right: return 90;
    case SocketSlot.Rear: return 180;
    case SocketSlot.Left: return -90;
    default: return 0;
  }
}

function mounts(id: ChassisId, r: number, color: string): string {
  const slots = CHASSIS_SOCKET_SLOTS[id];
  const fronts = slots.filter((s) => s === SocketSlot.Front).length;
  let frontIndex = 0;
  return slots
    .map((slot) => {
      const angle = slotAngle(slot);
      const len = slot === SocketSlot.Front ? r * 0.72 : r * 0.46;
      let spread = 0;
      if (slot === SocketSlot.Front && fronts > 1) {
        spread = (frontIndex - (fronts - 1) / 2) * 14;
        frontIndex += 1;
      }
      const barrel = slot === SocketSlot.Front ? color : "#8b98a8";
      return `<g transform="rotate(${angle}) translate(${(r * 0.82).toFixed(1)} ${spread})">
        <rect x="3" y="-3" width="${len.toFixed(1)}" height="6" rx="1.5" fill="${barrel}"/>
        <rect x="-5.5" y="-5.5" width="11" height="11" rx="2.5" fill="#111821" stroke="#40546b" stroke-width="1.5"/>
      </g>`;
    })
    .join("");
}

function hull(id: ChassisId, r: number, color: string): string {
  if (id === ChassisId.Heavy) {
    const s = r * 1.15;
    const i = s * 0.72;
    const bolts = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      .map(([dx, dy]) => `<circle cx="${(dx! * i).toFixed(1)}" cy="${(dy! * i).toFixed(1)}" r="${(r * 0.18).toFixed(1)}" fill="${BOLT}"/>`)
      .join("");
    return `<rect x="${-s}" y="${-s}" width="${s * 2}" height="${s * 2}" rx="${r * 0.45}" fill="${HULL}" stroke="${color}" stroke-width="3.5"/>
      <rect x="${-i}" y="${-i}" width="${i * 2}" height="${i * 2}" rx="${r * 0.28}" fill="${PLATE}" stroke="#8aa2ba" stroke-opacity="0.22" stroke-width="1.5"/>
      ${bolts}
      <polygon points="${r * 0.2},${-r * 0.52} ${r * 1.15},0 ${r * 0.2},${r * 0.52}" fill="${color}" fill-opacity="0.9"/>`;
  }
  if (id === ChassisId.Scout) {
    return `<rect x="${-r}" y="${-r * 0.22}" width="${r * 0.34}" height="${r * 0.44}" rx="3" fill="#66d9ff" fill-opacity="0.35"/>
      <polygon points="${polygon(r * 1.05, 3, 0)}" fill="${HULL}" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>
      <polygon points="${polygon(r * 0.68, 3, 0)}" fill="${PLATE}" stroke="#8aa2ba" stroke-opacity="0.22"/>
      <polygon points="${r * 0.15},${-r * 0.34} ${r * 1.08},0 ${r * 0.15},${r * 0.34}" fill="${color}" fill-opacity="0.92"/>`;
  }
  return `<polygon points="${polygon(r, 6, Math.PI / 6)}" fill="#131b25" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>
    <circle r="${r * 0.72}" fill="${PLATE}" stroke="#8aa2ba" stroke-opacity="0.22"/>
    <polygon points="${r * 0.2},${-r * 0.38} ${r * 0.94},0 ${r * 0.2},${r * 0.38}" fill="${color}" fill-opacity="0.9"/>`;
}

/** Inline SVG markup (static, no user data) sized to fill its container. */
export function chassisSvg(id: ChassisId, color: string = SIGNAL): string {
  const r = CHASSIS_STATS[id]?.radius ?? CHASSIS_STATS[ChassisId.Standard].radius;
  const name = CHASSIS_STATS[id]?.displayName ?? "Standard";
  return `<svg role="img" aria-label="Chasis ${name}" width="100%" height="100%" viewBox="${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}">
    <circle r="${VIEW - 4}" fill="none" stroke="${color}" stroke-opacity="0.25" stroke-dasharray="2 5"/>
    <circle r="${r + 7}" fill="none" stroke="${color}" stroke-opacity="0.22" stroke-width="2"/>
    ${mounts(id, r, color)}
    ${hull(id, r, color)}
    <circle r="${r * 0.28}" fill="#0a0f16" stroke="#7fe9ff" stroke-opacity="0.6" stroke-width="2"/>
    <circle r="${r * 0.12}" fill="#ffffff" fill-opacity="0.92"/>
  </svg>`;
}

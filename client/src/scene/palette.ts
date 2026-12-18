import { PowerUpId, TeamId, WeaponId } from "shared";

/**
 * Scene colours. Identity colours mirror the UI design tokens in
 * styles/tailwind.source.css ("Liga orbital"): signal cyan = local pilot and
 * barrier, hazard amber = accents, rival orange, ally blue, damage red.
 * Keep both in sync.
 */
export const COLORS = {
  space: 0x0a0e14, // --color-void
  spaceDeep: 0x02040a,
  star: 0xd8ecff,
  nebulaBlue: 0x1b3a63,
  nebulaViolet: 0x39205c,
  floor: 0x1e2632, // between --color-raised and --color-edge
  floorInner: 0x252f3d,
  floorPanel: 0x19212c, // --color-raised
  floorLine: 0x8b98a8, // --color-dim (drawn at low alpha)
  tactical: 0xffb020, // --color-hazard (drawn at low alpha)
  containment: 0x3fe0f0, // --color-signal
  containmentWarm: 0xffb020, // --color-hazard
  local: 0x3fe0f0, // --color-signal
  localAccent: 0xffb020, // --color-hazard
  teamBlue: 0x3d9bff, // --color-ally
  /** TeamId.Red is drawn orange (--color-rival): blue/orange stays distinct for colour-blind players. */
  teamRed: 0xff8a2a,
  shadow: 0x0b1119,
  socket: 0x111821,
  socketRing: 0x40546b,
  health: 0x3fe0f0, // --color-signal
  healthMid: 0xffb020, // --color-hazard
  healthLow: 0xff4d5e, // --color-damage
  shield: 0x9bf3fa, // --color-signal-soft
  white: 0xffffff,
  pillar: 0x6b7c90,
  pillarDark: 0x2a3442,
  crate: 0x4b5666,
  barrel: 0x5a2b1c,
} as const;

/**
 * FFA rival tints: warm hues only, so no rival reads as the local cyan, the
 * damage red or the laser violet.
 */
const RIVAL_COLORS = [0xff8a2a, 0xff6ec7, 0xffd166, 0xa3e635, 0xffa98a];

const WEAPON_COLORS: Record<number, number> = {
  [WeaponId.BasePistol]: 0xfff2a8,
  [WeaponId.Shotgun]: 0xffb347,
  [WeaponId.MachineGun]: 0x9fe8ff,
  [WeaponId.SniperRifle]: 0xe0f7ff,
  [WeaponId.MissileLauncher]: 0xff7a5c,
  [WeaponId.GrenadeLauncher]: 0xc7ff6b,
  [WeaponId.LaserCannon]: 0xd886ff,
  [WeaponId.CircularSaw]: 0xffd166,
};

const POWER_UP_COLORS: Record<number, number> = {
  [PowerUpId.Repair]: 0x67ff9a,
  [PowerUpId.Overdrive]: 0xffb347,
  [PowerUpId.MagneticShield]: 0x66d9ff,
  [PowerUpId.Multiplier]: 0xfff06a,
};

export function weaponColor(weapon: number): number {
  return WEAPON_COLORS[weapon] ?? 0xfff2a8;
}

export function powerUpColor(powerUp: number): number {
  return POWER_UP_COLORS[powerUp] ?? COLORS.containment;
}

export function rivalColor(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return RIVAL_COLORS[hash % RIVAL_COLORS.length] ?? RIVAL_COLORS[0];
}

export function teamColor(team: TeamId, fallback: number): number {
  if (team === TeamId.Blue) return COLORS.teamBlue;
  if (team === TeamId.Red) return COLORS.teamRed;
  return fallback;
}

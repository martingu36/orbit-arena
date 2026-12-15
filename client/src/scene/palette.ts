import { PowerUpId, TeamId, WeaponId } from "shared";

export const COLORS = {
  space: 0x050810,
  spaceDeep: 0x02040a,
  star: 0xd8ecff,
  nebulaBlue: 0x1b3a63,
  nebulaViolet: 0x39205c,
  floor: 0x2b3444,
  floorInner: 0x343f52,
  floorPanel: 0x232c39,
  floorLine: 0x64748b,
  tactical: 0xd7b96b,
  containment: 0x53f0ff,
  containmentWarm: 0xffc861,
  local: 0x2ef2ff,
  localAccent: 0xffd166,
  teamBlue: 0x4fc3ff,
  teamRed: 0xff5a6a,
  shadow: 0x0b1119,
  socket: 0x111821,
  socketRing: 0x40546b,
  health: 0x5dff9b,
  healthMid: 0xffd166,
  healthLow: 0xff5d6c,
  shield: 0x55d8ff,
  white: 0xffffff,
  pillar: 0x6b7c90,
  pillarDark: 0x2a3442,
  crate: 0x4b5666,
  barrel: 0x5a2b1c,
} as const;

const RIVAL_COLORS = [0xff4d6d, 0xff8a3d, 0xa66bff, 0xff6ec7, 0xffbf69, 0xc86bfa];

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

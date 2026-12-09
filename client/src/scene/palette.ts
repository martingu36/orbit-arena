import { WeaponId } from "shared";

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
  shadow: 0x0b1119,
  socket: 0x111821,
  socketRing: 0x40546b,
  health: 0x5dff9b,
  healthMid: 0xffd166,
  healthLow: 0xff5d6c,
  shield: 0x55d8ff,
  white: 0xffffff,
} as const;

const RIVAL_COLORS = [0xff4d6d, 0xff8a3d, 0xa66bff, 0xff6ec7, 0x5b8cff, 0x68e07b];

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

export function weaponColor(weapon: number): number {
  return WEAPON_COLORS[weapon] ?? 0xfff2a8;
}

export function rivalColor(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return RIVAL_COLORS[hash % RIVAL_COLORS.length] ?? RIVAL_COLORS[0];
}

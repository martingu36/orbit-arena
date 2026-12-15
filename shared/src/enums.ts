/**
 * Canonical identifiers shared by the server, client, and test harnesses.
 *
 * Enum values are numeric so they can be stored in compact Colyseus schema
 * fields (`uint8`). Never persist or transmit the enum *name*; use the value.
 */

export enum ChassisId {
  Standard = 0,
  Scout = 1,
  Heavy = 2,
}

export enum WeaponId {
  BasePistol = 0,
  Shotgun = 1,
  MachineGun = 2,
  SniperRifle = 3,
  MissileLauncher = 4,
  GrenadeLauncher = 5,
  LaserCannon = 6,
  CircularSaw = 7,
}

export enum WeaponCategory {
  Ballistic = 0,
  Explosive = 1,
  Special = 2,
  Melee = 3,
}

export enum RecoilLevel {
  None = 0,
  Low = 1,
  Medium = 2,
  High = 3,
}

export enum PowerUpId {
  Repair = 0,
  Overdrive = 1,
  MagneticShield = 2,
  Multiplier = 3,
}

export enum GameMode {
  FFA = 0,
  TDM = 1,
  GunGame = 2,
}

export enum MatchPhase {
  Waiting = 0,
  Warmup = 1,
  Active = 2,
  SuddenDeath = 3,
  Results = 4,
}

export enum TeamId {
  None = 0,
  Blue = 1,
  Red = 2,
}

export enum SocketSlot {
  Front = 0,
  Left = 1,
  Right = 2,
  Rear = 3,
}

export enum ProjectileKind {
  Bullet = 0,
  Explosive = 1,
  Grenade = 2,
  Beam = 3,
  Saw = 4,
}

export enum DestructibleKind {
  SupplyCrate = 0,
  PlasmaBarrel = 1,
}

export enum PickupKind {
  None = 0,
  Weapon = 1,
  PowerUp = 2,
}

export const ALL_CHASSIS_IDS: readonly ChassisId[] = [
  ChassisId.Standard,
  ChassisId.Scout,
  ChassisId.Heavy,
];

export const ALL_WEAPON_IDS: readonly WeaponId[] = [
  WeaponId.BasePistol,
  WeaponId.Shotgun,
  WeaponId.MachineGun,
  WeaponId.SniperRifle,
  WeaponId.MissileLauncher,
  WeaponId.GrenadeLauncher,
  WeaponId.LaserCannon,
  WeaponId.CircularSaw,
];

export const ALL_POWER_UP_IDS: readonly PowerUpId[] = [
  PowerUpId.Repair,
  PowerUpId.Overdrive,
  PowerUpId.MagneticShield,
  PowerUpId.Multiplier,
];

export const ALL_GAME_MODES: readonly GameMode[] = [
  GameMode.FFA,
  GameMode.TDM,
  GameMode.GunGame,
];

export const TEAM_IDS: readonly TeamId[] = [TeamId.Blue, TeamId.Red];

export function isTeamMode(mode: GameMode): boolean {
  return mode === GameMode.TDM;
}


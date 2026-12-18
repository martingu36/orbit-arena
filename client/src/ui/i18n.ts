import {
  CHASSIS_SOCKET_SLOTS,
  ChassisId,
  GameMode,
  MatchPhase,
  MODE_RULES,
  PowerUpId,
  SocketSlot,
  TeamId,
  WeaponId,
} from "shared";

/**
 * Spanish UI copy. Gameplay numbers always come from /shared; this module only
 * names things. Chassis names (Scout, Standard, Heavy) are kept as brand names.
 */

export const MODE_NAME: Record<GameMode, string> = {
  [GameMode.FFA]: "Todos contra todos",
  [GameMode.TDM]: "Equipos",
  [GameMode.GunGame]: "Carrera de armas",
};

export function modeName(mode: number): string {
  return MODE_NAME[mode as GameMode] ?? MODE_NAME[GameMode.FFA];
}

/** One-line summary for the mode picker, built from the shared rules. */
export function modeSummary(mode: GameMode): string {
  const rules = MODE_RULES[mode];
  const minutes = Math.round(rules.matchDurationSeconds / 60);
  if (mode === GameMode.TDM) return `Azul vs naranja · ${rules.killLimit} bajas`;
  if (mode === GameMode.GunGame) return `${rules.killLimit} armas · ${minutes} min`;
  return `${rules.minPlayers}–${rules.maxPlayers} pilotos · ${rules.killLimit} bajas`;
}

export const CHASSIS_ROLE: Record<ChassisId, string> = {
  [ChassisId.Standard]: "Equilibrado",
  [ChassisId.Scout]: "Ágil",
  [ChassisId.Heavy]: "Tanque",
};

export const CHASSIS_TRAIT: Record<ChassisId, string> = {
  [ChassisId.Standard]: "Sin puntos débiles. Tres anclajes para armas.",
  [ChassisId.Scout]: "Arranca y frena en seco. Impulso lateral con Espacio o clic derecho.",
  [ChassisId.Heavy]: "Embiste con daño extra. Arrastra su inercia.",
};

const SLOT_NAME: Record<SocketSlot, string> = {
  [SocketSlot.Front]: "Frontal",
  [SocketSlot.Left]: "Lateral izq.",
  [SocketSlot.Right]: "Lateral der.",
  [SocketSlot.Rear]: "Trasero",
};

export function slotName(slot: number): string {
  return SLOT_NAME[slot as SocketSlot] ?? "Anclaje";
}

/** "Frontal · Lateral izq. · Lateral der." with repeated slots counted. */
export function socketSummary(chassis: ChassisId): string {
  const counts = new Map<SocketSlot, number>();
  for (const slot of CHASSIS_SOCKET_SLOTS[chassis]) counts.set(slot, (counts.get(slot) ?? 0) + 1);
  return Array.from(counts, ([slot, n]) => (n > 1 ? `${n}× ${slotName(slot).toLowerCase()}` : slotName(slot).toLowerCase())).join(" · ");
}

const WEAPON_NAME: Record<WeaponId, string> = {
  [WeaponId.BasePistol]: "Pistola base",
  [WeaponId.Shotgun]: "Escopeta",
  [WeaponId.MachineGun]: "Ametralladora",
  [WeaponId.SniperRifle]: "Rifle de precisión",
  [WeaponId.MissileLauncher]: "Lanzamisiles",
  [WeaponId.GrenadeLauncher]: "Lanzagranadas",
  [WeaponId.LaserCannon]: "Cañón láser",
  [WeaponId.CircularSaw]: "Sierra circular",
};

const WEAPON_SHORT: Record<WeaponId, string> = {
  [WeaponId.BasePistol]: "Pistola",
  [WeaponId.Shotgun]: "Escopeta",
  [WeaponId.MachineGun]: "Ametr.",
  [WeaponId.SniperRifle]: "Rifle",
  [WeaponId.MissileLauncher]: "Misil",
  [WeaponId.GrenadeLauncher]: "Granada",
  [WeaponId.LaserCannon]: "Láser",
  [WeaponId.CircularSaw]: "Sierra",
};

export function weaponName(id: number): string {
  return WEAPON_NAME[id as WeaponId] ?? "Arma";
}

export function weaponShort(id: number): string {
  return WEAPON_SHORT[id as WeaponId] ?? "Arma";
}

const POWER_UP_NAME: Record<PowerUpId, string> = {
  [PowerUpId.Repair]: "Reparación",
  [PowerUpId.Overdrive]: "Overdrive",
  [PowerUpId.MagneticShield]: "Escudo magnético",
  [PowerUpId.Multiplier]: "Multiplicador",
};

export function powerUpName(id: number): string {
  return POWER_UP_NAME[id as PowerUpId] ?? "Mejora";
}

/** TeamId.Red is presented as the orange team (colour-blind friendly). */
export function teamName(team: number): string {
  if (team === TeamId.Blue) return "Azul";
  if (team === TeamId.Red) return "Naranja";
  return "Sin equipo";
}

export function phaseName(phase: number, suddenDeath = false): string {
  if (suddenDeath || phase === MatchPhase.SuddenDeath) return "Muerte súbita";
  switch (phase) {
    case MatchPhase.Waiting: return "Esperando pilotos";
    case MatchPhase.Warmup: return "Calentamiento";
    case MatchPhase.Results: return "Resultados";
    default: return "En juego";
  }
}

export function pilots(n: number): string {
  return n === 1 ? "1 piloto" : `${n} pilotos`;
}

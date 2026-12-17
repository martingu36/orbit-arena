import { schema, t, type SchemaType } from "@colyseus/schema";
import { CHASSIS_STATS } from "../balance/chassis.js";
import { MODE_RULES } from "../balance/match.js";
import { STARTING_WEAPON_ID } from "../balance/weapons.js";
import {
  ChassisId,
  DestructibleKind,
  GameMode,
  MatchPhase,
  PickupKind,
  PowerUpId,
  ProjectileKind,
  TeamId,
  WeaponId,
} from "../enums.js";

export const ActivePowerUpState = schema(
  {
    powerUp: t.uint8().default(PowerUpId.Repair),
    /** Remaining duration in seconds. 0 for instant effects that should be removed. */
    remainingSeconds: t.float32().default(0),
    /** Snapshot of effect magnitude for HUD (e.g. shield HP remaining, score multiplier). */
    value: t.float32().default(0),
  },
  "ActivePowerUpState",
);

export type ActivePowerUpState = SchemaType<typeof ActivePowerUpState>;

/**
 * Colyseus delta-synchronized state. Schema classes use the v5 `schema()`
 * builder (no decorators) so the same definitions work in the server build and
 * in Vite's client bundler.
 *
 * `weaponSockets` is ordered by `CHASSIS_SOCKET_SLOTS[chassis]`. The server
 * must populate it on spawn; it starts empty.
 */
export const PlayerState = schema(
  {
    id: t.string().default(""),
    name: t.string().default(""),
    chassis: t.uint8().default(ChassisId.Standard),
    team: t.uint8().default(TeamId.None),
    x: t.float32().default(0),
    y: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    aimAngle: t.float32().default(0),
    health: t.int16().default(CHASSIS_STATS[ChassisId.Standard].maxHealth),
    maxHealth: t.int16().default(CHASSIS_STATS[ChassisId.Standard].maxHealth),
    shield: t.int16().default(0),
    maxShield: t.int16().default(0),
    isAlive: t.boolean().default(true),
    equippedWeapon: t.uint8().default(STARTING_WEAPON_ID),
    weaponSockets: t.array("uint8"),
    /** Index into weaponSockets for the currently selected socket. */
    activeSocketIndex: t.uint8().default(0),
    fireCooldownSeconds: t.float32().default(0),
    respawnTimerSeconds: t.float32().default(0),
    /** Skill/dash cooldown remaining (Scout dash, future skills). */
    skillCooldownSeconds: t.float32().default(0),
    /** Weapon heat for continuous weapons (e.g. Laser Cannon). */
    weaponHeat: t.float32().default(0),
    overheated: t.boolean().default(false),
    /** Laser beam length this tick from the muzzle (0 = not beaming). */
    beamLength: t.float32().default(0),
    lastProcessedInputSeq: t.uint32().default(0),
    kills: t.uint16().default(0),
    deaths: t.uint16().default(0),
    assists: t.uint16().default(0),
    score: t.uint32().default(0),
    killStreak: t.uint16().default(0),
    /** Monotonic server tick of last score-affecting action (tie-breaker). */
    lastScoreTick: t.uint32().default(0),
    gunGameLevel: t.uint8().default(0),
    connected: t.boolean().default(true),
    /** Server-controlled AI opponent (quick-match filler). */
    isBot: t.boolean().default(false),
    /** Active timed power-up effects for HUD rendering. */
    activePowerUps: t.map(ActivePowerUpState),
  },
  "PlayerState",
);

export type PlayerState = SchemaType<typeof PlayerState>;

export const ProjectileState = schema(
  {
    id: t.string().default(""),
    ownerId: t.string().default(""),
    weapon: t.uint8().default(WeaponId.BasePistol),
    kind: t.uint8().default(ProjectileKind.Bullet),
    x: t.float32().default(0),
    y: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    radius: t.float32().default(4),
    damage: t.int16().default(0),
    explosive: t.boolean().default(false),
    explosionRadius: t.float32().default(0),
    explosionDamage: t.int16().default(0),
    bouncesRemaining: t.uint8().default(0),
    pierceDestructibles: t.boolean().default(false),
    lifetimeRemainingSeconds: t.float32().default(0),
  },
  "ProjectileState",
);

export type ProjectileState = SchemaType<typeof ProjectileState>;

export const DestructibleState = schema(
  {
    id: t.string().default(""),
    kind: t.uint8().default(DestructibleKind.SupplyCrate),
    x: t.float32().default(0),
    y: t.float32().default(0),
    radius: t.float32().default(0),
    health: t.int16().default(0),
    maxHealth: t.int16().default(0),
    isAlive: t.boolean().default(true),
    /** For crates: pickup kind dropped on destruction (0 if none/unknown yet). */
    dropKind: t.uint8().default(PickupKind.None),
    /** For crates: weapon or power-up id depending on dropKind. */
    dropId: t.uint8().default(0),
  },
  "DestructibleState",
);

export type DestructibleState = SchemaType<typeof DestructibleState>;

export const PickupState = schema(
  {
    id: t.string().default(""),
    kind: t.uint8().default(PickupKind.None),
    /** WeaponId or PowerUpId depending on kind. */
    itemId: t.uint8().default(0),
    x: t.float32().default(0),
    y: t.float32().default(0),
    radius: t.float32().default(0),
    isActive: t.boolean().default(true),
    lifetimeRemainingSeconds: t.float32().default(0),
  },
  "PickupState",
);

export type PickupState = SchemaType<typeof PickupState>;

export const KillFeedEntryState = schema(
  {
    id: t.string().default(""),
    killerId: t.string().default(""),
    killerName: t.string().default(""),
    victimId: t.string().default(""),
    victimName: t.string().default(""),
    weapon: t.uint8().default(WeaponId.BasePistol),
    /** Server tick when the event occurred (for ordering/expiry). */
    tick: t.uint32().default(0),
    isAssist: t.boolean().default(false),
  },
  "KillFeedEntryState",
);

export type KillFeedEntryState = SchemaType<typeof KillFeedEntryState>;

export const GameState = schema(
  {
    roomId: t.string().default(""),
    mode: t.uint8().default(GameMode.FFA),
    phase: t.uint8().default(MatchPhase.Waiting),
    tick: t.uint32().default(0),
    elapsedSeconds: t.float32().default(0),
    timeRemainingSeconds: t.float32().default(
      MODE_RULES[GameMode.FFA].matchDurationSeconds,
    ),
    killLimit: t.uint16().default(MODE_RULES[GameMode.FFA].killLimit),
    scoreLimit: t.uint32().default(MODE_RULES[GameMode.FFA].scoreLimit),
    winnerId: t.string().default(""),
    /** Winning team for TDM; TeamId.None for non-team modes. */
    winnerTeam: t.uint8().default(TeamId.None),
    /** Sudden death active flag (also reflected by phase). */
    suddenDeath: t.boolean().default(false),
    players: t.map(PlayerState),
    projectiles: t.map(ProjectileState),
    destructibles: t.map(DestructibleState),
    pickups: t.map(PickupState),
    killFeed: t.array(KillFeedEntryState),
  },
  "GameState",
);

export type GameState = SchemaType<typeof GameState>;

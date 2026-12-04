import { schema, t, type SchemaType } from "@colyseus/schema";
import { CHASSIS_STATS } from "../balance/chassis.js";
import { MODE_RULES } from "../balance/match.js";
import { STARTING_WEAPON_ID } from "../balance/weapons.js";
import {
  ChassisId,
  DestructibleKind,
  GameMode,
  MatchPhase,
  ProjectileKind,
  TeamId,
  WeaponId,
} from "../enums.js";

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
    fireCooldownSeconds: t.float32().default(0),
    respawnTimerSeconds: t.float32().default(0),
    lastProcessedInputSeq: t.uint32().default(0),
    kills: t.uint16().default(0),
    deaths: t.uint16().default(0),
    assists: t.uint16().default(0),
    score: t.uint32().default(0),
    killStreak: t.uint16().default(0),
    gunGameLevel: t.uint8().default(0),
    connected: t.boolean().default(true),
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
  },
  "DestructibleState",
);

export type DestructibleState = SchemaType<typeof DestructibleState>;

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
    players: t.map(PlayerState),
    projectiles: t.map(ProjectileState),
    destructibles: t.map(DestructibleState),
  },
  "GameState",
);

export type GameState = SchemaType<typeof GameState>;

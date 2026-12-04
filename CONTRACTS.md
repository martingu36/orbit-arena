# ORBIT ARENA — Living Contract Log

> **Owner:** Orchestrator. **Maintained by:** Contracts & Shared State Agent.
> Any schema, enum, input, or balancing change must be recorded here before it is
> merged. The server and client must import these values from `/shared`; they
> must never hardcode their own copies.

## Phase 1 Status — Vertical Slice

Implemented and locked:

- `Standard` chassis baseline.
- `Base Pistol` weapon baseline.
- `FFA` mode baseline and shared match/scoring rules.
- Colyseus schema definitions: `GameState`, `PlayerState`, `ProjectileState`, `DestructibleState`.
- Client → server input protocol (`player-input`).
- `IPhysicsWorld` module boundary for `/server/physics`.

Scaffolded contracts for later phases (data only, no gameplay implementation):
`Scout`, `Heavy`, the remaining weapons, the remaining power-ups, `TDM`,
`Gun Game`, destructible types, and edge-case timing values.

Build verification:

```bash
npm run build:shared
```

Outputs to `shared/dist/` with CommonJS + `.d.ts` declarations. `/shared` is
intentionally CommonJS-compatible because `/server` is a CommonJS workspace.

## Import Rules

```ts
import {
  GameState,
  PlayerState,
  ChassisId,
  WeaponId,
  GameMode,
  STANDARD_CHASSIS,
  BASE_PISTOL,
  MODE_RULES,
  sanitizePlayerInput,
} from "shared";
```

- Relative imports inside `/shared` use the `.js` extension (NodeNext output).
- Colyseus schema uses the v5 `schema()` + `t.*` builder, **not** decorators.
- Enums are numeric so they fit `uint8` schema fields. Do not transmit names.
- Never import server or client code from `/shared`.

## File Map

| Path | Contents |
| :--- | :--- |
| `shared/src/enums.ts` | Canonical numeric IDs for chassis, weapons, categories, power-ups, modes, phases, teams, sockets, projectiles, destructibles. |
| `shared/src/balance/chassis.ts` | `ChassisStats`, `CHASSIS_STATS`, `CHASSIS_SOCKET_SLOTS`, `STANDARD_CHASSIS`. |
| `shared/src/balance/weapons.ts` | `WeaponStats`, `WEAPON_STATS`, `RECOIL_IMPULSE`, `GUN_GAME_SEQUENCE`, `BASE_PISTOL`. |
| `shared/src/balance/powerups.ts` | `PowerUpStats`, `POWER_UP_STATS`. |
| `shared/src/balance/arena.ts` | `ARENA`, `DESTRUCTIBLE_STATS`, `ARENA_CONTENT`, `PHYSICS`, `DAMAGE`. |
| `shared/src/balance/match.ts` | `ModeRules`, `MODE_RULES`, `SCORING`, `MATCH_CONFIG`, tie-breaker order. |
| `shared/src/network/input.ts` | `PlayerInput`, input validation/normalization, sequence helpers. |
| `shared/src/network/state.ts` | Colyseus schema classes and inferred TypeScript state types. |
| `shared/src/interfaces/physics.ts` | `IPhysicsWorld` and physics event/snapshot types. |
| `shared/src/index.ts` | Public barrel export. |

## Canonical Enums

| Enum | Values |
| :--- | :--- |
| `ChassisId` | `Standard = 0`, `Scout = 1`, `Heavy = 2` |
| `WeaponId` | `BasePistol = 0`, `Shotgun = 1`, `MachineGun = 2`, `SniperRifle = 3`, `MissileLauncher = 4`, `GrenadeLauncher = 5`, `LaserCannon = 6`, `CircularSaw = 7` |
| `WeaponCategory` | `Ballistic = 0`, `Explosive = 1`, `Special = 2`, `Melee = 3` |
| `RecoilLevel` | `None = 0`, `Low = 1`, `Medium = 2`, `High = 3` |
| `PowerUpId` | `Repair = 0`, `Overdrive = 1`, `MagneticShield = 2`, `Multiplier = 3` |
| `GameMode` | `FFA = 0`, `TDM = 1`, `GunGame = 2` |
| `MatchPhase` | `Waiting = 0`, `Warmup = 1`, `Active = 2`, `SuddenDeath = 3`, `Results = 4` |
| `TeamId` | `None = 0`, `Blue = 1`, `Red = 2` |
| `SocketSlot` | `Front = 0`, `Left = 1`, `Right = 2`, `Rear = 3` |
| `ProjectileKind` | `Bullet = 0`, `Explosive = 1`, `Grenade = 2`, `Beam = 3`, `Saw = 4` |
| `DestructibleKind` | `SupplyCrate = 0`, `PlasmaBarrel = 1` |

## Chassis Baselines (`CHASSIS_STATS`)

Values from CONTEXT.md Section 4.1; `acceleration`, `radius`, and the socket
list are implementation baselines.

| Chassis | HP | Max Speed | Mass | Acceleration | Radius | Sockets | Trait |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| Standard | 100 | 250 | 1.0 | 900 | 28 | 1 Front, 1 Left, 1 Right | Balanced stats |
| Scout | 75 | 340 | 0.7 | 1200 | 24 | 1 Front, 1 Rear | Higher acceleration and short dash |
| Heavy | 160 | 180 | 1.8 | 650 | 34 | 2 Front, 1 Left, 1 Right | High durability and ramming impact |

`CHASSIS_SOCKET_SLOTS` defines the deterministic order used to populate
`PlayerState.weaponSockets`:

- Standard: `[Front, Left, Right]`
- Scout: `[Front, Rear]`
- Heavy: `[Front, Front, Left, Right]`

Vertical-slice default: `DEFAULT_CHASSIS_ID = ChassisId.Standard`.

## Weapon Baselines (`WEAPON_STATS`)

CONTEXT.md values are shown first. Projectile speed, radius, lifetime, impulse,
and spread are implementation baselines needed for deterministic simulation.

| Weapon | Category | Damage | Rate (shots/s) | Recoil | Projectile | Special |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- |
| Base Pistol | Ballistic | 15 | 3.0 | Low (45) | speed 950, radius 4, life 1.6s | Infinite ammo, high accuracy (spread 0.015 rad) |
| Shotgun | Ballistic | 10 × 5 pellets | 1.1 | High (160) | speed 820, radius 4, life 0.55s | Cone spread 0.38 rad |
| Machine Gun | Ballistic | 8 | 8.5 | Medium (90) | speed 1050, radius 4, life 1.2s | Spread 0.08 rad |
| Sniper Rifle | Ballistic | 65 | 0.7 | High (160) | speed 1900, radius 3, life 2.0s | Pierces destructibles |
| Missile Launcher | Explosive | 55 area | 0.8 | Medium (90) | speed 520, radius 7, life 3.0s | Explosion radius 130, damage 55 |
| Grenade Launcher | Explosive | 45 area | 1.0 | Low (45) | speed 560, radius 8, life 3.0s | 3 wall bounces, explosion radius 120 |
| Laser Cannon | Special | 4 / tick | continuous (10 Hz) | None | beam speed 2200, life 0.15s | Overheating handled by server |
| Circular Saw | Melee | 25 / contact | continuous | None | mounted contact | Damage scales with speed |

`RECOIL_IMPULSE` maps `None: 0`, `Low: 45`, `Medium: 90`, `High: 160`. The server
applies this impulse opposite the firing direction, scaled by chassis mass rules.

Vertical-slice default: `STARTING_WEAPON_ID = WeaponId.BasePistol`.

Gun Game order (`GUN_GAME_SEQUENCE`):
`Pistol → Shotgun → Machine Gun → Laser → Missile Launcher → Circular Saw`.

## Power-up Baselines (`POWER_UP_STATS`)

| Power-up | Source | Duration | Effect |
| :--- | :--- | ---: | :--- |
| Repair | Crates / Map | Instant | Restore 35% of max health |
| Overdrive | Crates / Map | 8s | Fire rate ×1.3, speed ×1.2 |
| Magnetic Shield | Crates / Map | 6s | Absorb up to 60 HP |
| Multiplier | Center of map | 10s | Score ×2 |

## Arena and Physics Baselines

CONTEXT.md does not provide numeric arena dimensions. These values are shared
baselines so server and client agree:

| Constant | Value |
| :--- | ---: |
| `ARENA.radius` | 900 |
| `ARENA.wallThickness` | 48 |
| `ARENA.wallRestitution` | 0.7 |
| `ARENA.spawnRadius` | 620 |
| `ARENA.minSpawnSeparation` | 160 |
| `ARENA.floorInset` | 24 |
| `ARENA.backgroundParallaxFactor` | 0.15 |
| `PHYSICS.gravity` | 0 |
| `PHYSICS.playerRestitution` | 0.45 |
| `PHYSICS.linearDampingPerSecond` | 0.92 |
| `PHYSICS.maxCollisionIterations` | 4 |
| `PHYSICS.maxProjectiles` | 256 |
| `PHYSICS.barrelExplosionImpulse` | 220 |
| `PHYSICS.projectileWallBounceRestitution` | 0.8 |
| `DAMAGE.minimumExplosionFalloff` | 0.25 |

Destructibles:

| Kind | HP | Radius | Explosion | Drops |
| :--- | ---: | ---: | :--- | :--- |
| Supply Crate | 50 | 26 | None | Weapon/power-up |
| Plasma Barrel | 40 | 24 | 45 damage / 140 radius | None |

`ARENA_CONTENT`: 8 supply crates, 4 plasma barrels, 6 indestructible pillars
(radius 42).

## Match Rules (`MODE_RULES`, `MATCH_CONFIG`, `SCORING`)

| Mode | Players | Kill Limit | Score Limit | Duration | Friendly Fire |
| :--- | :--- | ---: | ---: | ---: | :--- |
| FFA | 2–8 | 20 | 2000 | 240s | Yes |
| TDM | 2–8 | 40 | 4000 | 240s | No |
| Gun Game | 2–8 | 6 (weapon tiers) | — | 240s | Yes |

`MATCH_CONFIG`:

| Field | Value |
| :--- | ---: |
| `tickRate` | 20 |
| `minTickRate` / `maxTickRate` | 20 / 30 |
| `defaultMatchDurationSeconds` | 240 |
| `suddenDeathSeconds` | 30 |
| `forfeitTimeoutSeconds` | 10 |
| `disconnectGracePeriodSeconds` | 3 |
| `respawnDelaySeconds` | 3 |
| `interpolationDelayMs` | 100 |
| `inputHistorySize` | 32 |
| `maxInputsPerTick` | 4 |
| `quickMatchRoomPrefix` | `quick_` |

`SCORING`: kill 100, assist 40, destructible damage assist 20, kill-streak bonus
25 per consecutive kill, Multiplier power-up ×2.

Tie-breaker order: total score → K/D/A (kills desc, deaths asc, assists desc) →
timestamp of last score action → 30s Sudden Death.

## Colyseus State Schema

Defined in `shared/src/network/state.ts` with the v5 builder API. All schema
fields have explicit defaults unless they are collections.

### `GameState`

| Field | Wire Type | Meaning |
| :--- | :--- | :--- |
| `roomId` | string | Room code / public identifier |
| `mode` | uint8 (`GameMode`) | FFA / TDM / GunGame |
| `phase` | uint8 (`MatchPhase`) | Lifecycle phase |
| `tick` | uint32 | Authoritative server tick |
| `elapsedSeconds` | float32 | Match elapsed time |
| `timeRemainingSeconds` | float32 | Time until `00:00` |
| `killLimit` | uint16 | Configured kill/weapon-tier limit |
| `scoreLimit` | uint32 | Configured score limit |
| `winnerId` | string | Winner session/player ID, empty until results |
| `players` | `MapSchema<PlayerState>` | Keyed by player/session ID |
| `projectiles` | `MapSchema<ProjectileState>` | Keyed by projectile ID |
| `destructibles` | `MapSchema<DestructibleState>` | Keyed by destructible ID |

### `PlayerState`

| Field | Wire Type | Meaning |
| :--- | :--- | :--- |
| `id` | string | Player/session ID (also map key) |
| `name` | string | Nickname |
| `chassis` | uint8 (`ChassisId`) | Selected chassis |
| `team` | uint8 (`TeamId`) | Team assignment (`None` in FFA) |
| `x`, `y` | float32 | Authoritative position |
| `vx`, `vy` | float32 | Velocity for interpolation/effects |
| `aimAngle` | float32 | Aim direction in radians |
| `health` / `maxHealth` | int16 | Current/max HP |
| `shield` / `maxShield` | int16 | Current/max shield |
| `isAlive` | boolean | Alive state |
| `equippedWeapon` | uint8 (`WeaponId`) | Active weapon |
| `weaponSockets` | array<uint8> | Equipped weapons in `CHASSIS_SOCKET_SLOTS` order; server populates on spawn |
| `fireCooldownSeconds` | float32 | Remaining cooldown |
| `respawnTimerSeconds` | float32 | Remaining respawn delay |
| `lastProcessedInputSeq` | uint32 | Last accepted input sequence |
| `kills` / `deaths` / `assists` | uint16 | Scoreboard counters |
| `score` | uint32 | Total score |
| `killStreak` | uint16 | Consecutive kills |
| `gunGameLevel` | uint8 | Gun Game tier index |
| `connected` | boolean | Connection/grace-period flag |

### `ProjectileState`

| Field | Wire Type | Meaning |
| :--- | :--- | :--- |
| `id` | string | Projectile ID |
| `ownerId` | string | Firing player ID |
| `weapon` | uint8 (`WeaponId`) | Source weapon |
| `kind` | uint8 (`ProjectileKind`) | Bullet/explosive/grenade/beam/saw |
| `x`, `y` | float32 | Position |
| `vx`, `vy` | float32 | Velocity |
| `radius` | float32 | Collision radius |
| `damage` | int16 | Direct-hit damage |
| `explosive` | boolean | Detonates on impact/lifetime |
| `explosionRadius` | float32 | Radial radius |
| `explosionDamage` | int16 | Radial damage |
| `bouncesRemaining` | uint8 | Remaining wall bounces |
| `pierceDestructibles` | boolean | Sniper behavior |
| `lifetimeRemainingSeconds` | float32 | Time before despawn/detonation |

### `DestructibleState`

| Field | Wire Type | Meaning |
| :--- | :--- | :--- |
| `id` | string | Destructible ID |
| `kind` | uint8 (`DestructibleKind`) | Crate/barrel |
| `x`, `y` | float32 | Position |
| `radius` | float32 | Collision radius |
| `health` / `maxHealth` | int16 | Current/max HP |
| `isAlive` | boolean | Destroyed flag |

## Input Protocol

Message name: **`player-input`** (`INPUT_MESSAGE`).

Client → server payload:

```json
{
  "seq": 128,
  "moveX": -1,
  "moveY": 0.5,
  "aimAngle": 1.5708,
  "isFiring": true,
  "useSkill": false
}
```

`PlayerInput`:

| Field | Type | Rules |
| :--- | :--- | :--- |
| `seq` | number | Monotonic uint32 sequence, wraps at 2^32 |
| `moveX` | number | Clamped to `[-1, 1]`; combined vector normalized to max length 1 |
| `moveY` | number | Clamped to `[-1, 1]`; combined vector normalized to max length 1 |
| `aimAngle` | number | Wrapped into `[0, 2π)` |
| `isFiring` | boolean | Strictly `true` to fire |
| `useSkill` | boolean | Strictly `true` to activate skill |

Shared helpers:

- `sanitizePlayerInput(payload, fallbackSeq?)` — validates untrusted payloads,
  normalizes diagonal movement, wraps aim, and drops non-boolean truthiness.
- `isNewerInputSequence(next, previous)` / `shouldAcceptInput(...)` — 32-bit
  wraparound-safe sequence comparison. The server should ignore stale inputs.
- `INPUT_RATE_HZ` — expected client send rate (server tick rate).
- `EMPTY_INPUT` / `createEmptyInput(seq)` — neutral input.

The server must validate every payload before forwarding it to
`IPhysicsWorld.queueInput`. Clients send inputs only; they never send position,
damage, score, or cooldown state.

## `IPhysicsWorld` Module Boundary

`/server/physics` implements this interface; game-mode handlers consume it.

```ts
interface IPhysicsWorld {
  readonly arenaRadius: number;

  addPlayer(spawn: PlayerSpawn): void;
  removePlayer(playerId: string): void;
  setPlayerLoadout(playerId: string, weapon: WeaponId, sockets: readonly WeaponId[]): void;
  queueInput(playerId: string, input: PlayerInput): void;

  spawnProjectile(request: ProjectileSpawnRequest): string;
  applyRadialDamage(request: RadialDamageRequest): readonly DamageEvent[];

  tick(deltaSeconds: number): PhysicsTickResult;

  getPlayerSnapshot(playerId: string): PhysicsPlayerSnapshot | undefined;
  getPlayerSnapshots(): readonly PhysicsPlayerSnapshot[];

  dispose(): void;
}
```

`PhysicsTickResult` emits `damageEvents`, `eliminations`,
`destroyedDestructibles`, and `pickups`. Physics owns simulation; the game-mode
layer owns scoring, respawns, win conditions, and state mutation.

## Assumptions and Ambiguities

1. **Arena units and dimensions** are not specified in CONTEXT.md. The shared
   baselines above are used by both server and client.
2. **Acceleration, chassis radii, projectile speeds/lifetimes, and recoil
   impulses** are not specified. They are implementation baselines derived from
   the requested feel and must be tuned against telemetry.
3. **Socket counts** interpret “2 Side” as one left + one right hardpoint.
   Heavy’s “2 Front” becomes two ordered front sockets.
4. **Ammo** is not part of the vertical slice. `infiniteAmmo` is recorded in
   weapon data; the server may add ammo/reload state later without changing the
   schema contract.
5. **Respawn delay** (3s) is an added baseline; CONTEXT.md does not define one.
6. **TDM team sizes** are represented as 2–8 total players; concrete 3v3/4v4
   assignment belongs to the room/game-mode agent.
7. **Gun Game score limit** is unused; progression is driven by `gunGameLevel`
   and `GUN_GAME_SEQUENCE`.

## Change Log

| Date | Change |
| :--- | :--- |
| Phase 1 | Initial contracts: enums, Section 4 balancing tables, arena/physics baselines, match rules, Colyseus schemas, `player-input` protocol, `IPhysicsWorld`. |

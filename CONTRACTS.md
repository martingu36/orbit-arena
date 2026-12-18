# ORBIT ARENA — Living Contract Log

> **Owner:** Orchestrator. **Maintained by:** Contracts & Shared State Agent.
> Any schema, enum, input, or balancing change must be recorded here before it is
> merged. The server and client must import these values from `/shared`; they
> must never hardcode their own copies.

## Status

Phase 1 Vertical Slice contracts are preserved and expanded to the full game spec.
All gameplay constants, enums, schemas, and module interfaces required by the
parallel feature agents live in `/shared`.

Build verification:

```bash
npm run build:shared
```

Outputs to `shared/dist/` (CJS + `.d.ts`) and `shared/dist/esm/`.

## Import Rules

```ts
import {
  GameState,
  PlayerState,
  ChassisId,
  WeaponId,
  GameMode,
  PickupKind,
  CHASSIS_STATS,
  WEAPON_STATS,
  POWER_UP_STATS,
  MODE_RULES,
  MATCH_CONFIG,
  SCORING,
  sanitizePlayerInput,
  ARENA_ROOM_NAME,
  quickMatchRoomName,
  parseRoomCode,
  SERVER_BROADCASTS,
} from "shared";
```

- Relative imports inside `/shared` use `.js` extensions (NodeNext output).
- Colyseus schema uses v5 `schema()` + `t.*` (no decorators).
- Enums are numeric to fit `uint8` schema fields. Never transmit names.
- Never import server or client code from `/shared`.

## File Map

| Path | Contents |
| :--- | :--- |
| `shared/src/enums.ts` | Canonical numeric IDs (chassis, weapons, categories, power-ups, modes, phases, teams, sockets, projectiles, destructibles, pickups) + helpers. |
| `shared/src/balance/chassis.ts` | `ChassisStats` (incl. trait params), socket layouts/order, defaults. |
| `shared/src/balance/weapons.ts` | `WeaponStats` (damage/rate/recoil/spread/ballistics/heat), `RECOIL_IMPULSE`, `GUN_GAME_SEQUENCE`. |
| `shared/src/balance/powerups.ts` | `PowerUpStats` (duration/effect magnitudes). |
| `shared/src/balance/arena.ts` | Arena dimensions, destructible stats, content counts, pickup/drop rules, physics/damage baselines. |
| `shared/src/balance/match.ts` | Mode rules, TDM teams, scoring table/events, match timing/config, tie-breaker order. |
| `shared/src/network/input.ts` | `PlayerInput`, sanitization/normalization, sequence helpers. |
| `shared/src/network/rooms.ts` | Room names, private room-code rules, mode/name parsing, rematch + server broadcast message names. |
| `shared/src/network/state.ts` | Colyseus schemas: `GameState`, `PlayerState`, `ActivePowerUpState`, `ProjectileState`, `DestructibleState`, `PickupState`, `KillFeedEntryState`. |
| `shared/src/interfaces/physics.ts` | `IPhysicsWorld` + physics event/snapshot types. |
| `shared/src/index.ts` | Public barrel export. |

## Canonical Enums

| Enum | Values |
| :--- | :--- |
| `ChassisId` | `Standard=0`, `Scout=1`, `Heavy=2` |
| `WeaponId` | `BasePistol=0`, `Shotgun=1`, `MachineGun=2`, `SniperRifle=3`, `MissileLauncher=4`, `GrenadeLauncher=5`, `LaserCannon=6`, `CircularSaw=7` |
| `WeaponCategory` | `Ballistic=0`, `Explosive=1`, `Special=2`, `Melee=3` |
| `RecoilLevel` | `None=0`, `Low=1`, `Medium=2`, `High=3` |
| `PowerUpId` | `Repair=0`, `Overdrive=1`, `MagneticShield=2`, `Multiplier=3` |
| `GameMode` | `FFA=0`, `TDM=1`, `GunGame=2` |
| `MatchPhase` | `Waiting=0`, `Warmup=1`, `Active=2`, `SuddenDeath=3`, `Results=4` |
| `TeamId` | `None=0`, `Blue=1`, `Red=2` |
| `SocketSlot` | `Front=0`, `Left=1`, `Right=2`, `Rear=3` |
| `ProjectileKind` | `Bullet=0`, `Explosive=1`, `Grenade=2`, `Beam=3`, `Saw=4` |
| `DestructibleKind` | `SupplyCrate=0`, `PlasmaBarrel=1` |
| `PickupKind` | `None=0`, `Weapon=1`, `PowerUp=2` |

Helpers: `TEAM_IDS = [Blue, Red]`, `isTeamMode(mode)`.

## Chassis Baselines (`CHASSIS_STATS`)

Spec values (Section 4.1): HP/Speed/Mass/Sockets/Trait. World-unit baselines: `acceleration`, `radius`, and `traits` numeric params.

| Chassis | HP | Max Speed | Mass | Accel | Radius | Sockets (ordered) | Trait params |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |
| Standard | 100 | 250 | 1.0 | 900 | 28 | Front, Left, Right | none |
| Scout | 75 | 340 | 0.7 | 2000 | 24 | Front, Rear | dashImpulse 420, cooldown 4s, duration 0.18s |
| Heavy | 160 | 180 | 1.8 | 450 | 34 | Front, Front, Left, Right | ramBonusDamage 12, ramMinRelativeSpeed 120, ramDamageMultiplier 1.35 |

`CHASSIS_SOCKET_SLOTS` is the deterministic server order for `PlayerState.weaponSockets`.

## Weapon Baselines (`WEAPON_STATS`)

Spec values (Section 4.2): category, damage, fire rate, recoil. Baselines added for deterministic sim: projectile speed/radius/lifetime, spread, explosion/bounce/pierce flags, heat.

| Weapon | Cat | Damage | Rate/s | Recoil (impulse) | Notes / baselines |
| :--- | :--- | ---: | ---: | :--- | :--- |
| Base Pistol | Ballistic | 15 | 3.0 | Low (45) | speed 950, life 1.6s, spread 0.015, infinite ammo |
| Shotgun | Ballistic | 10 x 5 pellets | 1.1 | High (160) | speed 820, life 0.55s, spread 0.38 (cone) |
| Machine Gun | Ballistic | 8 | 8.5 | Medium (90) | speed 1050, life 1.2s, spread 0.08 |
| Sniper Rifle | Ballistic | 65 | 0.7 | High (160) | speed 1900, life 2.0s, pierces destructibles |
| Missile Launcher | Explosive | 55 area | 0.8 | Medium (90) | speed 520, life 3.0s, explosion radius 130, damage 55 |
| Grenade Launcher | Explosive | 45 area | 1.0 | Low (45) | speed 560, life 3.0s, explosion radius 120, damage 45, 3 bounces |
| Laser Cannon | Special | 4 / tick | continuous (10 Hz) | None (0) | hitscan beam (`LASER_TUNING.range` 330), damage at 10 Hz; heat +35/s, cool 28/s, max 100, overheat lockout 1.8s |
| Circular Saw | Melee | 25 / contact | continuous | None (0) | mounted contact damage 25, no projectile; scales with speed (server rule) |

Gun Game sequence (`GUN_GAME_SEQUENCE`): `Pistol -> Shotgun -> Machine Gun -> Laser Cannon -> Missile Launcher -> Circular Saw`.

## Power-up Baselines (`POWER_UP_STATS`)

| Power-up | Source | Duration | Effect |
| :--- | :--- | ---: | :--- |
| Repair | Crates / Map | instant | restore 35% max HP |
| Overdrive | Crates / Map | 8s | fire rate x1.3, speed x1.2 |
| Magnetic Shield | Crates / Map | 6s | absorb up to 60 HP |
| Multiplier | Center of map | 10s | score x2 |

## Arena / Destructibles / Pickups

`ARENA`: radius 900, wallThickness 48, wallRestitution 0.7, spawnRadius 620, minSpawnSeparation 160.

`DESTRUCTIBLE_STATS`:
| Kind | HP | Radius | Explosion | Knockback | Drops |
| :--- | ---: | ---: | :--- | ---: | :--- |
| Supply Crate | 50 | 26 | none | 0 | yes (weapon/power-up via `CRATE_DROP_TABLE`) |
| Plasma Barrel | 40 | 24 | 45 dmg / 140 radius | 220 impulse | no |

`ARENA_CONTENT`: 8 crates, 4 plasma barrels, 6 indestructible pillars (radius 42, maxHealth 9999 sentinel), pickupRadius 28, pickupLifetime 18s.

`CRATE_DROP_TABLE` defines weighted weapon/power-up drops (includes all 4 power-ups and all non-pistol weapons).

## Match Rules / Scoring

`MODE_RULES`:
| Mode | Players | Limit | Score Limit | Duration | Friendly Fire | Teams |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| FFA | 2-8 | 20 kills | 2000 | 240s | yes | no |
| TDM | 2-8 | 40 kills | 4000 | 240s | no | Blue/Red (`TDM_TEAMS`, preferred 3v3/4v4) |
| Gun Game | 2-8 | 6 weapon tiers | 0 | 240s | yes | no |

`SCORING` / `SCORE_EVENTS`: kill +100, assist +40 (any other enemy who damaged the victim within `assistWindowSeconds` = 5s; computed by physics in `EliminationEvent.assistedBy`), destructible-damage assist +20, kill-streak bonus +25 per consecutive kill, multiplier x2.

`MATCH_CONFIG`: tickRate 20 (20-30 allowed), warmup 3s, suddenDeath 30s, forfeitTimeout 10s (1v1), disconnectGrace 3s (>2 players), lastPlayerStandingTimeout 10s, respawnDelay 3s, interpolationDelay 100ms, maxInputBacklog 4, maxKillFeedEntries 6, killFeedLifetime 3s.

Tie-breaker: total score -> K/D/A (kills desc, deaths asc, assists desc) -> lastScoreTick (earlier wins) -> 30s Sudden Death.

## Colyseus Schema (v5)

### `GameState`
`roomId`, `mode`, `phase`, `tick`, `elapsedSeconds`, `timeRemainingSeconds`, `killLimit`, `scoreLimit`, `winnerId`, `winnerTeam`, `suddenDeath`, `players(map)`, `projectiles(map)`, `destructibles(map)`, `pickups(map)`, `killFeed(array)`.

### `PlayerState`
Identity: `id`, `name` (sanitized, max 16 chars), `chassis`, `team`.
Transform/combat: `x,y,vx,vy,aimAngle`, `health,maxHealth`, `shield,maxShield`, `isAlive`.
Loadout: `equippedWeapon`, `weaponSockets(array<uint8>)`, `activeSocketIndex`, `fireCooldownSeconds`, `skillCooldownSeconds`, `weaponHeat`, `overheated`, `beamLength` (laser beam length from the muzzle this tick; 0 = not beaming).
Session/scoring: `lastProcessedInputSeq`, `kills,deaths,assists,score,killStreak,lastScoreTick`, `gunGameLevel`, `connected`, `isBot`, `respawnTimerSeconds` (seconds until respawn while dead; 0 when alive).
Effects/HUD: `activePowerUps(map<ActivePowerUpState>)`.

### `ActivePowerUpState`
`powerUp`, `remainingSeconds`, `value` (HUD magnitude: shield HP remaining / multiplier / etc).

### `ProjectileState`
`id,ownerId,weapon,kind,x,y,vx,vy,radius,damage,explosive,explosionRadius,explosionDamage,bouncesRemaining,pierceDestructibles,lifetimeRemainingSeconds`.

### `DestructibleState`
`id,kind,x,y,radius,health,maxHealth,isAlive,dropKind,dropId`.

### `PickupState`
`id,kind,itemId,x,y,radius,isActive,lifetimeRemainingSeconds`.

### `KillFeedEntryState`
`id,killerId,killerName,victimId,victimName,weapon,tick,isAssist`.

Backward-compat notes: existing Vertical Slice field names kept (`weaponSockets`, `gunGameLevel`, `winnerId`, `timeRemainingSeconds`, etc.). New fields are additive with defaults.

## Input Protocol

Message: `player-input` (`INPUT_MESSAGE`).
Payload: `{ seq:uint32, moveX:-1..1, moveY:-1..1, aimAngle:radians, isFiring:boolean, useSkill:boolean }`.

Rules: sanitize untrusted payloads; clamp/normalize diagonal movement; wrap aim to `[0,2π)`; booleans must be `true`; ignore stale seq via 32-bit wrap-safe comparison (`shouldAcceptInput`). Clients send inputs only.

## Room & Message Protocol (`shared/src/network/rooms.ts`)

| Item | Value |
| :--- | :--- |
| Private room | `ARENA_ROOM_NAME` = `arena`; join options `{ name, chassis, mode, code, private: true }`. |
| Quick match | `QUICK_MATCH_ROOM_NAMES[mode]` = `MATCH_CONFIG.quickMatchRoomPrefix` + `ffa` / `tdm` / `gungame` (`quickMatchRoomName(mode)`), filtered by `mode` and `fillBots` (when the client sends it). |
| Private codes | `ROOM_CODE`: alphabet without 0/O/1/I, generated length 6, accepted 4-10 `[A-Z0-9]`. The code **is** the Colyseus `roomId`. `generateRoomCode()`, `normalizeRoomCode()`, `parseRoomCode()`. Creating a room with a code already in use is rejected. |
| HTTP | `POST /rooms/private/:mode` creates a private room and returns `{ roomId, mode }`. |
| Mode parsing | `parseGameMode()` accepts the numeric enum or `ffa`/`tdm`/`gungame`/`gun_game`/`gun-game`. |
| Nickname | `PLAYER_NAME` max 16 chars, fallback `Orbiter`; `sanitizePlayerName()` strips control chars (client form and server both apply it). |
| Client → server | `INPUT_MESSAGE` (`player-input`), `REMATCH_MESSAGE` (`rematch`), `qa-grant` (QA only). |
| Server → client | `SERVER_BROADCASTS`: `lobby-warmup {seconds}`, `match-started`, `sudden-death`, `match-ended`, `rematch-ready {mode}`. Informational only; authoritative data is in state. |
| Server → one client | `SERVER_MESSAGES.hitConfirm` (`hit-confirm`) `{ hits: { targetId, amount, fatal }[] }`: sent to a human attacker once per tick in which they damaged players (self-damage excluded). Drives hit markers, damage numbers and the hit tick sound. |

Disconnect semantics: a **consented** leave (close code 4000, e.g. Exit) is resolved immediately (1v1 forfeit / >2p item drop) with no reconnection window. Any other drop gets `forfeitTimeoutSeconds` (<=2 players) or `disconnectGracePeriodSeconds` (>2) to reconnect; the client SDK auto-reconnects (client lowers the SDK min-uptime to 1s so early drops are covered).

## QA Test Hooks (Phase 3)

Gated by `ORBIT_QA_TEST_HOOKS=1`; absent in production.

- Room join option: `testTimeRemainingSeconds` clamps initial active timer to `1..600` seconds.
- Client-to-server message: `qa-grant` with payload `{ targetId?: string; weapon?: WeaponId; powerUp?: PowerUpId; damage?: number }`.
  - `weapon` updates the target's equipped weapon and all sockets.
  - `powerUp` applies a physics-authoritative power-up effect.
  - `damage` applies direct authoritative damage (capped at 200).

Rapier 2D (`@dimforge/rapier2d-compat`, WASM embedded) is the only physics backend: if it cannot initialize, room creation fails. (The old `BasicPhysicsWorld` fallback and `ORBIT_REQUIRE_RAPIER` were removed; the fallback simulated a different game.)

## `IPhysicsWorld` Boundary

`/server/physics` owns simulation; game modes own scoring/respawn/win logic.

Required methods (existing): `addPlayer`, `removePlayer`, `setPlayerLoadout`, `queueInput`, `spawnProjectile`, `applyRadialDamage`, `tick`, `getPlayerSnapshot(s)`, `dispose`.
Optional additive method: `setActiveWeapon?(playerId, socketIndex)`.

Events from `tick()`: `damageEvents`, `eliminations`, `destroyedDestructibles` (includes position/drop hint), `pickups` (legacy weapon pickup), `pickupCollections` (weapon+power-up).

## Arena Layout (`shared/src/balance/layout.ts`)

Server physics, client rendering and the bots all read positions from here; nothing else places arena content.

- `ARENA_LAYOUT`: pillars ring r=360 ×6 (offset π/6); crates rings r=210 ×4 (0) and r=500 ×4 (π/8); barrels ring r=430 ×4 (π/4); spawn pads start at −π/2.
- `pillarPositions()`, `destructiblePlacements()`, `spawnPoints(count)` (each pad has `facingAngle` toward the centre). A unit test asserts no overlaps and everything inside the wall.
- Respawns use the pad farthest from living enemies (`safestSpawn`).
- Every match start (incl. rematch) rebuilds crates/barrels and clears pickups/projectiles (`PhysicsWorld.resetArenaContent()`).

## Movement Model & Prediction (`shared/src/sim/`)

- Steering is exponential approach to `moveDir × maxSpeed × speedMultiplier` with τ = `maxSpeed / acceleration` (`steerVelocity`): Scout ≈0.17 s (snappy), Standard ≈0.28 s, Heavy ≈0.40 s (carries momentum); Rapier linear damping is 0. Collisions/knockback/recoil/dash are velocity deltas on top, capped at `maxSpeed × MOVEMENT.hardSpeedCapMultiplier`.
- `PHYSICS.engineLengthUnit` (30) must be set on the Rapier world: the default silently caps speed at 400 u/s.
- Discrete weapons keep sub-tick fire-cooldown remainder (`tickFireCooldown` may go to −dt), so fire rates are exact at 20 Hz.
- `predictChassisStep(state, input, context, dt)` is the same step the server applies; the client predictor replays every input after `lastProcessedInputSeq` with it.

## Input Queue & Server Timeline

- The server keeps a per-player FIFO of inputs and consumes **exactly one per tick**, acknowledging it in `PlayerState.lastProcessedInputSeq`. With an empty queue the previous input keeps applying.
- `MATCH_CONFIG.maxInputBacklog` (4) bounds the queue; dropped inputs fold `isFiring`/`useSkill` into the next one.
- `GameState.tick` is **monotonic for the room's lifetime** (never reset on rematch); clients derive the server timeline from it (`tick / tickRate`) and render remote entities `interpolationDelayMs` behind it.

## Server Bots (`shared/src/balance/bots.ts`, `server/src/bots/`)

- `PlayerState.isBot` marks a server-controlled opponent. Bots use the same `PlayerInput` path as humans (one input per tick), so physics, cooldowns and heat apply unchanged.
- Quick-match rooms only: a lone human waiting `BOT_CONFIG.fillDelaySeconds` (4s) gets bots up to `fillTargetPlayers` (4); a warm-up started by humans tops up the same way. A joining human always gets a seat (lowest-scoring bot leaves). Bots are removed when the last human leaves the lobby.
- The create/join option `fillBots: boolean` (hangar "Bots" switch) decides per room, private rooms included; quick matches are also filtered by it. Without the option: quick matches fill unless server env `ORBIT_BOT_FILL=0`, private rooms never fill.
- Behaviour tuning (`BOT_CONFIG`, `BOT_PREFERRED_RANGE`): reaction delay, aim turn-rate, drifting aim error, lead accuracy, fire cone, per-weapon engagement band, strafing, wall/obstacle avoidance, projectile dodge, low-HP retreat to repairs, pickup/crate seeking, barrel baiting, laser heat hysteresis, Scout dash.
- UI shows bots as `formatPlayerName(player)` → `BOT <name>`.

## Kill Feed

The room appends one `KillFeedEntryState` per elimination (`id` = `kf-<n>`, `killerId` empty for self/environment kills) and keeps the newest `MATCH_CONFIG.maxKillFeedEntries`. Cleared at match start.

## Assumptions / Baselines (not explicit in spec)

- Arena/world units, accel/radii/projectile speeds/lifetimes/spread values.
- `RECOIL_IMPULSE`: None 0, Low 45, Medium 90, High 160.
- `SAW_TUNING`: reach +10, one damage tick per 0.2s, damage × clamp(0.5 + speed/220, 0.5, 2), knockback 40.
- `PHYSICS.ramMinImpactSpeed` 30: slower chassis contacts are not rams.
- Laser heat model (35 heat/s, 28 cool/s, 100 max) to satisfy "overheating"; on overheat the beam is locked for `overheatLockoutSeconds` (1.8s) while heat keeps bleeding off.
- `LASER_TUNING`: range 330, muzzle gap 4. The laser is a server-traced hitscan beam (no projectiles); first player/prop/pillar/wall blocks it.
- Pickup lifetime 18s, crate drop weights, pillar sentinel HP 9999.
- `lastScoreTick` uses server tick as score timestamp for tie-breaker #3.
- `scoreLimit` for Gun Game is 0 (progression by tiers). 

## Change Log

| Date | Change |
| :--- | :--- |
| Phase 1 | Initial Vertical Slice contracts. |
| Phase 2 prep | Expanded to full spec: all 3 chassis traits, all 8 weapons (incl. heat), all 4 power-ups, arena/destructible/pickup/drop constants, FFA/TDM/GunGame rules + scoring + edge-case timers, additive schema fields for HUD/teams/power-ups/kill feed/pickups, physics interface pickup/drop events. |
| Phase 3 integration | Added gated QA hooks (`testTimeRemainingSeconds`, `qa-grant`) and authoritative arena-content/HUD snapshot synchronization; no production input or Colyseus schema changes. |
| Onboarding cleanup | Added `network/rooms.ts` (room names, room-code rules, mode/name parsing, message names) so server, client and QA bots share one definition; `MATCH_CONFIG.warmupSeconds`; documented `PlayerState.respawnTimerSeconds`; consented-leave and `ORBIT_REQUIRE_RAPIER` semantics. No Colyseus schema changes. |
| Overhaul | Shared arena layout + spawn pads; deterministic shared movement model, Rapier lengthUnit fix, exact fire rates; ordered one-input-per-tick queue (`maxInputBacklog`); client prediction/reconciliation + server-time interpolation; monotonic `tick`; arena reset per match; Heavy ram cooldown; additive `PlayerState.isBot` + server bots (`BOT_CONFIG`); kill feed now populated; `hit-confirm` message; assists credited; saw/ram constants moved to shared (saw no longer ticks twice per step). |
| Laser & chassis feel | Laser is a hitscan beam synced as additive `PlayerState.beamLength` (no more visual beam projectiles; damage tick no longer doubled); overheat lockout honours `overheatLockoutSeconds`; `LASER_TUNING` added; chassis acceleration Scout 1200→2000, Heavy 650→450 so each chassis has a distinct responsiveness. |

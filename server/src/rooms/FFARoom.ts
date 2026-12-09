import { Room } from "@colyseus/core";
import type { Client, Delayed } from "@colyseus/core";
import {
  ALL_CHASSIS_IDS,
  ARENA,
  CHASSIS_SOCKET_SLOTS,
  CHASSIS_STATS,
  GameMode,
  GameState,
  INPUT_MESSAGE,
  MATCH_CONFIG,
  MatchPhase,
  MODE_RULES,
  PlayerState,
  ProjectileState,
  STARTING_WEAPON_ID,
  TeamId,
  sanitizePlayerInput,
  shouldAcceptInput,
} from "shared";
import type {
  ChassisId,
  IPhysicsWorld,
  PhysicsPlayerSnapshot,
  PlayerInput,
  PlayerSpawn,
  ProjectileKind,
  WeaponId,
} from "shared";
import type { ProjectileSnapshot } from "./BasicPhysicsWorld.js";
import { createPhysicsWorld } from "./physicsFactory.js";
import { createGameMode } from "../modes/index.js";
import type { IGameMode } from "../modes/index.js";

interface ProjectileSnapshotProvider {
  getProjectileSnapshots(): readonly ProjectileSnapshot[];
}

interface RawProjectileRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly weapon: WeaponId;
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly radius: number;
  readonly damage: number;
  readonly explosive: boolean;
  readonly explosionRadius: number;
  readonly explosionDamage: number;
  readonly bouncesRemaining: number;
  readonly pierceDestructibles: boolean;
  readonly lifetimeRemainingSeconds?: number;
  readonly lifetimeSeconds?: number;
}

interface ProjectileRecordProvider {
  readonly projectiles?: ReadonlyMap<string, RawProjectileRecord>;
}

interface JoinOptions {
  readonly name: string;
  readonly chassis: ChassisId;
}

interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly facingAngle: number;
}

const SPAWN_SLOT_COUNT = MODE_RULES[GameMode.FFA].maxPlayers;

/**
 * Authoritative FFA room. Owns the match lifecycle, input ingestion, scoring,
 * respawns and disconnect/forfeit rules. Physics is stepped through the shared
 * `IPhysicsWorld` boundary at the configured 20 Hz tick rate.
 */
export class FFARoom extends Room<{ state: GameState }> {
  private mode: IGameMode = createGameMode(GameMode.FFA);
  private physics!: IPhysicsWorld;

  private readonly pendingInputs = new Map<string, PlayerInput>();
  private readonly spawnSlots = new Map<string, number>();
  private nextSpawnSlot = 0;

  private lonePlayerTimer: Delayed | null = null;

  private readonly tickIntervalMs = 1000 / MATCH_CONFIG.tickRate;
  private readonly fixedDeltaSeconds = 1 / MATCH_CONFIG.tickRate;

  async onCreate(options: unknown): Promise<void> {
    this.maxClients = MODE_RULES[GameMode.FFA].maxPlayers;
    this.autoDispose = true;
    this.patchRate = this.tickIntervalMs;

    this.setState(new GameState());
    this.mode = createGameMode(GameMode.FFA);

    const roomCode = readRoomCode(options);
    if (roomCode !== null) {
      this.roomId = roomCode;
      await this.setPrivate(true);
    }

    this.state.roomId = this.roomId;
    this.state.mode = GameMode.FFA;
    this.state.phase = MatchPhase.Waiting;
    this.mode.configure(this.state);

    this.metadata = {
      mode: GameMode.FFA,
      code: roomCode,
    };

    this.physics = await createPhysicsWorld();

    this.onMessage(INPUT_MESSAGE, (client, message) => {
      this.handleInput(client, message);
    });

    this.setSimulationInterval(() => {
      this.update(this.fixedDeltaSeconds);
    }, this.tickIntervalMs);
  }

  onJoin(client: Client, options?: unknown): void {
    const existing = this.state.players.get(client.sessionId);
    if (existing) {
      existing.connected = true;
      this.cancelLonePlayerTimer();

      if (
        this.physics.getPlayerSnapshot(client.sessionId) === undefined &&
        (this.state.phase === MatchPhase.Active ||
          this.state.phase === MatchPhase.SuddenDeath)
      ) {
        this.respawnIntoArena(client.sessionId);
      }

      return;
    }

    const joinOptions = parseJoinOptions(options);
    const stats = CHASSIS_STATS[joinOptions.chassis];
    const slot = this.allocateSpawnSlot(client.sessionId);
    const spawn = spawnForSlot(slot);
    const sockets = CHASSIS_SOCKET_SLOTS[joinOptions.chassis].map(
      () => STARTING_WEAPON_ID,
    );

    const player = new PlayerState();
    player.id = client.sessionId;
    player.name = joinOptions.name;
    player.chassis = joinOptions.chassis;
    player.team = TeamId.None;
    player.x = spawn.x;
    player.y = spawn.y;
    player.aimAngle = spawn.facingAngle;
    player.maxHealth = stats.maxHealth;
    player.health = stats.maxHealth;
    player.maxShield = 0;
    player.shield = 0;
    player.isAlive = true;
    player.equippedWeapon = STARTING_WEAPON_ID;
    player.connected = true;
    player.fireCooldownSeconds = 0;
    player.respawnTimerSeconds = 0;

    player.weaponSockets.clear();
    for (const socket of CHASSIS_SOCKET_SLOTS[joinOptions.chassis]) {
      void socket;
      player.weaponSockets.push(STARTING_WEAPON_ID);
    }

    this.state.players.set(client.sessionId, player);

    this.physics.addPlayer({
      id: client.sessionId,
      chassis: joinOptions.chassis,
      team: TeamId.None,
      x: spawn.x,
      y: spawn.y,
      facingAngle: spawn.facingAngle,
    } satisfies PlayerSpawn);
    this.physics.setPlayerLoadout(
      client.sessionId,
      STARTING_WEAPON_ID,
      sockets,
    );

    if (
      this.state.phase === MatchPhase.Waiting &&
      this.state.players.size >= MODE_RULES[GameMode.FFA].minPlayers
    ) {
      this.startMatch();
    }

    this.cancelLonePlayerTimer();
  }

  async onLeave(client: Client, _code?: number): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    if (!player) {
      return;
    }

    player.connected = false;

    if (
      this.state.phase === MatchPhase.Waiting ||
      this.state.phase === MatchPhase.Results
    ) {
      this.removeLobbyPlayer(client.sessionId);
      return;
    }

    const participants = this.state.players.size;
    const reconnectSeconds =
      participants <= 2
        ? MATCH_CONFIG.forfeitTimeoutSeconds
        : MATCH_CONFIG.disconnectGracePeriodSeconds;

    try {
      await this.allowReconnection(client, reconnectSeconds);

      const reconnected = this.state.players.get(client.sessionId);
      if (reconnected) {
        reconnected.connected = true;
      }

      this.cancelLonePlayerTimer();
      if (
        this.physics.getPlayerSnapshot(client.sessionId) === undefined &&
        (this.state.phase === MatchPhase.Active ||
          this.state.phase === MatchPhase.SuddenDeath)
      ) {
        this.respawnIntoArena(client.sessionId);
      }
    } catch {
      const dropped = this.state.players.get(client.sessionId);
      if (dropped) {
        dropped.connected = false;
        dropped.isAlive = false;
        dropped.health = 0;
        dropped.respawnTimerSeconds = 0;
      }

      this.physics.removePlayer(client.sessionId);
      this.pendingInputs.delete(client.sessionId);

      if (participants <= 2) {
        const remaining = this.connectedPlayers();
        const winner = remaining[0];
        if (winner) {
          this.endMatch(winner.id);
        } else {
          this.state.phase = MatchPhase.Waiting;
        }
        return;
      }

      this.scheduleLonePlayerForfeit();
    }
  }

  onDispose(): void {
    this.cancelLonePlayerTimer();
    this.pendingInputs.clear();
    this.spawnSlots.clear();
    this.physics.dispose();
  }

  private handleInput(client: Client, message: unknown): void {
    const player = this.state.players.get(client.sessionId);
    if (!player || !player.connected) {
      return;
    }

    const input = sanitizePlayerInput(message, player.lastProcessedInputSeq);
    if (!shouldAcceptInput(input.seq, player.lastProcessedInputSeq)) {
      return;
    }

    const pending = this.pendingInputs.get(client.sessionId);
    if (pending && !shouldAcceptInput(input.seq, pending.seq)) {
      return;
    }

    this.pendingInputs.set(client.sessionId, input);
  }

  private update(deltaSeconds: number): void {
    if (
      this.state.phase !== MatchPhase.Active &&
      this.state.phase !== MatchPhase.SuddenDeath
    ) {
      this.state.tick = (this.state.tick + 1) >>> 0;
      return;
    }

    this.flushInputs();

    for (const [playerId, player] of this.state.players) {
      if (!player.connected) {
        continue;
      }

      if (!player.isAlive && player.respawnTimerSeconds > 0) {
        player.respawnTimerSeconds = Math.max(
          0,
          player.respawnTimerSeconds - deltaSeconds,
        );

        if (player.respawnTimerSeconds === 0) {
          this.respawnIntoArena(playerId);
        }
      }
    }

    const result = this.physics.tick(deltaSeconds);
    this.processPhysicsResult(result);

    this.syncPlayersFromPhysics();
    this.syncProjectiles();

    this.state.tick = (this.state.tick + 1) >>> 0;
    this.state.elapsedSeconds += deltaSeconds;
    this.state.timeRemainingSeconds = Math.max(
      0,
      this.state.timeRemainingSeconds - deltaSeconds,
    );

    this.checkMatchEnd();
  }

  private flushInputs(): void {
    for (const [playerId, input] of this.pendingInputs) {
      const player = this.state.players.get(playerId);
      if (!player || !player.connected || !player.isAlive) {
        continue;
      }

      this.physics.queueInput(playerId, input);
      player.lastProcessedInputSeq = input.seq;
    }

    this.pendingInputs.clear();
  }

  private processPhysicsResult(result: ReturnType<IPhysicsWorld["tick"]>): void {
    for (const elimination of result.eliminations) {
      const victim = this.state.players.get(elimination.victimId);
      if (victim) {
        victim.isAlive = false;
        victim.health = 0;
        victim.respawnTimerSeconds = MATCH_CONFIG.respawnDelaySeconds;
      }

      this.mode.recordElimination(
        this.state,
        elimination.killerId,
        elimination.victimId,
        elimination.assistedBy,
      );

      if (
        this.state.phase === MatchPhase.SuddenDeath &&
        elimination.killerId !== elimination.victimId
      ) {
        this.endMatch(elimination.killerId);
        return;
      }
    }

    for (const destroyed of result.destroyedDestructibles) {
      if (destroyed.sourcePlayerId) {
        this.mode.recordDestructibleScore(
          this.state,
          destroyed.sourcePlayerId,
        );
      }
    }
  }

  private syncPlayersFromPhysics(): void {
    for (const snapshot of this.physics.getPlayerSnapshots()) {
      const player = this.state.players.get(snapshot.id);
      if (!player) {
        continue;
      }

      this.applyPlayerSnapshot(player, snapshot);
    }
  }

  private applyPlayerSnapshot(
    player: PlayerState,
    snapshot: PhysicsPlayerSnapshot,
  ): void {
    player.x = snapshot.position.x;
    player.y = snapshot.position.y;
    player.vx = snapshot.velocity.x;
    player.vy = snapshot.velocity.y;
    player.aimAngle = snapshot.aimAngle;
    player.health = snapshot.health;
    player.shield = snapshot.shield;
    player.isAlive = snapshot.isAlive;
    player.equippedWeapon = snapshot.equippedWeapon;

    const sockets = snapshot.weaponSockets;
    let socketsChanged = player.weaponSockets.length !== sockets.length;
    if (!socketsChanged) {
      for (let index = 0; index < sockets.length; index += 1) {
        if (player.weaponSockets[index] !== sockets[index]) {
          socketsChanged = true;
          break;
        }
      }
    }

    if (socketsChanged) {
      player.weaponSockets.clear();
      for (const weapon of sockets) {
        player.weaponSockets.push(weapon);
      }
    }
  }

  private syncProjectiles(): void {
    const snapshots = this.readProjectileSnapshots();

    const seen = new Set<string>();
    for (const snapshot of snapshots) {
      seen.add(snapshot.id);

      let projectile = this.state.projectiles.get(snapshot.id);
      if (!projectile) {
        projectile = new ProjectileState();
        this.state.projectiles.set(snapshot.id, projectile);
      }

      projectile.ownerId = snapshot.ownerId;
      projectile.weapon = snapshot.weapon;
      projectile.kind = snapshot.kind;
      projectile.x = snapshot.x;
      projectile.y = snapshot.y;
      projectile.vx = snapshot.vx;
      projectile.vy = snapshot.vy;
      projectile.radius = snapshot.radius;
      projectile.damage = snapshot.damage;
      projectile.explosive = snapshot.explosive;
      projectile.explosionRadius = snapshot.explosionRadius;
      projectile.explosionDamage = snapshot.explosionDamage;
      projectile.bouncesRemaining = snapshot.bouncesRemaining;
      projectile.pierceDestructibles = snapshot.pierceDestructibles;
      projectile.lifetimeRemainingSeconds =
        snapshot.lifetimeRemainingSeconds;
    }

    for (const id of Array.from(this.state.projectiles.keys())) {
      if (!seen.has(id)) {
        this.state.projectiles.delete(id);
      }
    }
  }

  private readProjectileSnapshots(): readonly ProjectileSnapshot[] {
    const provider = this.physics as Partial<ProjectileSnapshotProvider>;
    if (typeof provider.getProjectileSnapshots === "function") {
      return provider.getProjectileSnapshots();
    }

    // The shared IPhysicsWorld contract does not expose projectile snapshots.
    // The Rapier world keeps them in a private map, so bridge through it until
    // the contract gains a first-class accessor.
    const records = (this.physics as unknown as ProjectileRecordProvider)
      .projectiles;
    if (!records) {
      return [];
    }

    const snapshots: ProjectileSnapshot[] = [];
    for (const record of records.values()) {
      snapshots.push({
        id: record.id,
        ownerId: record.ownerId,
        weapon: record.weapon,
        kind: record.kind,
        x: record.x,
        y: record.y,
        vx: record.vx,
        vy: record.vy,
        radius: record.radius,
        damage: record.damage,
        explosive: record.explosive,
        explosionRadius: record.explosionRadius,
        explosionDamage: record.explosionDamage,
        bouncesRemaining: record.bouncesRemaining,
        pierceDestructibles: record.pierceDestructibles,
        lifetimeRemainingSeconds:
          record.lifetimeRemainingSeconds ?? record.lifetimeSeconds ?? 0,
      });
    }
    return snapshots;
  }

  private startMatch(): void {
    this.state.phase = MatchPhase.Active;
    this.state.elapsedSeconds = 0;
    this.state.winnerId = "";
    this.mode.configure(this.state);

    for (const [playerId, player] of this.state.players) {
      if (!player.connected) {
        continue;
      }

      this.respawnIntoArena(playerId);
    }

    this.broadcast("match-started", {
      timeRemainingSeconds: this.state.timeRemainingSeconds,
      killLimit: this.state.killLimit,
    });
  }

  private checkMatchEnd(): void {
    if (this.state.phase === MatchPhase.Results) {
      return;
    }

    if (this.state.timeRemainingSeconds <= 0) {
      if (this.state.phase === MatchPhase.SuddenDeath) {
        const ranked = this.mode.rankPlayers(this.state);
        this.endMatch(ranked[0]?.id ?? "");
        return;
      }

      const resolution = this.mode.resolveWinner(this.state);
      if (resolution.kind === "winner") {
        this.endMatch(resolution.winnerId);
      } else if (resolution.kind === "tie") {
        this.enterSuddenDeath();
      } else {
        this.endMatch("");
      }
      return;
    }

    if (
      this.state.phase === MatchPhase.Active &&
      this.mode.reachedLimit(this.state)
    ) {
      const resolution = this.mode.resolveWinner(this.state);
      if (resolution.kind === "winner") {
        this.endMatch(resolution.winnerId);
      } else if (resolution.kind === "tie") {
        this.enterSuddenDeath();
      }
    }
  }

  private enterSuddenDeath(): void {
    this.state.phase = MatchPhase.SuddenDeath;
    this.state.timeRemainingSeconds = MODE_RULES[GameMode.FFA].suddenDeathSeconds;

    this.broadcast("sudden-death", {
      timeRemainingSeconds: this.state.timeRemainingSeconds,
    });
  }

  private endMatch(winnerId: string): void {
    if (this.state.phase === MatchPhase.Results) {
      return;
    }

    this.state.phase = MatchPhase.Results;
    this.state.winnerId = winnerId;
    this.cancelLonePlayerTimer();
    this.pendingInputs.clear();

    const winner = this.state.players.get(winnerId);
    this.broadcast("match-ended", {
      winnerId,
      winnerName: winner?.name ?? "",
      score: winner?.score ?? 0,
    });
  }

  private respawnIntoArena(playerId: string): void {
    const player = this.state.players.get(playerId);
    if (!player) {
      return;
    }

    const chassis = player.chassis as ChassisId;
    const stats = CHASSIS_STATS[chassis];
    const slot = this.spawnSlots.get(playerId) ?? this.allocateSpawnSlot(playerId);
    const spawn = spawnForSlot(slot);
    const sockets = CHASSIS_SOCKET_SLOTS[chassis].map(
      () => STARTING_WEAPON_ID,
    );

    this.physics.removePlayer(playerId);
    this.physics.addPlayer({
      id: playerId,
      chassis,
      team: player.team as TeamId,
      x: spawn.x,
      y: spawn.y,
      facingAngle: spawn.facingAngle,
    } satisfies PlayerSpawn);
    this.physics.setPlayerLoadout(playerId, STARTING_WEAPON_ID, sockets);

    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.aimAngle = spawn.facingAngle;
    player.maxHealth = stats.maxHealth;
    player.health = stats.maxHealth;
    player.shield = 0;
    player.isAlive = true;
    player.connected = true;
    player.equippedWeapon = STARTING_WEAPON_ID;
    player.gunGameLevel = 0;
    player.fireCooldownSeconds = 0;
    player.respawnTimerSeconds = 0;
    player.killStreak = 0;

    player.weaponSockets.clear();
    for (const socket of CHASSIS_SOCKET_SLOTS[chassis]) {
      void socket;
      player.weaponSockets.push(STARTING_WEAPON_ID);
    }
  }

  private scheduleLonePlayerForfeit(): void {
    if (this.lonePlayerTimer) {
      return;
    }

    if (
      this.state.phase !== MatchPhase.Active &&
      this.state.phase !== MatchPhase.SuddenDeath
    ) {
      return;
    }

    const connected = this.connectedPlayers();
    if (connected.length !== 1) {
      return;
    }

    this.lonePlayerTimer = this.clock.setTimeout(() => {
      this.lonePlayerTimer = null;

      if (this.state.phase === MatchPhase.Results) {
        return;
      }

      const remaining = this.connectedPlayers();
      if (remaining.length === 1) {
        this.endMatch(remaining[0]!.id);
      }
    }, MATCH_CONFIG.forfeitTimeoutSeconds * 1000);
  }

  private cancelLonePlayerTimer(): void {
    if (this.lonePlayerTimer) {
      this.lonePlayerTimer.clear();
      this.lonePlayerTimer = null;
    }
  }

  private connectedPlayers(): readonly PlayerState[] {
    return Array.from(this.state.players.values()).filter(
      (player) => player.connected,
    );
  }

  private removeLobbyPlayer(playerId: string): void {
    this.state.players.delete(playerId);
    this.spawnSlots.delete(playerId);
    this.pendingInputs.delete(playerId);
    this.physics.removePlayer(playerId);
  }

  private allocateSpawnSlot(playerId: string): number {
    const used = new Set(this.spawnSlots.values());

    for (let offset = 0; offset < SPAWN_SLOT_COUNT; offset += 1) {
      const slot = (this.nextSpawnSlot + offset) % SPAWN_SLOT_COUNT;
      if (!used.has(slot)) {
        this.spawnSlots.set(playerId, slot);
        this.nextSpawnSlot = (slot + 1) % SPAWN_SLOT_COUNT;
        return slot;
      }
    }

    const fallback = this.nextSpawnSlot % SPAWN_SLOT_COUNT;
    this.spawnSlots.set(playerId, fallback);
    this.nextSpawnSlot = (fallback + 1) % SPAWN_SLOT_COUNT;
    return fallback;
  }
}

function spawnForSlot(slot: number): SpawnPoint {
  const angle = -Math.PI / 2 + (2 * Math.PI * slot) / SPAWN_SLOT_COUNT;
  const x = Math.cos(angle) * ARENA.spawnRadius;
  const y = Math.sin(angle) * ARENA.spawnRadius;

  return {
    x,
    y,
    facingAngle: Math.atan2(-y, -x),
  };
}

function parseJoinOptions(raw: unknown): JoinOptions {
  const options =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>)
      : {};

  const name =
    typeof options["name"] === "string"
      ? options["name"].replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 24)
      : "";
  const chassisValue = options["chassis"];
  const chassis =
    typeof chassisValue === "number" &&
    ALL_CHASSIS_IDS.includes(chassisValue as ChassisId)
      ? (chassisValue as ChassisId)
      : (ALL_CHASSIS_IDS[0] as ChassisId);

  return {
    name: name.length > 0 ? name : "Orbiter",
    chassis,
  };
}

function readRoomCode(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }

  const code = (raw as Record<string, unknown>)["code"];
  if (typeof code !== "string") {
    return null;
  }

  const normalized = code.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
  return normalized.length > 0 ? normalized : null;
}

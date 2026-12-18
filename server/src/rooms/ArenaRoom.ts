import { CloseCode, Room, matchMaker } from "@colyseus/core";
import type { Client, Delayed } from "@colyseus/core";
import {
  ActivePowerUpState,
  ALL_CHASSIS_IDS,
  ARENA,
  BOT_CONFIG,
  CHASSIS_SOCKET_SLOTS,
  CHASSIS_STATS,
  DEFAULT_CHASSIS_ID,
  GUN_GAME_SEQUENCE,
  GameMode,
  DestructibleState,
  GameState,
  INPUT_MESSAGE,
  KillFeedEntryState,
  MATCH_CONFIG,
  MatchPhase,
  MODE_RULES,
  PickupState,
  PlayerState,
  ProjectileState,
  STARTING_WEAPON_ID,
  TDM_TEAMS,
  TeamId,
  isTeamMode,
  parseGameMode,
  parseRoomCode,
  REMATCH_MESSAGE,
  SERVER_BROADCASTS,
  SERVER_MESSAGES,
  sanitizePlayerInput,
  sanitizePlayerName,
  spawnPoints,
  shouldAcceptInput,
} from "shared";
import type {
  ChassisId,
  HitConfirmEntry,
  SpawnPoint,

  PhysicsPlayerSnapshot,
  PlayerInput,
  PlayerSpawn,

  WeaponId,
} from "shared";
import { PhysicsWorld } from "../physics/index.js";
import { createGameMode } from "../modes/index.js";
import type { IGameMode } from "../modes/index.js";
import { BotBrain } from "../bots/BotBrain.js";
import type { BotWorldView } from "../bots/BotBrain.js";

interface QaGrantPayload {
  readonly targetId?: string;
  readonly weapon?: number;
  readonly powerUp?: number;
  readonly damage?: number;
}

interface JoinOptions {
  readonly name: string;
  readonly chassis: ChassisId;
  readonly requestedMode: GameMode | null;
  readonly isPrivate: boolean;
}


function spawnSlotCount(mode: GameMode): number {
  return MODE_RULES[mode].maxPlayers;
}

/**
 * Authoritative room for FFA/TDM/Gun Game. Owns match lifecycle, input
 * ingestion, scoring, respawns, disconnect/forfeit and tie-breaker rules.
 * Physics is stepped through `PhysicsWorld` (which implements the shared
 * `IPhysicsWorld` contract plus the snapshot/QA helpers the room needs).
 */
export class ArenaRoom extends Room<{ state: GameState }> {
  private mode!: IGameMode;
  private physics!: PhysicsWorld;

  /** Per-player FIFO of client inputs; one is consumed per simulation tick. */
  private readonly pendingInputs = new Map<string, PlayerInput[]>();
  private readonly spawnSlots = new Map<string, number>();
  private nextSpawnSlot = 0;
  private nextTeamIndex = 0;
  private privateRoom = false;
  private qaTimeRemainingOverride: number | null = null;

  /** AI opponents keyed by their player id (quick matches only). */
  private readonly bots = new Map<string, BotBrain>();
  private fillWithBots = false;
  private botFillWaitSeconds = 0;
  private botSequence = 0;
  private killFeedSequence = 0;

  private lonePlayerTimer: Delayed | null = null;
  private warmupTimer: Delayed | null = null;

  private readonly tickIntervalMs = 1000 / MATCH_CONFIG.tickRate;
  private readonly fixedDeltaSeconds = 1 / MATCH_CONFIG.tickRate;

  async onCreate(options: unknown): Promise<void> {
    const requested = parseRequestedMode(options);
    const modeId = requested ?? GameMode.FFA;
    this.qaTimeRemainingOverride = readQaTimeOverride(options);
    this.mode = createGameMode(modeId);

    const rules = MODE_RULES[modeId];
    this.maxClients = rules.maxPlayers;
    this.autoDispose = true;
    this.patchRate = this.tickIntervalMs;

    this.setState(new GameState());
    this.state.mode = modeId;
    this.state.phase = MatchPhase.Waiting;
    this.mode.configure(this.state);

    const roomCode = readRoomCode(options);
    if (roomCode !== null) {
      // Codes double as roomId and are user-chosen on "Create room": refuse a
      // duplicate instead of silently creating two rooms with the same id.
      if (await matchMaker.getRoomById(roomCode)) {
        throw new Error(`Room code ${roomCode} is already in use.`);
      }
      this.roomId = roomCode;
      this.privateRoom = true;
      await this.setPrivate(true);
    }

    this.fillWithBots = readBotFill(options, this.privateRoom);
    this.state.roomId = this.roomId;
    this.metadata = {
      mode: modeId,
      code: roomCode,
      private: this.privateRoom,
      phase: this.state.phase,
    };

    this.physics = await PhysicsWorld.create();

    this.onMessage(INPUT_MESSAGE, (client, message) => {
      this.handleInput(client, message);
    });

    this.onMessage(REMATCH_MESSAGE, (client) => {
      this.handleRematchRequest(client);
    });

    if (process.env.ORBIT_QA_TEST_HOOKS === "1") {
      this.onMessage("qa-grant", (client, message) => {
        this.handleQaGrant(client, message);
      });
    }

    this.setSimulationInterval(() => {
      this.update(this.fixedDeltaSeconds);
    }, this.tickIntervalMs);
  }

  onJoin(client: Client, options?: unknown): void {
    const existing = this.state.players.get(client.sessionId);
    if (existing) {
      existing.connected = true;
      this.cancelLonePlayerTimer();
      void this.syncMetadata();
      if (
        this.physics.getPlayerSnapshot(client.sessionId) === undefined &&
        (this.state.phase === MatchPhase.Active ||
          this.state.phase === MatchPhase.SuddenDeath)
      ) {
        this.respawnIntoArena(client.sessionId);
      }
      return;
    }

    // Reject joins when match already ended.
    if (this.state.phase === MatchPhase.Results) {
      throw new Error("Match already finished");
    }

    const joinOptions = parseJoinOptions(options);
    // A human always gets a seat: a quick-match bot gives up its place.
    if (this.state.players.size >= this.maxClients) {
      this.removeOneBot();
    }
    this.addParticipant(client.sessionId, joinOptions.name, joinOptions.chassis, false);
    this.botFillWaitSeconds = 0;
    this.cancelLonePlayerTimer();
    this.maybeStartFromLobby();
    void this.syncMetadata();
  }

  /** Creates the schema entry + physics body for a human or a bot. */
  private addParticipant(id: string, name: string, chassis: ChassisId, isBot: boolean): void {
    const stats = CHASSIS_STATS[chassis];
    const slot = this.allocateSpawnSlot(id);
    const spawn = spawnForSlot(slot, this.state.mode);
    const sockets = CHASSIS_SOCKET_SLOTS[chassis].map(() =>
      this.startingWeapon(),
    );
    const team = this.assignTeam();

    const player = new PlayerState();
    player.id = id;
    player.name = name;
    player.chassis = chassis;
    player.team = team;
    player.x = spawn.x;
    player.y = spawn.y;
    player.aimAngle = spawn.facingAngle;
    player.maxHealth = stats.maxHealth;
    player.health = stats.maxHealth;
    player.maxShield = 0;
    player.shield = 0;
    player.isAlive = true;
    player.equippedWeapon = this.startingWeapon();
    player.connected = true;
    player.isBot = isBot;
    player.fireCooldownSeconds = 0;
    player.respawnTimerSeconds = 0;
    player.gunGameLevel = 0;

    player.weaponSockets.clear();
    for (const socket of CHASSIS_SOCKET_SLOTS[chassis]) {
      void socket;
      player.weaponSockets.push(this.startingWeapon());
    }

    this.state.players.set(id, player);

    this.physics.addPlayer({
      id: id,
      chassis: chassis,
      team,
      x: spawn.x,
      y: spawn.y,
      facingAngle: spawn.facingAngle,
    } satisfies PlayerSpawn);
    this.physics.setPlayerLoadout(id, this.startingWeapon(), sockets);

  }

  async onLeave(client: Client, code?: number): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    if (!player) {
      return;
    }

    player.connected = false;
    void this.syncMetadata();

    if (
      this.state.phase === MatchPhase.Waiting ||
      this.state.phase === MatchPhase.Warmup ||
      this.state.phase === MatchPhase.Results
    ) {
      // In lobby/warmup remove immediately (no mid-match penalty). In results keep for podium.
      if (this.state.phase !== MatchPhase.Results) {
        this.removeLobbyPlayer(client.sessionId);
        // Bots only exist to keep humans company.
        if (this.humanCount() === 0) this.removeAllBots();
        this.cancelWarmupIfNotEnoughPlayers();
      }
      void this.syncMetadata();
      return;
    }

    const participants = this.state.players.size;
    const reconnectSeconds =
      participants <= 2
        ? MATCH_CONFIG.forfeitTimeoutSeconds
        : MATCH_CONFIG.disconnectGracePeriodSeconds;

    // A consented leave (Exit button / tab close via `room.leave()`) will never
    // reconnect: resolve it immediately instead of making rivals wait out the
    // 10s forfeit / 3s grace window meant for dropped connections.
    if (code === CloseCode.CONSENTED) {
      this.dropDisconnectedPlayer(client.sessionId, participants);
      return;
    }

    try {
      await this.allowReconnection(client, reconnectSeconds);
    } catch {
      this.dropDisconnectedPlayer(client.sessionId, participants);
      return;
    }

    const reconnected = this.state.players.get(client.sessionId);
    if (reconnected) {
      reconnected.connected = true;
    }
    this.cancelLonePlayerTimer();
    void this.syncMetadata();
    if (
      this.physics.getPlayerSnapshot(client.sessionId) === undefined &&
      (this.state.phase === MatchPhase.Active ||
        this.state.phase === MatchPhase.SuddenDeath)
    ) {
      this.respawnIntoArena(client.sessionId);
    }
  }

  /**
   * Removes a mid-match player for good: drops their items, removes their body,
   * and resolves 1v1 forfeit or schedules the last-side-standing timer.
   * `participants` is the player count at the moment they left.
   */
  private dropDisconnectedPlayer(sessionId: string, participants: number): void {
    const dropped = this.state.players.get(sessionId);
    if (dropped) {
      dropped.connected = false;
      dropped.isAlive = false;
      dropped.health = 0;
      dropped.respawnTimerSeconds = 0;
      this.physics.dropPlayerItems(sessionId);
      this.dropPlayerItems(dropped);
      this.syncArenaContent();
    }

    this.physics.removePlayer(sessionId);
    this.pendingInputs.delete(sessionId);

    if (participants <= 2) {
      const winner = this.connectedPlayers()[0];
      if (winner) {
        this.endMatchByPlayer(winner.id);
      } else {
        this.state.phase = MatchPhase.Waiting;
        void this.syncMetadata();
      }
      return;
    }

    this.scheduleLoneSideForfeit();
    void this.syncMetadata();
  }

  onDispose(): void {
    this.cancelLonePlayerTimer();
    this.cancelWarmup();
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

    let queue = this.pendingInputs.get(client.sessionId);
    if (!queue) {
      queue = [];
      this.pendingInputs.set(client.sessionId, queue);
    }
    const newest = queue[queue.length - 1];
    if (newest && !shouldAcceptInput(input.seq, newest.seq)) {
      return;
    }
    queue.push(input);

    // Bound the backlog (latency / speed-hack guard). Dropped inputs fold
    // their one-shot actions into the next one so a tap is never lost.
    while (queue.length > MATCH_CONFIG.maxInputBacklog) {
      const dropped = queue.shift()!;
      const next = queue[0]!;
      next.useSkill ||= dropped.useSkill;
      next.isFiring ||= dropped.isFiring;
    }
  }

  private handleQaGrant(client: Client, message: unknown): void {
    if (process.env.ORBIT_QA_TEST_HOOKS !== "1") return;
    const payload: QaGrantPayload =
      typeof message === "object" && message !== null
        ? (message as QaGrantPayload)
        : {};
    const targetId = typeof payload.targetId === "string" ? payload.targetId : client.sessionId;
    const target = this.state.players.get(targetId);
    if (!target) return;

    if (
      typeof payload.weapon === "number" &&
      Number.isInteger(payload.weapon) &&
      payload.weapon >= 0 &&
      payload.weapon <= 7
    ) {
      const weapon = payload.weapon as WeaponId;
      const sockets = CHASSIS_SOCKET_SLOTS[target.chassis as ChassisId].map(() => weapon);
      target.equippedWeapon = weapon;
      target.weaponSockets.clear();
      for (const socket of sockets) target.weaponSockets.push(socket);
      this.physics.grantWeapon(targetId, weapon);
    }

    if (
      typeof payload.powerUp === "number" &&
      Number.isInteger(payload.powerUp) &&
      payload.powerUp >= 0 &&
      payload.powerUp <= 3
    ) {
      this.physics.grantPowerUp(targetId, payload.powerUp);
    }

    if (typeof payload.damage === "number" && Number.isFinite(payload.damage) && payload.damage > 0) {
      this.physics.qaDamage(targetId, Math.min(200, payload.damage));
    }

    this.syncPlayerHud();
  }

  private handleRematchRequest(_client: Client): void {
    if (this.state.phase !== MatchPhase.Results) {
      return;
    }

    this.cancelLonePlayerTimer();
    this.cancelWarmup();
    this.pendingInputs.clear();

    for (const [playerId] of this.state.players) {
      this.physics.removePlayer(playerId);
    }
    for (const projectileId of Array.from(this.state.projectiles.keys())) {
      this.state.projectiles.delete(projectileId);
    }

    this.state.phase = MatchPhase.Waiting;
    // `tick` stays monotonic: clients use it as the server timeline.
    this.state.elapsedSeconds = 0;
    this.state.winnerId = "";
    this.state.winnerTeam = TeamId.None;
    this.state.suddenDeath = false;
    this.mode.configure(this.state);

    for (const player of this.state.players.values()) {
      player.kills = 0;
      player.deaths = 0;
      player.assists = 0;
      player.score = 0;
      player.killStreak = 0;
      player.lastScoreTick = 0;
      player.gunGameLevel = 0;
      player.health = CHASSIS_STATS[player.chassis as ChassisId].maxHealth;
      player.maxHealth = CHASSIS_STATS[player.chassis as ChassisId].maxHealth;
      player.shield = 0;
      player.maxShield = 0;
      player.isAlive = true;
      player.connected = true;
      player.vx = 0;
      player.vy = 0;
      player.respawnTimerSeconds = 0;
      player.fireCooldownSeconds = 0;
      player.skillCooldownSeconds = 0;
      player.weaponHeat = 0;
      player.overheated = false;
      player.beamLength = 0;
      player.activePowerUps?.clear?.();
      const startingWeapon = this.startingWeaponForPlayer(player);
      player.equippedWeapon = startingWeapon;
      player.weaponSockets.clear();
      for (const _socket of CHASSIS_SOCKET_SLOTS[player.chassis as ChassisId]) {
        player.weaponSockets.push(startingWeapon);
      }
    }

    this.broadcast(SERVER_BROADCASTS.rematchReady, { mode: this.state.mode });
    void this.syncMetadata();
    this.maybeStartFromLobby();
  }

  private update(deltaSeconds: number): void {
    if (
      this.state.phase !== MatchPhase.Active &&
      this.state.phase !== MatchPhase.SuddenDeath
    ) {
      this.updateBotFill(deltaSeconds);
      this.state.tick = (this.state.tick + 1) >>> 0;
      return;
    }

    this.flushInputs();
    this.driveBots(deltaSeconds);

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
    this.sendHitConfirms(result.damageEvents);
    this.processPhysicsResult(result);

    this.syncPlayersFromPhysics();
    this.syncProjectiles();
    this.syncArenaContent();
    this.syncPlayerHud();

    this.state.tick = (this.state.tick + 1) >>> 0;
    this.state.elapsedSeconds += deltaSeconds;
    this.state.timeRemainingSeconds = Math.max(
      0,
      this.state.timeRemainingSeconds - deltaSeconds,
    );

    this.checkMatchEnd();
  }

  /**
   * Consumes exactly one queued input per player per tick, in order, and acks
   * it through `lastProcessedInputSeq`. The client predictor replays every
   * input after that ack, so 1 input == 1 tick keeps both sides in step. With
   * an empty queue the physics world keeps applying the previous input.
   */
  private flushInputs(): void {
    for (const [playerId, queue] of this.pendingInputs) {
      const player = this.state.players.get(playerId);
      if (!player || !player.connected || !player.isAlive) {
        queue.length = 0;
        continue;
      }
      const input = queue.shift();
      if (!input) continue;
      this.physics.queueInput(playerId, input);
      player.lastProcessedInputSeq = input.seq;
    }
  }

  /** Hit markers / damage numbers: each attacker learns what their shots did. */
  private sendHitConfirms(events: ReturnType<PhysicsWorld["tick"]>["damageEvents"]): void {
    if (events.length === 0) return;
    const byAttacker = new Map<string, Map<string, { amount: number; fatal: boolean }>>();
    for (const event of events) {
      const source = event.sourcePlayerId;
      if (!source || source === event.targetPlayerId) continue;
      if (this.bots.has(source)) continue;
      let hits = byAttacker.get(source);
      if (!hits) byAttacker.set(source, (hits = new Map()));
      const hit = hits.get(event.targetPlayerId) ?? { amount: 0, fatal: false };
      hit.amount += event.amount;
      hit.fatal ||= event.fatal;
      hits.set(event.targetPlayerId, hit);
    }
    for (const [attackerId, hits] of byAttacker) {
      const client = this.clients.getById(attackerId);
      if (!client) continue;
      const entries: HitConfirmEntry[] = [];
      for (const [targetId, hit] of hits) {
        entries.push({ targetId, amount: Math.round(hit.amount), fatal: hit.fatal });
      }
      client.send(SERVER_MESSAGES.hitConfirm, { hits: entries });
    }
  }

  private processPhysicsResult(result: ReturnType<PhysicsWorld["tick"]>): void {
    for (const elimination of result.eliminations) {
      const victim = this.state.players.get(elimination.victimId);
      if (victim) {
        victim.isAlive = false;
        victim.health = 0;
        victim.respawnTimerSeconds = MATCH_CONFIG.respawnDelaySeconds;
      }

      const killer = this.state.players.get(elimination.killerId);
      // A credited kill: an enemy (not yourself, not a teammate in TDM).
      const creditedKill = this.areEnemies(elimination.killerId, elimination.victimId);

      // The mode owns scoring, including TDM's "no credit for team kills" rule.
      this.mode.recordElimination(
        this.state,
        elimination.killerId,
        elimination.victimId,
        elimination.assistedBy,
      );

      this.pushKillFeed(elimination.killerId, elimination.victimId, elimination.weapon);

      // Gun Game: sync killer's weapon loadout after progression.
      if (this.state.mode === GameMode.GunGame && killer && creditedKill) {
        this.syncGunGameLoadout(killer);
      }

      if (this.state.phase === MatchPhase.SuddenDeath && creditedKill) {
        this.endMatchByPlayer(elimination.killerId);
        return;
      }
    }

    // Section 5.2: +20 only for a destroyed block/barrel that damages an enemy.
    for (const destroyed of result.destroyedDestructibles) {
      const sourceId = destroyed.sourcePlayerId;
      if (!sourceId) continue;
      const hitEnemy = (destroyed.damagedPlayerIds ?? []).some((id) => this.areEnemies(sourceId, id));
      if (hitEnemy) {
        this.mode.recordDestructibleScore(this.state, sourceId);
      }
    }
  }

  /** Kill feed (HUD + kill chime + death burst on clients), newest last. */
  private pushKillFeed(killerId: string, victimId: string, weapon: WeaponId): void {
    const victim = this.state.players.get(victimId);
    const killer = killerId && killerId !== victimId ? this.state.players.get(killerId) : undefined;
    const entry = new KillFeedEntryState();
    this.killFeedSequence += 1;
    entry.id = `kf-${this.killFeedSequence}`;
    entry.killerId = killer ? killerId : "";
    entry.killerName = killer?.name ?? "";
    entry.victimId = victimId;
    entry.victimName = victim?.name ?? "";
    entry.weapon = weapon;
    entry.tick = this.state.tick;
    entry.isAssist = false;
    this.state.killFeed.push(entry);
    while (this.state.killFeed.length > MATCH_CONFIG.maxKillFeedEntries) {
      this.state.killFeed.shift();
    }
  }

  private areEnemies(aId: string, bId: string): boolean {
    if (aId === bId) return false;
    const a = this.state.players.get(aId);
    const b = this.state.players.get(bId);
    if (!a || !b) return false;
    return !isTeamMode(this.state.mode as GameMode) || a.team !== b.team;
  }

  private syncGunGameLoadout(player: PlayerState): void {
    const level = Math.min(player.gunGameLevel, GUN_GAME_SEQUENCE.length - 1);
    const weapon = GUN_GAME_SEQUENCE[level]!;
    player.equippedWeapon = weapon;
    const sockets = CHASSIS_SOCKET_SLOTS[player.chassis as ChassisId].map(() => weapon);
    player.weaponSockets.clear();
    for (const s of sockets) {
      player.weaponSockets.push(s);
    }
    this.physics.setPlayerLoadout(player.id, weapon, sockets);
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

  private applyPlayerSnapshot(player: PlayerState, snapshot: PhysicsPlayerSnapshot): void {
    player.x = snapshot.position.x;
    player.y = snapshot.position.y;
    player.vx = snapshot.velocity.x;
    player.vy = snapshot.velocity.y;
    player.aimAngle = snapshot.aimAngle;
    player.health = snapshot.health;
    player.shield = snapshot.shield;
    player.isAlive = snapshot.isAlive;
    // In Gun Game, mode owns equipped weapon.
    if (this.state.mode !== GameMode.GunGame) {
      player.equippedWeapon = snapshot.equippedWeapon;
    }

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
    if (socketsChanged && this.state.mode !== GameMode.GunGame) {
      player.weaponSockets.clear();
      for (const weapon of sockets) {
        player.weaponSockets.push(weapon);
      }
    }
  }

  private syncProjectiles(): void {
    const snapshots = this.physics.getProjectileSnapshots();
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
      projectile.lifetimeRemainingSeconds = snapshot.lifetimeRemainingSeconds;
    }
    for (const id of Array.from(this.state.projectiles.keys())) {
      if (!seen.has(id)) {
        this.state.projectiles.delete(id);
      }
    }
  }

  private syncArenaContent(): void {
    const provider = this.physics;
    const destructibles = provider.getDestructibleSnapshots();
    const seenDestructibles = new Set<string>();
    for (const snapshot of destructibles) {
      seenDestructibles.add(snapshot.id);
      let destructible = this.state.destructibles.get(snapshot.id);
      if (!destructible) {
        destructible = new DestructibleState();
        this.state.destructibles.set(snapshot.id, destructible);
      }
      destructible.id = snapshot.id;
      destructible.kind = snapshot.kind;
      destructible.x = snapshot.x;
      destructible.y = snapshot.y;
      destructible.radius = snapshot.radius;
      destructible.health = snapshot.health;
      destructible.maxHealth = snapshot.maxHealth;
      destructible.isAlive = snapshot.isAlive;
      destructible.dropKind = snapshot.dropKind;
      destructible.dropId = snapshot.dropId;
    }
    for (const id of Array.from(this.state.destructibles.keys())) {
      if (!seenDestructibles.has(id)) this.state.destructibles.delete(id);
    }

    const pickups = provider.getPickupSnapshots();
    const seenPickups = new Set<string>();
    for (const snapshot of pickups) {
      seenPickups.add(snapshot.id);
      let pickup = this.state.pickups.get(snapshot.id);
      if (!pickup) {
        pickup = new PickupState();
        this.state.pickups.set(snapshot.id, pickup);
      }
      pickup.id = snapshot.id;
      pickup.kind = snapshot.kind;
      pickup.itemId = snapshot.itemId;
      pickup.x = snapshot.x;
      pickup.y = snapshot.y;
      pickup.radius = snapshot.radius;
      pickup.isActive = true;
      pickup.lifetimeRemainingSeconds = snapshot.lifetimeRemainingSeconds;
    }
    for (const id of Array.from(this.state.pickups.keys())) {
      if (!seenPickups.has(id)) this.state.pickups.delete(id);
    }
  }

  private syncPlayerHud(): void {
    const provider = this.physics;
    const snapshots = provider.getPlayerHudSnapshots();
    for (const snapshot of snapshots) {
      const player = this.state.players.get(snapshot.id);
      if (!player) continue;
      player.activeSocketIndex = snapshot.activeSocketIndex;
      player.fireCooldownSeconds = snapshot.fireCooldownSeconds;
      player.skillCooldownSeconds = snapshot.skillCooldownSeconds;
      player.weaponHeat = snapshot.weaponHeat;
      player.overheated = snapshot.overheated;
      player.beamLength = snapshot.beamLength;

      const seen = new Set<number>();
      for (const effect of snapshot.activePowerUps) {
        const key = String(effect.powerUp);
        seen.add(effect.powerUp);
        let active = player.activePowerUps.get(key);
        if (!active) {
          active = new ActivePowerUpState();
          player.activePowerUps.set(key, active);
        }
        active.powerUp = effect.powerUp;
        active.remainingSeconds = effect.remainingSeconds;
        active.value = effect.value;
      }
      for (const key of Array.from(player.activePowerUps.keys())) {
        if (!seen.has(Number(key))) player.activePowerUps.delete(key);
      }
    }
  }

  private maybeStartFromLobby(): void {
    if (this.state.phase !== MatchPhase.Waiting) {
      return;
    }
    const rules = MODE_RULES[this.state.mode as GameMode];
    if (this.state.players.size >= rules.minPlayers) {
      // Warm-up phase before match starts (private rooms give host a moment; quick match too).
      this.beginWarmup();
    }
  }

  private beginWarmup(): void {
    if (this.state.phase !== MatchPhase.Waiting) {
      return;
    }
    this.topUpWithBots();
    this.state.phase = MatchPhase.Warmup;
    void this.syncMetadata();
    this.broadcast(SERVER_BROADCASTS.lobbyWarmup, { seconds: MATCH_CONFIG.warmupSeconds });
    this.cancelWarmup();
    this.warmupTimer = this.clock.setTimeout(() => {
      this.warmupTimer = null;
      if (this.state.phase === MatchPhase.Warmup) {
        this.startMatch();
      }
    }, MATCH_CONFIG.warmupSeconds * 1000);
  }

  private cancelWarmup(): void {
    if (this.warmupTimer) {
      this.warmupTimer.clear();
      this.warmupTimer = null;
    }
  }

  private cancelWarmupIfNotEnoughPlayers(): void {
    const rules = MODE_RULES[this.state.mode as GameMode];
    if (this.state.phase === MatchPhase.Warmup && this.state.players.size < rules.minPlayers) {
      this.cancelWarmup();
      this.state.phase = MatchPhase.Waiting;
      void this.syncMetadata();
    }
  }

  private startMatch(): void {
    this.state.phase = MatchPhase.Active;
    this.state.elapsedSeconds = 0;
    this.state.winnerId = "";
    this.state.winnerTeam = TeamId.None;
    this.state.suddenDeath = false;
    this.mode.configure(this.state);
    if (this.qaTimeRemainingOverride !== null) {
      this.state.timeRemainingSeconds = this.qaTimeRemainingOverride;
    }

    // Rematches start on a fresh arena (crates/barrels rebuilt, pickups cleared).
    this.state.killFeed.clear();
    this.physics.resetArenaContent();
    this.syncArenaContent();
    this.syncProjectiles();

    for (const [playerId, player] of this.state.players) {
      if (!player.connected) {
        continue;
      }
      // reset per-match stats on (re)start
      player.kills = 0;
      player.deaths = 0;
      player.assists = 0;
      player.score = 0;
      player.killStreak = 0;
      player.lastScoreTick = 0;
      player.gunGameLevel = 0;
      this.respawnIntoArena(playerId);
    }

    this.broadcast(SERVER_BROADCASTS.matchStarted, {
      mode: this.state.mode,
      timeRemainingSeconds: this.state.timeRemainingSeconds,
      killLimit: this.state.killLimit,
    });
    void this.syncMetadata();
  }

  private checkMatchEnd(): void {
    if (this.state.phase === MatchPhase.Results) {
      return;
    }

    if (this.state.timeRemainingSeconds <= 0) {
      if (this.state.phase === MatchPhase.SuddenDeath) {
        this.resolveByRankingOrSuddenDeath(true);
        return;
      }
      this.resolveByRankingOrSuddenDeath(false);
      return;
    }

    if (this.state.phase === MatchPhase.Active && this.mode.reachedLimit(this.state)) {
      this.resolveByRankingOrSuddenDeath(false);
    }
  }

  private resolveByRankingOrSuddenDeath(timerExpiredInSuddenDeath: boolean): void {
    const resolution = this.mode.resolveWinner(this.state);
    if (resolution.kind === "winner") {
      this.endMatchByResolution(resolution.winnerId ?? "", resolution.winnerTeam ?? TeamId.None);
      return;
    }
    if (resolution.kind === "tie") {
      if (timerExpiredInSuddenDeath || this.state.phase === MatchPhase.SuddenDeath) {
        // After sudden death timer expires, pick top-ranked (deterministic tie broken by timestamp already in mode).
        const ranked = this.mode.rankPlayers(this.state);
        const top = ranked[0];
        if (top) {
          this.endMatchByResolution(top.id, top.team as TeamId);
        } else {
          this.endMatchByResolution("", TeamId.None);
        }
        return;
      }
      this.enterSuddenDeath();
      return;
    }
    // no players
    this.endMatchByResolution("", TeamId.None);
  }

  private enterSuddenDeath(): void {
    this.state.phase = MatchPhase.SuddenDeath;
    this.state.suddenDeath = true;
    this.state.timeRemainingSeconds = MODE_RULES[this.state.mode as GameMode].suddenDeathSeconds;
    void this.syncMetadata();
    this.broadcast(SERVER_BROADCASTS.suddenDeath, {
      timeRemainingSeconds: this.state.timeRemainingSeconds,
    });
  }

  private endMatchByPlayer(winnerId: string): void {
    const player = this.state.players.get(winnerId);
    const winnerTeam = (player?.team as TeamId) ?? TeamId.None;
    this.endMatchByResolution(winnerId, isTeamMode(this.state.mode as GameMode) ? winnerTeam : TeamId.None);
  }

  private endMatchByResolution(winnerId: string, winnerTeam: TeamId): void {
    if (this.state.phase === MatchPhase.Results) {
      return;
    }
    this.state.phase = MatchPhase.Results;
    this.state.suddenDeath = false;
    this.state.winnerId = winnerId;
    this.state.winnerTeam = isTeamMode(this.state.mode as GameMode) ? winnerTeam : TeamId.None;
    this.cancelLonePlayerTimer();
    this.cancelWarmup();
    this.pendingInputs.clear();
    void this.syncMetadata();

    const winner = this.state.players.get(winnerId);
    const podium = this.mode.rankPlayers(this.state).slice(0, 8).map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      score: p.score,
    }));

    this.broadcast(SERVER_BROADCASTS.matchEnded, {
      winnerId,
      winnerName: winner?.name ?? "",
      winnerTeam: this.state.winnerTeam,
      score: winner?.score ?? 0,
      podium,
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
    const enemies: { x: number; y: number }[] = [];
    const teamMode = isTeamMode(this.state.mode as GameMode);
    for (const other of this.state.players.values()) {
      if (other.id === playerId || !other.isAlive || !other.connected) continue;
      if (teamMode && other.team === player.team) continue;
      enemies.push({ x: other.x, y: other.y });
    }
    const spawn = safestSpawn(this.state.mode as GameMode, enemies, slot);
    const startingWeapon = this.startingWeaponForPlayer(player);
    const sockets = CHASSIS_SOCKET_SLOTS[chassis].map(() => startingWeapon);

    this.physics.removePlayer(playerId);
    this.physics.addPlayer({
      id: playerId,
      chassis,
      team: player.team as TeamId,
      x: spawn.x,
      y: spawn.y,
      facingAngle: spawn.facingAngle,
    } satisfies PlayerSpawn);
    this.physics.setPlayerLoadout(playerId, startingWeapon, sockets);
    this.bots.get(playerId)?.reset();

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
    player.equippedWeapon = startingWeapon;
    player.fireCooldownSeconds = 0;
    player.respawnTimerSeconds = 0;
    // Gun Game keeps level across deaths (per-mode rule); streak resets.
    if (this.state.mode !== GameMode.GunGame) {
      player.gunGameLevel = 0;
    }
    player.killStreak = 0;
    player.weaponSockets.clear();
    for (const socket of CHASSIS_SOCKET_SLOTS[chassis]) {
      void socket;
      player.weaponSockets.push(startingWeapon);
    }
  }

  private startingWeapon(): WeaponId {
    return STARTING_WEAPON_ID;
  }

  private startingWeaponForPlayer(player: PlayerState): WeaponId {
    if (this.state.mode === GameMode.GunGame) {
      const level = Math.min(player.gunGameLevel, GUN_GAME_SEQUENCE.length - 1);
      return GUN_GAME_SEQUENCE[level]!;
    }
    return STARTING_WEAPON_ID;
  }

  private dropPlayerItems(player: PlayerState): void {
    // Room-level logical drop: clear non-pistol sockets so disconnected player's
    // collected weapons are not retained. Actual pickup entity spawning is owned
    // by physics/destructible systems; this keeps room state consistent.
    const starting = STARTING_WEAPON_ID;
    player.equippedWeapon = starting;
    player.weaponSockets.clear();
    player.weaponSockets.push(starting);
    player.activePowerUps?.clear?.();
  }

  private scheduleLoneSideForfeit(): void {
    if (this.lonePlayerTimer) {
      return;
    }
    if (this.state.phase !== MatchPhase.Active && this.state.phase !== MatchPhase.SuddenDeath) {
      return;
    }
    if (!this.isOnlyOneSideRemaining()) {
      return;
    }
    this.lonePlayerTimer = this.clock.setTimeout(() => {
      this.lonePlayerTimer = null;
      if (this.state.phase === MatchPhase.Results) {
        return;
      }
      if (!this.isOnlyOneSideRemaining()) {
        return;
      }
      const winner = this.resolveRemainingSideWinner();
      if (winner) {
        this.endMatchByResolution(winner.id, isTeamMode(this.state.mode as GameMode) ? (winner.team as TeamId) : TeamId.None);
      }
    }, MATCH_CONFIG.lastPlayerStandingTimeoutSeconds * 1000);
  }

  private cancelLonePlayerTimer(): void {
    if (this.lonePlayerTimer) {
      this.lonePlayerTimer.clear();
      this.lonePlayerTimer = null;
    }
  }

  private connectedPlayers(): readonly PlayerState[] {
    return Array.from(this.state.players.values()).filter((player) => player.connected);
  }

  private isOnlyOneSideRemaining(): boolean {
    const connected = this.connectedPlayers();
    if (connected.length === 0) {
      return false;
    }
    if (!isTeamMode(this.state.mode as GameMode)) {
      return connected.length === 1;
    }
    const teams = new Set<number>();
    for (const p of connected) {
      if (p.team !== TeamId.None) {
        teams.add(p.team);
      }
    }
    return teams.size === 1;
  }

  private resolveRemainingSideWinner(): PlayerState | undefined {
    const connected = this.connectedPlayers();
    if (connected.length === 0) return undefined;
    if (!isTeamMode(this.state.mode as GameMode)) {
      return connected[0];
    }
    const team = connected[0]!.team as TeamId;
    // pick top scorer on remaining team
    const ranked = this.mode.rankPlayers(this.state).filter((p) => p.team === team);
    return ranked[0] ?? connected[0];
  }

  // ---- Bots -----------------------------------------------------------------

  private humanCount(): number {
    let count = 0;
    for (const player of this.state.players.values()) {
      if (!player.isBot && player.connected) count += 1;
    }
    return count;
  }

  /** A lone human in a quick-match lobby gets bot opponents after a short wait. */
  private updateBotFill(deltaSeconds: number): void {
    if (!this.fillWithBots || this.state.phase !== MatchPhase.Waiting || this.humanCount() === 0) {
      this.botFillWaitSeconds = 0;
      return;
    }
    this.botFillWaitSeconds += deltaSeconds;
    if (this.botFillWaitSeconds >= BOT_CONFIG.fillDelaySeconds) {
      this.botFillWaitSeconds = 0;
      this.topUpWithBots();
      this.maybeStartFromLobby();
    }
  }

  private topUpWithBots(): void {
    if (!this.fillWithBots || this.humanCount() === 0) return;
    const target = Math.min(BOT_CONFIG.fillTargetPlayers, this.maxClients);
    while (this.state.players.size < target) {
      this.addBot();
    }
    void this.syncMetadata();
  }

  private addBot(): void {
    this.botSequence += 1;
    const id = `bot-${this.botSequence}`;
    const names = BOT_CONFIG.names;
    const taken = new Set(Array.from(this.state.players.values(), (p) => p.name));
    const name = names.find((n) => !taken.has(n)) ?? `${names[this.botSequence % names.length]}-${this.botSequence}`;
    const chassis = ALL_CHASSIS_IDS[Math.floor(Math.random() * ALL_CHASSIS_IDS.length)] ?? DEFAULT_CHASSIS_ID;
    this.addParticipant(id, name, chassis, true);
    this.bots.set(id, new BotBrain(id));
  }

  /** Frees a seat for a human: bots in the lobby go first, else the lowest scorer. */
  private removeOneBot(): void {
    const bots = Array.from(this.state.players.values()).filter((p) => p.isBot);
    if (bots.length === 0) return;
    bots.sort((a, b) => a.score - b.score);
    this.removeBot(bots[0]!.id);
  }

  private removeBot(id: string): void {
    this.bots.delete(id);
    this.state.players.delete(id);
    this.spawnSlots.delete(id);
    this.physics.removePlayer(id);
  }

  private removeAllBots(): void {
    for (const id of Array.from(this.bots.keys())) this.removeBot(id);
  }

  /** Bots feed the same input path as humans (one input per tick). */
  private driveBots(deltaSeconds: number): void {
    if (this.bots.size === 0) return;
    const state = this.state;
    // Getters: each bot gets fresh iterators over the live schema collections.
    const view: BotWorldView = {
      teamMode: isTeamMode(state.mode as GameMode),
      weaponPickupsUseful: state.mode !== GameMode.GunGame,
      get players() { return state.players.values(); },
      get projectiles() { return state.projectiles.values(); },
      get destructibles() { return state.destructibles.values(); },
      get pickups() { return state.pickups.values(); },
    };
    for (const [id, brain] of this.bots) {
      const player = this.state.players.get(id);
      if (!player || !player.isAlive) continue;
      const input = brain.decide(view, deltaSeconds);
      this.physics.queueInput(id, input);
      player.lastProcessedInputSeq = input.seq;
    }
  }

  private removeLobbyPlayer(playerId: string): void {
    this.state.players.delete(playerId);
    this.spawnSlots.delete(playerId);
    this.pendingInputs.delete(playerId);
    this.physics.removePlayer(playerId);
  }

  private allocateSpawnSlot(playerId: string): number {
    const total = spawnSlotCount(this.state.mode as GameMode);
    const used = new Set(this.spawnSlots.values());
    for (let offset = 0; offset < total; offset += 1) {
      const slot = (this.nextSpawnSlot + offset) % total;
      if (!used.has(slot)) {
        this.spawnSlots.set(playerId, slot);
        this.nextSpawnSlot = (slot + 1) % total;
        return slot;
      }
    }
    const fallback = this.nextSpawnSlot % total;
    this.spawnSlots.set(playerId, fallback);
    this.nextSpawnSlot = (fallback + 1) % total;
    return fallback;
  }

  private assignTeam(): TeamId {
    if (!isTeamMode(this.state.mode as GameMode)) {
      return TeamId.None;
    }
    // Balance teams by current counts.
    const counts = new Map<number, number>();
    for (const t of TDM_TEAMS) counts.set(t, 0);
    for (const p of this.state.players.values()) {
      if (p.team === TeamId.Blue || p.team === TeamId.Red) {
        counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
      }
    }
    let chosen: TeamId = TDM_TEAMS[0];
    let min = Number.MAX_SAFE_INTEGER;
    for (const t of TDM_TEAMS) {
      const c = counts.get(t) ?? 0;
      if (c < min) {
        min = c;
        chosen = t;
      }
    }
    // stable alternation on equal
    if ((counts.get(TDM_TEAMS[0]) ?? 0) === (counts.get(TDM_TEAMS[1]) ?? 0)) {
      chosen = TDM_TEAMS[this.nextTeamIndex % TDM_TEAMS.length]!;
      this.nextTeamIndex += 1;
    }
    return chosen;
  }

  private async syncMetadata(): Promise<void> {
    await this.setMatchmaking({
      metadata: {
        ...(this.metadata as Record<string, unknown> | undefined),
        mode: this.state.mode,
        phase: this.state.phase,
        private: this.privateRoom,
        players: this.state.players.size,
        humans: this.humanCount(),
      },
    });
  }
}

function spawnForSlot(slot: number, mode: GameMode): SpawnPoint {
  const points = spawnPoints(spawnSlotCount(mode));
  return points[((slot % points.length) + points.length) % points.length] ?? points[0]!;
}

/**
 * Respawn selection: the pad whose nearest living enemy is farthest away, so a
 * player is never dropped next to (or in front of) whoever just killed them.
 * Falls back to the player's own slot when nobody else is alive.
 */
function safestSpawn(
  mode: GameMode,
  enemies: readonly { readonly x: number; readonly y: number }[],
  fallbackSlot: number,
): SpawnPoint {
  if (enemies.length === 0) {
    return spawnForSlot(fallbackSlot, mode);
  }
  let best: SpawnPoint | null = null;
  let bestScore = -Infinity;
  for (const point of spawnPoints(spawnSlotCount(mode))) {
    let nearest = Infinity;
    for (const enemy of enemies) {
      nearest = Math.min(nearest, Math.hypot(enemy.x - point.x, enemy.y - point.y));
    }
    if (nearest > bestScore) {
      bestScore = nearest;
      best = point;
    }
  }
  return best ?? spawnForSlot(fallbackSlot, mode);
}

function parseJoinOptions(raw: unknown): JoinOptions {
  const options =
    typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const chassisValue = options["chassis"];
  const chassis =
    typeof chassisValue === "number" && ALL_CHASSIS_IDS.includes(chassisValue as ChassisId)
      ? (chassisValue as ChassisId)
      : DEFAULT_CHASSIS_ID;
  return {
    name: sanitizePlayerName(options["name"]),
    chassis,
    requestedMode: parseRequestedMode(options),
    isPrivate: options["private"] === true,
  };
}

function parseRequestedMode(raw: unknown): GameMode | null {
  if (typeof raw !== "object" || raw === null) return null;
  return parseGameMode((raw as Record<string, unknown>)["mode"]);
}

function readQaTimeOverride(raw: unknown): number | null {
  if (process.env.ORBIT_QA_TEST_HOOKS !== "1") return null;
  if (typeof raw !== "object" || raw === null) return null;
  const value = (raw as Record<string, unknown>)["testTimeRemainingSeconds"];
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(1, Math.min(600, value));
}

/**
 * The room creator decides with the `fillBots` create option (the hangar's
 * "Bots" switch). Without it, quick matches fill with bots unless the server
 * runs with ORBIT_BOT_FILL=0, and private rooms never do.
 */
function readBotFill(raw: unknown, isPrivate: boolean): boolean {
  if (typeof raw === "object" && raw !== null) {
    const value = (raw as Record<string, unknown>)["fillBots"];
    if (typeof value === "boolean") return value;
  }
  if (process.env.ORBIT_BOT_FILL === "0") return false;
  return !isPrivate;
}

function readRoomCode(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  return parseRoomCode((raw as Record<string, unknown>)["code"]);
}

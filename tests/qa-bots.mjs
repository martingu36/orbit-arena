#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Client, CloseCode } from "@colyseus/sdk";
import {
  ALL_CHASSIS_IDS,
  ALL_POWER_UP_IDS,
  ALL_WEAPON_IDS,
  ARENA_CONTENT,
  BOT_CONFIG,
  ChassisId,
  GameMode,
  GUN_GAME_SEQUENCE,
  MATCH_CONFIG,
  MatchPhase,
  MODE_RULES,
  PowerUpId,
  PickupKind,
  ALL_SERVER_BROADCASTS,
  ARENA_ROOM_NAME,
  REMATCH_MESSAGE,
  SERVER_MESSAGES,
  generateRoomCode,
  quickMatchRoomName,
} from "shared";

const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SERVER_CLI = path.join(REPO_ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const SERVER_ENTRY = path.join(REPO_ROOT, "server", "src", "index.ts");
const PORT = Number(process.env.QA_PORT ?? 25700);
const ENDPOINT = `ws://localhost:${PORT}`;

const checks = [];
const telemetry = { timeToKillSamples: [], matchDurations: [] };

function check(name, ok, detail = "") {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) process.exitCode = 1;
}

async function waitFor(label, predicate, timeoutMs = 20000, intervalMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return true;
    await sleep(intervalMs);
  }
  throw new Error(`timeout waiting for ${label}`);
}

function playerOf(room, id) {
  return room.state?.players?.get?.(id) ?? null;
}

function playersOf(room) {
  const out = [];
  room.state?.players?.forEach?.((p, id) => out.push({ id, p }));
  return out;
}

function teamScores(room) {
  const scores = new Map();
  for (const { p } of playersOf(room)) {
    scores.set(p.team, (scores.get(p.team) ?? 0) + p.score);
  }
  return scores;
}

function pickupsOf(room) {
  const out = [];
  room.state?.pickups?.forEach?.((p) => out.push(p));
  return out;
}

function destructiblesOf(room) {
  const out = [];
  room.state?.destructibles?.forEach?.((d) => out.push(d));
  return out;
}

function registerMessageHandlers(room) {
  for (const type of ALL_SERVER_BROADCASTS) {
    room.onMessage(type, () => {});
  }
  room.hitConfirms = [];
  room.onMessage(SERVER_MESSAGES.hitConfirm, (message) => {
    for (const hit of message?.hits ?? []) room.hitConfirms.push(hit);
  });
}

class Bot {
  constructor(room, index, name, chassis) {
    this.room = room;
    this.index = index;
    this.name = name;
    this.chassis = chassis;
    this.seq = 0;
    this.timer = null;
    this.lastTargetHp = new Map();
    this.damageStartedAt = new Map();
    this.currentTargetId = null;
    this.stuckTicks = 0;
    this.sidestepTicks = 0;
    this.sidestepSign = 1;
  }

  /**
   * Straight-line chasing can wedge a robot against a pillar that sits exactly
   * between it and its target; detect a stall and slide around it.
   */
  steerAroundStall(self, moveX, moveY) {
    if (moveX === 0 && moveY === 0) {
      this.stuckTicks = 0;
      return { moveX, moveY };
    }
    if (this.sidestepTicks > 0) {
      this.sidestepTicks -= 1;
      return { moveX: -moveY * this.sidestepSign, moveY: moveX * this.sidestepSign };
    }
    this.stuckTicks = Math.hypot(self.vx, self.vy) < 20 ? this.stuckTicks + 1 : 0;
    if (this.stuckTicks >= 8) {
      this.stuckTicks = 0;
      this.sidestepTicks = 10;
      this.sidestepSign = -this.sidestepSign;
    }
    return { moveX, moveY };
  }

  send(moveX, moveY, aimAngle, isFiring = false, useSkill = false) {
    this.seq = (this.seq + 1) >>> 0;
    this.room.send("player-input", {
      seq: this.seq,
      moveX,
      moveY,
      aimAngle,
      isFiring,
      useSkill,
    });
  }

  grant(payload) {
    this.room.send("qa-grant", payload);
  }

  startCombat(getTarget, options = {}) {
    const intervalMs = options.intervalMs ?? 50;
    const desiredWeapon = options.desiredWeapon;
    const useSkill = options.useSkill ?? this.chassis === ChassisId.Scout;
    this.timer = setInterval(() => {
      const self = playerOf(this.room, this.room.sessionId);
      let target = getTarget();
      if (!target || !target.isAlive) {
        target = this.currentTargetId
          ? playerOf(this.room, this.currentTargetId)
          : null;
      }
      if (target?.isAlive) this.currentTargetId = target.id;

      if (!self || !target || !self.isAlive) {
        this.send(0, 0, self?.aimAngle ?? 0, false, false);
        return;
      }

      const angle = Math.atan2(target.y - self.y, target.x - self.x);
      const dist = Math.hypot(target.x - self.x, target.y - self.y);
      let moveX = 0;
      let moveY = 0;
      if (desiredWeapon !== undefined && self.equippedWeapon !== desiredWeapon) {
        moveX = target.x > self.x ? -1 : 1;
        moveY = target.y > self.y ? -1 : 1;
      } else if (dist > 160 || self.equippedWeapon === ALL_WEAPON_IDS[ALL_WEAPON_IDS.length - 1]) {
        moveX = Math.cos(angle);
        moveY = Math.sin(angle);
      }

      ({ moveX, moveY } = this.steerAroundStall(self, moveX, moveY));
      this.trackHealth();

      const shouldFire =
        target.isAlive &&
        (desiredWeapon === undefined || self.equippedWeapon === desiredWeapon);
      this.send(target.isAlive ? moveX : 0, target.isAlive ? moveY : 0, angle, shouldFire, useSkill);
    }, intervalMs);
  }

  trackHealth() {
    for (const { p } of playersOf(this.room)) {
      if (!p.id) continue;
      const prevHp = this.lastTargetHp.get(p.id);
      if (prevHp !== undefined && p.health > prevHp) {
        this.damageStartedAt.delete(p.id);
      }
      if (prevHp !== undefined && p.health < prevHp && !this.damageStartedAt.has(p.id)) {
        this.damageStartedAt.set(p.id, Date.now());
      }
      if (prevHp !== undefined && prevHp > 0 && p.health <= 0) {
        const started = this.damageStartedAt.get(p.id);
        if (started) telemetry.timeToKillSamples.push((Date.now() - started) / 1000);
        this.damageStartedAt.delete(p.id);
      }
      this.lastTargetHp.set(p.id, p.health);
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * `consented=false` simulates a dropped connection. SDK auto-reconnection is
   * turned off first so the bot stays gone (use `drop()` to test reconnects).
   */
  async leave(consented = true) {
    this.stop();
    if (!consented) this.room.reconnection.enabled = false;
    await this.room.leave(consented);
  }

  /** Drops the socket without consent and lets the SDK reconnect on its own. */
  drop() {
    this.room.reconnection.minUptime = 0;
    this.room.connection.close(CloseCode.MAY_TRY_RECONNECT);
  }
}

async function connectBot(index, mode, name, chassis = ChassisId.Standard, extraOptions = {}) {
  const client = new Client(ENDPOINT);
  const room = await client.joinOrCreate(quickMatchRoomName(mode), {
    name,
    chassis,
    mode,
    ...extraOptions,
  });
  registerMessageHandlers(room);
  return new Bot(room, index, name, chassis);
}

async function createPrivateRoom(mode) {
  const response = await fetch(`http://localhost:${PORT}/rooms/private/${mode}`, {
    method: "POST",
  });
  if (!response.ok) throw new Error(`private room creation failed: ${response.status}`);
  const body = await response.json();
  return body.roomId;
}

async function connectBotById(roomId, index, mode, name, chassis = ChassisId.Standard, extraOptions = {}) {
  const client = new Client(ENDPOINT);
  const room = await client.joinById(roomId, {
    name,
    chassis,
    mode,
    private: true,
    ...extraOptions,
  });
  registerMessageHandlers(room);
  return new Bot(room, index, name, chassis);
}

async function startServer() {
  const env = {
    ...process.env,
    PORT: String(PORT),
    ORBIT_QA_TEST_HOOKS: "1",
    // Scenarios count exact players; the bot scenario opts in per room.
    ORBIT_BOT_FILL: "0",
  };
  const child = spawn(process.execPath, [SERVER_CLI, SERVER_ENTRY], {
    cwd: REPO_ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    const text = chunk.toString();
    output += text;
    if (process.env.QA_DEBUG_SERVER) process.stdout.write(`[server] ${text}`);
  });
  child.stderr.on("data", (chunk) => {
    const text = chunk.toString();
    output += text;
    if (process.env.QA_DEBUG_SERVER) process.stderr.write(`[server] ${text}`);
  });

  await waitFor(
    "server to listen",
    async () => output.includes("Orbit Arena server listening") || child.exitCode !== null,
    15000,
    100,
  );
  if (child.exitCode !== null) throw new Error(`server exited: ${output}`);
  return child;
}

async function waitActive(bots, timeout = 20000) {
  await waitFor(
    "match to become Active",
    () =>
      bots.every(
        (b) =>
          b.room.state?.phase === MatchPhase.Active ||
          b.room.state?.phase === MatchPhase.Results,
      ),
    timeout,
  );
}

function recordMatchDuration(room) {
  if (room.state.elapsedSeconds > 0) {
    telemetry.matchDurations.push(room.state.elapsedSeconds);
  }
}

async function grantWeaponAndVerify(bot, weapon) {
  bot.grant({ weapon });
  await waitFor(
    `weapon ${weapon} loadout sync`,
    () => {
      const self = playerOf(bot.room, bot.room.sessionId);
      return (
        self?.equippedWeapon === weapon &&
        self.weaponSockets.length > 0 &&
        self.weaponSockets.every((socket) => socket === weapon)
      );
    },
    5000,
  );
  return true;
}

async function scenarioFfa() {
  const bots = [];
  try {
    bots.push(
      await connectBot(0, GameMode.FFA, "FFA-0", ChassisId.Standard, {
        testTimeRemainingSeconds: 20,
      }),
    );
    for (let i = 1; i < 8; i += 1) {
      bots.push(await connectBot(i, GameMode.FFA, `FFA-${i}`, i % 3));
    }
    await waitActive(bots);
    check(
      "FFA: 8 bots connected and match Active",
      playersOf(bots[0].room).length === 8,
      `${playersOf(bots[0].room).length} players`,
    );

    const chassis = [...new Set(playersOf(bots[0].room).map(({ p }) => p.chassis))].sort();
    check(
      "FFA: all 3 chassis synced",
      ALL_CHASSIS_IDS.every((id) => chassis.includes(id)),
      chassis.join(","),
    );

    for (const bot of bots) {
      bot.startCombat(() => {
        const self = playerOf(bot.room, bot.room.sessionId);
        return (
          playersOf(bot.room).find(({ id, p }) => id !== self?.id && p.isAlive)?.p ?? null
        );
      }, { intervalMs: 80 });
    }

    await waitFor(
      "FFA kills and scoring",
      () => {
        let kills = 0;
        let score = 0;
        for (const { p } of playersOf(bots[0].room)) {
          kills += p.kills;
          score += p.score;
        }
        return kills >= 1 && score >= 100;
      },
      30000,
    );
    check("FFA: kills, streaks and score synced", true, `totalScore=${playersOf(bots[0].room).reduce((sum, { p }) => sum + p.score, 0)}`);
    const confirms = bots.flatMap((bot) => bot.room.hitConfirms);
    const ownIds = new Set(bots.map((bot) => bot.room.sessionId));
    check(
      "FFA: attackers receive hit confirms (damage + kills)",
      confirms.length > 0 &&
        confirms.some((hit) => hit.fatal) &&
        confirms.every((hit) => ownIds.has(hit.targetId) && hit.amount >= 0),
      `hits=${confirms.length} fatal=${confirms.filter((hit) => hit.fatal).length}`,
    );

    await waitFor(
      "FFA destructibles and pickups synchronized",
      () => {
        const destructibles = destructiblesOf(bots[0].room);
        const crates = destructibles.filter((d) => d.kind === 0);
        const barrels = destructibles.filter((d) => d.kind === 1);
        const pickups = pickupsOf(bots[0].room);
        return (
          crates.length === ARENA_CONTENT.supplyCrates &&
          barrels.length === ARENA_CONTENT.plasmaBarrels &&
          destructibles.some((d) => !d.isAlive) &&
          pickups.length >= 1
        );
      },
      30000,
    );
    check(
      "FFA: crates, barrels, destruction and pickups synced",
      true,
      `destructibles=${destructiblesOf(bots[0].room).length} pickups=${pickupsOf(bots[0].room).length}`,
    );
    for (const bot of bots) bot.stop();

    await waitFor(
      "FFA match resolution",
      () =>
        bots[0].room.state.phase === MatchPhase.Results ||
        bots[0].room.state.phase === MatchPhase.SuddenDeath,
      45000,
    );
    if (bots[0].room.state.phase === MatchPhase.SuddenDeath) {
      await waitFor(
        "FFA sudden death resolution",
        () => bots[0].room.state.phase === MatchPhase.Results,
        45000,
      );
    }
    const state = bots[0].room.state;
    check(
      "FFA: match ended with winner and timer/limit",
      state.phase === MatchPhase.Results &&
        !!state.winnerId &&
        (state.timeRemainingSeconds === 0 ||
          playersOf(bots[0].room).some(({ p }) => p.kills >= MODE_RULES[GameMode.FFA].killLimit)),
      `winner=${state.winnerId} remaining=${state.timeRemainingSeconds}`,
    );
    recordMatchDuration(bots[0].room);

    bots[0].room.send(REMATCH_MESSAGE, {});
    await waitFor(
      "rematch leaves results",
      () => bots[0].room.state.phase !== MatchPhase.Results,
      10000,
    );
    check(
      "FFA: rematch protocol resets match",
      bots[0].room.state.phase === MatchPhase.Waiting ||
        bots[0].room.state.phase === MatchPhase.Warmup ||
        playersOf(bots[0].room).every(({ p }) => p.kills === 0 && p.score === 0),
      `phase=${bots[0].room.state.phase}`,
    );
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioContentSync() {
  const bots = [];
  try {
    bots.push(await connectBot(0, GameMode.FFA, "Content-Standard", ChassisId.Standard, { testTimeRemainingSeconds: 40 }));
    bots.push(await connectBot(1, GameMode.FFA, "Content-Scout", ChassisId.Scout));
    bots.push(await connectBot(2, GameMode.FFA, "Content-Heavy", ChassisId.Heavy));
    await waitActive(bots);

    for (const weapon of ALL_WEAPON_IDS) {
      check(
        `Content: weapon ${weapon} synced to loadout`,
        await grantWeaponAndVerify(bots[0], weapon),
      );
    }

    const beforeDamage = playerOf(bots[0].room, bots[0].room.sessionId).health;
    bots[0].grant({ damage: 30 });
    await waitFor(
      "QA damage applied",
      () => playerOf(bots[0].room, bots[0].room.sessionId).health < beforeDamage,
      5000,
    );
    const damaged = playerOf(bots[0].room, bots[0].room.sessionId).health;
    bots[0].grant({ powerUp: PowerUpId.Repair });
    await waitFor(
      "Repair restores health",
      () => playerOf(bots[0].room, bots[0].room.sessionId).health > damaged,
      5000,
    );
    check("Content: Repair restores health", true, `${damaged} -> ${playerOf(bots[0].room, bots[0].room.sessionId).health}`);

    bots[0].grant({ powerUp: PowerUpId.Overdrive });
    bots[0].grant({ powerUp: PowerUpId.MagneticShield });
    bots[0].grant({ powerUp: PowerUpId.Multiplier });
    await waitFor(
      "timed power-ups synced",
      () => {
        const self = playerOf(bots[0].room, bots[0].room.sessionId);
        return (
          !!self?.activePowerUps?.get?.(String(PowerUpId.Overdrive)) &&
          !!self?.activePowerUps?.get?.(String(PowerUpId.MagneticShield)) &&
          !!self?.activePowerUps?.get?.(String(PowerUpId.Multiplier)) &&
          self.shield > 0
        );
      },
      5000,
    );
    const self = playerOf(bots[0].room, bots[0].room.sessionId);
    check(
      "Content: all 4 power-ups synced",
      ALL_POWER_UP_IDS.length === 4 &&
        self.activePowerUps.get(String(PowerUpId.Overdrive)).remainingSeconds > 0 &&
        self.activePowerUps.get(String(PowerUpId.MagneticShield)).remainingSeconds > 0 &&
        self.activePowerUps.get(String(PowerUpId.Multiplier)).value >= 2,
      `shield=${self.shield}`,
    );

    bots[1].startCombat(
      () => playerOf(bots[1].room, bots[0].room.sessionId),
      { useSkill: true },
    );
    await waitFor(
      "Scout dash skill synced",
      () => playerOf(bots[1].room, bots[1].room.sessionId).skillCooldownSeconds > 0,
      5000,
    );
    bots[1].stop();
    check("Content: Scout dash skill triggers cooldown", true);
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioTdm() {
  const bots = [];
  try {
    for (let i = 0; i < 4; i += 1) {
      bots.push(
        await connectBot(i, GameMode.TDM, `TDM-${i}`, i % 2 ? ChassisId.Heavy : ChassisId.Standard),
      );
    }
    await waitActive(bots);
    const selfTeam = playerOf(bots[0].room, bots[0].room.sessionId).team;
    const teams = playersOf(bots[0].room).map(({ p }) => p.team);
    check("TDM: Blue/Red teams assigned", new Set(teams).size === 2, teams.join(","));

    const teammate = playersOf(bots[0].room).find(
      ({ id, p }) => id !== bots[0].room.sessionId && p.team === selfTeam,
    );
    check("TDM: teammate available for friendly-fire test", !!teammate, teammate?.id ?? "-");
    if (teammate) {
      const before = teammate.p.health;
      bots[0].startCombat(
        () => playerOf(bots[0].room, teammate.id),
        { desiredWeapon: ALL_WEAPON_IDS[0], useSkill: false },
      );
      await sleep(1500);
      bots[0].stop();
      const after = playerOf(bots[0].room, teammate.id).health;
      check("TDM: friendly fire deals 0 damage", before === after, `${before} -> ${after}`);
    }

    const enemyBot = bots.find(
      (b) => playerOf(bots[0].room, b.room.sessionId)?.team !== selfTeam,
    );
    if (enemyBot) {
      const enemyTeam = playerOf(bots[0].room, enemyBot.room.sessionId).team;
      const beforeTeamScore = teamScores(bots[0].room).get(enemyTeam) ?? 0;
      // Any weapon will do here: on the big map the shots often break a crate
      // on the way and the bot picks up its drop.
      bots[0].startCombat(
        () => playerOf(bots[0].room, enemyBot.room.sessionId),
        { useSkill: false },
      );
      await waitFor(
        "TDM enemy kill and team score",
        () => {
          const killer = playerOf(bots[0].room, bots[0].room.sessionId);
          return (
            killer.kills >= 1 &&
            (teamScores(bots[0].room).get(killer.team) ?? 0) > beforeTeamScore
          );
        },
        45000,
      );
      bots[0].stop();
      check(
        "TDM: enemy kill increments personal and team score",
        true,
        `team=${selfTeam} score=${teamScores(bots[0].room).get(selfTeam)}`,
      );
    }
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioGunGame() {
  const bots = [];
  try {
    bots.push(await connectBot(0, GameMode.GunGame, "GG-Alpha", ChassisId.Scout));
    bots.push(await connectBot(1, GameMode.GunGame, "GG-Bravo", ChassisId.Heavy));
    await waitActive(bots);

    const killer = bots[0];
    const victim = bots[1];
    const observed = [playerOf(killer.room, killer.room.sessionId).equippedWeapon];
    check(
      "Gun Game: starts at Pistol",
      observed[0] === GUN_GAME_SEQUENCE[0],
      `weapon=${observed[0]}`,
    );

    killer.startCombat(() => playerOf(killer.room, victim.room.sessionId));
    for (let tier = 1; tier < GUN_GAME_SEQUENCE.length; tier += 1) {
      await waitFor(
        `Gun Game tier ${tier} upgrade`,
        () => {
          const p = playerOf(killer.room, killer.room.sessionId);
          return (
            p.gunGameLevel >= tier && p.equippedWeapon === GUN_GAME_SEQUENCE[tier]
          );
        },
        45000,
      );
      observed.push(playerOf(killer.room, killer.room.sessionId).equippedWeapon);
    }
    check(
      "Gun Game: exact sequence Pistol→Shotgun→MG→Laser→Missile→Saw",
      JSON.stringify(observed) === JSON.stringify(GUN_GAME_SEQUENCE),
      observed.join("→"),
    );

    await waitFor(
      "Gun Game final-tier kill",
      () => killer.room.state.phase === MatchPhase.Results,
      45000,
    );
    killer.stop();
    check(
      "Gun Game: final-tier kill wins",
      killer.room.state.winnerId === killer.room.sessionId,
      `winner=${killer.room.state.winnerId}`,
    );
    recordMatchDuration(killer.room);
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioDisconnectForfeit() {
  const bots = [];
  try {
    bots.push(await connectBot(0, GameMode.FFA, "Forfeit-Alpha"));
    bots.push(await connectBot(1, GameMode.FFA, "Forfeit-Bravo"));
    await waitActive(bots);
    const droppedAt = Date.now();
    await bots[1].leave(false);
    await waitFor(
      "1v1 forfeit result",
      () => bots[0].room.state.phase === MatchPhase.Results,
      (MATCH_CONFIG.forfeitTimeoutSeconds + 6) * 1000,
    );
    const elapsed = (Date.now() - droppedAt) / 1000;
    check(
      "Edge: 1v1 disconnect forfeit after grace",
      bots[0].room.state.winnerId === bots[0].room.sessionId &&
        elapsed >= MATCH_CONFIG.forfeitTimeoutSeconds - 0.5 &&
        elapsed <= MATCH_CONFIG.forfeitTimeoutSeconds + 3,
      `elapsed=${elapsed.toFixed(1)}s winner=${bots[0].room.state.winnerId}`,
    );
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioConsentedExit() {
  const bots = [];
  try {
    const roomId = await createPrivateRoom("ffa");
    bots.push(await connectBotById(roomId, 0, GameMode.FFA, "Exit-Alpha"));
    bots.push(await connectBotById(roomId, 1, GameMode.FFA, "Exit-Bravo"));
    await waitActive(bots);
    const leftAt = Date.now();
    await bots[1].leave(true);
    await waitFor(
      "1v1 consented-exit result",
      () => bots[0].room.state.phase === MatchPhase.Results,
      (MATCH_CONFIG.forfeitTimeoutSeconds + 6) * 1000,
    );
    const elapsed = (Date.now() - leftAt) / 1000;
    check(
      "Edge: 1v1 consented exit ends match immediately (no grace)",
      bots[0].room.state.winnerId === bots[0].room.sessionId && elapsed < 2,
      `elapsed=${elapsed.toFixed(1)}s winner=${bots[0].room.state.winnerId}`,
    );
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioPrivateCode() {
  const rooms = [];
  try {
    const code = generateRoomCode();
    const host = await new Client(ENDPOINT).create(ARENA_ROOM_NAME, {
      name: "Code-Host",
      mode: GameMode.FFA,
      code,
      private: true,
    });
    rooms.push(host);
    check("Private: room is created under the requested code", host.roomId === code, `roomId=${host.roomId}`);

    const guest = await new Client(ENDPOINT).joinById(code, { name: "Code-Guest", mode: GameMode.FFA });
    rooms.push(guest);
    check("Private: second client joins by code", guest.roomId === code);

    let duplicateError = "";
    try {
      rooms.push(
        await new Client(ENDPOINT).create(ARENA_ROOM_NAME, { name: "Code-Dupe", mode: GameMode.FFA, code, private: true }),
      );
    } catch (error) {
      duplicateError = error?.message ?? String(error);
    }
    check("Private: duplicate code is rejected", duplicateError.length > 0, duplicateError);
  } finally {
    for (const room of rooms) {
      try {
        await room.leave(true);
      } catch {}
    }
  }
}

async function scenarioServerBots() {
  const client = new Client(ENDPOINT);
  const room = await client.create(ARENA_ROOM_NAME, {
    name: "Lone-Human",
    mode: GameMode.FFA,
    fillBots: true,
    testTimeRemainingSeconds: 40,
  });
  registerMessageHandlers(room);
  try {
    const botsOf = () => playersOf(room).filter(({ p }) => p.isBot);
    await waitFor("bots fill the lobby", () => botsOf().length >= BOT_CONFIG.fillTargetPlayers - 1, (BOT_CONFIG.fillDelaySeconds + 3) * 1000);
    check(
      "Bots: lone human's quick match is topped up with bots",
      playersOf(room).length === BOT_CONFIG.fillTargetPlayers && botsOf().length === BOT_CONFIG.fillTargetPlayers - 1,
      `players=${playersOf(room).length} bots=${botsOf().length}`,
    );
    await waitFor("bot match active", () => room.state.phase === MatchPhase.Active, (MATCH_CONFIG.warmupSeconds + 3) * 1000);
    check("Bots: match starts without a second human", true);

    // Mean speed, not net displacement: dueling bots juke back and forth.
    const speeds = new Map();
    for (let i = 0; i < 20; i += 1) {
      await sleep(100);
      for (const { id, p } of botsOf()) {
        if (!p.isAlive) continue;
        const list = speeds.get(id) ?? [];
        list.push(Math.hypot(p.vx, p.vy));
        speeds.set(id, list);
      }
    }
    const means = [...speeds.values()].map((list) => list.reduce((x, y) => x + y, 0) / list.length);
    check(
      "Bots: bots move around the arena",
      means.length > 0 && means.every((mean) => mean > 60),
      `mean speeds=${means.map((m) => m.toFixed(0)).join(",")}`,
    );

    const botKills = () => botsOf().reduce((sum, { p }) => sum + p.kills, 0);
    await waitFor("a bot scores a kill", () => botKills() > 0, 30000, 200);
    check("Bots: bots fight and score kills", botKills() > 0, `kills=${botKills()}`);
    const feed = [];
    room.state.killFeed.forEach((e) => feed.push(e));
    check(
      "Kill feed: eliminations are published with names",
      feed.length > 0 && feed.every((e) => e.victimName.length > 0 && e.id.length > 0),
      `entries=${feed.length}`,
    );
  } finally {
    try {
      await room.leave(true);
    } catch {}
  }
}

async function scenarioReconnect() {
  const bots = [];
  try {
    const roomId = await createPrivateRoom("ffa");
    bots.push(await connectBotById(roomId, 0, GameMode.FFA, "Rejoin-Alpha"));
    bots.push(await connectBotById(roomId, 1, GameMode.FFA, "Rejoin-Bravo"));
    await waitActive(bots);
    const dropper = bots[1];
    const sessionId = dropper.room.sessionId;
    // Drop right after the match starts (well inside the SDK's default 5s
    // min-uptime) to cover the early-reconnect case the client now allows.
    dropper.drop();
    await waitFor(
      "server notices the drop",
      () => playerOf(bots[0].room, sessionId)?.connected === false,
      5000,
    );
    await waitFor(
      "SDK auto-reconnects within the forfeit window",
      () => playerOf(bots[0].room, sessionId)?.connected === true,
      MATCH_CONFIG.forfeitTimeoutSeconds * 1000,
    );
    check(
      "Edge: dropped client reconnects with same session and match continues",
      dropper.room.sessionId === sessionId &&
        bots[0].room.state.phase === MatchPhase.Active,
      `session=${dropper.room.sessionId} phase=${bots[0].room.state.phase}`,
    );
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioDisconnectItemDrop() {
  const bots = [];
  try {
    const roomId = await createPrivateRoom("ffa");
    for (let i = 0; i < 3; i += 1) {
      bots.push(await connectBotById(roomId, i, GameMode.FFA, `Drop-${i}`));
    }
    await waitActive(bots);
    const dropped = bots[2];
    dropped.grant({ weapon: ALL_WEAPON_IDS[1], powerUp: PowerUpId.Overdrive });
    await waitFor(
      "dropped player has collected items",
      () => {
        const p = playerOf(dropped.room, dropped.room.sessionId);
        return (
          p.equippedWeapon === ALL_WEAPON_IDS[1] &&
          !!p.activePowerUps?.get?.(String(PowerUpId.Overdrive))
        );
      },
      5000,
    );

    await dropped.leave(false);
    await waitFor(
      "3s disconnect grace",
      () => playerOf(bots[0].room, dropped.room.sessionId)?.connected === false,
      8000,
    );
    await waitFor(
      "server-side item drop",
      () => {
        const pickups = pickupsOf(bots[0].room);
        return (
          pickups.some(
            (p) => p.kind === PickupKind.Weapon && p.itemId === ALL_WEAPON_IDS[1],
          ) &&
          pickups.some(
            (p) =>
              p.kind === PickupKind.PowerUp && p.itemId === PowerUpId.Overdrive,
          )
        );
      },
      8000,
    );
    const after = playerOf(bots[0].room, dropped.room.sessionId);
    check(
      "Edge: >2 player 3s disconnect drops items",
      after.equippedWeapon === ALL_WEAPON_IDS[0] &&
        after.weaponSockets.every((socket) => socket === ALL_WEAPON_IDS[0]) &&
        after.activePowerUps.size === 0,
      `weapon=${after.equippedWeapon} sockets=${after.weaponSockets.length} effects=${after.activePowerUps.size}`,
    );
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function scenarioTieBreaker() {
  const bots = [];
  try {
    bots.push(
      await connectBot(0, GameMode.FFA, "Tie-Alpha", ChassisId.Standard, {
        testTimeRemainingSeconds: 1,
      }),
    );
    bots.push(await connectBot(1, GameMode.FFA, "Tie-Bravo", ChassisId.Standard));
    await waitActive(bots);
    await waitFor(
      "00:00 tie enters Sudden Death",
      () => bots[0].room.state.phase === MatchPhase.SuddenDeath,
      8000,
    );
    check(
      "Edge: 00:00 tie enters 30s Sudden Death",
      bots[0].room.state.suddenDeath &&
        Math.round(bots[0].room.state.timeRemainingSeconds) <=
          MODE_RULES[GameMode.FFA].suddenDeathSeconds,
      `remaining=${bots[0].room.state.timeRemainingSeconds}`,
    );

    bots[0].startCombat(() => playerOf(bots[0].room, bots[1].room.sessionId));
    await waitFor(
      "Sudden Death winner",
      () => bots[0].room.state.phase === MatchPhase.Results,
      40000,
    );
    bots[0].stop();
    check(
      "Edge: Sudden Death first score wins",
      bots[0].room.state.winnerId === bots[0].room.sessionId,
      `winner=${bots[0].room.state.winnerId}`,
    );
    recordMatchDuration(bots[0].room);
  } finally {
    for (const bot of bots) {
      try {
        await bot.leave(true);
      } catch {}
    }
  }
}

async function main() {
  check(
    "Shared contracts loaded by QA harness",
    ALL_WEAPON_IDS.length === 8 &&
      ALL_POWER_UP_IDS.length === 4 &&
      ALL_CHASSIS_IDS.length === 3 &&
      GUN_GAME_SEQUENCE.join(",") === "0,1,2,6,4,7" &&
      MODE_RULES[GameMode.FFA].maxPlayers === 8,
    `weapons=${ALL_WEAPON_IDS.length} powerups=${ALL_POWER_UP_IDS.length} chassis=${ALL_CHASSIS_IDS.length}`,
  );

  const server = await startServer();
  try {
    const scenarios = [
      ["8-player FFA", scenarioFfa],
      ["Content sync", scenarioContentSync],
      ["TDM friendly fire / team score", scenarioTdm],
      ["Gun Game sequence", scenarioGunGame],
      ["1v1 forfeit", scenarioDisconnectForfeit],
      ["1v1 consented exit", scenarioConsentedExit],
      ["Reconnect", scenarioReconnect],
      ["Private room code", scenarioPrivateCode],
      ["Server bots", scenarioServerBots],
      [">2p item drop", scenarioDisconnectItemDrop],
      ["Tie-breaker / Sudden Death", scenarioTieBreaker],
    ];
    const only = process.env.QA_SCENARIO;
    for (const [name, fn] of scenarios) {
      if (only && !name.toLowerCase().includes(only.toLowerCase())) continue;
      console.log(`\n=== ${name} ===`);
      try {
        await fn();
      } catch (error) {
        check(`${name}: scenario completed`, false, error?.message ?? String(error));
      }
    }
  } finally {
    server.kill("SIGTERM");
    await sleep(300);
    if (server.exitCode === null) server.kill("SIGKILL");
  }

  const avgTtk = telemetry.timeToKillSamples.length
    ? telemetry.timeToKillSamples.reduce((a, b) => a + b, 0) / telemetry.timeToKillSamples.length
    : 0;
  const avgDuration = telemetry.matchDurations.length
    ? telemetry.matchDurations.reduce((a, b) => a + b, 0) / telemetry.matchDurations.length
    : 0;
  console.log("\n=== Telemetry ===");
  console.log(`samples=${telemetry.timeToKillSamples.length} avgTTK=${avgTtk.toFixed(2)}s avgMatch=${avgDuration.toFixed(1)}s`);
  console.log(
    `constants: killLimit=${MODE_RULES[GameMode.FFA].killLimit} scoreLimit=${MODE_RULES[GameMode.FFA].scoreLimit} matchDuration=${MODE_RULES[GameMode.FFA].matchDurationSeconds}s tickRate=${MATCH_CONFIG.tickRate}`,
  );
  console.log(
    `balancing: ${avgTtk > 12 ? "TTK high — consider damage rate tuning" : avgTtk > 0 && avgTtk < 2 ? "TTK low — consider damage tuning" : "TTK within playable band"}`,
  );

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n=== Summary: ${checks.length - failed.length}/${checks.length} checks passed ===`);
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  CHASSIS_STATS,
  ChassisId,
  MATCH_CONFIG,
  WEAPON_STATS,
  WeaponId,
  predictChassisStep,
  type PlayerState,
  type PredictedChassis,
} from "shared";
import { LocalPredictor } from "../LocalPredictor";
import { ServerClock } from "../ServerClock";

const DT = 1 / MATCH_CONFIG.tickRate;
const FRAME = 1 / 60;

function frameInput(tick: number) {
  const angle = tick * 0.07;
  return {
    moveX: Math.cos(angle),
    moveY: Math.sin(angle),
    aimAngle: angle,
    isFiring: tick % 5 < 3,
    useSkill: false,
  };
}

function snapshot(server: PredictedChassis, ack: number): PlayerState {
  return {
    x: server.x,
    y: server.y,
    vx: server.vx,
    vy: server.vy,
    isAlive: true,
    chassis: ChassisId.Standard,
    equippedWeapon: WeaponId.BasePistol,
    fireCooldownSeconds: Math.max(0, server.fireCooldownSeconds),
    skillCooldownSeconds: server.skillCooldownSeconds,
    lastProcessedInputSeq: ack,
    activePowerUps: new Map(),
  } as unknown as PlayerState;
}

/**
 * Simulates `latencyTicks` of one-way delay in each direction. The "server"
 * runs the same shared step (open space), optionally with an external shove.
 */
function runSession(latencyTicks: number, shoveAtTick: number | null) {
  const context = {
    chassis: CHASSIS_STATS[ChassisId.Standard],
    weapon: WEAPON_STATS[WeaponId.BasePistol],
    overdriveActive: false,
  };
  const server: PredictedChassis = { x: 0, y: 0, vx: 0, vy: 0, fireCooldownSeconds: 0, skillCooldownSeconds: 0 };
  const predictor = new LocalPredictor();
  predictor.reconcile(snapshot(server, 0));

  const toServer: { arriveAt: number; seq: number; input: ReturnType<typeof frameInput> }[] = [];
  const toClient: { arriveAt: number; state: PlayerState }[] = [];
  let maxFrameJump = 0;
  let maxDivergence = 0;
  let lastRender: { x: number; y: number } | null = null;
  const path: { x: number; y: number }[] = [];

  for (let tick = 1; tick <= 200; tick += 1) {
    const input = frameInput(tick);
    predictor.applyInput(tick, input);
    toServer.push({ arriveAt: tick + latencyTicks, seq: tick, input });

    // Server tick: consume the input that arrived (one per tick).
    const arrived = toServer.filter((m) => m.arriveAt === tick);
    for (const message of arrived) {
      predictChassisStep(server, message.input, context, DT);
      if (shoveAtTick !== null && message.seq === shoveAtTick) {
        server.vx += 500; // an explosion the client could not predict
      }
      toClient.push({ arriveAt: tick + latencyTicks, state: snapshot(server, message.seq) });
    }
    for (const message of toClient.filter((m) => m.arriveAt === tick)) {
      predictor.reconcile(message.state);
    }

    // Three render frames per tick at 60 fps.
    for (let f = 0; f < 3; f += 1) {
      const pos = predictor.render(FRAME)!;
      if (lastRender) {
        maxFrameJump = Math.max(maxFrameJump, Math.hypot(pos.x - lastRender.x, pos.y - lastRender.y));
      }
      lastRender = pos;
      path.push(pos);
    }
  }
  // After the last messages land, the prediction must agree with the server
  // once replaying the still-pending inputs.
  maxDivergence = Math.hypot(lastRender!.x - server.x, lastRender!.y - server.y);
  return { maxFrameJump, maxDivergence, predictor, path };
}

test("prediction never corrects in open space, even at 150 ms RTT", () => {
  const exact = runSession(0, null);
  const lagged = runSession(3, null);
  // Same inputs → same path: the lagged client renders exactly the no-latency path.
  let worst = 0;
  exact.path.forEach((p, i) => {
    const q = lagged.path[i]!;
    worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y));
  });
  assert.ok(worst < 0.01, `lagged path differs by ${worst.toFixed(3)}u`);
  const topSpeedPerFrame = CHASSIS_STATS[ChassisId.Standard].maxSpeed * 1.4 * FRAME;
  assert.ok(lagged.maxFrameJump <= topSpeedPerFrame, `frame jump ${lagged.maxFrameJump.toFixed(2)}u`);
});

test("an unpredicted server shove is absorbed smoothly (no snap)", () => {
  const { maxFrameJump } = runSession(3, 60);
  // Without smoothing the correction would appear as a single ~75u jump.
  assert.ok(maxFrameJump < 30, `largest per-frame move was ${maxFrameJump.toFixed(1)}u`);
});

test("server clock ignores jitter and tracks the fastest path", () => {
  const clock = new ServerClock();
  const tickMs = 1000 / MATCH_CONFIG.tickRate;
  const baseDelay = 40;
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let tick = 0; tick < 400; tick += 1) {
    const jitter = rand() * 60; // 0-60 ms of extra delay
    clock.observe(tick, 10_000 + tick * tickMs + baseDelay + jitter);
  }
  const localNow = 10_000 + 400 * tickMs + baseDelay;
  const estimate = clock.serverNow(localNow);
  // Expected server time ≈ tick 400; the estimate may sit at most a few ms off.
  assert.ok(Math.abs(estimate - 400 * tickMs) < 8, `clock off by ${(estimate - 400 * tickMs).toFixed(1)} ms`);
});

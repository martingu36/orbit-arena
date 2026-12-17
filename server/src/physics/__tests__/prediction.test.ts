import assert from "node:assert/strict";
import test from "node:test";
import {
  CHASSIS_STATS,
  ChassisId,
  TeamId,
  WEAPON_STATS,
  WeaponId,
  predictChassisStep,
  type PlayerInput,
  type PredictedChassis,
} from "shared";
import { createPhysicsWorld } from "../physics-world.js";

const DT = 1 / 20;

type Step = Pick<PlayerInput, "moveX" | "moveY" | "aimAngle" | "isFiring" | "useSkill">;

function scriptedInputs(): Step[] {
  const steps: Step[] = [];
  for (let i = 0; i < 60; i += 1) {
    const phase = Math.floor(i / 12);
    const dirs = [
      [1, 0],
      [0, 1],
      [-Math.SQRT1_2, -Math.SQRT1_2],
      [0, 0],
      [-1, 0],
    ] as const;
    const [moveX, moveY] = dirs[phase % dirs.length]!;
    steps.push({
      moveX,
      moveY,
      aimAngle: i * 0.11,
      isFiring: i % 7 < 4,
      useSkill: i === 30,
    });
  }
  return steps;
}

for (const chassisId of [ChassisId.Standard, ChassisId.Scout, ChassisId.Heavy]) {
  test(`client prediction matches server physics in open space (${CHASSIS_STATS[chassisId].displayName})`, async () => {
    const world = await createPhysicsWorld({ spawnContent: false });
    try {
      world.addPlayer({ id: "p", chassis: chassisId, team: TeamId.None, x: 0, y: 0, facingAngle: 0 });
      const predicted: PredictedChassis = {
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        fireCooldownSeconds: 0,
        skillCooldownSeconds: 0,
      };
      const context = {
        chassis: CHASSIS_STATS[chassisId],
        weapon: WEAPON_STATS[WeaponId.Shotgun],
        overdriveActive: false,
      };
      world.setPlayerLoadout("p", WeaponId.Shotgun, [WeaponId.Shotgun]);

      let seq = 0;
      let maxError = 0;
      for (const step of scriptedInputs()) {
        seq += 1;
        world.queueInput("p", { seq, ...step });
        world.tick(DT);
        predictChassisStep(predicted, step, context, DT);
        const server = world.getPlayerSnapshot("p")!;
        maxError = Math.max(
          maxError,
          Math.hypot(server.position.x - predicted.x, server.position.y - predicted.y),
        );
      }
      // Rapier integrates in f32; anything under a pixel is a perfect match.
      assert.ok(maxError < 0.5, `prediction drifted ${maxError.toFixed(3)}u from the server`);
    } finally {
      world.dispose();
    }
  });
}

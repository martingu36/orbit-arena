import type { ChassisStats } from "../balance/chassis.js";
import type { WeaponStats } from "../balance/weapons.js";
import type { PlayerInput } from "../network/input.js";
import {
  capVelocity,
  dashVelocityDelta,
  fireIntervalSeconds,
  isDiscreteFireWeapon,
  recoilVelocityDelta,
  resolveStaticArena,
  resolveStaticCircle,
  settleIdleFireCooldown,
  speedMultiplierFor,
  steerVelocity,
  tickFireCooldown,
  type MotionBody,
} from "./motion.js";

/** Local chassis state the client predicts between authoritative snapshots. */
export interface PredictedChassis extends MotionBody {
  fireCooldownSeconds: number;
  skillCooldownSeconds: number;
}

export interface PredictionContext {
  readonly chassis: ChassisStats;
  readonly weapon: WeaponStats;
  readonly overdriveActive: boolean;
  /** Extra static circles to collide with (live crates/barrels known to the client). */
  readonly obstacles?: readonly { readonly x: number; readonly y: number; readonly radius: number }[];
}

export interface PredictionStepResult {
  /** A discrete shot was predicted this step (for instant muzzle feedback). */
  readonly fired: boolean;
  /** A dash was predicted this step. */
  readonly dashed: boolean;
}

/**
 * Advances a predicted chassis by one input step, mirroring the order of the
 * authoritative server tick in `server/src/physics/physics-world.ts`:
 *
 * 1. cooldown timers, 2. steering, 3. dash, 4. fire/recoil,
 * 5. integrate position, 6. static collisions (wall + pillars), 7. speed cap.
 *
 * In open space this matches the server exactly (see the server's
 * `prediction.test.ts`). Contacts with other robots, props and explosions are
 * not predicted; reconciliation absorbs those differences.
 */
export function predictChassisStep(
  state: PredictedChassis,
  input: Pick<PlayerInput, "moveX" | "moveY" | "aimAngle" | "isFiring" | "useSkill">,
  context: PredictionContext,
  dt: number,
): PredictionStepResult {
  const { chassis, weapon, overdriveActive } = context;
  const speedMultiplier = speedMultiplierFor(overdriveActive);

  state.fireCooldownSeconds = tickFireCooldown(state.fireCooldownSeconds, dt);
  state.skillCooldownSeconds = Math.max(0, state.skillCooldownSeconds - dt);

  const steered = steerVelocity(state, input.moveX, input.moveY, chassis, speedMultiplier, dt);
  state.vx = steered.vx;
  state.vy = steered.vy;

  let dashed = false;
  if (input.useSkill && chassis.traits.dashImpulse > 0 && state.skillCooldownSeconds <= 0) {
    const dash = dashVelocityDelta(chassis, input.moveX, input.moveY, input.aimAngle);
    state.vx += dash.vx;
    state.vy += dash.vy;
    state.skillCooldownSeconds = chassis.traits.dashCooldownSeconds;
    dashed = true;
  }

  let fired = false;
  if (input.isFiring) {
    if (isDiscreteFireWeapon(weapon) && state.fireCooldownSeconds <= 0) {
      const recoil = recoilVelocityDelta(weapon, chassis, input.aimAngle);
      state.vx += recoil.vx;
      state.vy += recoil.vy;
      state.fireCooldownSeconds += fireIntervalSeconds(weapon, overdriveActive);
      fired = true;
    }
  } else {
    state.fireCooldownSeconds = settleIdleFireCooldown(state.fireCooldownSeconds);
  }

  state.x += state.vx * dt;
  state.y += state.vy * dt;
  resolveStaticArena(state, chassis.radius);
  if (context.obstacles) {
    for (const obstacle of context.obstacles) {
      resolveStaticCircle(state, chassis.radius, obstacle.x, obstacle.y, obstacle.radius);
    }
  }

  const capped = capVelocity(state, chassis, speedMultiplier);
  state.vx = capped.vx;
  state.vy = capped.vy;

  return { fired, dashed };
}

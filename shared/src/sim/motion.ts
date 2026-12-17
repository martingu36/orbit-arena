import { ARENA, ARENA_CONTENT, PHYSICS } from "../balance/arena.js";
import type { ChassisStats } from "../balance/chassis.js";
import { pillarPositions } from "../balance/layout.js";
import { POWER_UP_STATS } from "../balance/powerups.js";
import { RECOIL_IMPULSE, type WeaponStats } from "../balance/weapons.js";
import { PowerUpId } from "../enums.js";

/**
 * Deterministic chassis movement model shared by the authoritative server and
 * the client-side predictor.
 *
 * Velocity converges exponentially toward `input × maxSpeed` with time
 * constant `τ = maxSpeed / acceleration` (Scout ≈0.17 s, Standard ≈0.28 s,
 * Heavy ≈0.40 s — the Scout turns and stops on a dime, the Heavy carries its
 * momentum):
 *
 *   v(t+dt) = target + (v(t) − target) · e^(−dt/τ)
 *
 * This is the exact solution of `dv/dt = acceleration·input − v/τ`, so it is
 * frame-rate independent: the server at 20 Hz and a client replaying inputs
 * reach the same velocity. Momentum is real (releasing the keys coasts to a
 * stop in under a second; knockback, recoil and dashes carry the robot and
 * then bleed off) without the "ice rink" drift of a near-zero damping.
 */

export const MOVEMENT = {
  /**
   * Hard safety cap relative to the chassis max speed. Normal driving never
   * reaches it; it only bounds stacked explosions/knockback.
   */
  hardSpeedCapMultiplier: 3,
  /** Combined chassis-vs-static restitution (players 0.45, walls/props 0.7, averaged like Rapier). */
  staticRestitution: (PHYSICS.playerRestitution + ARENA.wallRestitution) / 2,
} as const;

export interface Velocity {
  vx: number;
  vy: number;
}

export interface MotionBody extends Velocity {
  x: number;
  y: number;
}

/** Movement time constant (seconds) for a chassis. */
export function movementTimeConstant(stats: ChassisStats): number {
  return stats.acceleration > 0 ? stats.maxSpeed / stats.acceleration : 0;
}

/**
 * Advances velocity under driver input. `moveX/moveY` must already be
 * sanitized (length ≤ 1). `speedMultiplier` comes from Overdrive.
 */
export function steerVelocity(
  velocity: Velocity,
  moveX: number,
  moveY: number,
  stats: ChassisStats,
  speedMultiplier: number,
  dt: number,
): Velocity {
  const tau = movementTimeConstant(stats);
  const topSpeed = stats.maxSpeed * speedMultiplier;
  const targetX = moveX * topSpeed;
  const targetY = moveY * topSpeed;
  const decay = tau > 0 ? Math.exp(-dt / tau) : 0;
  return {
    vx: targetX + (velocity.vx - targetX) * decay,
    vy: targetY + (velocity.vy - targetY) * decay,
  };
}

/** Scales a velocity down to the hard safety cap if it exceeds it. */
export function capVelocity(velocity: Velocity, stats: ChassisStats, speedMultiplier: number): Velocity {
  const cap = stats.maxSpeed * speedMultiplier * MOVEMENT.hardSpeedCapMultiplier;
  const speed = Math.hypot(velocity.vx, velocity.vy);
  if (speed <= cap || speed === 0) return velocity;
  const scale = cap / speed;
  return { vx: velocity.vx * scale, vy: velocity.vy * scale };
}

/**
 * Dash direction: where the pilot is steering, or where they aim when idle.
 * Returns a unit vector.
 */
export function dashDirection(moveX: number, moveY: number, aimAngle: number): { x: number; y: number } {
  const length = Math.hypot(moveX, moveY);
  if (length > 1e-6) return { x: moveX / length, y: moveY / length };
  return { x: Math.cos(aimAngle), y: Math.sin(aimAngle) };
}

/** Velocity change (Δv) from a dash. `dashImpulse` is per unit mass. */
export function dashVelocityDelta(stats: ChassisStats, moveX: number, moveY: number, aimAngle: number): Velocity {
  const dir = dashDirection(moveX, moveY, aimAngle);
  return { vx: dir.x * stats.traits.dashImpulse, vy: dir.y * stats.traits.dashImpulse };
}

/** Velocity change (Δv) on the shooter from one shot's recoil. */
export function recoilVelocityDelta(weapon: WeaponStats, stats: ChassisStats, aimAngle: number): Velocity {
  const impulse = RECOIL_IMPULSE[weapon.recoil];
  if (impulse <= 0 || stats.mass <= 0) return { vx: 0, vy: 0 };
  const dv = impulse / stats.mass;
  return { vx: -Math.cos(aimAngle) * dv, vy: -Math.sin(aimAngle) * dv };
}

/** True for weapons fired as discrete shots on a cooldown (not laser/saw). */
export function isDiscreteFireWeapon(weapon: WeaponStats): boolean {
  return !weapon.continuous && weapon.fireRate > 0 && weapon.pellets > 0;
}

/** Seconds between discrete shots, including the Overdrive bonus. */
export function fireIntervalSeconds(weapon: WeaponStats, overdriveActive: boolean): number {
  const multiplier = overdriveActive ? POWER_UP_STATS[PowerUpId.Overdrive].fireRateMultiplier : 1;
  const rate = weapon.fireRate * multiplier;
  return rate > 0 ? 1 / rate : 0;
}

/** Overdrive speed multiplier (1 when inactive). */
export function speedMultiplierFor(overdriveActive: boolean): number {
  return overdriveActive ? POWER_UP_STATS[PowerUpId.Overdrive].speedMultiplier : 1;
}

/**
 * Pushes a chassis out of a static circle and reflects the inward velocity
 * component. Used by the client predictor (the server uses Rapier contacts).
 * Returns true on contact.
 */
export function resolveStaticCircle(
  body: MotionBody,
  radius: number,
  cx: number,
  cy: number,
  obstacleRadius: number,
  restitution: number = MOVEMENT.staticRestitution,
): boolean {
  const dx = body.x - cx;
  const dy = body.y - cy;
  const distance = Math.hypot(dx, dy);
  const minDistance = radius + obstacleRadius;
  if (distance >= minDistance) return false;
  const nx = distance > 1e-6 ? dx / distance : 1;
  const ny = distance > 1e-6 ? dy / distance : 0;
  body.x = cx + nx * minDistance;
  body.y = cy + ny * minDistance;
  const inward = body.vx * nx + body.vy * ny;
  if (inward < 0) {
    body.vx -= (1 + restitution) * inward * nx;
    body.vy -= (1 + restitution) * inward * ny;
  }
  return true;
}

/**
 * Keeps a chassis inside the circular containment wall, bouncing it back.
 * Returns true on contact.
 */
export function resolveArenaWall(
  body: MotionBody,
  radius: number,
  restitution: number = MOVEMENT.staticRestitution,
): boolean {
  const limit = ARENA.radius - radius;
  const distance = Math.hypot(body.x, body.y);
  if (distance <= limit || distance === 0) return false;
  const nx = body.x / distance;
  const ny = body.y / distance;
  body.x = nx * limit;
  body.y = ny * limit;
  const outward = body.vx * nx + body.vy * ny;
  if (outward > 0) {
    body.vx -= (1 + restitution) * outward * nx;
    body.vy -= (1 + restitution) * outward * ny;
  }
  return true;
}

/** Resolves the arena wall and every pillar for a predicted chassis. */
export function resolveStaticArena(body: MotionBody, radius: number): void {
  for (const pillar of pillarPositions()) {
    resolveStaticCircle(body, radius, pillar.x, pillar.y, ARENA_CONTENT.pillarRadius);
  }
  resolveArenaWall(body, radius);
}

/**
 * Advances a discrete-fire cooldown by one step. The cooldown may dip to
 * `-dt` so the sub-tick remainder carries into the next shot: a 8.5 shots/s
 * weapon really fires 8.5 times per second at a 20 Hz tick instead of being
 * rounded up to every third tick. Call `settleIdleFireCooldown` while the
 * trigger is released so the carry never builds up.
 */
export function tickFireCooldown(cooldownSeconds: number, dt: number): number {
  return Math.max(-dt, cooldownSeconds - dt);
}

export function settleIdleFireCooldown(cooldownSeconds: number): number {
  return Math.max(0, cooldownSeconds);
}

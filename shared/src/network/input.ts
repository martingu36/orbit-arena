import { MATCH_CONFIG } from "../balance/match.js";

/** Colyseus message name for a client input frame. */
export const INPUT_MESSAGE = "player-input";

/** Client inputs are expected at the server tick rate, but the server clamps. */
export const INPUT_RATE_HZ = MATCH_CONFIG.tickRate;

export const INPUT_LIMITS = {
  axisMin: -1,
  axisMax: 1,
  fullCircle: Math.PI * 2,
  maxSequence: 0xffffffff,
} as const;

/**
 * The only message a client may send during a match. The server owns position,
 * velocity, damage, cooldowns, and scoring; it must never accept client state.
 */
export interface PlayerInput {
  seq: number;
  moveX: number;
  moveY: number;
  aimAngle: number;
  isFiring: boolean;
  useSkill: boolean;
}

export const EMPTY_INPUT: Readonly<PlayerInput> = Object.freeze({
  seq: 0,
  moveX: 0,
  moveY: 0,
  aimAngle: 0,
  isFiring: false,
  useSkill: false,
});

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeAngle(angle: number): number {
  const fullCircle = INPUT_LIMITS.fullCircle;
  return ((angle % fullCircle) + fullCircle) % fullCircle;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function createEmptyInput(seq = 0): PlayerInput {
  return {
    seq: Math.max(0, Math.floor(seq)),
    moveX: 0,
    moveY: 0,
    aimAngle: 0,
    isFiring: false,
    useSkill: false,
  };
}

/**
 * Validates an untrusted network payload. Diagonal movement is normalized so a
 * client cannot move faster by holding two axes, and the aim angle is wrapped
 * into `[0, 2*PI)`.
 */
export function sanitizePlayerInput(payload: unknown, fallbackSeq = 0): PlayerInput {
  const raw =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : {};

  const seq = Math.floor(toFiniteNumber(raw["seq"], fallbackSeq));
  const rawMoveX = toFiniteNumber(raw["moveX"], 0);
  const rawMoveY = toFiniteNumber(raw["moveY"], 0);
  const moveX = clamp(rawMoveX, INPUT_LIMITS.axisMin, INPUT_LIMITS.axisMax);
  const moveY = clamp(rawMoveY, INPUT_LIMITS.axisMin, INPUT_LIMITS.axisMax);
  const length = Math.hypot(moveX, moveY);
  const scale = length > 1 ? 1 / length : 1;

  return {
    seq: Math.max(0, seq),
    moveX: moveX * scale,
    moveY: moveY * scale,
    aimAngle: normalizeAngle(toFiniteNumber(raw["aimAngle"], 0)),
    isFiring: raw["isFiring"] === true,
    useSkill: raw["useSkill"] === true,
  };
}

/**
 * Sequence comparison that tolerates 32-bit wraparound. Returns true only when
 * `next` is newer than `previous` in half-range modular arithmetic.
 */
export function isNewerInputSequence(next: number, previous: number): boolean {
  const distance = (next - previous) >>> 0;
  return distance !== 0 && distance < 0x80000000;
}

export function shouldAcceptInput(next: number, previous: number): boolean {
  return isNewerInputSequence(next, previous);
}

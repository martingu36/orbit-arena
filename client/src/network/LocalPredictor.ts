import {
  CHASSIS_STATS,
  MATCH_CONFIG,
  PowerUpId,
  WEAPON_STATS,
  isNewerInputSequence,
  predictChassisStep,
  type ChassisId,
  type PlayerInput,
  type PlayerState,
  type PredictedChassis,
  type PredictionContext,
  type PredictionStepResult,
  type WeaponId,
} from "shared";

type InputFrame = Omit<PlayerInput, "seq">;

interface PendingInput {
  readonly seq: number;
  readonly input: InputFrame;
}

export interface Obstacle {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

const STEP_SECONDS = 1 / MATCH_CONFIG.tickRate;
/** Corrections bigger than this are teleports (respawn, big knockback): snap. */
const SNAP_DISTANCE = 220;
/** Visual error decay rate (1/s). 12 → a correction is ~70% hidden in 100 ms. */
const ERROR_DECAY_PER_SECOND = 12;
const MAX_PENDING = MATCH_CONFIG.inputHistorySize;

/**
 * Client-side prediction + server reconciliation for the local Orbiter.
 *
 * Every input frame is applied locally the moment it is sent, using the same
 * shared step function as the server (`predictChassisStep`), so the local
 * robot reacts with zero network latency. When a snapshot arrives, the
 * predictor rewinds to the authoritative state at the acked input
 * (`lastProcessedInputSeq`) and replays the inputs the server has not
 * processed yet. Any mismatch (other robots, explosions) becomes a visual
 * error offset that decays smoothly instead of a snap.
 */
export class LocalPredictor {
  private pending: PendingInput[] = [];
  private state: PredictedChassis | null = null;
  private context: PredictionContext | null = null;
  private obstacles: readonly Obstacle[] = [];
  /** Position at the start of the current step, for render interpolation. */
  private fromX = 0;
  private fromY = 0;
  private stepAgeSeconds = 0;
  private errorX = 0;
  private errorY = 0;

  get active(): boolean {
    return this.state !== null;
  }

  get velocity(): { vx: number; vy: number } {
    return { vx: this.state?.vx ?? 0, vy: this.state?.vy ?? 0 };
  }

  setObstacles(obstacles: readonly Obstacle[]): void {
    this.obstacles = obstacles;
  }

  /** Applies an authoritative snapshot of the local player. */
  reconcile(player: PlayerState): void {
    if (!player.isAlive) {
      this.reset();
      return;
    }

    this.context = {
      chassis: CHASSIS_STATS[player.chassis as ChassisId],
      weapon: WEAPON_STATS[player.equippedWeapon as WeaponId],
      overdriveActive: player.activePowerUps.has(String(PowerUpId.Overdrive)),
      obstacles: this.obstacles,
    };

    const ack = player.lastProcessedInputSeq;
    this.pending = this.pending.filter((entry) => isNewerInputSequence(entry.seq, ack));

    const next: PredictedChassis = {
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      fireCooldownSeconds: player.fireCooldownSeconds,
      skillCooldownSeconds: player.skillCooldownSeconds,
    };
    for (const entry of this.pending) {
      predictChassisStep(next, entry.input, this.context, STEP_SECONDS);
    }

    const previous = this.state;
    this.state = next;
    if (!previous) {
      this.fromX = next.x;
      this.fromY = next.y;
      this.stepAgeSeconds = STEP_SECONDS;
      this.errorX = 0;
      this.errorY = 0;
      return;
    }

    const dx = previous.x - next.x;
    const dy = previous.y - next.y;
    if (Math.hypot(dx, dy) > SNAP_DISTANCE) {
      this.fromX = next.x;
      this.fromY = next.y;
      this.errorX = 0;
      this.errorY = 0;
      return;
    }
    // Keep the rendered position continuous; the offset then bleeds away.
    this.fromX -= dx;
    this.fromY -= dy;
    this.errorX += dx;
    this.errorY += dy;
  }

  /**
   * Predicts one input frame the moment it is sent. Returns the predicted
   * one-shot events (shot fired, dash) for instant local feedback.
   */
  applyInput(seq: number, input: InputFrame): PredictionStepResult | null {
    if (!this.state || !this.context || seq === 0) {
      return null;
    }
    this.pending.push({ seq, input });
    if (this.pending.length > MAX_PENDING) {
      this.pending.splice(0, this.pending.length - MAX_PENDING);
    }
    this.fromX = this.renderBaseX();
    this.fromY = this.renderBaseY();
    this.stepAgeSeconds = 0;
    return predictChassisStep(this.state, input, this.context, STEP_SECONDS);
  }

  /** Position to draw this frame. */
  render(deltaSeconds: number): { x: number; y: number } | null {
    if (!this.state) return null;
    this.stepAgeSeconds = Math.min(this.stepAgeSeconds + deltaSeconds, STEP_SECONDS);
    const decay = Math.exp(-ERROR_DECAY_PER_SECOND * deltaSeconds);
    this.errorX *= decay;
    this.errorY *= decay;
    return {
      x: this.renderBaseX() + this.errorX,
      y: this.renderBaseY() + this.errorY,
    };
  }

  reset(): void {
    this.pending = [];
    this.state = null;
    this.errorX = 0;
    this.errorY = 0;
  }

  /** Interpolates across the current step (the step's end is `state`). */
  private renderBaseX(): number {
    const t = STEP_SECONDS > 0 ? this.stepAgeSeconds / STEP_SECONDS : 1;
    return this.fromX + ((this.state?.x ?? this.fromX) - this.fromX) * t;
  }

  private renderBaseY(): number {
    const t = STEP_SECONDS > 0 ? this.stepAgeSeconds / STEP_SECONDS : 1;
    return this.fromY + ((this.state?.y ?? this.fromY) - this.fromY) * t;
  }
}

const TAU = Math.PI * 2;
const MAX_AGE_MS = 2000;
const MAX_EXTRAPOLATION_MS = 100;

export interface InterpolatedState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

interface TimedSnapshot extends InterpolatedState {
  time: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let delta = (b - a) % TAU;
  if (delta > Math.PI) {
    delta -= TAU;
  } else if (delta < -Math.PI) {
    delta += TAU;
  }
  return a + delta * t;
}

export class SnapshotBuffer {
  private readonly snapshots: TimedSnapshot[] = [];

  get size(): number {
    return this.snapshots.length;
  }

  push(state: InterpolatedState, time: number = performance.now()): void {
    this.snapshots.push({
      x: state.x,
      y: state.y,
      vx: state.vx,
      vy: state.vy,
      angle: state.angle,
      time,
    });

    const cutoff = time - MAX_AGE_MS;
    while (this.snapshots.length > 2 && this.snapshots[0]!.time < cutoff) {
      this.snapshots.shift();
    }
  }

  last(): InterpolatedState | undefined {
    const snapshot = this.snapshots[this.snapshots.length - 1];
    return snapshot ? this.copy(snapshot) : undefined;
  }

  sample(renderTime: number): InterpolatedState | undefined {
    const list = this.snapshots;
    if (list.length === 0) {
      return undefined;
    }

    const first = list[0]!;
    if (list.length === 1 || renderTime <= first.time) {
      return this.copy(first);
    }

    for (let i = 1; i < list.length; i += 1) {
      const previous = list[i - 1]!;
      const next = list[i]!;

      if (renderTime <= next.time) {
        const span = next.time - previous.time;
        const t = span > 0 ? (renderTime - previous.time) / span : 1;
        return {
          x: lerp(previous.x, next.x, t),
          y: lerp(previous.y, next.y, t),
          vx: lerp(previous.vx, next.vx, t),
          vy: lerp(previous.vy, next.vy, t),
          angle: lerpAngle(previous.angle, next.angle, t),
        };
      }
    }

    const last = list[list.length - 1]!;
    const previous = list[list.length - 2]!;
    const aheadSeconds =
      Math.min(Math.max(renderTime - last.time, 0), MAX_EXTRAPOLATION_MS) / 1000;
    const spanSeconds = (last.time - previous.time) / 1000;
    const fallbackVx =
      spanSeconds > 0 ? (last.x - previous.x) / spanSeconds : last.vx;
    const fallbackVy =
      spanSeconds > 0 ? (last.y - previous.y) / spanSeconds : last.vy;
    const vx = last.vx !== 0 ? last.vx : fallbackVx;
    const vy = last.vy !== 0 ? last.vy : fallbackVy;

    return {
      x: last.x + vx * aheadSeconds,
      y: last.y + vy * aheadSeconds,
      vx,
      vy,
      angle: last.angle,
    };
  }

  clear(): void {
    this.snapshots.length = 0;
  }

  private copy(snapshot: TimedSnapshot): InterpolatedState {
    return {
      x: snapshot.x,
      y: snapshot.y,
      vx: snapshot.vx,
      vy: snapshot.vy,
      angle: snapshot.angle,
    };
  }
}

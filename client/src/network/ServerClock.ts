import { MATCH_CONFIG } from "shared";

const TICK_MS = 1000 / MATCH_CONFIG.tickRate;
/** How fast the offset estimate rises toward slower samples (per sample). */
const RISE_RATE = 0.02;

/**
 * Maps the authoritative simulation tick onto the local clock.
 *
 * Every patch carries `state.tick`; its server time is `tick × tickMs`. The
 * offset `localArrival − serverTime` is the one-way delay plus clock offset.
 * Network jitter only ever makes a packet *later*, so the estimate snaps down
 * to faster samples immediately and creeps up slowly (to follow real latency
 * increases), which gives a stable timeline that ignores jitter.
 *
 * Interpolating remote entities against this timeline instead of packet
 * arrival times removes the stutter that bursts of late/early packets cause.
 */
export class ServerClock {
  private offsetMs: number | null = null;
  private lastTick = -1;

  /** Feed every state patch. Returns the patch's server timestamp (ms). */
  observe(tick: number, localNowMs: number): number {
    const serverMs = tick * TICK_MS;
    if (tick === this.lastTick) {
      return serverMs;
    }
    const wentBackwards = tick < this.lastTick;
    this.lastTick = tick;
    const sample = localNowMs - serverMs;
    if (this.offsetMs === null || sample < this.offsetMs || wentBackwards) {
      this.offsetMs = sample;
    } else {
      this.offsetMs += (sample - this.offsetMs) * RISE_RATE;
    }
    return serverMs;
  }

  get ready(): boolean {
    return this.offsetMs !== null;
  }

  /** Best estimate of the server's current simulation time (ms). */
  serverNow(localNowMs: number): number {
    return localNowMs - (this.offsetMs ?? localNowMs);
  }

  /** Timeline used for remote entities: a fixed buffer behind `serverNow`. */
  renderTime(localNowMs: number): number {
    return this.serverNow(localNowMs) - MATCH_CONFIG.interpolationDelayMs;
  }

  reset(): void {
    this.offsetMs = null;
    this.lastTick = -1;
  }
}

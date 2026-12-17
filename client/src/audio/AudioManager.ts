export type SfxName =
  | "shot"
  | "shotgun"
  | "sniper"
  | "laser"
  | "saw"
  | "missile"
  | "grenade"
  | "explosion"
  | "impact_metal"
  | "wall_zap"
  | "pickup"
  | "kill"
  | "match_start"
  | "match_end";

interface ToneOptions {
  freq: number;
  freqEnd?: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  release?: number;
  delay?: number;
  detune?: number;
  pan?: number;
}

interface NoiseOptions {
  duration: number;
  gain?: number;
  attack?: number;
  release?: number;
  delay?: number;
  highpass?: number;
  lowpass?: number;
  pan?: number;
}

const STORAGE_KEY = "orbit-arena.audio-muted";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
  } catch {
    // ignore
  }
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private muted = readMuted();
  private unlocked = false;
  private lastPlayAt = new Map<string, number>();
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;

  constructor() {
    window.addEventListener("pointerdown", this.unlock, { passive: true });
    window.addEventListener("keydown", this.unlock);
  }

  dispose(): void {
    window.removeEventListener("pointerdown", this.unlock);
    window.removeEventListener("keydown", this.unlock);
    this.stopLoops();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
    }
    this.ctx = null;
    this.master = null;
    this.compressor = null;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMuted(): boolean {
    this.muted = !this.muted;
    writeMuted(this.muted);
    this.ensure();
    this.applyMute();
    if (!this.muted) {
      void this.resume();
      this.playUi("unmute");
    } else {
      this.stopLoops();
    }
    return this.muted;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.toggleMuted();
  }

  /** Call on any user gesture; safe to call repeatedly. */
  readonly unlock = (): void => {
    this.ensure();
    void this.resume();
  };

  private ensure(): void {
    if (this.ctx) return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -22;
    compressor.knee.value = 24;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.72;
    compressor.connect(master);
    master.connect(ctx.destination);
    this.ctx = ctx;
    this.compressor = compressor;
    this.master = master;
  }

  private async resume(): Promise<void> {
    if (!this.ctx || this.unlocked) {
      if (this.ctx?.state === "running") this.unlocked = true;
      return;
    }
    try {
      await this.ctx.resume();
      this.unlocked = this.ctx.state === "running";
    } catch {
      // browser may block until gesture
    }
  }

  private applyMute(): void {
    if (!this.master || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, t, 0.03);
  }

  private canPlay(key: string, cooldownMs: number): boolean {
    if (this.muted) return false;
    this.ensure();
    if (!this.ctx || !this.compressor) return false;
    if (this.ctx.state !== "running") {
      void this.resume();
      // allow attempt anyway; nodes scheduled on suspended ctx will play after resume
    }
    const now = performance.now();
    const last = this.lastPlayAt.get(key) ?? -Infinity;
    if (now - last < cooldownMs) return false;
    this.lastPlayAt.set(key, now);
    return true;
  }

  private now(delay = 0): number {
    return (this.ctx?.currentTime ?? 0) + delay;
  }

  private destination(): AudioNode | null {
    return this.compressor;
  }

  private tone(opts: ToneOptions): void {
    const ctx = this.ctx;
    const dest = this.destination();
    if (!ctx || !dest) return;
    const t0 = this.now(opts.delay ?? 0);
    const attack = Math.max(0.001, opts.attack ?? 0.005);
    const release = Math.max(0.01, opts.release ?? 0.06);
    const dur = Math.max(0.02, opts.duration);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(Math.max(20, opts.freq), t0);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), t0 + dur);
    }
    if (opts.detune) osc.detune.value = opts.detune;
    const peak = clamp(opts.gain ?? 0.2, 0, 1);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    const tail = gain;
    if (panner) {
      panner.pan.value = clamp(opts.pan ?? 0, -1, 1);
      tail.connect(panner);
      panner.connect(dest);
    } else {
      tail.connect(dest);
    }
    osc.start(t0);
    osc.stop(t0 + dur + release);
  }

  private noise(opts: NoiseOptions): void {
    const ctx = this.ctx;
    const dest = this.destination();
    if (!ctx || !dest) return;
    const t0 = this.now(opts.delay ?? 0);
    const dur = Math.max(0.02, opts.duration);
    const attack = Math.max(0.001, opts.attack ?? 0.003);
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    let node: AudioNode = source;
    if (opts.highpass) {
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = opts.highpass;
      node.connect(hp);
      node = hp;
    }
    if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = opts.lowpass;
      node.connect(lp);
      node = lp;
    }
    const gain = ctx.createGain();
    const peak = clamp(opts.gain ?? 0.15, 0, 1);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    node.connect(gain);
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.value = clamp(opts.pan ?? 0, -1, 1);
      gain.connect(panner);
      panner.connect(dest);
    } else {
      gain.connect(dest);
    }
    source.start(t0);
    source.stop(t0 + dur + 0.02);
  }

  playUi(kind: "unmute" | "tick" = "tick"): void {
    if (!this.ctx || !this.compressor) return;
    if (this.ctx.state !== "running") return;
    if (kind === "unmute") {
      this.tone({ freq: 440, freqEnd: 880, duration: 0.08, type: "triangle", gain: 0.06 });
    }
  }

  playWeapon(weapon: number, pan = 0): void {
    // WeaponId values are mirrored to avoid importing shared into audio module internals unnecessarily? No, keep simple by numeric mapping.
    // 0 BasePistol,1 Shotgun,2 MachineGun,3 SniperRifle,4 MissileLauncher,5 GrenadeLauncher,6 LaserCannon,7 CircularSaw
    switch (weapon) {
      case 1: // Shotgun
        if (!this.canPlay("shotgun", 90)) return;
        this.noise({ duration: 0.16, gain: 0.28, highpass: 250, lowpass: 3200, pan });
        this.tone({ freq: 120, freqEnd: 55, duration: 0.16, type: "sawtooth", gain: 0.18, pan });
        this.tone({ freq: 760, freqEnd: 180, duration: 0.05, type: "square", gain: 0.05, pan });
        break;
      case 2: // MachineGun
        if (!this.canPlay("mg", 45)) return;
        this.noise({ duration: 0.06, gain: 0.14, highpass: 700, lowpass: 5000, pan });
        this.tone({ freq: 260, freqEnd: 110, duration: 0.06, type: "square", gain: 0.08, pan });
        break;
      case 3: // SniperRifle
        if (!this.canPlay("sniper", 180)) return;
        this.noise({ duration: 0.22, gain: 0.18, highpass: 900, lowpass: 7000, pan });
        this.tone({ freq: 1800, freqEnd: 220, duration: 0.18, type: "sawtooth", gain: 0.12, pan });
        this.tone({ freq: 90, freqEnd: 45, duration: 0.25, type: "triangle", gain: 0.12, pan });
        break;
      case 4: // MissileLauncher
        if (!this.canPlay("missile", 140)) return;
        this.noise({ duration: 0.35, gain: 0.16, highpass: 180, lowpass: 1800, pan });
        this.tone({ freq: 180, freqEnd: 70, duration: 0.28, type: "sawtooth", gain: 0.13, pan });
        this.tone({ freq: 520, freqEnd: 240, duration: 0.12, type: "triangle", gain: 0.05, pan, delay: 0.02 });
        break;
      case 5: // GrenadeLauncher
        if (!this.canPlay("grenade", 140)) return;
        this.noise({ duration: 0.12, gain: 0.12, highpass: 200, lowpass: 1600, pan });
        this.tone({ freq: 220, freqEnd: 90, duration: 0.18, type: "triangle", gain: 0.16, pan });
        break;
      case 6: // LaserCannon
        if (!this.canPlay("laser", 120)) return;
        this.tone({ freq: 520, freqEnd: 980, duration: 0.12, type: "sawtooth", gain: 0.06, pan });
        this.tone({ freq: 1040, freqEnd: 620, duration: 0.18, type: "sine", gain: 0.07, pan, delay: 0.01 });
        this.noise({ duration: 0.08, gain: 0.04, highpass: 2000, lowpass: 9000, pan });
        break;
      case 7: // CircularSaw
        // saw is loop-like while active; trigger a rev blip
        if (!this.canPlay("saw", 180)) return;
        this.noise({ duration: 0.16, gain: 0.07, highpass: 1200, lowpass: 7000, pan });
        this.tone({ freq: 90, freqEnd: 140, duration: 0.16, type: "sawtooth", gain: 0.08, pan });
        break;
      case 0: // BasePistol
      default:
        if (!this.canPlay("pistol", 70)) return;
        this.noise({ duration: 0.07, gain: 0.12, highpass: 900, lowpass: 6000, pan });
        this.tone({ freq: 520, freqEnd: 160, duration: 0.07, type: "square", gain: 0.09, pan });
        break;
    }
  }

  playExplosion(intensity = 1, pan = 0): void {
    if (!this.canPlay("explosion", 70)) return;
    const k = clamp(intensity, 0.3, 2);
    this.noise({ duration: 0.45 * k, gain: 0.34 * k, highpass: 40, lowpass: 1800, pan });
    this.tone({ freq: 90, freqEnd: 28, duration: 0.42 * k, type: "triangle", gain: 0.24 * k, pan });
    this.tone({ freq: 220, freqEnd: 60, duration: 0.12, type: "sawtooth", gain: 0.07 * k, pan });
  }

  playImpactMetal(intensity = 1, pan = 0): void {
    if (!this.canPlay("impact", 60)) return;
    const k = clamp(intensity, 0.2, 2);
    this.noise({ duration: 0.09, gain: 0.12 * k, highpass: 1200, lowpass: 8000, pan });
    this.tone({ freq: 820, freqEnd: 260, duration: 0.18, type: "square", gain: 0.07 * k, pan });
    this.tone({ freq: 1420, freqEnd: 520, duration: 0.08, type: "triangle", gain: 0.04 * k, pan, delay: 0.01 });
  }

  playWallZap(pan = 0): void {
    if (!this.canPlay("zap", 70)) return;
    this.noise({ duration: 0.06, gain: 0.06, highpass: 2500, lowpass: 10000, pan });
    this.tone({ freq: 2200, freqEnd: 260, duration: 0.08, type: "sawtooth", gain: 0.06, pan });
    this.tone({ freq: 120, freqEnd: 60, duration: 0.05, type: "square", gain: 0.03, pan });
  }

  playPickup(pan = 0): void {
    if (!this.canPlay("pickup", 80)) return;
    this.tone({ freq: 520, freqEnd: 980, duration: 0.09, type: "sine", gain: 0.08, pan });
    this.tone({ freq: 780, freqEnd: 1560, duration: 0.12, type: "triangle", gain: 0.07, pan, delay: 0.05 });
  }

  /** Hit-confirm tick for the attacker; brighter on a kill. */
  playHitConfirm(fatal = false): void {
    if (!this.canPlay("hit_confirm", 45)) return;
    this.tone({ freq: fatal ? 1400 : 1900, freqEnd: fatal ? 900 : 1500, duration: 0.045, type: "square", gain: 0.035 });
  }

  playKill(pan = 0): void {
    if (!this.canPlay("kill", 60)) return;
    this.tone({ freq: 660, freqEnd: 1320, duration: 0.08, type: "triangle", gain: 0.1, pan });
    this.tone({ freq: 990, freqEnd: 1760, duration: 0.14, type: "sine", gain: 0.09, pan, delay: 0.06 });
    this.noise({ duration: 0.04, gain: 0.03, highpass: 2500, lowpass: 9000, pan, delay: 0.02 });
  }

  playMatchStart(): void {
    if (!this.canPlay("match_start", 500)) return;
    this.tone({ freq: 110, freqEnd: 220, duration: 0.35, type: "sawtooth", gain: 0.09, pan: 0 });
    this.tone({ freq: 220, freqEnd: 440, duration: 0.35, type: "triangle", gain: 0.08, pan: 0, delay: 0.05 });
    this.noise({ duration: 0.25, gain: 0.06, highpass: 300, lowpass: 2000, pan: 0 });
  }

  playMatchEnd(): void {
    if (!this.canPlay("match_end", 500)) return;
    this.tone({ freq: 440, freqEnd: 110, duration: 0.5, type: "sawtooth", gain: 0.08, pan: 0 });
    this.tone({ freq: 330, freqEnd: 82, duration: 0.55, type: "triangle", gain: 0.07, pan: 0, delay: 0.06 });
    this.noise({ duration: 0.2, gain: 0.04, highpass: 200, lowpass: 1500, pan: 0 });
  }

  setContainmentHum(strength: number): void {
    if (this.muted) {
      this.stopHum();
      return;
    }
    this.ensure();
    const ctx = this.ctx;
    const dest = this.destination();
    if (!ctx || !dest) return;
    const level = clamp(strength, 0, 1);
    if (level <= 0.01) {
      this.stopHum();
      return;
    }
    if (!this.humOsc || !this.humGain) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 82;
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(dest);
      osc.start();
      this.humOsc = osc;
      this.humGain = gain;
    }
    const t = ctx.currentTime;
    this.humGain.gain.setTargetAtTime(level * 0.035, t, 0.08);
    this.humOsc.frequency.setTargetAtTime(78 + level * 24, t, 0.1);
  }

  private stopHum(): void {
    if (!this.ctx || !this.humGain) return;
    const t = this.ctx.currentTime;
    this.humGain.gain.setTargetAtTime(0.0001, t, 0.05);
  }

  private stopLoops(): void {
    this.stopHum();
  }
}

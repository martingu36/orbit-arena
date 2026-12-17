import { Container, Graphics, Text } from "pixi.js";

type Particle = {
  g: Container;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  drag: number;
  spin: number;
  gravity: number;
  shrink: boolean;
  blendAdd: boolean;
};

export type ShakeRequest = {
  strength: number;
  duration: number;
};

export class FxSystem {
  readonly container = new Container();
  readonly screenOverlay = new Graphics();
  private readonly particlesLayer = new Container();
  private readonly flashLayer = new Container();
  private readonly particles: Particle[] = [];
  private shakeTime = 0;
  private shakeDuration = 0;
  private shakeStrength = 0;
  private shakeX = 0;
  private shakeY = 0;

  constructor() {
    this.container.addChild(this.particlesLayer, this.flashLayer);
    this.container.eventMode = "none";
    this.flashLayer.blendMode = "add";
    this.screenOverlay.blendMode = "add";
    this.screenOverlay.eventMode = "none";
  }

  get offsetX(): number {
    return this.shakeX;
  }
  get offsetY(): number {
    return this.shakeY;
  }

  shake(strength: number, duration = 0.22): void {
    const s = Math.max(0, strength);
    if (s <= 0) return;
    // keep stronger shake dominant
    if (s >= this.shakeStrength || this.shakeTime <= 0) {
      this.shakeStrength = s;
      this.shakeDuration = Math.max(this.shakeDuration, duration);
      this.shakeTime = Math.max(this.shakeTime, duration);
    } else {
      this.shakeStrength += s * 0.35;
      this.shakeTime = Math.max(this.shakeTime, duration * 0.6);
      this.shakeDuration = Math.max(this.shakeDuration, this.shakeTime);
    }
  }

  update(deltaSeconds: number, _timeSeconds: number): void {
    this.updateShake(deltaSeconds);
    this.updateParticles(deltaSeconds);
  }

  private updateShake(deltaSeconds: number): void {
    if (this.shakeTime <= 0) {
      this.shakeX = 0;
      this.shakeY = 0;
      this.shakeStrength = 0;
      this.shakeDuration = 0;
      return;
    }
    this.shakeTime -= deltaSeconds;
    const t = Math.max(0, this.shakeTime / Math.max(0.001, this.shakeDuration));
    const amt = this.shakeStrength * t * t;
    this.shakeX = (Math.random() * 2 - 1) * amt;
    this.shakeY = (Math.random() * 2 - 1) * amt;
  }

  private updateParticles(deltaSeconds: number): void {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i]!;
      p.life -= deltaSeconds;
      if (p.life <= 0) {
        p.g.removeFromParent();
        p.g.destroy();
        this.particles.splice(i, 1);
        continue;
      }
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vy += p.gravity * deltaSeconds;
      p.g.x += p.vx * deltaSeconds;
      p.g.y += p.vy * deltaSeconds;
      p.g.rotation += p.spin * deltaSeconds;
      const t = Math.max(0, p.life / p.maxLife);
      p.g.alpha = t;
      if (p.shrink) {
        const s = 0.35 + t * 0.75;
        p.g.scale.set(s);
      }
    }
  }

  private pushParticle(g: Container, opts: Omit<Particle, "g">): void {
    this.particlesLayer.addChild(g);
    this.particles.push({ g, ...opts });
    // cap
    if (this.particles.length > 900) {
      const old = this.particles.shift();
      if (old) {
        old.g.removeFromParent();
        old.g.destroy();
      }
    }
  }

  spawnMuzzleFlash(x: number, y: number, angle: number, color: number): void {
    const g = new Graphics();
    const len = 18 + Math.random() * 10;
    const spread = 0.35;
    g.moveTo(0, 0)
      .lineTo(Math.cos(-spread) * len, Math.sin(-spread) * len)
      .lineTo(Math.cos(spread) * len, Math.sin(spread) * len)
      .closePath()
      .fill({ color: 0xffffff, alpha: 0.95 });
    g.circle(0, 0, 5).fill({ color, alpha: 0.9 });
    g.position.set(x, y);
    g.rotation = angle;
    g.blendMode = "add";
    this.pushParticle(g, {
      vx: Math.cos(angle) * 40,
      vy: Math.sin(angle) * 40,
      life: 0.07,
      maxLife: 0.07,
      drag: 0.9,
      spin: 0,
      gravity: 0,
      shrink: true,
      blendAdd: true,
    });
  }

  spawnProjectileTrail(x: number, y: number, vx: number, vy: number, color: number, radius: number): void {
    const g = new Graphics();
    const r = Math.max(1.5, radius * 0.7);
    g.circle(0, 0, r).fill({ color, alpha: 0.55 });
    g.circle(0, 0, r * 0.45).fill({ color: 0xffffff, alpha: 0.6 });
    g.position.set(x, y);
    g.blendMode = "add";
    this.pushParticle(g, {
      vx: -vx * 0.02 + (Math.random() - 0.5) * 8,
      vy: -vy * 0.02 + (Math.random() - 0.5) * 8,
      life: 0.18 + Math.random() * 0.1,
      maxLife: 0.28,
      drag: 0.92,
      spin: 0,
      gravity: 0,
      shrink: true,
      blendAdd: true,
    });
  }

  spawnImpactSparks(x: number, y: number, color: number, count: number, power: number): void {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = (0.25 + Math.random()) * power;
      const g = new Graphics();
      const len = 3 + Math.random() * 5;
      g.roundRect(-len * 0.5, -0.8, len, 1.6, 0.8).fill({ color: i % 2 === 0 ? 0xffffff : color, alpha: 1 });
      g.position.set(x, y);
      g.rotation = a;
      g.blendMode = "add";
      this.pushParticle(g, {
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 0.18 + Math.random() * 0.25,
        maxLife: 0.43,
        drag: 0.9,
        spin: (Math.random() - 0.5) * 6,
        gravity: 120,
        shrink: true,
        blendAdd: true,
      });
    }
  }

  spawnExplosion(x: number, y: number, color: number, radius: number): void {
    // flash
    const flash = new Graphics();
    flash.circle(0, 0, radius * 0.9).fill({ color: 0xffffff, alpha: 0.9 });
    flash.circle(0, 0, radius * 1.4).fill({ color, alpha: 0.45 });
    flash.position.set(x, y);
    flash.blendMode = "add";
    this.pushParticle(flash, {
      vx: 0,
      vy: 0,
      life: 0.14,
      maxLife: 0.14,
      drag: 1,
      spin: 0,
      gravity: 0,
      shrink: true,
      blendAdd: true,
    });

    // shock ring
    const ring = new Graphics();
    ring.circle(0, 0, radius * 0.7).stroke({ width: 3, color: 0xffffff, alpha: 0.9 });
    ring.circle(0, 0, radius * 0.95).stroke({ width: 2, color, alpha: 0.8 });
    ring.position.set(x, y);
    ring.blendMode = "add";
    this.pushParticle(ring, {
      vx: 0,
      vy: 0,
      life: 0.35,
      maxLife: 0.35,
      drag: 1,
      spin: 0,
      gravity: 0,
      shrink: false,
      blendAdd: true,
    });

    // debris
    for (let i = 0; i < 18; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const speed = (30 + Math.random() * 220) * (0.6 + radius / 120);
      const g = new Graphics();
      g.circle(0, 0, 1.5 + Math.random() * 2.5).fill({ color: i % 3 === 0 ? 0xfff2b3 : color, alpha: 1 });
      g.position.set(x + Math.cos(a) * Math.random() * 8, y + Math.sin(a) * Math.random() * 8);
      g.blendMode = "add";
      this.pushParticle(g, {
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: 0.28 + Math.random() * 0.35,
        maxLife: 0.63,
        drag: 0.86,
        spin: 0,
        gravity: 40,
        shrink: true,
        blendAdd: true,
      });
    }

    // smoke puff
    for (let i = 0; i < 6; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const g = new Graphics();
      const r = radius * (0.18 + Math.random() * 0.18);
      g.circle(0, 0, r).fill({ color: 0x3a3f47, alpha: 0.55 });
      g.position.set(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
      g.blendMode = "normal";
      this.pushParticle(g, {
        vx: Math.cos(a) * (10 + Math.random() * 30),
        vy: Math.sin(a) * (10 + Math.random() * 30) - 18,
        life: 0.6 + Math.random() * 0.35,
        maxLife: 0.95,
        drag: 0.96,
        spin: 0,
        gravity: -10,
        shrink: false,
        blendAdd: false,
      });
    }
  }

  spawnSmoke(x: number, y: number, scale = 1): void {
    const g = new Graphics();
    const r = (4 + Math.random() * 6) * scale;
    g.circle(0, 0, r).fill({ color: 0x2a2f36, alpha: 0.38 });
    g.circle(-r * 0.3, -r * 0.2, r * 0.65).fill({ color: 0x454b54, alpha: 0.22 });
    g.position.set(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6);
    this.pushParticle(g, {
      vx: (Math.random() - 0.5) * 18,
      vy: -18 - Math.random() * 22,
      life: 0.7 + Math.random() * 0.5,
      maxLife: 1.2,
      drag: 0.98,
      spin: (Math.random() - 0.5) * 0.8,
      gravity: -8,
      shrink: false,
      blendAdd: false,
    });
  }

  /** Floating damage number above a target the local player hit. */
  spawnDamageNumber(x: number, y: number, amount: number, fatal: boolean): void {
    const text = new Text({
      text: String(amount),
      style: {
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: fatal ? 22 : 15 + Math.min(7, amount / 10),
        fontWeight: "900",
        fill: fatal ? 0xffd166 : 0xffffff,
        stroke: { color: 0x0b1020, width: 4 },
      },
    });
    text.anchor.set(0.5);
    text.position.set(x + (Math.random() * 2 - 1) * 14, y - 26);
    this.pushParticle(text, {
      vx: (Math.random() * 2 - 1) * 30,
      vy: -95,
      life: fatal ? 0.9 : 0.65,
      maxLife: fatal ? 0.9 : 0.65,
      drag: 0.92,
      spin: 0,
      gravity: 0,
      shrink: false,
      blendAdd: false,
    });
  }

  /** Hit-confirm cross drawn on the target. */
  spawnHitMarker(x: number, y: number, fatal: boolean): void {
    const g = new Graphics();
    const r0 = 9;
    const r1 = fatal ? 20 : 15;
    for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0).lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    }
    g.stroke({ width: fatal ? 3.5 : 2.5, color: fatal ? 0xff5d5d : 0xffffff, alpha: 0.95 });
    g.position.set(x, y);
    this.flashLayer.addChild(g);
    this.particles.push({ g, vx: 0, vy: 0, life: 0.18, maxLife: 0.18, drag: 1, spin: 0, gravity: 0, shrink: false, blendAdd: true });
  }

  spawnHitPulse(x: number, y: number, color: number, radius: number): void {
    const g = new Graphics();
    g.circle(0, 0, radius).stroke({ width: 2, color, alpha: 0.9 });
    g.position.set(x, y);
    g.blendMode = "add";
    this.pushParticle(g, {
      vx: 0,
      vy: 0,
      life: 0.16,
      maxLife: 0.16,
      drag: 1,
      spin: 0,
      gravity: 0,
      shrink: false,
      blendAdd: true,
    });
  }

  /** Broadcast show: spotlight flashes during last 15 seconds. */
  setFinalSeconds(active: boolean, width: number, height: number, timeSeconds: number): void {
    this.screenOverlay.clear();
    if (!active) {
      return;
    }
    const pulse = (Math.sin(timeSeconds * 6) + 1) * 0.5;
    const pulse2 = (Math.sin(timeSeconds * 6 + Math.PI * 0.7) + 1) * 0.5;
    const alpha = 0.03 + pulse * 0.05;
    const alpha2 = 0.02 + pulse2 * 0.04;
    const w = width;
    const h = height;
    this.screenOverlay
      .poly([0, 0, w * 0.32, 0, w * 0.05, h, 0, h])
      .fill({ color: 0xfff0c2, alpha })
      .poly([w, 0, w, h, w * 0.95, h, w * 0.68, 0])
      .fill({ color: 0x8fe9ff, alpha: alpha2 });
    this.screenOverlay.rect(0, 0, w, 10).fill({ color: 0xff4d6d, alpha: 0.04 + pulse2 * 0.08 });
    this.screenOverlay.rect(0, h - 10, w, 10).fill({ color: 0xff4d6d, alpha: 0.03 + pulse * 0.07 });
  }

  clearOverlay(): void {
    this.screenOverlay.clear();
  }
}

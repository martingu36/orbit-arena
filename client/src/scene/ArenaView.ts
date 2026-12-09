import { Container, Graphics } from "pixi.js";
import { ARENA } from "shared";
import { COLORS } from "./palette";

const TAU = Math.PI * 2;

interface ImpactFlash {
  angle: number;
  life: number;
  maxLife: number;
  strength: number;
}

export class ArenaView {
  readonly container = new Container();
  private readonly ring = new Graphics();
  private impacts: ImpactFlash[] = [];

  constructor() {
    const floor = new Graphics();
    this.drawFloor(floor);
    this.ring.blendMode = "add";
    this.container.addChild(floor, this.ring);
    this.container.eventMode = "none";
  }

  pulseImpact(angle: number, strength = 1): void {
    if (this.impacts.length >= 20) {
      this.impacts.shift();
    }
    this.impacts.push({
      angle,
      life: 0.5,
      maxLife: 0.5,
      strength,
    });
  }

  update(deltaSeconds: number, timeSeconds: number): void {
    for (const impact of this.impacts) {
      impact.life -= deltaSeconds;
    }
    this.impacts = this.impacts.filter((impact) => impact.life > 0);

    this.drawContainmentRing(timeSeconds);
  }

  private drawFloor(g: Graphics): void {
    const outerRadius = ARENA.radius + ARENA.wallThickness;
    const innerRadius = ARENA.radius - ARENA.floorInset;

    g.circle(0, 0, outerRadius).fill(0x101722);
    g.circle(0, 0, outerRadius).stroke({
      width: 3,
      color: 0x060a10,
      alpha: 0.9,
    });
    g.circle(0, 0, ARENA.radius + 9).fill(0x172230);
    g.circle(0, 0, ARENA.radius).fill(COLORS.floor);
    g.circle(0, 0, innerRadius).fill(COLORS.floorInner);
    g.circle(0, 0, innerRadius).stroke({
      width: 5,
      color: 0x1b2430,
      alpha: 0.9,
    });

    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * TAU;
      const startRadius = ARENA.radius * 0.3;
      g.moveTo(
        Math.cos(angle) * startRadius,
        Math.sin(angle) * startRadius,
      )
        .lineTo(Math.cos(angle) * innerRadius, Math.sin(angle) * innerRadius)
        .stroke({ width: 1.5, color: COLORS.floorLine, alpha: 0.16 });
    }

    const octagonRadius = ARENA.radius * 0.8;
    const octagon = this.polygonPoints(octagonRadius, 8, Math.PI / 8);
    g.poly(octagon, true)
      .stroke({ width: 7, color: COLORS.tactical, alpha: 0.1 })
      .poly(octagon, true)
      .stroke({ width: 2, color: COLORS.tactical, alpha: 0.24 });

    const innerOctagon = this.polygonPoints(ARENA.radius * 0.46, 8, Math.PI / 8);
    g.poly(innerOctagon, true).stroke({
      width: 2,
      color: COLORS.floorLine,
      alpha: 0.25,
    });

    g.circle(0, 0, ARENA.radius * 0.31).stroke({
      width: 3,
      color: COLORS.containment,
      alpha: 0.16,
    });
    g.circle(0, 0, ARENA.radius * 0.08).stroke({
      width: 4,
      color: COLORS.containmentWarm,
      alpha: 0.2,
    });
    g.circle(0, 0, 8).fill({ color: COLORS.tactical, alpha: 0.18 });

    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * TAU + Math.PI / 4;
      this.prepareArc(
        g,
        ARENA.radius * 0.66,
        angle - 0.24,
        angle + 0.24,
      );
      g.stroke({
        width: 16,
        color: i % 2 === 0 ? COLORS.containment : COLORS.containmentWarm,
        alpha: 0.08,
      });
    }

    for (let i = 0; i < 36; i += 1) {
      const angle = (i / 36) * TAU;
      const radius = ARENA.radius + ARENA.wallThickness * 0.46;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      g.circle(x, y, 3.4).fill({ color: 0x070c12, alpha: 0.9 });
      g.circle(x, y, 1.4).fill({ color: 0x4a5f76, alpha: 0.55 });
    }
  }

  private drawContainmentRing(timeSeconds: number): void {
    const ring = this.ring;
    const pulse = 0.62 + Math.sin(timeSeconds * 2.4) * 0.1;

    ring.clear();
    ring.circle(0, 0, ARENA.radius + 22).stroke({
      width: 30,
      color: COLORS.containment,
      alpha: 0.035,
    });
    ring.circle(0, 0, ARENA.radius + 8).stroke({
      width: 9,
      color: COLORS.containment,
      alpha: 0.12 * pulse,
    });

    for (let i = 0; i < 48; i += 1) {
      const start = (i / 48) * TAU;
      const end = start + (TAU / 48) * 0.58;
      this.prepareArc(ring, ARENA.radius + 1, start, end);
      ring.stroke({
        width: 3,
        color: COLORS.containment,
        alpha: (i % 2 === 0 ? 0.52 : 0.24) * pulse,
      });
    }

    for (const impact of this.impacts) {
      const life = Math.max(0, impact.life / impact.maxLife);
      const span = 0.1 + impact.strength * 0.14;
      const radius = ARENA.radius + 2;

      this.prepareArc(
        ring,
        radius + 20,
        impact.angle - span,
        impact.angle + span,
      );
      ring.stroke({
        width: 30 + 34 * life * impact.strength,
        color: COLORS.containment,
        alpha: 0.16 * life,
      });
      this.prepareArc(ring, radius, impact.angle - span, impact.angle + span);
      ring.stroke({
        width: 6 + 16 * life * impact.strength,
        color: COLORS.white,
        alpha: 0.7 * life,
      });
    }
  }

  private prepareArc(
    g: Graphics,
    radius: number,
    startAngle: number,
    endAngle: number,
  ): void {
    g.moveTo(
      Math.cos(startAngle) * radius,
      Math.sin(startAngle) * radius,
    );
    g.arc(0, 0, radius, startAngle, endAngle);
  }

  private polygonPoints(
    radius: number,
    sides: number,
    rotation: number,
  ): number[] {
    const points: number[] = [];
    for (let i = 0; i < sides; i += 1) {
      const angle = rotation + (i / sides) * TAU;
      points.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    return points;
  }
}

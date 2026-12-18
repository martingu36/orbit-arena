import { DestructibleKind } from "../enums.js";
import { ARENA } from "./arena.js";

/**
 * Deterministic arena layout. The server builds its colliders from these
 * placements and the client draws them from the same functions, so what a
 * player sees is exactly what blocks movement and shots.
 *
 * Geometry (8 spawn pads every 45° on the spawn ring, starting at the top):
 * - 6 pillars on an inner ring and 8 on an outer ring (between the pads) give
 *   cover all the way from the spawn ring to the centre.
 * - 4 inner crates guard the central fight, 6 sit on a mid ring and 8 on an
 *   outer ring between the pads, so respawning pilots find loot nearby.
 * - 4 plasma barrels near the centre and 4 more out between the pads.
 * `layout.test.ts` checks nothing overlaps and everything is inside the wall.
 */

export interface ArenaPoint {
  readonly x: number;
  readonly y: number;
}

export interface SpawnPoint extends ArenaPoint {
  /** Facing angle (radians) toward the arena centre. */
  readonly facingAngle: number;
}

export interface DestructiblePlacement extends ArenaPoint {
  readonly kind: DestructibleKind;
}

export interface LayoutRing {
  readonly radius: number;
  readonly count: number;
  /** Angle of the first element in radians (0 = +x, clockwise on screen). */
  readonly angleOffset: number;
}

export const ARENA_LAYOUT = {
  pillarRings: [
    { radius: 520, count: 6, angleOffset: Math.PI / 6 },
    { radius: 860, count: 8, angleOffset: Math.PI / 8 },
  ] as readonly LayoutRing[],
  crateRings: [
    { radius: 300, count: 4, angleOffset: 0 },
    { radius: 700, count: 6, angleOffset: 0 },
    { radius: 1200, count: 8, angleOffset: Math.PI / 8 },
  ] as readonly LayoutRing[],
  barrelRings: [
    { radius: 430, count: 4, angleOffset: Math.PI / 4 },
    { radius: 1010, count: 4, angleOffset: Math.PI / 4 + Math.PI / 16 },
  ] as readonly LayoutRing[],
  /** Spawn pads start at the top of the arena and go clockwise. */
  spawnAngleOffset: -Math.PI / 2,
} as const;

function ringPoints(ring: LayoutRing): ArenaPoint[] {
  const points: ArenaPoint[] = [];
  for (let i = 0; i < ring.count; i += 1) {
    const angle = ring.angleOffset + (i / ring.count) * Math.PI * 2;
    points.push({ x: Math.cos(angle) * ring.radius, y: Math.sin(angle) * ring.radius });
  }
  return points;
}

const PILLARS: readonly ArenaPoint[] = Object.freeze(ARENA_LAYOUT.pillarRings.flatMap(ringPoints));

const DESTRUCTIBLES: readonly DestructiblePlacement[] = Object.freeze([
  ...ARENA_LAYOUT.crateRings
    .flatMap(ringPoints)
    .map((p) => ({ kind: DestructibleKind.SupplyCrate, ...p })),
  ...ARENA_LAYOUT.barrelRings
    .flatMap(ringPoints)
    .map((p) => ({ kind: DestructibleKind.PlasmaBarrel, ...p })),
]);

/** Indestructible pillar centres (radius `ARENA_CONTENT.pillarRadius`). */
export function pillarPositions(): readonly ArenaPoint[] {
  return PILLARS;
}

/** Initial supply crates and plasma barrels. */
export function destructiblePlacements(): readonly DestructiblePlacement[] {
  return DESTRUCTIBLES;
}

/** Evenly spaced spawn pads on `ARENA.spawnRadius`, all facing the centre. */
export function spawnPoints(count: number): readonly SpawnPoint[] {
  const slots = Math.max(1, Math.floor(count));
  const points: SpawnPoint[] = [];
  for (let i = 0; i < slots; i += 1) {
    const angle = ARENA_LAYOUT.spawnAngleOffset + (i / slots) * Math.PI * 2;
    const x = Math.cos(angle) * ARENA.spawnRadius;
    const y = Math.sin(angle) * ARENA.spawnRadius;
    points.push({ x, y, facingAngle: Math.atan2(-y, -x) });
  }
  return points;
}

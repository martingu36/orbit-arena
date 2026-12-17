import assert from "node:assert/strict";
import test from "node:test";
import {
  ARENA,
  ARENA_CONTENT,
  CHASSIS_STATS,
  DESTRUCTIBLE_STATS,
  MODE_RULES,
  ALL_GAME_MODES,
  DestructibleKind,
  destructiblePlacements,
  pillarPositions,
  spawnPoints,
} from "shared";

interface Circle {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

const largestChassisRadius = Math.max(...Object.values(CHASSIS_STATS).map((s) => s.radius));
const maxPlayers = Math.max(...ALL_GAME_MODES.map((m) => MODE_RULES[m].maxPlayers));

function layoutCircles(): Circle[] {
  const circles: Circle[] = [];
  pillarPositions().forEach((p, i) =>
    circles.push({ label: `pillar${i}`, x: p.x, y: p.y, r: ARENA_CONTENT.pillarRadius }),
  );
  destructiblePlacements().forEach((d, i) =>
    circles.push({ label: `destructible${i}`, x: d.x, y: d.y, r: DESTRUCTIBLE_STATS[d.kind].radius }),
  );
  spawnPoints(maxPlayers).forEach((s, i) =>
    circles.push({ label: `spawn${i}`, x: s.x, y: s.y, r: largestChassisRadius }),
  );
  return circles;
}

test("arena layout: every placement is fully inside the containment wall", () => {
  for (const c of layoutCircles()) {
    assert.ok(Math.hypot(c.x, c.y) + c.r < ARENA.radius, `${c.label} crosses the wall`);
  }
});

test("arena layout: placements leave a chassis-wide gap between each other", () => {
  const circles = layoutCircles();
  const gap = largestChassisRadius;
  for (let i = 0; i < circles.length; i += 1) {
    for (let j = i + 1; j < circles.length; j += 1) {
      const a = circles[i]!;
      const b = circles[j]!;
      const clearance = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
      assert.ok(clearance >= gap, `${a.label} and ${b.label} only ${clearance.toFixed(1)}u apart`);
    }
  }
});

test("arena layout: spawn pads face the arena centre", () => {
  for (const s of spawnPoints(maxPlayers)) {
    const towardCentre = Math.atan2(-s.y, -s.x);
    assert.ok(Math.abs(Math.sin(s.facingAngle - towardCentre)) < 1e-9);
  }
});

test("arena layout: placement counts match ARENA_CONTENT", () => {
  const placements = destructiblePlacements();
  assert.equal(pillarPositions().length, ARENA_CONTENT.indestructiblePillars);
  assert.equal(placements.filter((p) => p.kind === DestructibleKind.SupplyCrate).length, ARENA_CONTENT.supplyCrates);
  assert.equal(placements.filter((p) => p.kind === DestructibleKind.PlasmaBarrel).length, ARENA_CONTENT.plasmaBarrels);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  ARENA,
  BOT_CONFIG,
  ChassisId,
  DestructibleKind,
  PickupKind,
  PowerUpId,
  TeamId,
  WEAPON_STATS,
  WeaponId,
  pillarPositions,
} from "shared";
import { BotBrain, hasLineOfSight } from "../BotBrain.js";
import type { BotActorView, BotWorldView } from "../BotBrain.js";

const DT = 0.05;

function actor(overrides: Partial<BotActorView> & { id: string }): BotActorView {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    team: TeamId.None,
    chassis: ChassisId.Standard,
    isAlive: true,
    connected: true,
    health: 100,
    maxHealth: 100,
    equippedWeapon: WeaponId.BasePistol,
    weaponHeat: 0,
    overheated: false,
    skillCooldownSeconds: 0,
    ...overrides,
  };
}

function world(players: BotActorView[], extra: Partial<BotWorldView> = {}): BotWorldView {
  return {
    teamMode: false,
    weaponPickupsUseful: true,
    players,
    projectiles: [],
    destructibles: [],
    pickups: [],
    ...extra,
  };
}

/** Deterministic RNG so aim noise / strafe timing are reproducible. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function run(brain: BotBrain, view: BotWorldView, seconds: number) {
  let input = brain.decide(view, DT);
  for (let t = DT; t < seconds; t += DT) input = brain.decide(view, DT);
  return input;
}

function angleError(a: number, b: number): number {
  const d = Math.abs(((a - b) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
  return d;
}

// The +x axis is a clear lane: pillars sit on a 360 ring at π/6 + k·π/3.
const SELF = { x: 100, y: 0 };
const ENEMY = { x: 500, y: 0 };

test("bot acquires a visible enemy, turns toward it and fires once reaction time passes", () => {
  const brain = new BotBrain("bot", seeded(1));
  const view = world([actor({ id: "bot", ...SELF }), actor({ id: "enemy", ...ENEMY })]);

  const first = brain.decide(view, DT);
  assert.equal(first.isFiring, false, "no instant reaction shot");

  const later = run(brain, view, 1.0);
  const ideal = Math.atan2(ENEMY.y - SELF.y, ENEMY.x - SELF.x);
  assert.ok(angleError(later.aimAngle, ideal) <= BOT_CONFIG.fireConeRadians, "aim converged");
  assert.equal(later.isFiring, true);
});

test("bot leads a moving target", () => {
  const brain = new BotBrain("bot", () => 0.5); // zero aim noise
  const enemy = actor({ id: "enemy", ...ENEMY, vx: 0, vy: 250 });
  const input = run(brain, world([actor({ id: "bot", ...SELF }), enemy]), 1.0);
  const direct = Math.atan2(ENEMY.y - SELF.y, ENEMY.x - SELF.x);
  // Target moves +y, so the shot must be aimed ahead of it.
  assert.ok(input.aimAngle > direct + 0.05, `aim ${input.aimAngle} should lead ${direct}`);
  const t = (ENEMY.x - SELF.x) / WEAPON_STATS[WeaponId.BasePistol].projectileSpeed;
  const perfect = Math.atan2(250 * t * BOT_CONFIG.leadAccuracy, ENEMY.x - SELF.x);
  assert.ok(angleError(input.aimAngle, perfect) < 0.05);
});

test("bot holds fire without line of sight (pillar in the way)", () => {
  const pillar = pillarPositions()[0]!;
  const dir = { x: pillar.x / Math.hypot(pillar.x, pillar.y), y: pillar.y / Math.hypot(pillar.x, pillar.y) };
  const self = actor({ id: "bot", x: dir.x * 200, y: dir.y * 200 });
  const enemy = actor({ id: "enemy", x: dir.x * 520, y: dir.y * 520 });
  assert.equal(hasLineOfSight(self, enemy, [{ ...pillar, r: 42 }]), false);

  const brain = new BotBrain("bot", seeded(2));
  const view = world([self, enemy]);
  for (let t = 0; t < 1.5; t += DT) {
    assert.equal(brain.decide(view, DT).isFiring, false);
  }
});

test("bot moves away from the containment wall", () => {
  const brain = new BotBrain("bot", seeded(3));
  const edge = ARENA.radius - 30;
  const input = run(brain, world([actor({ id: "bot", x: edge, y: 0 })]), 0.3);
  assert.ok(input.moveX < -0.3, `should steer inward, got ${input.moveX}`);
});

test("bot keeps its distance with a sniper and closes in with a shotgun", () => {
  const sniper = run(
    new BotBrain("bot", seeded(4)),
    world([actor({ id: "bot", ...SELF, equippedWeapon: WeaponId.SniperRifle }), actor({ id: "enemy", ...ENEMY })]),
    0.5,
  );
  assert.ok(sniper.moveX < 0, "sniper backs off from a 400u target");

  const shotgun = run(
    new BotBrain("bot", seeded(4)),
    world([actor({ id: "bot", ...SELF, equippedWeapon: WeaponId.Shotgun }), actor({ id: "enemy", ...ENEMY })]),
    0.5,
  );
  assert.ok(shotgun.moveX > 0, "shotgun closes in on a 400u target");
});

test("laser bot vents heat instead of overheating", () => {
  const brain = new BotBrain("bot", () => 0.5);
  const enemyNear = actor({ id: "enemy", x: 300, y: 0 });
  const hot = actor({ id: "bot", ...SELF, equippedWeapon: WeaponId.LaserCannon, weaponHeat: 90 });
  assert.equal(run(brain, world([hot, enemyNear]), 1.0).isFiring, false, "stops near max heat");
  const warm = actor({ id: "bot", ...SELF, equippedWeapon: WeaponId.LaserCannon, weaponHeat: 60 });
  assert.equal(brain.decide(world([warm, enemyNear]), DT).isFiring, false, "hysteresis: still venting");
  const cool = actor({ id: "bot", ...SELF, equippedWeapon: WeaponId.LaserCannon, weaponHeat: 20 });
  assert.equal(brain.decide(world([cool, enemyNear]), DT).isFiring, true, "resumes once cooled");
});

test("hurt bot without enemies goes for a repair pickup", () => {
  const brain = new BotBrain("bot", seeded(5));
  const input = run(
    brain,
    world([actor({ id: "bot", ...SELF, health: 30 })], {
      pickups: [{ kind: PickupKind.PowerUp, itemId: PowerUpId.Repair, x: 100, y: -300, isActive: true }],
    }),
    0.3,
  );
  assert.ok(input.moveY < -0.5, `heads to the repair, got ${input.moveY}`);
});

test("bot shoots a barrel when an enemy stands next to it", () => {
  const barrel = { kind: DestructibleKind.PlasmaBarrel, x: 500, y: 0, radius: 24, isAlive: true };
  const enemy = actor({ id: "enemy", x: 520, y: 60 });
  const brain = new BotBrain("bot", () => 0.5);
  const input = run(brain, world([actor({ id: "bot", ...SELF }), enemy], { destructibles: [barrel] }), 1.0);
  const toBarrel = Math.atan2(barrel.y - SELF.y, barrel.x - SELF.x);
  assert.ok(angleError(input.aimAngle, toBarrel) < 0.05, "aims at the barrel, not the enemy");
});

test("TDM bot ignores teammates", () => {
  const brain = new BotBrain("bot", seeded(6));
  const input = run(
    brain,
    world(
      [actor({ id: "bot", ...SELF, team: TeamId.Blue }), actor({ id: "mate", ...ENEMY, team: TeamId.Blue })],
      { teamMode: true },
    ),
    1.0,
  );
  assert.equal(input.isFiring, false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARENA,
  BASE_PISTOL,
  CHASSIS_STATS,
  ChassisId,
  ProjectileKind,
  TeamId,
  WeaponId,
} from "shared";
import type { DamageEvent, PlayerInput } from "shared";
import { createPhysicsWorld } from "../physics-world.js";

const TICK_SECONDS = 1 / 60;

function makeInput(
  seq: number,
  moveX: number,
  moveY: number,
  aimAngle: number,
  isFiring = false,
): PlayerInput {
  return { seq, moveX, moveY, aimAngle, isFiring, useSkill: false };
}

test("heavy chassis knockback pushes a scout harder than the scout pushes back", async () => {
  const world = await createPhysicsWorld();
  try {
    world.addPlayer({
      id: "heavy",
      chassis: ChassisId.Heavy,
      team: TeamId.None,
      x: -260,
      y: 0,
      facingAngle: 0,
    });
    world.addPlayer({
      id: "scout",
      chassis: ChassisId.Scout,
      team: TeamId.None,
      x: 260,
      y: 0,
      facingAngle: Math.PI,
    });

    let seq = 0;
    for (let tick = 0; tick < 20; tick += 1) {
      seq += 1;
      world.queueInput("heavy", makeInput(seq, 1, 0, 0));
      seq += 1;
      world.queueInput("scout", makeInput(seq, -1, 0, Math.PI));
      world.tick(TICK_SECONDS);
    }

    seq += 1;
    world.queueInput("heavy", makeInput(seq, 0, 0, 0));
    seq += 1;
    world.queueInput("scout", makeInput(seq, 0, 0, Math.PI));

    let heavyVelocityX = 0;
    let scoutVelocityX = 0;
    let collided = false;

    for (let tick = 0; tick < 200; tick += 1) {
      world.tick(TICK_SECONDS);
      const heavy = world.getPlayerSnapshot("heavy");
      const scout = world.getPlayerSnapshot("scout");
      assert.ok(heavy);
      assert.ok(scout);
      heavyVelocityX = heavy.velocity.x;
      scoutVelocityX = scout.velocity.x;

      if (heavyVelocityX < 0 && scoutVelocityX > 0) {
        collided = true;
        break;
      }
    }

    assert.equal(collided, true, "the two chassis should collide after gaining speed");
    assert.ok(
      Math.abs(scoutVelocityX) > Math.abs(heavyVelocityX),
      `scout knockback ${scoutVelocityX} should exceed heavy knockback ${heavyVelocityX}`,
    );

    const heavy = world.getPlayerSnapshot("heavy");
    const scout = world.getPlayerSnapshot("scout");
    assert.equal(heavy?.chassis, ChassisId.Heavy);
    assert.equal(scout?.chassis, ChassisId.Scout);
    assert.ok(
      CHASSIS_STATS[ChassisId.Heavy].mass > CHASSIS_STATS[ChassisId.Scout].mass,
    );
  } finally {
    world.dispose();
  }
});

test("base pistol projectile removes exactly its damage from the target", async () => {
  const world = await createPhysicsWorld();
  try {
    world.addPlayer({
      id: "shooter",
      chassis: ChassisId.Standard,
      team: TeamId.None,
      x: -200,
      y: 0,
      facingAngle: 0,
    });
    world.addPlayer({
      id: "target",
      chassis: ChassisId.Standard,
      team: TeamId.None,
      x: 0,
      y: 0,
      facingAngle: Math.PI,
    });

    world.spawnProjectile({
      ownerId: "shooter",
      weapon: WeaponId.BasePistol,
      kind: ProjectileKind.Bullet,
      origin: { x: -200, y: 0 },
      direction: { x: 1, y: 0 },
      speed: BASE_PISTOL.projectileSpeed,
      damage: BASE_PISTOL.damage,
      radius: BASE_PISTOL.projectileRadius,
      lifetimeSeconds: BASE_PISTOL.projectileLifetimeSeconds,
      explosive: BASE_PISTOL.explosive,
      explosionRadius: BASE_PISTOL.explosionRadius,
      explosionDamage: BASE_PISTOL.explosionDamage,
      bounces: BASE_PISTOL.bounces,
      pierceDestructibles: BASE_PISTOL.pierceDestructibles,
    });

    const damageEvents: DamageEvent[] = [];
    for (let tick = 0; tick < 40; tick += 1) {
      const result = world.tick(TICK_SECONDS);
      damageEvents.push(...result.damageEvents);
    }

    const target = world.getPlayerSnapshot("target");
    assert.ok(target);
    const expectedHealth =
      CHASSIS_STATS[ChassisId.Standard].maxHealth - BASE_PISTOL.damage;
    assert.equal(target.health, expectedHealth);
    assert.equal(target.isAlive, true);

    const hit = damageEvents.find(
      (event) => event.targetPlayerId === "target",
    );
    assert.ok(hit);
    assert.equal(hit.amount, BASE_PISTOL.damage);
    assert.equal(hit.weapon, WeaponId.BasePistol);
    assert.equal(hit.sourcePlayerId, "shooter");
  } finally {
    world.dispose();
  }
});

test("the circular containment wall bounces a chassis that hits it", async () => {
  const world = await createPhysicsWorld();
  try {
    world.addPlayer({
      id: "runner",
      chassis: ChassisId.Standard,
      team: TeamId.None,
      x: ARENA.radius - 100,
      y: 0,
      facingAngle: 0,
    });

    let maxRadius = 0;
    let bounced = false;

    for (let tick = 0; tick < 160; tick += 1) {
      world.queueInput("runner", makeInput(tick + 1, 1, 0, 0));
      world.tick(TICK_SECONDS);
      const runner = world.getPlayerSnapshot("runner");
      assert.ok(runner);
      maxRadius = Math.max(
        maxRadius,
        Math.hypot(runner.position.x, runner.position.y),
      );
      if (runner.velocity.x < 0) {
        bounced = true;
      }
    }

    const radius = CHASSIS_STATS[ChassisId.Standard].radius;
    assert.equal(bounced, true, "the containment wall should reverse outward velocity");
    assert.ok(
      maxRadius <= ARENA.radius - radius + 5,
      `chassis escaped the arena boundary at radius ${maxRadius}`,
    );
  } finally {
    world.dispose();
  }
});

test("base pistol applies recoil and respects its fire-rate cooldown", async () => {
  const world = await createPhysicsWorld();
  try {
    world.addPlayer({
      id: "shooter",
      chassis: ChassisId.Standard,
      team: TeamId.None,
      x: 0,
      y: 0,
      facingAngle: 0,
    });

    world.queueInput("shooter", makeInput(1, 0, 0, 0, true));
    world.tick(TICK_SECONDS);

    const afterFirstShot = world.getPlayerSnapshot("shooter");
    assert.ok(afterFirstShot);
    assert.equal(world.projectileCount, 1);
    assert.ok(
      afterFirstShot.velocity.x < 0,
      `recoil should push the chassis opposite the shot, got ${afterFirstShot.velocity.x}`,
    );

    world.tick(TICK_SECONDS);
    assert.equal(world.projectileCount, 1);

    for (let tick = 0; tick < 30; tick += 1) {
      world.tick(TICK_SECONDS);
    }
    assert.ok(
      world.projectileCount >= 2,
      `expected a second shot after the cooldown, got ${world.projectileCount}`,
    );
  } finally {
    world.dispose();
  }
});

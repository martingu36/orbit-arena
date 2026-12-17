import { env, stderr } from "node:process";
import type { IPhysicsWorld } from "shared";
import { PhysicsWorld } from "../physics/index.js";
import { BasicPhysicsWorld } from "./BasicPhysicsWorld.js";

/**
 * Creates the room physics world.
 *
 * Prefers the headless Rapier 2D world and awaits its asynchronous WASM
 * initialization (`RAPIER.init()`) so that the simulation cannot step before
 * the physics backend is ready.
 *
 * If Rapier cannot be initialized, the room falls back to the simplified
 * `BasicPhysicsWorld` so it can still boot. That fallback simulates different
 * physics, so it is always logged, and it is refused outright when
 * `ORBIT_REQUIRE_RAPIER=1` (set by the QA harness, recommended in production).
 */
export async function createPhysicsWorld(): Promise<IPhysicsWorld> {
  try {
    return await PhysicsWorld.create();
  } catch (error) {
    const reason = error instanceof Error ? (error.stack ?? error.message) : String(error);
    if (env["ORBIT_REQUIRE_RAPIER"] === "1") {
      throw new Error(`Rapier 2D failed to initialize and ORBIT_REQUIRE_RAPIER=1: ${reason}`);
    }
    stderr.write(
      `[orbit-arena] WARNING: Rapier 2D failed to initialize; falling back to BasicPhysicsWorld ` +
        `(simplified physics, behaviour will differ). Cause: ${reason}\n`,
    );
    return new BasicPhysicsWorld();
  }
}

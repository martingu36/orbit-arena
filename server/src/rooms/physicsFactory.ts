import type { IPhysicsWorld } from "shared";
import { PhysicsWorld } from "../physics/index.js";
import { BasicPhysicsWorld } from "./BasicPhysicsWorld.js";

/**
 * Creates the room physics world.
 *
 * Prefers the headless Rapier 2D world and awaits its asynchronous WASM
 * initialization (`RAPIER.init()`) so that the simulation cannot step before
 * the physics backend is ready. If Rapier cannot be initialized in the current
 * environment, falls back to the room-owned deterministic slice implementation
 * so the room can still boot.
 */
export async function createPhysicsWorld(): Promise<IPhysicsWorld> {
  try {
    return await PhysicsWorld.create();
  } catch {
    return new BasicPhysicsWorld();
  }
}

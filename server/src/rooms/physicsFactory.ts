import { createRequire } from "node:module";
import type { IPhysicsWorld } from "shared";
import { BasicPhysicsWorld } from "./BasicPhysicsWorld.js";

declare const __filename: string;

const requireFromHere = createRequire(__filename);

interface PhysicsWorldConstructor {
  new (): unknown;
  readonly create?: () => unknown | Promise<unknown>;
}

interface PhysicsWorldModule {
  readonly createPhysicsWorld?: () => unknown | Promise<unknown>;
  readonly PhysicsWorld?: PhysicsWorldConstructor;
  readonly default?: unknown | Promise<unknown>;
}

/**
 * Resolves the dedicated physics world when `/server/src/physics` exports one,
 * otherwise falls back to the room-owned deterministic slice implementation.
 *
 * Accepted exports (any one):
 * - `createPhysicsWorld(): IPhysicsWorld | Promise<IPhysicsWorld>`
 * - `class PhysicsWorld implements IPhysicsWorld` (optional static `create()`)
 * - default export shaped like an `IPhysicsWorld`
 */
export async function createPhysicsWorld(): Promise<IPhysicsWorld> {
  const candidates = [
    "../physics",
    "../physics/index.js",
    "../physics/index",
  ];

  for (const candidate of candidates) {
    try {
      const module = requireFromHere(candidate) as PhysicsWorldModule;
      let exported: unknown;

      if (typeof module.createPhysicsWorld === "function") {
        exported = await module.createPhysicsWorld();
      } else if (typeof module.PhysicsWorld === "function") {
        exported =
          typeof module.PhysicsWorld.create === "function"
            ? await module.PhysicsWorld.create()
            : new module.PhysicsWorld();
      } else {
        exported = await module.default;
      }

      if (isPhysicsWorld(exported)) {
        return exported;
      }
    } catch {
      // Module not present yet or missing a compatible export. Try the next.
    }
  }

  return new BasicPhysicsWorld();
}

function isPhysicsWorld(value: unknown): value is IPhysicsWorld {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const candidate = value as Partial<IPhysicsWorld>;

  return (
    typeof candidate.addPlayer === "function" &&
    typeof candidate.removePlayer === "function" &&
    typeof candidate.queueInput === "function" &&
    typeof candidate.tick === "function" &&
    typeof candidate.getPlayerSnapshot === "function" &&
    typeof candidate.getPlayerSnapshots === "function" &&
    typeof candidate.dispose === "function"
  );
}

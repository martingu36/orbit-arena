import { createPhysicsWorld } from "./src/physics/physics-world.js";
import { ChassisId, TeamId } from "../shared/src/enums.js";
const TICK_SECONDS = 1 / 60;
function makeInput(seq, moveX, moveY, aimAngle, isFiring = false) { return { seq, moveX, moveY, aimAngle, isFiring, useSkill: false }; }
const world = await createPhysicsWorld();
world.addPlayer({ id: "shooter", chassis: ChassisId.Standard, team: TeamId.None, x: 0, y: 0, facingAngle: 0 });
world.queueInput("shooter", makeInput(1, 0, 0, 0, true));
world.tick(TICK_SECONDS);
console.log("count", world.projectileCount);
// access internal state via any
const p = world.players.get("shooter");
console.log("cd", p.fireCooldownSeconds, "lastSeq", p.lastInputSeq, "hasInput", !!p.input);
for (let i = 0; i < 25; i++) {
    world.queueInput("shooter", makeInput(2 + i, 0, 0, 0, true));
    world.tick(TICK_SECONDS);
    if (i < 3 || i % 5 === 0)
        console.log("i", i, "count", world.projectileCount, "cd", p.fireCooldownSeconds.toFixed(4));
}
console.log("final count", world.projectileCount);
world.dispose();
//# sourceMappingURL=_dbg2.mjs.map
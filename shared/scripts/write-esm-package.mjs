// Marks the ESM build directory as ESM so Node treats its `.js` files as
// modules, while the package root keeps `"type": "commonjs"` for the CJS build.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(here, "../dist/esm/package.json");

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify({ type: "module" }, null, 2)}\n`);

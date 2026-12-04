# ORBIT ARENA — Multi-Agent Delegation & Execution Plan

## Core Architectural Principle
Work is divided strictly by **monorepo boundaries and interface contracts**, not by end-to-end features. To prevent client/server desynchronization in a server-authoritative Colyseus + Rapier 2D architecture, all agents revolve around `/shared` as the single source of truth.

---

## Global Rules (Mandatory for All Agents)
1. **Strict File Ownership:** An agent may ONLY create or modify files inside its assigned directory. If a change in `/shared` is required, the agent must stop and request a contract update from the **Orchestrator**.
2. **Branch Isolation:** Each agent operates in its own Git branch or worktree. Only the **Orchestrator** merges branches into `main`.
3. **No Hardcoded Magic Numbers:** All stats, speeds, cooldowns, health values, and arena dimensions must be imported from `/shared`.
4. **Living Contract Log:** Any schema or interface change must be documented in `CONTRACTS.md` at the root of the repository.
5. **Vertical Slice First:** Do not implement the entire weapon/mode catalog on the first pass. Build the **Vertical Slice** first (Standard chassis, Base Pistol, FFA mode, 2 connected clients, smooth interpolation, minimal HUD), verify end-to-end execution, and then expand in parallel.

---

## Phase 1: Architecture & Blocking Contracts (Sequential)

### 1. Orchestrator (System Architect)
* **Owned Paths:** Root configuration (`package.json`, `tsconfig.json`, `CONTRACTS.md`, `AGENTS.md`).
* **Context Needed:** Full `Context (AI).md` document.
* **Responsibilities:**
  * Does **not** write gameplay, physics, or UI code.
  * Initializes the monorepo workspace (`/shared`, `/server`, `/client`).
  * Assigns scoped tasks, reviews pull requests, merges branches, and resolves conflicts.
  * Sole authority allowed to approve modifications to `/shared` after Phase 1.

### 2. Contracts & Shared State Agent (Blocking — Runs First & Alone)
* **Owned Paths:** `/shared/**`
* **Context Needed:** Sections `1`, `4`, `5.2`, `8.1`, `8.2`, `8.3` of `Context (AI).md`.
* **Deliverables:**
  * TypeScript types and enums for Chassis, Weapons, Power-ups, Game Modes, and Match States.
  * Balancing tables and constants (all `[ ]` baseline values from Section 4).
  * Colyseus `@colyseus/schema` state definitions (`GameState`, `PlayerState`, `ProjectileState`, `DestructibleState`).
  * Client-to-Server input payload interface (`moveX`, `moveY`, `aimAngle`, `isFiring`, `useSkill`).
  * Module boundary interfaces (e.g., `IPhysicsWorld` methods exposed to game mode handlers).
* **Acceptance Criteria:**
  * `npm run build` in `/shared` compiles with zero TypeScript errors.
  * No gameplay constants remain undefined; all `[ ]` values are exported as typed constants.
  * `CONTRACTS.md` is populated with the initial Colyseus schema and input protocol.

---

## Phase 2: Core Implementation (Parallel Execution)
*Prerequisite: Phase 1 is merged and locked.*

### 3. Physics & Combat Agent
* **Owned Paths:** `/server/physics/**`
* **Context Needed:** Sections `3`, `4`, `8.2` + `/shared` contracts.
* **Deliverables:**
  * Rapier 2D deterministic world initialization at `[20–30 ticks/s]`.
  * Circular containment arena wall with bounce physics for robots and grenades.
  * Static indestructible pillars and destructible supply crates / explosive plasma barrels.
  * Circular rigid-body movement (`WASD` acceleration, inertia, mass-based knockback on collision).
  * Socket mounting system (front, sides, rear), firearm recoil impulses, projectile ballistics, area explosions, and power-up effects.
* **Acceptance Criteria:**
  * Unit test verifies that a collision between `Heavy` (mass `1.8`) and `Scout` (mass `0.7`) applies proportionally higher knockback to `Scout`.
  * Firing `Shotgun` or `Sniper Rifle` applies an opposite velocity impulse to the firing chassis.
  * Destroying a plasma barrel deals radial damage and pushes nearby rigid bodies.

### 4. Rooms & Game Modes Agent
* **Owned Paths:** `/server/rooms/**`, `/server/modes/**`, `/server/index.ts`
* **Context Needed:** Sections `2.3`, `5`, `8.1`, `8.2` + `/shared` contracts.
* **Deliverables:**
  * Colyseus room lifecycle (`onCreate`, `onJoin`, `onLeave`, `onDispose`), matchmaking (Quick Match), and private room codes.
  * Input queue ingestion forwarding validated inputs to `/server/physics`.
  * Game mode rule engines: **FFA**, **TDM** (Blue vs. Red, friendly fire disabled), and **Gun Game** (sequential weapon progression on kill).
  * Scoring system (kills, assists, barrel damage, kill streaks) and win conditions (score limit or `00:00` timer).
  * Edge-case handlers: 10s forfeit countdown in 1v1, 3s grace period + item drop in >2 player lobbies, and 3-step tie-breaker / 30s Sudden Death.
* **Acceptance Criteria:**
  * Server starts cleanly and accepts WebSocket connections on the configured port.
  * In a simulated 1v1 match, disconnecting 1 client triggers a 10-second timer and awards victory by forfeit if not reconnected.
  * In Gun Game, scoring a kill immediately mutates the player's equipped weapon to the next tier in the sequence.

### 5. Rendering & Scene Agent
* **Owned Paths:** `/client/scene/**`, `/client/network/**`
* **Context Needed:** Sections `3.1`, `7.1`, `8.2` + `/shared` contracts.
* **Deliverables:**
  * PixiJS 60+ FPS application setup and Colyseus client state listener.
  * Input capture (`WASD` + mouse cursor angle + click/skill triggers) throttled to server tick rate.
  * Entity interpolation buffer for smooth remote player and projectile movement between server snapshots.
  * Dynamic top-down camera centered on local player with cursor-aim offset.
  * Visual layers: outer deep-space parallax background, steel-gray octagonal arena floor, luminous containment ring (flashes on impact), and modular Orbiters with visible socket attachments.
* **Acceptance Criteria:**
  * Two browser tabs connected to the local server render each other's movement smoothly without rubber-banding at 20Hz server tick rate.
  * Moving the mouse shifts the camera slightly toward the cursor while keeping the player visible.
  * Chassis sockets visually display the currently equipped weapon.

### 6. UI & HUD Agent
* **Owned Paths:** `/client/ui/**`, `/client/index.html`, `/client/styles/**`
* **Context Needed:** Sections `6`, `7.1`, `8.1` + `/shared` contracts.
* **Deliverables:**
  * Tailwind CSS menu overlays following the Section 6.1 navigation flow: Landing (Nickname + Chassis selector) → Mode Selection (Quick Match / Private Room Code) → Waiting Lobby → Results & Podium Screen (K/D/A, Rematch, Exit).
  * Non-obstructive in-game HUD (Section 6.2):
    * Top-center `MM:SS` timer (pulses red under 15s).
    * Bottom-left detailed health/shield bar + world-space health arc around local Orbiter.
    * Top-right compact Top 3–5 Mini-Leaderboard (`K`, `D`, `Score`).
    * Radial directional enemy sensor indicators pointing to off-screen rivals (scaled by proximity).
    * Bottom-center equipped sockets, cooldowns, and Gun Game progression bar.
    * Top-left 3-second auto-fading Kill Feed.
* **Acceptance Criteria:**
  * Full navigation loop from Landing → Lobby → Match → Podium → Rematch works without page reloads.
  * Directional enemy arrows accurately point toward off-camera opponent coordinates and scale opacity/size as distance decreases.

---

## Phase 3: Integration, Verification & Polish (Sequential)
*Prerequisite: Phase 2 branches merged by Orchestrator.*

### 7. Integration & Headless QA Bot Agent
* **Owned Paths:** `/tests/**` (and cross-repo bugfix PRs approved by Orchestrator).
* **Context Needed:** Full `Context (AI).md` + `CONTRACTS.md`.
* **Responsibilities:**
  * Connect `/client` and `/server` end-to-end and resolve schema/import mismatches.
  * Write headless Colyseus SDK bot scripts that simulate 2 to 8 concurrent players sending randomized movement/aim/fire inputs.
  * Run automated stress and edge-case tests (1v1 disconnect forfeit, 8-player FFA tie-breaker, Sudden Death trigger).
  * Tune `[ ]` constants in `/shared` based on simulated match telemetry (average TTK, match duration).

### 8. Game Juice & SFX Polish Agent
* **Owned Paths:** `/client/audio/**`, `/client/scene/effects/**`
* **Context Needed:** Section `7.2` of `Context (AI).md`.
* **Responsibilities:**
  * Add white hit-flashes, projectile trails, metallic collision sparks, <30% HP dark smoke particles, and explosion screen-shake.
  * Integrate Web Audio / Howler.js SFX: punchy gunfire, metallic chassis impacts, containment barrier hum, match horn, and kill chimes.
# ORBIT ARENA — Build Prompt for AI Agents

## 1. Role and Objective

You are a team of senior game developers building **Orbit Arena**, a fast-paced, top-down, multiplayer PvP arena shooter that runs in the browser. You control a modular spherical robot and fight other players inside a circular space arena.

Implement the game described below using the specified tech stack and monorepo structure. Treat this document as the single source of truth. Values in square brackets `[ ]` are **balancing baselines**: put them in the shared configuration files so they can be tuned without touching game logic.

**Deliverable:** a playable, server-authoritative multiplayer web game with lobby, matches, HUD, results screen, and all systems below.

---

## 2. Game Overview

### 2.1 Identity
- **Title:** Orbit Arena
- **Concept:** Fast-paced top-down PvP arena shooter where you control a modular spherical robot.
- **Genre:** Arena Shooter / PvP Brawler
- **Platform:** PC, Web (browser)
- **References:**
  - *Gunball: Emperor's Revenge* — spherical chassis, collision physics, attachable weapon slots
  - *Boxhead* — fast action waves, explosive crates/barrels, weapons that scale with kill streaks
  - *The Walking Dead: Aftermath* — tactical tension, cover and environment management, weighty sense of impact
  - *Krunker.io* — short, frictionless instant matches, fluid movement, fast modes such as Gun Game, clean HUD

### 2.2 Setting and Lore
- **The Tournament:** Orbit Arena is the most-watched robot combat show in low orbit. Engineers and pilots remotely control spherical combat drones (*Orbiters*) in a no-rules, UFC-style league.
- **The Stage:** Matches take place in **The Ring**, a circular platform suspended in outer space, surrounded by an energy containment barrier and broadcast spotlights.
- **Tone:** Futuristic, competitive extreme sport. Not a dark war: a high-tension televised show where every elimination, explosion, and kill streak is built for spectacle.

### 2.3 Game Loop
- **Micro-loop (seconds):** Move and position (using inertia and cover) → Aim and shoot/ram → Destroy blocks or eliminate rivals → Pick up orbs/supply crates → Instantly unlock or upgrade the equipped weapon.
- **Macro-loop (full match, 3–5 minutes):** Enter the web lobby (direct link or quick matchmaking) → Pick base chassis and game mode → Fight in the arena, accumulating kills, points, and temporary in-match upgrades → Podium and stats screen (K/D/A, score) → Instant rematch in the same lobby or switch mode.

---

## 3. Mechanics and Systems (Core Gameplay)

### 3.1 Controls, Camera, and Movement Physics
- **Perspective and camera:** Pure top-down view (2D) with a dynamic camera centered on the player and a slight offset toward the cursor position to extend the field of view while aiming.
- **Movement and aiming:** Independent keyboard movement (`WASD`) and continuous aiming toward the mouse position.
- **Collision physics:** Circular rigid bodies with mass, acceleration, and inertia. Colliding with another robot applies real knockback based on each chassis's mass and relative velocity.

### 3.2 Socket System and Combat
- Each chassis has visible attachment points around its perimeter (front, sides, rear) where primary weapons, secondary weapons, or passive modules (directional shields, thrusters, melee saws) are mounted.
- Firearm **recoil** applies an opposite physical impulse to the chassis, enabling tactical movement maneuvers.

### 3.3 Environment and Interaction
- **Arena geometry (circular coliseum):** The map is circular, with its perimeter bounded by a **force-field containment wall** that bounces both robots and certain projectiles (grenades). This prevents leaving the map and encourages clashes in the center.
- **Destructible blocks (supply crates and plasma barrels):** Dropped into the coliseum as part of the show. They have their own health; when broken they drop random weapons or power-ups. Barrels explode, dealing area damage and pushing nearby robots.
- **Indestructible blocks (pillars and tactical cover):** Metal structures anchored to the platform floor that block line of sight and shots.

---

## 4. Entities and Balancing (Data & Stats)

> Values in `[ ]` are baselines to tune before generating the configuration files. Implement them as constants in `/shared`.

### 4.1 Base Chassis

| Chassis ID | Role | HP | Max Speed | Mass (Knockback) | Sockets | Passive / Trait |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Standard** | Balanced | `[100]` | `[250]` | `[1.0]` | `[1 Front, 2 Side]` | Balanced stats |
| **Scout / Speed** | Agile | `[75]` | `[340]` | `[0.7]` | `[1 Front, 1 Rear]` | Higher acceleration and short dash |
| **Heavy / Tank** | Tank | `[160]` | `[180]` | `[1.8]` | `[2 Front, 2 Side]` | High durability and ramming impact |

### 4.2 Weapons and Modules Catalog

| Weapon ID | Category | Damage / Impact | Fire Rate (shots/s) | Recoil | Special Mechanic |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Base Pistol** | Ballistic | `[15]` | `[3.0]` | `[Low]` | Infinite ammo, high accuracy |
| **Shotgun** | Ballistic | `[10 x 5]` | `[1.1]` | `[High]` | Cone spread, pushes target back |
| **Machine Gun** | Ballistic | `[8]` | `[8.5]` | `[Medium]` | High suppression, slight spread |
| **Sniper Rifle** | Ballistic | `[65]` | `[0.7]` | `[High]` | Ultra-fast projectile, pierces crates |
| **Missile Launcher** | Explosive | `[55 area]` | `[0.8]` | `[Medium]` | Radial damage and area knockback |
| **Grenade Launcher** | Explosive | `[45 area]` | `[1.0]` | `[Low]` | Projectile bounces off walls before detonating |
| **Laser Cannon** | Special | `[4 / tick]` | `[Continuous]` | `[None]` | Instant beam, overheating |
| **Circular Saw** | Melee | `[25 / contact]` | `[Continuous]` | `[None]` | Mounted on the edge; damage scales with speed |

### 4.3 Power-ups

| Power-up ID | Source | Duration | Exact Effect |
| :--- | :--- | :--- | :--- |
| **Repair** | Crates / Map | Instant | Restores `[35 %]` of max health |
| **Overdrive** | Crates / Map | `[8 s]` | Increases fire rate `[+30 %]` and speed `[+20 %]` |
| **Magnetic Shield** | Crates / Map | `[6 s]` | Absorbs up to `[60 HP]` of frontal/perimeter damage |
| **Multiplier** | Center of map | `[10 s]` | Doubles (`x2`) points earned per kill |

---

## 5. Game Modes and Match Rules

### 5.1 Game Modes
- **Free For All (FFA):** 2 to 8 players. Each kill earns points; the player with the highest score, or the first to reach the kill limit, wins.
- **Team Deathmatch (TDM):** Two teams (Blue vs. Red, 3v3 or 4v4) with friendly fire disabled. The first team to reach the kill or point target wins.
- **Gun Game (Weapon Race):** Everyone starts with the *Base Pistol*. Each kill automatically upgrades the equipped weapon to the next level in a fixed sequence (*Pistol → Shotgun → Machine Gun → Laser → Missile Launcher → Final Saw*). The first player to score a kill with the last weapon wins.

### 5.2 Scoring and Win Condition
- **Points table:**
  - Player elimination: `+100 pts`
  - Kill assist: `+40 pts`
  - Destroying a block/barrel that damages an enemy: `+20 pts`
  - Kill streak (without dying): progressive bonus (`+25 pts` extra per consecutive kill).
- **Win condition:** The match ends when a player or team reaches the **kill/point limit** configured in the room (e.g., 20 kills in FFA, 40 in TDM, or completing the cycle in Gun Game) **OR** when the **timer reaches `00:00`** (e.g., 4 minutes).

### 5.3 Edge Cases

#### Disconnection
- **In a 2-player lobby (1v1):** A **10-second** countdown starts to allow reconnection. If the player does not return, the match ends and the remaining player is declared the winner by forfeit.
- **In a lobby with more than 2 players:**
  - The disconnected robot is removed from the arena after a **3-second** grace period (dropping collected weapons/power-ups) so it does not remain as an immobile target (easy farming).
  - The match continues normally.
  - If disconnections leave **only one active player** (or an empty team in TDM), a **10-second** timer starts; if nobody joins or reconnects, the remaining player/team wins.

#### Tie
If the clock reaches `00:00` with a tie for first place:
1. **First check:** Highest **total accumulated score**.
2. **Second check:** Best **K/D/A** ratio (prioritizing most kills `K`, then fewest deaths `D`, and finally assists `A`).
3. **Third check:** Whoever reached that score first (*timestamp* of the last score-adding action), **or** trigger a **30-second Sudden Death** (first kill wins).

---

## 6. Interface and User Experience (UI / UX)

### 6.1 Navigation Flow
```mermaid
flowchart TD
    A[Start / Web Landing] --> B[Enter Nickname and Choose Base Chassis]
    B --> C{Mode Selection}
    C -->|Quick Match| D[Automatic Matchmaking]
    C -->|Private Room| E[Create / Join via Room Code]
    D --> F[Waiting Lobby / Warm-up]
    E --> F
    F -->|Minimum players reached| G[Active Match in Arena]
    G -->|Time up / Point limit / Forfeit| H[Results and Podium Screen]
    H -->|Rematch| F
    H -->|Exit| A
```

### 6.2 HUD
During a match, show each player the following information **without obstructing the view of the arena**:
- **Remaining match time:** Top center (`MM:SS` format; turns pulsing red in the last 15 seconds).
- **Health (and active shield):** Bar integrated directly below/around the player's robot so the player doesn't look away from combat, plus a detailed bar in the bottom-left corner.
- **Score and kills:** Compact table (*Mini-Leaderboard*, Top 3–5) in the top-right corner with current position, kills (`K`), deaths (`D`), and total score.
- **Enemy sensor (not a minimap):** Dynamic directional indicators (arrows or subtle arcs) on a circular radius around the player or at screen edges, pointing toward nearby off-camera enemies; opacity/size increases with the rival's proximity.
- **Equipped weapon / sockets and cooldown indicator:** Bottom center, showing which weapons/modules are active, ammo or fire cooldown, and progress in *Gun Game*.
- **Kill feed:** Brief notifications in the top-left corner (`[Player A] 🔫 [Player B]`) that disappear after 3 seconds.

---

## 7. Art Direction and Audio (Aesthetics)

### 7.1 Visual Style and Color Palette
- **Art style:** Clean, high-contrast vector aesthetic (inspired by modern Flash / polished `.io` games) with the identity of a **futuristic sports arena**. Well-defined geometric shapes, with weapons mounted in sockets clearly distinguishable.
- **Visual layer separation (Arena vs. Space):**
  - *Outer background (Space):* Beyond the circular edge of the coliseum, deep space (dark bluish black with faint stars and subtle nebulae, with a slight parallax effect as the camera moves) to reinforce the feeling of height and orbital isolation.
  - *Coliseum floor (Platform):* Metal plating in steel gray and slate blue tones with **geometric quadrilateral/octagon markings** (worn white or yellow tactical lines, central combat circle, and illuminated spawn zones).
  - *Coliseum perimeter:* Thick industrial border with a luminous containment ring (cyan or amber) that flashes where a robot or projectile hits.
  - *Players (Orbiters):* Vibrant team/racing-stable colors (golden yellow/cyan for the local player; crimson reds, oranges, or violets for rivals) with dark metallic details on the sockets.

### 7.2 Visual Feedback (Game Juice) and Sound Design (SFX)
- **Visual:** White flash (*hit-flash*) on taking damage, light trails on projectiles, intense metallic sparks on chassis-vs-chassis collisions (*BattleBots* style), dark smoke when health drops below 30 %, and subtle *screen shake* on explosions.
- **Show atmosphere:** Camera drones briefly floating at the edges, or spotlight flashes in the final seconds of a match.
- **Audio (SFX):** Punchy gunshots, deep metallic impact when robots collide or hit the containment wall, electric hum of the energy barrier, assault horn blast at match start and end, and an audio confirmation on scoring a kill (*kill chime*).

---

## 8. Technical Architecture (Tech Spec)

### 8.1 Tech Stack

| **Layer** | **Technology** | **Role in the System** |
| --- | --- | --- |
| **Language** | TypeScript | Shared code (`shared/`) for types, constants, and balancing |
| **Rendering (Client)** | PixiJS | 2D drawing at 60+ FPS, particles, interpolation, and camera |
| **Authoritative Server** | Colyseus (Node.js) | Room management, matchmaking, delta-synchronized state |
| **2D Physics (Server)** | Rapier 2D | Deterministic rigid-body simulation, collisions, and projectiles |
| **Interface / Menus** | HTML + CSS + Tailwind | Landing, chassis selector, overlaid HUD, and podium screen |

### 8.2 Synchronization Rules
- **Authoritative server:** The client sends **only inputs** (`moveX`, `moveY`, `aimAngle`, `isFiring`, `useSkill`). The server simulates physics at `[20–30 ticks/s]` and broadcasts the state.
- **Client interpolation:** PixiJS rendering interpolates other players' positions between server packets to guarantee smooth movement without jumps.

### 8.3 Recommended Monorepo Structure
- `/shared`: TypeScript types, weapon/chassis enums, and balancing tables (Section 4).
- `/server`: Colyseus rooms, Rapier 2D physics world, and game mode logic.
- `/client`: PixiJS scene, particle system/HUD, and Tailwind menus.

---

## 9. Working Instructions for the Agents

1. **Start with `/shared`.** Define all types, enums, and balancing constants (Section 4) before writing any server or client code. No gameplay number may be hardcoded outside `/shared`.
2. **Build the server first.** Implement the Colyseus room, Rapier 2D world (circular arena wall, pillars, crates, barrels), chassis physics, sockets, weapons, power-ups, and game modes (Section 5), including disconnection and tie edge cases.
3. **Then the client.** Implement the PixiJS scene (arena, space background with parallax, Orbiters, projectiles, particles, camera with cursor offset), input sending, and interpolation.
4. **Then the UI.** Build the landing page, nickname and chassis selection, mode selection, lobby, HUD (Section 6.2), and results/podium screen following the navigation flow in Section 6.1.
5. **Finish with polish.** Add game juice and SFX (Section 7.2).
6. **Never trust the client.** All damage, collisions, scoring, and win conditions are resolved on the server.
7. **Work incrementally.** Deliver each stage in a runnable state, and document any assumption you make where this specification is ambiguous.

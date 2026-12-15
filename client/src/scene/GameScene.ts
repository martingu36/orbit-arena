import { Application, Container, Graphics, Text } from "pixi.js";
import type { Ticker } from "pixi.js";
import {
  ARENA,
  ARENA_CONTENT,
  INPUT_RATE_HZ,
  MATCH_CONFIG,
  clamp,
  normalizeAngle,
  type GameState,
} from "shared";
import type { GameClient } from "../network/GameClient";
import {
  InputController,
  type PointerPosition,
} from "../network/InputController";
import { ArenaView } from "./ArenaView";
import { DestructibleView } from "./DestructibleView";
import { SnapshotBuffer } from "./Interpolation";
import { OrbiterView } from "./OrbiterView";
import { PickupView } from "./PickupView";
import { ProjectileView } from "./ProjectileView";
import { SpaceBackground } from "./SpaceBackground";
import { COLORS } from "./palette";

const CAMERA_LERP = 7;
const CAMERA_CURSOR_OFFSET = 0.22;
const CAMERA_MAX_OFFSET = 180;
const PROJECTILE_DELAY_MS = Math.min(MATCH_CONFIG.interpolationDelayMs, 50);
const TAU = Math.PI * 2;

export interface GameSceneOptions {
  host: HTMLElement;
  client: GameClient;
}

export class GameScene {
  private readonly app: Application;
  private readonly client: GameClient;
  private readonly input: InputController;
  private readonly space = new SpaceBackground();
  private readonly arena = new ArenaView();
  private readonly world = new Container();
  private readonly pillarsLayer = new Container();
  private readonly pickupsLayer = new Container();
  private readonly destructiblesLayer = new Container();
  private readonly projectilesLayer = new Container();
  private readonly playersLayer = new Container();
  private readonly statusText: Text;

  private readonly playerViews = new Map<string, OrbiterView>();
  private readonly playerBuffers = new Map<string, SnapshotBuffer>();
  private readonly projectileViews = new Map<string, ProjectileView>();
  private readonly projectileBuffers = new Map<string, SnapshotBuffer>();
  private readonly destructibleViews = new Map<string, DestructibleView>();
  private readonly pickupViews = new Map<string, PickupView>();
  private readonly impactCooldowns = new Map<string, number>();
  private readonly unsubscribes: Array<() => void> = [];

  private cameraX = 0;
  private cameraY = 0;
  private timeSeconds = 0;
  private inputAccumulator = 0;
  private lastLocalAim = 0;
  private receivedFirstState = false;
  private statusTimer = 0;

  private constructor(app: Application, client: GameClient) {
    this.app = app;
    this.client = client;

    this.pillarsLayer.zIndex = 1;
    this.pickupsLayer.zIndex = 2;
    this.destructiblesLayer.zIndex = 3;
    this.projectilesLayer.zIndex = 4;
    this.playersLayer.zIndex = 5;
    this.world.sortableChildren = true;
    this.world.addChild(
      this.arena.container,
      this.pillarsLayer,
      this.pickupsLayer,
      this.destructiblesLayer,
      this.projectilesLayer,
      this.playersLayer,
    );
    this.buildPillars();

    this.space.container.zIndex = 0;
    this.world.zIndex = 1;
    this.app.stage.addChild(this.space.container, this.world);

    this.statusText = new Text({
      text: "",
      style: {
        fontFamily: "ui-monospace, Consolas, monospace",
        fontSize: 13,
        fontWeight: "600",
        letterSpacing: 3,
        fill: COLORS.containment,
      },
    });
    this.statusText.anchor.set(0.5, 0);
    this.statusText.alpha = 0;
    this.app.stage.addChild(this.statusText);

    this.input = new InputController(app.canvas);
    this.unsubscribes.push(
      client.onStateChange((state) => {
        this.syncState(state);
      }),
      client.onLeave((code, reason) => {
        this.setStatus(
          reason ? `LINK LOST (${code}): ${reason}` : `LINK LOST (${code})`,
          8,
        );
      }),
      client.onError((message) => {
        this.setStatus(`LINK ERROR: ${message}`, 8);
      }),
    );

    this.app.ticker.add(this.handleTick);
    this.setStatus("CONNECTING TO ORBIT ARENA", 8);
  }

  static async create(options: GameSceneOptions): Promise<GameScene> {
    const app = new Application();
    await app.init({
      background: COLORS.space,
      antialias: true,
      autoDensity: true,
      resizeTo: window,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    app.canvas.style.display = "block";
    options.host.appendChild(app.canvas);

    return new GameScene(app, options.client);
  }

  setStatus(message: string, seconds = 3): void {
    this.statusText.text = message;
    this.statusText.alpha = 1;
    this.statusTimer = seconds;
  }

  destroy(): void {
    this.app.ticker.remove(this.handleTick);
    this.input.dispose();
    for (const unsubscribe of this.unsubscribes) {
      unsubscribe();
    }
    for (const view of this.playerViews.values()) {
      view.destroy();
    }
    for (const view of this.projectileViews.values()) {
      view.destroy();
    }
    for (const view of this.destructibleViews.values()) {
      view.destroy();
    }
    for (const view of this.pickupViews.values()) {
      view.destroy();
    }
    this.app.destroy(true, true);
  }

  private readonly handleTick = (ticker: Ticker): void => {
    const deltaSeconds = Math.min(ticker.deltaMS / 1000, 0.05);
    this.update(deltaSeconds);
  };

  private syncState(state: GameState): void {
    if (!this.receivedFirstState) {
      this.receivedFirstState = true;
      this.setStatus("ORBIT ARENA ONLINE", 2.2);
    }

    const now = performance.now();
    const seenPlayers = new Set<string>();

    state.players.forEach((player, id) => {
      const isLocal = id === this.client.sessionId;
      let view = this.playerViews.get(id);
      if (!view) {
        view = new OrbiterView(id, isLocal);
        this.playerViews.set(id, view);
        this.playersLayer.addChild(view.container);
      } else {
        view.setLocal(isLocal);
      }

      view.container.zIndex = isLocal ? 20 : 10;
      view.sync(player, this.timeSeconds);

      let buffer = this.playerBuffers.get(id);
      if (!buffer) {
        buffer = new SnapshotBuffer();
        this.playerBuffers.set(id, buffer);
      }
      buffer.push(
        { x: player.x, y: player.y, vx: player.vx, vy: player.vy, angle: player.aimAngle },
        now,
      );

      seenPlayers.add(id);
    });

    for (const [id, view] of this.playerViews) {
      if (!seenPlayers.has(id)) {
        view.destroy();
        this.playerViews.delete(id);
        this.playerBuffers.delete(id);
        this.impactCooldowns.delete(`player:${id}`);
      }
    }

    const seenProjectiles = new Set<string>();
    state.projectiles.forEach((projectile, id) => {
      let view = this.projectileViews.get(id);
      if (!view) {
        view = new ProjectileView();
        this.projectileViews.set(id, view);
        this.projectilesLayer.addChild(view.container);
      }
      view.sync(projectile);

      let buffer = this.projectileBuffers.get(id);
      if (!buffer) {
        buffer = new SnapshotBuffer();
        this.projectileBuffers.set(id, buffer);
      }
      buffer.push(
        {
          x: projectile.x,
          y: projectile.y,
          vx: projectile.vx,
          vy: projectile.vy,
          angle: Math.atan2(projectile.vy, projectile.vx),
        },
        now,
      );
      seenProjectiles.add(id);
    });

    for (const [id, view] of this.projectileViews) {
      if (!seenProjectiles.has(id)) {
        view.destroy();
        this.projectileViews.delete(id);
        this.projectileBuffers.delete(id);
        this.impactCooldowns.delete(`projectile:${id}`);
      }
    }

    const seenDestructibles = new Set<string>();
    state.destructibles.forEach((destructible, id) => {
      let view = this.destructibleViews.get(id);
      if (!view) {
        view = new DestructibleView();
        this.destructibleViews.set(id, view);
        this.destructiblesLayer.addChild(view.container);
      }
      view.sync(destructible);
      seenDestructibles.add(id);
    });
    for (const [id, view] of this.destructibleViews) {
      if (!seenDestructibles.has(id)) {
        view.destroy();
        this.destructibleViews.delete(id);
      }
    }

    const seenPickups = new Set<string>();
    state.pickups?.forEach((pickup, id) => {
      let view = this.pickupViews.get(id);
      if (!view) {
        view = new PickupView();
        this.pickupViews.set(id, view);
        this.pickupsLayer.addChild(view.container);
      }
      view.sync(pickup, this.timeSeconds);
      seenPickups.add(id);
    });
    for (const [id, view] of this.pickupViews) {
      if (!seenPickups.has(id)) {
        view.destroy();
        this.pickupViews.delete(id);
      }
    }
  }

  private update(deltaSeconds: number): void {
    this.timeSeconds += deltaSeconds;
    const now = performance.now();
    const pointer = this.input.getPointer();
    const localView = this.playerViews.get(this.client.sessionId);

    let localAim = this.lastLocalAim;
    if (localView) {
      const worldPointer = this.screenToWorld(pointer.x, pointer.y);
      localAim = normalizeAngle(
        Math.atan2(
          worldPointer.y - localView.container.y,
          worldPointer.x - localView.container.x,
        ),
      );
    }
    this.lastLocalAim = localAim;

    for (const [id, view] of this.playerViews) {
      const buffer = this.playerBuffers.get(id);
      if (!buffer) {
        continue;
      }

      const isLocal = id === this.client.sessionId;
      const sample = isLocal
        ? buffer.last()
        : buffer.sample(now - MATCH_CONFIG.interpolationDelayMs);
      if (!sample) {
        continue;
      }

      view.applyPosition(sample.x, sample.y, deltaSeconds, isLocal);
      view.setAim(isLocal ? localAim : sample.angle);

      const distance = Math.hypot(sample.x, sample.y);
      if (distance > ARENA.radius - view.chassisRadius - 6) {
        this.pulseWallImpact(
          `player:${id}`,
          Math.atan2(sample.y, sample.x),
          0.6,
          now,
          480,
        );
      }
    }

    for (const [id, view] of this.projectileViews) {
      const buffer = this.projectileBuffers.get(id);
      if (!buffer) {
        continue;
      }

      const sample =
        buffer.sample(now - PROJECTILE_DELAY_MS) ?? buffer.last();
      if (!sample) {
        continue;
      }

      view.apply(sample.x, sample.y, sample.vx, sample.vy);

      const distance = Math.hypot(sample.x, sample.y);
      if (distance > ARENA.radius - view.radius - 4) {
        this.pulseWallImpact(
          `projectile:${id}`,
          Math.atan2(sample.y, sample.x),
          0.9,
          now,
          120,
        );
      }
    }

    this.updateCamera(localView, pointer, deltaSeconds);
    this.updateInput(deltaSeconds, localAim);
    this.updateStatus(deltaSeconds);
    this.arena.update(deltaSeconds, this.timeSeconds);

    const screen = this.app.screen;
    this.space.update(this.cameraX, this.cameraY, screen.width, screen.height);
  }

  private updateCamera(
    localView: OrbiterView | undefined,
    pointer: PointerPosition,
    deltaSeconds: number,
  ): void {
    let targetX = 0;
    let targetY = 0;

    if (localView) {
      const worldPointer = this.screenToWorld(pointer.x, pointer.y);
      const offsetX = clamp(
        (worldPointer.x - localView.container.x) * CAMERA_CURSOR_OFFSET,
        -CAMERA_MAX_OFFSET,
        CAMERA_MAX_OFFSET,
      );
      const offsetY = clamp(
        (worldPointer.y - localView.container.y) * CAMERA_CURSOR_OFFSET,
        -CAMERA_MAX_OFFSET,
        CAMERA_MAX_OFFSET,
      );
      targetX = localView.container.x + offsetX;
      targetY = localView.container.y + offsetY;
    }

    const blend = 1 - Math.exp(-CAMERA_LERP * deltaSeconds);
    this.cameraX += (targetX - this.cameraX) * blend;
    this.cameraY += (targetY - this.cameraY) * blend;

    const screen = this.app.screen;
    this.world.position.set(
      screen.width * 0.5 - this.cameraX,
      screen.height * 0.5 - this.cameraY,
    );
  }

  private updateInput(deltaSeconds: number, aimAngle: number): void {
    this.inputAccumulator += deltaSeconds;
    const interval = 1 / INPUT_RATE_HZ;
    let sent = 0;

    while (this.inputAccumulator >= interval && sent < 4) {
      this.inputAccumulator -= interval;
      this.client.sendInput({
        moveX: this.input.getAxes().x,
        moveY: this.input.getAxes().y,
        aimAngle,
        isFiring: this.input.isFiring,
        useSkill: this.input.isUsingSkill,
      });
      sent += 1;
    }
  }

  private updateStatus(deltaSeconds: number): void {
    const screen = this.app.screen;
    this.statusText.position.set(screen.width * 0.5, 24);

    if (this.statusTimer > 0) {
      this.statusTimer -= deltaSeconds;
      this.statusText.alpha = clamp(this.statusTimer * 1.8, 0, 1);
    } else {
      this.statusText.alpha = 0;
    }
  }

  private screenToWorld(x: number, y: number): PointerPosition {
    const scaleX = this.world.scale.x !== 0 ? this.world.scale.x : 1;
    const scaleY = this.world.scale.y !== 0 ? this.world.scale.y : 1;
    return {
      x: (x - this.world.x) / scaleX,
      y: (y - this.world.y) / scaleY,
    };
  }

  private pulseWallImpact(
    key: string,
    angle: number,
    strength: number,
    now: number,
    cooldownMs: number,
  ): void {
    const last = this.impactCooldowns.get(key) ?? -Infinity;
    if (now - last < cooldownMs) {
      return;
    }
    this.impactCooldowns.set(key, now);
    this.arena.pulseImpact(angle, strength);
  }

  private buildPillars(): void {
    const g = new Graphics();
    const count = ARENA_CONTENT.indestructiblePillars;
    const radius = ARENA_CONTENT.pillarRadius;
    const ring = ARENA.radius * 0.42;

    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * TAU - Math.PI / 2;
      const jitter = i % 2 === 0 ? 58 : -58;
      const x = Math.cos(angle) * (ring + jitter);
      const y = Math.sin(angle) * (ring + jitter);
      this.drawPillar(g, x, y, radius);
    }

    this.pillarsLayer.addChild(g);
  }

  private drawPillar(g: Graphics, x: number, y: number, radius: number): void {
    // base shadow
    g.circle(x + 4, y + 5, radius + 4).fill({ color: 0x000000, alpha: 0.22 });
    // outer metal ring
    g.circle(x, y, radius)
      .fill({ color: COLORS.pillarDark, alpha: 1 })
      .stroke({ width: 4, color: 0x9fb2c8, alpha: 0.55 });
    g.circle(x, y, radius * 0.72)
      .fill({ color: COLORS.pillar, alpha: 0.95 })
      .stroke({ width: 2, color: 0xd7e5f4, alpha: 0.2 });
    g.circle(x, y, radius * 0.34)
      .fill({ color: 0x1a232d, alpha: 1 })
      .stroke({ width: 2, color: COLORS.containment, alpha: 0.2 });
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU;
      g.moveTo(x + Math.cos(a) * radius * 0.4, y + Math.sin(a) * radius * 0.4)
        .lineTo(x + Math.cos(a) * radius * 0.68, y + Math.sin(a) * radius * 0.68)
        .stroke({ width: 2, color: 0xc9d7e6, alpha: 0.18 });
    }
    // hazard notch
    g.moveTo(x - radius * 0.25, y)
      .lineTo(x + radius * 0.25, y)
      .stroke({ width: 2, color: COLORS.tactical, alpha: 0.28 });
  }
}

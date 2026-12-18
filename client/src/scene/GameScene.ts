import { Application, Container, Graphics, Text } from "pixi.js";
import { cameraView } from "./viewport";
import type { Ticker } from "pixi.js";
import {
  ARENA,
  ARENA_CONTENT,
  INPUT_RATE_HZ,
  MatchPhase,
  clamp,
  normalizeAngle,
  pillarPositions,
  WeaponId,
  type GameState,
} from "shared";
import type { GameClient } from "../network/GameClient";
import {
  InputController,
  type PointerPosition,
} from "../network/InputController";
import { audioEngine } from "../audio/index";
import type { AudioManager } from "../audio/AudioManager";
import { ArenaView } from "./ArenaView";
import { DestructibleView } from "./DestructibleView";
import { FxSystem } from "./effects/Fx";
import { SnapshotBuffer } from "./Interpolation";
import { LocalPredictor, type Obstacle } from "../network/LocalPredictor";
import { ServerClock } from "../network/ServerClock";
import { OrbiterView } from "./OrbiterView";
import { PickupView } from "./PickupView";
import { ProjectileView } from "./ProjectileView";
import { SpaceBackground } from "./SpaceBackground";
import { COLORS, weaponColor } from "./palette";
import { soundSvg } from "../ui/icons";

const CAMERA_LERP = 7;
const CAMERA_CURSOR_OFFSET = 0.22;
const CAMERA_MAX_OFFSET = 180;
/** Remote projectiles are kept on screen until the render timeline reaches their last snapshot, at most this long. */
const MAX_PROJECTILE_RETIRE_MS = 300;
/**
 * Own shots spawn on the server at the robot's authoritative position, which
 * trails the predicted robot on screen by about one round trip. A new own shot
 * is drawn shifted by that gap (so it leaves the muzzle you see) and the shift
 * bleeds away over this long, while the shot is still near the robot.
 */
const OWN_SHOT_OFFSET_BLEND_MS = 220;
/** Gaps bigger than this are teleports (respawn): no shift. */
const OWN_SHOT_MAX_OFFSET = 160;
const TAU = Math.PI * 2;

export interface GameSceneOptions {
  host: HTMLElement;
  client: GameClient;
}

export class GameScene {
  private readonly app: Application;
  private readonly client: GameClient;
  private readonly input: InputController;
  private readonly audio: AudioManager;
  private readonly space = new SpaceBackground();
  private readonly arena = new ArenaView();
  private readonly world = new Container();
  private readonly pillarsLayer = new Container();
  private readonly pickupsLayer = new Container();
  private readonly destructiblesLayer = new Container();
  private readonly projectilesLayer = new Container();
  private readonly playersLayer = new Container();
  private readonly fx = new FxSystem();
  private readonly statusText: Text;

  private readonly playerViews = new Map<string, OrbiterView>();
  private readonly playerBuffers = new Map<string, SnapshotBuffer>();
  private readonly projectileViews = new Map<string, ProjectileView>();
  private readonly projectileBuffers = new Map<string, SnapshotBuffer>();
  private readonly projectileMeta = new Map<string, { weapon: number; kind: number; radius: number; ownerId: string; lastServerMs: number }>();
  /** Visual spawn correction for own shots (see OWN_SHOT_OFFSET_BLEND_MS). */
  private readonly ownShotOffsets = new Map<string, { dx: number; dy: number; bornMs: number }>();
  /** Remote projectiles that left the state but are still catching up on the delayed timeline. */
  private readonly retiringProjectiles = new Map<string, number>();
  private readonly clock = new ServerClock();
  private readonly predictor = new LocalPredictor();
  private readonly destructibleViews = new Map<string, DestructibleView>();
  private readonly pickupViews = new Map<string, PickupView>();
  private readonly impactCooldowns = new Map<string, number>();
  private readonly playerLastSeen = new Map<string, { health: number; shield: number; fireCooldown: number; isAlive: boolean }>();
  private readonly playerLastVelocity = new Map<string, { vx: number; vy: number }>();
  private readonly destructibleLast = new Map<string, { health: number; isAlive: boolean; kind: number; radius: number }>();
  private readonly pickupActive = new Map<string, boolean>();
  private readonly unsubscribes: Array<() => void> = [];
  private readonly seenFeedIds = new Set<string>();
  private audioButton: HTMLButtonElement | null = null;

  private cameraX = 0;
  private cameraY = 0;
  private cameraTargetX = 0;
  private cameraTargetY = 0;
  private timeSeconds = 0;
  private inputAccumulator = 0;
  private lastLocalAim = 0;
  private receivedFirstState = false;
  private statusTimer = 0;
  private lastPhase: number | null = null;
  private lastTimeRemaining = -1;

  private constructor(app: Application, client: GameClient) {
    this.app = app;
    this.client = client;
    this.audio = audioEngine;

    this.pillarsLayer.zIndex = 1;
    this.pickupsLayer.zIndex = 2;
    this.destructiblesLayer.zIndex = 3;
    this.projectilesLayer.zIndex = 4;
    this.playersLayer.zIndex = 5;
    this.fx.container.zIndex = 6;
    this.world.sortableChildren = true;
    this.world.addChild(
      this.arena.container,
      this.pillarsLayer,
      this.pickupsLayer,
      this.destructiblesLayer,
      this.projectilesLayer,
      this.playersLayer,
      this.fx.container,
    );
    this.buildPillars();

    this.space.container.zIndex = 0;
    this.world.zIndex = 1;
    this.fx.screenOverlay.zIndex = 5;
    this.app.stage.addChild(this.space.container, this.world, this.fx.screenOverlay);

    this.statusText = new Text({
      text: "",
      style: {
        fontFamily: "Barlow Condensed, Arial Narrow, sans-serif",
        fontSize: 16,
        fontWeight: "700",
        letterSpacing: 3,
        fill: COLORS.containment,
      },
    });
    this.statusText.anchor.set(0.5, 0);
    this.statusText.alpha = 0;
    this.app.stage.addChild(this.statusText);

    this.input = new InputController(app.canvas);
    this.createAudioButton();
    this.unsubscribes.push(
      client.onStateChange((state) => {
        this.syncState(state);
      }),
      client.onLeave((code, reason) => {
        this.setStatus(
          reason ? `CONEXIÓN PERDIDA (${code}): ${reason}` : `CONEXIÓN PERDIDA (${code})`,
          8,
        );
      }),
      client.onError((message) => {
        this.setStatus(`ERROR DE CONEXIÓN: ${message}`, 8);
      }),
      client.onHit((message) => {
        for (const hit of message.hits) {
          const view = this.playerViews.get(hit.targetId);
          if (!view) continue;
          this.fx.spawnHitMarker(view.worldX, view.worldY, hit.fatal);
          if (hit.amount > 0) this.fx.spawnDamageNumber(view.worldX, view.worldY, hit.amount, hit.fatal);
          this.audio.playHitConfirm(hit.fatal);
        }
      }),
    );

    this.app.ticker.add(this.handleTick);
    this.setStatus("CONECTANDO CON LA ARENA", 8);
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
    // Pixi measures text once; make sure the bundled display face is ready so
    // the status line is not measured with a fallback font and clipped.
    try {
      await document.fonts.load('700 16px "Barlow Condensed"');
    } catch {
      // Fallback font is fine.
    }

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
    this.predictor.reset();
    this.clock.reset();
    this.removeAudioButton();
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

  toggleAudioMuted(): boolean {
    const muted = this.audio.toggleMuted();
    this.syncAudioButton();
    return muted;
  }

  get audioMuted(): boolean {
    return this.audio.isMuted;
  }

  private createAudioButton(): void {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "orbit-audio-toggle";
    btn.style.position = "fixed";
    btn.style.bottom = "24px";
    btn.style.right = "24px";
    // Below #ui-root (z 10): menus and results cover it; the in-match HUD lets clicks through.
    btn.style.zIndex = "5";
    btn.style.height = "40px";
    btn.style.width = "40px";
    btn.style.padding = "0";
    btn.style.display = "grid";
    btn.style.placeItems = "center";
    btn.style.border = "1px solid #2a3644";
    btn.style.background = "rgba(10, 14, 20, 0.88)";
    btn.style.color = "#c3cdd8";
    btn.style.cursor = "pointer";
    btn.style.pointerEvents = "auto";
    btn.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleAudioMuted();
    });
    document.body.appendChild(btn);
    this.audioButton = btn;
    this.syncAudioButton();
  }

  private syncAudioButton(): void {
    if (!this.audioButton) return;
    const muted = this.audio.isMuted;
    const label = muted ? "Activar el sonido" : "Silenciar el sonido";
    this.audioButton.innerHTML = soundSvg(muted, 20);
    this.audioButton.title = label;
    this.audioButton.setAttribute("aria-label", label);
    this.audioButton.style.color = muted ? "#8b98a8" : "#c3cdd8";
    this.audioButton.setAttribute("aria-pressed", muted ? "false" : "true");
  }

  private removeAudioButton(): void {
    this.audioButton?.remove();
    this.audioButton = null;
  }

  private readonly handleTick = (ticker: Ticker): void => {
    const deltaSeconds = Math.min(ticker.deltaMS / 1000, 0.05);
    this.update(deltaSeconds);
  };

  private syncState(state: GameState): void {
    if (!this.receivedFirstState) {
      this.receivedFirstState = true;
      this.setStatus("ARENA EN LÍNEA", 2.2);
    }

    this.handleMatchAudio(state);
    this.handleKillFeedAudio(state);

    const now = performance.now();
    const serverMs = this.clock.observe(state.tick, now);
    const seenPlayers = new Set<string>();

    // Live crates/barrels block the locally predicted robot too.
    const obstacles: Obstacle[] = [];
    state.destructibles.forEach((d) => {
      if (d.isAlive) obstacles.push({ x: d.x, y: d.y, radius: d.radius });
    });
    this.predictor.setObstacles(obstacles);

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

      if (isLocal) {
        this.predictor.reconcile(player);
      }

      const prev = this.playerLastSeen.get(id);
      // The local player's shots are shown instantly by the predictor.
      const predictedShots = isLocal && this.predictor.active;
      if (prev) {
        if (!predictedShots && prev.fireCooldown <= 0.001 && player.fireCooldownSeconds > prev.fireCooldown + 0.01 && player.isAlive) {
          const pan = this.panFor(player.x);
          const strength = this.proximity(player.x, player.y);
          if (strength > 0.05) this.audio.playWeapon(player.equippedWeapon, pan);
          this.fx.spawnMuzzleFlash(
            player.x + Math.cos(player.aimAngle) * view.chassisRadius * 0.95,
            player.y + Math.sin(player.aimAngle) * view.chassisRadius * 0.95,
            player.aimAngle,
            weaponColor(player.equippedWeapon),
          );
        }
        if (prev.health > player.health || prev.shield > player.shield) {
          if (this.proximity(player.x, player.y) > 0.05) {
            this.audio.playImpactMetal(isLocal ? 0.7 : 0.35, this.panFor(player.x));
          }
          this.fx.spawnHitPulse(player.x, player.y, 0xffffff, view.chassisRadius * 0.9);
        }
      }
      this.playerLastSeen.set(id, {
        health: player.health,
        shield: player.shield,
        fireCooldown: player.fireCooldownSeconds,
        isAlive: player.isAlive,
      });

      let buffer = this.playerBuffers.get(id);
      if (!buffer) {
        buffer = new SnapshotBuffer();
        this.playerBuffers.set(id, buffer);
      }
      buffer.push(
        { x: player.x, y: player.y, vx: player.vx, vy: player.vy, angle: player.aimAngle },
        serverMs,
      );

      seenPlayers.add(id);
    });

    for (const [id, view] of this.playerViews) {
      if (!seenPlayers.has(id)) {
        view.destroy();
        this.playerViews.delete(id);
        this.playerBuffers.delete(id);
        this.impactCooldowns.delete(`player:${id}`);
        this.playerLastSeen.delete(id);
      }
    }

    const seenProjectiles = new Set<string>();
    state.projectiles.forEach((projectile, id) => {
      let view = this.projectileViews.get(id);
      if (!view) {
        view = new ProjectileView();
        this.projectileViews.set(id, view);
        this.projectilesLayer.addChild(view.container);
        if (projectile.ownerId === this.client.sessionId) this.captureOwnShotOffset(id, state);
      }
      view.sync(projectile);
      this.projectileMeta.set(id, {
        weapon: projectile.weapon,
        kind: projectile.kind,
        radius: projectile.radius,
        ownerId: projectile.ownerId,
        lastServerMs: serverMs,
      });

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
        serverMs,
      );
      seenProjectiles.add(id);
    });

    for (const id of this.projectileViews.keys()) {
      if (seenProjectiles.has(id) || this.retiringProjectiles.has(id)) continue;
      const meta = this.projectileMeta.get(id);
      if (meta && meta.ownerId !== this.client.sessionId) {
        // Let the delayed timeline catch up so the shot visibly reaches its target.
        this.retiringProjectiles.set(id, meta.lastServerMs);
      } else {
        this.retireProjectile(id);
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

      const prev = this.destructibleLast.get(id);
      if (prev) {
        if (prev.health > destructible.health && destructible.isAlive) {
          if (this.proximity(destructible.x, destructible.y) > 0.05) this.audio.playImpactMetal(0.25, this.panFor(destructible.x));
          this.fx.spawnHitPulse(destructible.x, destructible.y, 0xffe2a8, destructible.radius * 0.7);
        }
        if (prev.isAlive && !destructible.isAlive) {
          this.fx.spawnExplosion(destructible.x, destructible.y, 0xffa24d, destructible.radius * 2.2);
          if (this.proximity(destructible.x, destructible.y) > 0.03) {
            this.audio.playExplosion(1.1, this.panFor(destructible.x));
          }
          this.shakeFromWorld(destructible.x, destructible.y, 10, 0.28);
        }
      }
      this.destructibleLast.set(id, {
        health: destructible.health,
        isAlive: destructible.isAlive,
        kind: destructible.kind,
        radius: destructible.radius,
      });
      seenDestructibles.add(id);
    });
    for (const [id, view] of this.destructibleViews) {
      if (!seenDestructibles.has(id)) {
        const prev = this.destructibleLast.get(id);
        if (prev?.isAlive) {
          // removed while alive => destroyed
          // position unknown here; skip positional FX
        }
        view.destroy();
        this.destructibleViews.delete(id);
        this.destructibleLast.delete(id);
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
      const wasActive = this.pickupActive.get(id);
      if (wasActive === true && !pickup.isActive) {
        if (this.proximity(pickup.x, pickup.y) > 0.08) this.audio.playPickup(this.panFor(pickup.x));
      }
      this.pickupActive.set(id, pickup.isActive);
      seenPickups.add(id);
    });
    for (const [id, view] of this.pickupViews) {
      if (!seenPickups.has(id)) {
        view.destroy();
        this.pickupViews.delete(id);
        this.pickupActive.delete(id);
      }
    }
  }

  private update(deltaSeconds: number): void {
    this.timeSeconds += deltaSeconds;
    const now = performance.now();
    const renderTime = this.clock.renderTime(now);
    const serverNow = this.clock.serverNow(now);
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
      const sample = isLocal ? buffer.last() : buffer.sample(renderTime);
      if (!sample) {
        continue;
      }
      if (isLocal) {
        const predicted = this.predictor.render(deltaSeconds);
        if (predicted) {
          sample.x = predicted.x;
          sample.y = predicted.y;
        }
      }

      view.applyPosition(sample.x, sample.y, deltaSeconds, false);
      view.setAim(isLocal ? localAim : sample.angle);
      view.animate(deltaSeconds);
      if (view.activeBeamLength > 0) {
        this.updateBeamFx(view, sample.x, sample.y, isLocal ? localAim : sample.angle);
      }
      if (view.shouldEmitSmoke()) {
        this.fx.spawnSmoke(sample.x - Math.cos(sample.angle) * view.chassisRadius * 0.2, sample.y - Math.sin(sample.angle) * view.chassisRadius * 0.2, 0.9);
      }

      const distance = Math.hypot(sample.x, sample.y);
      if (distance > ARENA.radius - view.chassisRadius - 6) {
        this.pulseWallImpact(
          `player:${id}`,
          Math.atan2(sample.y, sample.x),
          0.6,
          now,
          480,
          true,
        );
      }
    }

    this.detectPlayerCollisions(now);

    for (const [id, view] of this.projectileViews) {
      const buffer = this.projectileBuffers.get(id);
      if (!buffer) {
        continue;
      }

      // Own shots live in the predicted present; others share their shooter's delayed timeline.
      const owned = this.projectileMeta.get(id)?.ownerId === this.client.sessionId;
      const sample = buffer.sample(owned ? serverNow : renderTime) ?? buffer.last();
      if (!sample) {
        continue;
      }

      if (owned) this.applyOwnShotOffset(id, sample, now);
      view.apply(sample.x, sample.y, sample.vx, sample.vy);
      if (Math.random() < 0.45) {
        const color = this.projectileColorFor(id);
        this.fx.spawnProjectileTrail(sample.x, sample.y, sample.vx, sample.vy, color, view.radius);
      }

      const distance = Math.hypot(sample.x, sample.y);
      if (distance > ARENA.radius - view.radius - 4) {
        this.pulseWallImpact(
          `projectile:${id}`,
          Math.atan2(sample.y, sample.x),
          0.9,
          now,
          120,
          true,
        );
      }
    }

    for (const [id, untilServerMs] of this.retiringProjectiles) {
      if (renderTime >= untilServerMs || serverNow - untilServerMs > MAX_PROJECTILE_RETIRE_MS) {
        this.retireProjectile(id);
      }
    }

    for (const view of this.destructibleViews.values()) {
      view.animate(deltaSeconds);
    }

    this.updateCamera(localView, pointer, deltaSeconds);
    this.updateInput(deltaSeconds, localAim);
    this.updateStatus(deltaSeconds);
    this.arena.update(deltaSeconds, this.timeSeconds);
    this.fx.update(deltaSeconds, this.timeSeconds);
    this.updateContainmentHum(localView);
    this.updateFinalSpotlight();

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

    this.cameraTargetX = targetX;
    this.cameraTargetY = targetY;
    const blend = 1 - Math.exp(-CAMERA_LERP * deltaSeconds);
    this.cameraX += (targetX - this.cameraX) * blend;
    this.cameraY += (targetY - this.cameraY) * blend;
    cameraView.x = this.cameraX;
    cameraView.y = this.cameraY;
    cameraView.ready = true;

    const screen = this.app.screen;
    this.world.position.set(
      screen.width * 0.5 - this.cameraX + this.fx.offsetX,
      screen.height * 0.5 - this.cameraY + this.fx.offsetY,
    );
  }

  private updateInput(deltaSeconds: number, aimAngle: number): void {
    this.inputAccumulator += deltaSeconds;
    const interval = 1 / INPUT_RATE_HZ;
    let sent = 0;

    while (this.inputAccumulator >= interval && sent < 4) {
      this.inputAccumulator -= interval;
      const axes = this.input.getAxes();
      const frame = {
        moveX: axes.x,
        moveY: axes.y,
        aimAngle,
        isFiring: this.input.isFiring,
        useSkill: this.input.isUsingSkill,
      };
      const seq = this.client.sendInput(frame);
      const predicted = this.predictor.applyInput(seq, frame);
      if (predicted?.fired) {
        this.showLocalShot(aimAngle);
      }
      sent += 1;
    }
  }

  /** Laser hum and impact sparks where a live beam is blocked. */
  private updateBeamFx(view: OrbiterView, x: number, y: number, angle: number): void {
    if (this.proximity(x, y) > 0.05) this.audio.playWeapon(WeaponId.LaserCannon, this.panFor(x));
    if (!view.beamBlocked || Math.random() > 0.4) return;
    const reach = view.beamOrigin + view.activeBeamLength;
    this.fx.spawnImpactSparks(
      x + Math.cos(angle) * reach,
      y + Math.sin(angle) * reach,
      weaponColor(WeaponId.LaserCannon),
      2,
      140,
    );
  }

  /** Gap between the robot drawn on screen and its authoritative position. */
  private captureOwnShotOffset(id: string, state: GameState): void {
    const view = this.playerViews.get(this.client.sessionId);
    const player = state.players.get(this.client.sessionId);
    if (!view || !player || !this.predictor.active) return;
    const dx = view.worldX - player.x;
    const dy = view.worldY - player.y;
    if (Math.hypot(dx, dy) > OWN_SHOT_MAX_OFFSET) return;
    this.ownShotOffsets.set(id, { dx, dy, bornMs: performance.now() });
  }

  private applyOwnShotOffset(id: string, sample: { x: number; y: number }, now: number): void {
    const offset = this.ownShotOffsets.get(id);
    if (!offset) return;
    const t = (now - offset.bornMs) / OWN_SHOT_OFFSET_BLEND_MS;
    if (t >= 1) {
      this.ownShotOffsets.delete(id);
      return;
    }
    // Ease-out: hold the muzzle alignment at first, then glide onto the real path.
    const weight = 1 - t * t;
    sample.x += offset.dx * weight;
    sample.y += offset.dy * weight;
  }

  /** Instant muzzle flash + sound for a locally predicted shot. */
  private showLocalShot(aimAngle: number): void {
    const view = this.playerViews.get(this.client.sessionId);
    const player = this.client.getRoom()?.state.players.get(this.client.sessionId);
    if (!view || !player) return;
    this.audio.playWeapon(player.equippedWeapon, 0);
    this.fx.spawnMuzzleFlash(
      view.worldX + Math.cos(aimAngle) * view.chassisRadius * 0.95,
      view.worldY + Math.sin(aimAngle) * view.chassisRadius * 0.95,
      aimAngle,
      weaponColor(player.equippedWeapon),
    );
  }

  private retireProjectile(id: string): void {
    const view = this.projectileViews.get(id);
    const meta = this.projectileMeta.get(id);
    const last = this.projectileBuffers.get(id)?.last();
    if (meta && last && (meta.weapon === WeaponId.MissileLauncher || meta.weapon === WeaponId.GrenadeLauncher)) {
      this.fx.spawnExplosion(last.x, last.y, weaponColor(meta.weapon), Math.max(18, meta.radius * 3.2));
      this.shakeFromWorld(last.x, last.y, 8, 0.24);
      if (this.proximity(last.x, last.y) > 0.03) this.audio.playExplosion(0.9, this.panFor(last.x));
    }
    view?.destroy();
    this.projectileViews.delete(id);
    this.projectileBuffers.delete(id);
    this.projectileMeta.delete(id);
    this.ownShotOffsets.delete(id);
    this.retiringProjectiles.delete(id);
    this.impactCooldowns.delete(`projectile:${id}`);
  }

  private updateStatus(deltaSeconds: number): void {
    const screen = this.app.screen;
    this.statusText.position.set(screen.width * 0.5, 112);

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
    playAudio = false,
  ): void {
    const last = this.impactCooldowns.get(key) ?? -Infinity;
    if (now - last < cooldownMs) {
      return;
    }
    this.impactCooldowns.set(key, now);
    this.arena.pulseImpact(angle, strength);
    const x = Math.cos(angle) * ARENA.radius;
    const y = Math.sin(angle) * ARENA.radius;
    this.fx.spawnImpactSparks(x, y, COLORS.containment, 8, 70 + strength * 80);
    if (playAudio && this.proximity(x, y) > 0.04) {
      this.audio.playWallZap(this.panFor(x));
    }
  }

  private proximity(x: number, y: number): number {
    const dx = x - this.cameraTargetX;
    const dy = y - this.cameraTargetY;
    const dist = Math.hypot(dx, dy);
    return clamp(1 - dist / 1200, 0, 1);
  }

  private panFor(x: number): number {
    return clamp((x - this.cameraTargetX) / 900, -1, 1);
  }

  private shakeFromWorld(x: number, y: number, strength: number, duration: number): void {
    const p = this.proximity(x, y);
    if (p <= 0) return;
    this.fx.shake(strength * (0.25 + p * 0.75), duration);
  }

  private projectileColorFor(id: string): number {
    const meta = this.projectileMeta.get(id);
    if (meta) return weaponColor(meta.weapon);
    let hash = 0;
    for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    const palette = [0xfff2a8, 0xffb347, 0x9fe8ff, 0xe0f7ff, 0xff7a5c, 0xc7ff6b, 0xd886ff, 0xffd166];
    return palette[hash % palette.length] ?? 0xfff2a8;
  }

  private handleMatchAudio(state: GameState): void {
    const phase = state.phase as number;
    if (this.lastPhase !== null && phase !== this.lastPhase) {
      if (phase === MatchPhase.Active) this.audio.playMatchStart();
      if (phase === MatchPhase.Results) this.audio.playMatchEnd();
      if (phase === MatchPhase.SuddenDeath) this.audio.playMatchStart();
    }
    this.lastPhase = phase;
    this.lastTimeRemaining = state.timeRemainingSeconds;
  }

  private handleKillFeedAudio(state: GameState): void {
    state.killFeed.forEach((entry) => {
      if (this.seenFeedIds.has(entry.id)) return;
      this.seenFeedIds.add(entry.id);
      if (entry.killerId && entry.killerId === this.client.sessionId) {
        this.audio.playKill(0);
      }
      if (entry.victimId && entry.victimId !== entry.killerId) {
        const victim = this.playerViews.get(entry.victimId);
        if (victim) {
          this.fx.spawnExplosion(victim.worldX, victim.worldY, 0xff6b6b, 26);
          this.shakeFromWorld(victim.worldX, victim.worldY, 4, 0.18);
        }
      }
    });
    // bound set size
    if (this.seenFeedIds.size > 200) {
      const keep = Array.from(this.seenFeedIds).slice(-100);
      this.seenFeedIds.clear();
      for (const id of keep) this.seenFeedIds.add(id);
    }
  }

  private detectPlayerCollisions(now: number): void {
    const ids = Array.from(this.playerViews.keys());
    for (let i = 0; i < ids.length; i += 1) {
      const a = this.playerViews.get(ids[i]!);
      if (!a) continue;
      const ba = this.playerBuffers.get(ids[i]!)?.last();
      if (ba) this.playerLastVelocity.set(ids[i]!, { vx: ba.vx, vy: ba.vy });
      for (let j = i + 1; j < ids.length; j += 1) {
        const b = this.playerViews.get(ids[j]!);
        if (!b) continue;
        const dx = b.worldX - a.worldX;
        const dy = b.worldY - a.worldY;
        const dist = Math.hypot(dx, dy);
        const minDist = a.chassisRadius + b.chassisRadius + 2;
        if (dist > minDist || dist <= 0.001) continue;
        const key = `pc:${ids[i]!}:${ids[j]!}`;
        const last = this.impactCooldowns.get(key) ?? -Infinity;
        if (now - last < 220) continue;
        this.impactCooldowns.set(key, now);
        const nx = dx / dist;
        const ny = dy / dist;
        const cx = a.worldX + nx * a.chassisRadius;
        const cy = a.worldY + ny * a.chassisRadius;
        const av = this.playerLastVelocity.get(ids[i]!);
        const bv = this.playerLastVelocity.get(ids[j]!);
        const rel = Math.hypot((av?.vx ?? 0) - (bv?.vx ?? 0), (av?.vy ?? 0) - (bv?.vy ?? 0));
        const power = clamp(rel / 240, 0.4, 1.8);
        this.fx.spawnImpactSparks(cx, cy, 0xffe6a8, 14, 120 * power);
        if (this.proximity(cx, cy) > 0.05) this.audio.playImpactMetal(0.5 * power, this.panFor(cx));
        if (power > 1.0) this.shakeFromWorld(cx, cy, 2.5 * power, 0.12);
      }
    }
  }

  private updateContainmentHum(localView: OrbiterView | undefined): void {
    if (!localView) {
      this.audio.setContainmentHum(0);
      return;
    }
    const d = Math.hypot(localView.container.x, localView.container.y);
    const edgeDist = ARENA.radius - d;
    const strength = clamp(1 - edgeDist / 260, 0, 1);
    this.audio.setContainmentHum(strength);
  }

  private updateFinalSpotlight(): void {
    const screen = this.app.screen;
    const active = this.lastPhase === MatchPhase.Active && this.lastTimeRemaining <= 15 && this.lastTimeRemaining > 0;
    this.fx.setFinalSeconds(active, screen.width, screen.height, this.timeSeconds);
  }

  private buildPillars(): void {
    // Same placements the server uses for its pillar colliders.
    const g = new Graphics();
    for (const pillar of pillarPositions()) {
      this.drawPillar(g, pillar.x, pillar.y, ARENA_CONTENT.pillarRadius);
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

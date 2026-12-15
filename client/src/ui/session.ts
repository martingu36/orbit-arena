import { GameMode, MATCH_CONFIG, type ChassisId, type GameState } from "shared";
import { GameClient, type GameRoom } from "../network";

export type SessionStatus = "idle" | "connecting" | "connected" | "error";

export interface SessionSnapshot {
  status: SessionStatus;
  error: string | null;
  room: GameRoom | null;
  state: GameState | null;
  sessionId: string;
  roomId: string;
  endpoint: string;
  roomName: string;
  mode: GameMode;
  requestedRoomCode: string;
}

export type JoinIntent = "quick" | "create" | "join";

export interface JoinOptions {
  name: string;
  chassis: ChassisId;
  mode: GameMode;
  intent: JoinIntent;
  roomCode?: string;
}

type SessionListener = (snapshot: SessionSnapshot) => void;

interface OrbitRoomWindow {
  orbitRoom?: GameRoom | null;
}

const DEFAULT_SERVER_URL = "ws://localhost:2567";

function resolveEndpoint(): string {
  return import.meta.env.VITE_SERVER_URL || DEFAULT_SERVER_URL;
}

function modeRoomName(mode: GameMode): string {
  switch (mode) {
    case GameMode.TDM:
      return "tdm";
    case GameMode.GunGame:
      return "gun-game";
    default:
      return "ffa";
  }
}

function normalizeRoomCode(value: string): string {
  return value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
}

export function createRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 5; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function resolveRoomName(options: JoinOptions): string {
  const base = modeRoomName(options.mode);
  if (options.intent === "quick") {
    return `${MATCH_CONFIG.quickMatchRoomPrefix}${base}`;
  }
  const code = normalizeRoomCode(options.roomCode ?? "");
  return code ? `${base}_${code.toLowerCase()}` : `${base}_${createRoomCode().toLowerCase()}`;
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  return "Could not reach the arena server.";
}

function publishRoom(room: GameRoom | null): void {
  (window as OrbitRoomWindow).orbitRoom = room;
  window.dispatchEvent(new CustomEvent("orbit:room", { detail: { room } }));
}

class GameSession {
  private client: GameClient | null = null;
  private state: GameState | null = null;
  private sessionId = "";
  private status: SessionStatus = "idle";
  private error: string | null = null;
  private intentionalLeave = false;
  private readonly listeners = new Set<SessionListener>();
  private cleanupHandlers: Array<() => void> = [];
  private activeRoomName = "ffa";
  private activeMode: GameMode = GameMode.FFA;
  private requestedRoomCode = "";

  get snapshot(): SessionSnapshot {
    const room = this.client?.getRoom() ?? null;
    return {
      status: this.status,
      error: this.error,
      room,
      state: this.state,
      sessionId: this.sessionId,
      roomId: room?.roomId ?? "",
      endpoint: resolveEndpoint(),
      roomName: this.activeRoomName,
      mode: this.activeMode,
      requestedRoomCode: this.requestedRoomCode,
    };
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async join(options: JoinOptions): Promise<void> {
    if (this.status === "connecting" || this.status === "connected") return;

    this.status = "connecting";
    this.error = null;
    this.state = null;
    this.activeMode = options.mode;
    this.requestedRoomCode = normalizeRoomCode(options.roomCode ?? "");
    this.activeRoomName = resolveRoomName(options);
    this.notify();

    const client = new GameClient(resolveEndpoint());
    this.client = client;
    this.intentionalLeave = false;

    try {
      await client.connect({
        name: options.name,
        chassis: options.chassis,
        roomName: this.activeRoomName,
        mode: options.mode,
      });

      this.sessionId = client.sessionId;
      this.status = "connected";
      this.state = client.getRoom()?.state ?? null;

      this.cleanupHandlers = [
        client.onStateChange((state) => {
          this.state = state;
          this.notify();
        }),
        client.onError((message) => {
          this.error = message || "The arena server reported an error.";
          this.status = "error";
          this.notify();
        }),
        client.onLeave((_code, reason) => {
          const wasIntentional = this.intentionalLeave;
          publishRoom(null);
          this.sessionId = "";
          this.state = null;
          this.intentionalLeave = false;

          if (wasIntentional) {
            this.status = "idle";
            this.error = null;
          } else {
            this.status = "error";
            this.error = reason || "Disconnected from the arena.";
          }
          this.notify();
        }),
      ];

      publishRoom(client.getRoom());
      this.notify();
    } catch (error) {
      this.teardownHandlers();
      void client.leave();
      this.client = null;
      this.state = null;
      this.sessionId = "";
      this.status = "error";
      this.error = describeError(error);
      this.notify();
    }
  }

  requestRematch(): boolean {
    if (!this.client?.connected) return false;
    this.client.send("rematch");
    return true;
  }

  async leave(): Promise<void> {
    const client = this.client;
    this.intentionalLeave = true;
    this.teardownHandlers();

    if (client) {
      await client.leave(true);
    }

    this.client = null;
    this.state = null;
    this.sessionId = "";
    this.status = "idle";
    this.error = null;
    publishRoom(null);
    this.notify();
  }

  private teardownHandlers(): void {
    for (const cleanup of this.cleanupHandlers) cleanup();
    this.cleanupHandlers = [];
  }

  private notify(): void {
    const snapshot = this.snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }
}

export const session = new GameSession();

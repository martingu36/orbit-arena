import { GameMode, normalizeRoomCode, type ChassisId, type GameState } from "shared";
import { DEFAULT_SERVER_URL, GameClient, type GameRoom } from "../network";

export type SessionStatus = "idle" | "connecting" | "connected" | "error";

export interface SessionSnapshot {
  status: SessionStatus;
  error: string | null;
  room: GameRoom | null;
  state: GameState | null;
  sessionId: string;
  roomId: string;
  endpoint: string;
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
  /** Bots fill the lobby while waiting for humans. */
  fillBots: boolean;
}

type SessionListener = (snapshot: SessionSnapshot) => void;

interface OrbitRoomWindow {
  orbitRoom?: GameRoom | null;
}

const UNREACHABLE = "No se pudo conectar con el servidor de la arena.";

function describeError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (!message) return UNREACHABLE;
  // Browser/network failures arrive in English; show them in the UI language.
  if (/fetch|network|websocket|econnrefused|offline|timed? ?out/i.test(message)) return UNREACHABLE;
  if (/not found|no rooms? found|invalid room/i.test(message)) return "No existe ninguna sala con ese código.";
  if (/full|locked/i.test(message)) return "La sala está llena.";
  return message;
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
      endpoint: DEFAULT_SERVER_URL,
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
    this.notify();

    const client = new GameClient(DEFAULT_SERVER_URL);
    this.client = client;
    this.intentionalLeave = false;

    try {
      if (options.intent === "join") {
        await client.joinPrivateRoom(this.requestedRoomCode, {
          name: options.name,
          chassis: options.chassis,
          mode: options.mode,
        });
      } else if (options.intent === "create") {
        await client.createPrivateRoom({
          name: options.name,
          chassis: options.chassis,
          mode: options.mode,
          roomCode: this.requestedRoomCode,
          fillBots: options.fillBots,
        });
        this.requestedRoomCode = client.roomId;
      } else {
        await client.joinQuickMatch({
          name: options.name,
          chassis: options.chassis,
          mode: options.mode,
          fillBots: options.fillBots,
        });
      }

      this.sessionId = client.sessionId;
      this.status = "connected";
      this.state = client.getRoom()?.state ?? null;

      this.cleanupHandlers = [
        client.onStateChange((state) => {
          this.state = state;
          this.notify();
        }),
        client.onError((message) => {
          this.error = message || "El servidor de la arena ha devuelto un error.";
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
            this.error = reason || "Se ha perdido la conexión con la arena.";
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
    this.client.requestRematch();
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

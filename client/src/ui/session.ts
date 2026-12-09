import { Client, type Room } from "colyseus.js";
import { ChassisId } from "shared";
import type { GameState } from "shared";

export type SessionStatus = "idle" | "connecting" | "connected" | "error";

export interface SessionSnapshot {
  status: SessionStatus;
  error: string | null;
  room: Room<GameState> | null;
  state: GameState | null;
  sessionId: string;
  roomId: string;
  endpoint: string;
  roomName: string;
}

export interface JoinOptions {
  name: string;
  chassis: ChassisId;
}

type SessionListener = (snapshot: SessionSnapshot) => void;

declare global {
  interface Window {
    orbitRoom?: Room<GameState> | null;
  }
}

const DEFAULT_SERVER_URL = "ws://localhost:2567";
const DEFAULT_ROOM_NAME = "ffa";

function resolveEndpoint(): string {
  return import.meta.env.VITE_SERVER_URL || DEFAULT_SERVER_URL;
}

function resolveRoomName(): string {
  return import.meta.env.VITE_FFA_ROOM_NAME || DEFAULT_ROOM_NAME;
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  return "Could not reach the arena server.";
}

class GameSession {
  private client: Client | null = null;
  private room: Room<GameState> | null = null;
  private state: GameState | null = null;
  private sessionId = "";
  private status: SessionStatus = "idle";
  private error: string | null = null;
  private intentionalLeave = false;
  private listeners = new Set<SessionListener>();

  get snapshot(): SessionSnapshot {
    return {
      status: this.status,
      error: this.error,
      room: this.room,
      state: this.state,
      sessionId: this.sessionId,
      roomId: this.room?.roomId ?? "",
      endpoint: resolveEndpoint(),
      roomName: resolveRoomName(),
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
    this.notify();

    try {
      this.client = new Client(resolveEndpoint());
      const room = await this.client.joinOrCreate<GameState>(resolveRoomName(), {
        name: options.name,
        chassis: options.chassis,
      });

      this.room = room;
      this.sessionId = room.sessionId;
      this.intentionalLeave = false;
      this.status = "connected";
      this.state = room.state;

      room.onStateChange((state) => {
        this.state = state;
        this.notify();
      });

      room.onError((_code, message) => {
        this.error = message || "The arena server reported an error.";
        this.status = "error";
        this.notify();
      });

      room.onLeave((_code, reason) => {
        const wasIntentional = this.intentionalLeave;
        window.dispatchEvent(new CustomEvent("orbit:room", { detail: { room: null } }));
        window.orbitRoom = null;
        this.room = null;
        this.state = null;
        this.sessionId = "";
        this.intentionalLeave = false;

        if (wasIntentional) {
          this.status = "idle";
          this.error = null;
        } else {
          this.status = "error";
          this.error = reason || "Disconnected from the arena.";
        }
        this.notify();
      });

      window.orbitRoom = room;
      window.dispatchEvent(new CustomEvent("orbit:room", { detail: { room } }));
      this.notify();
    } catch (error) {
      this.client = null;
      this.room = null;
      this.state = null;
      this.sessionId = "";
      this.status = "error";
      this.error = describeError(error);
      this.notify();
    }
  }

  requestRematch(): boolean {
    if (!this.room) return false;
    this.room.send("rematch");
    return true;
  }

  async leave(): Promise<void> {
    const room = this.room;
    this.intentionalLeave = true;
    if (room) {
      try {
        await room.leave(true);
      } catch {
        /* the room may already be closed */
      }
    }
    this.room = null;
    this.state = null;
    this.sessionId = "";
    this.status = "idle";
    this.error = null;
    this.client = null;
    window.orbitRoom = null;
    window.dispatchEvent(new CustomEvent("orbit:room", { detail: { room: null } }));
    this.notify();
  }

  private notify(): void {
    const snapshot = this.snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }
}

export const session = new GameSession();

import { Client } from "@colyseus/sdk";
import {
  DEFAULT_CHASSIS_ID,
  GameMode,
  GameState,
  INPUT_MESSAGE,
  type ChassisId,
  type PlayerInput,
} from "shared";
import {
  DEFAULT_PLAYER_NAME,
  DEFAULT_SERVER_URL,
} from "./constants";

export interface GameClientOptions {
  name?: string;
  chassis?: ChassisId;
  /** Quick match mode. When set (and no roomCode/createPrivate), joins quick match room. */
  mode?: GameMode;
  /** Existing private room code/id to join. */
  roomCode?: string;
  /** Create a new private room for mode. */
  createPrivate?: boolean;
}

type StateListener = (state: GameState) => void;
type LeaveListener = (code: number, reason?: string) => void;
type ErrorListener = (message: string) => void;

export interface GameRoom {
  readonly sessionId: string;
  readonly roomId: string;
  readonly name?: string;
  readonly state: GameState;
  send(type: string, payload?: unknown): void;
  leave(consented?: boolean): unknown;
  onStateChange(callback: (state: GameState) => void): unknown;
  onLeave(callback: (code: number, reason?: string) => void): unknown;
  onError(callback: (code: number, message?: string) => void): unknown;
  onMessage(type: string, callback: (message: unknown) => void): unknown;
}

const SERVER_BROADCASTS = [
  "match-started",
  "match-ended",
  "sudden-death",
  "rematch-ready",
  "rematch",
];

const ROOM_CODE_PATTERN = /^[A-Z0-9]{4,10}$/;

function quickMatchRoomName(mode: GameMode): string {
  switch (mode) {
    case GameMode.TDM:
      return "quick_tdm";
    case GameMode.GunGame:
      return "quick_gungame";
    case GameMode.FFA:
    default:
      return "quick_ffa";
  }
}

export class GameClient {
  private readonly client: Client;
  private room: GameRoom | null = null;
  private readonly stateListeners = new Set<StateListener>();
  private readonly leaveListeners = new Set<LeaveListener>();
  private readonly errorListeners = new Set<ErrorListener>();
  private inputSequence = 0;

  constructor(endpoint: string = DEFAULT_SERVER_URL) {
    this.client = new Client(endpoint);
  }

  get sessionId(): string {
    return this.room?.sessionId ?? "";
  }

  get roomId(): string {
    return this.room?.roomId ?? "";
  }

  get connected(): boolean {
    return this.room !== null;
  }

  getRoom(): GameRoom | null {
    return this.room;
  }

  async connect(options: GameClientOptions = {}): Promise<void> {
    if (this.room) {
      return;
    }

    const room = await this.joinRoom(options);
    this.bindRoom(room as unknown as GameRoom);
  }

  async joinQuickMatch(options: GameClientOptions = {}): Promise<void> {
    await this.connect({
      ...options,
      mode: options.mode ?? GameMode.FFA,
      roomCode: undefined,
      createPrivate: false,
    });
  }

  async createPrivateRoom(options: GameClientOptions = {}): Promise<string> {
    await this.connect({
      ...options,
      mode: options.mode ?? GameMode.FFA,
      createPrivate: true,
      roomCode: undefined,
    });
    return this.roomId;
  }

  async joinPrivateRoom(
    roomCode: string,
    options: GameClientOptions = {},
  ): Promise<void> {
    const code = this.normalizeRoomCode(roomCode);
    if (!code) {
      throw new Error("Room code must be 4-10 letters or numbers.");
    }

    await this.connect({
      ...options,
      roomCode: code,
      createPrivate: false,
    });
  }

  requestRematch(): void {
    this.send("rematch");
  }

  private async joinRoom(options: GameClientOptions): Promise<GameRoom> {
    const mode = options.mode ?? GameMode.FFA;
    const payload = {
      name: options.name ?? DEFAULT_PLAYER_NAME,
      chassis: options.chassis ?? DEFAULT_CHASSIS_ID,
      mode,
    };
    const roomCode = this.normalizeRoomCode(options.roomCode);

    if (roomCode) {
      return (await this.client.joinById<GameState>(
        roomCode,
        payload,
        GameState,
      )) as unknown as GameRoom;
    }

    if (options.createPrivate) {
      return (await this.client.create<GameState>(
        "arena",
        { ...payload, code: this.generateRoomCode(), private: true },
        GameState,
      )) as unknown as GameRoom;
    }

    const quickRoom = quickMatchRoomName(mode);
    return (await this.client.joinOrCreate<GameState>(
      quickRoom,
      payload,
      GameState,
    )) as unknown as GameRoom;
  }

  private normalizeRoomCode(value: string | undefined): string | undefined {
    if (!value) {
      return undefined;
    }
    const normalized = value.trim().toUpperCase();
    return ROOM_CODE_PATTERN.test(normalized) ? normalized : undefined;
  }

  private generateRoomCode(): string {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 6; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)] ?? "A";
    }
    return out;
  }

  static fromRoom(room: GameRoom, endpoint?: string): GameClient {
    const client = new GameClient(endpoint);
    client.bindRoom(room);
    return client;
  }

  attachRoom(room: GameRoom): void {
    this.bindRoom(room);
  }

  onStateChange(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    const state = this.room?.state;
    if (state) {
      listener(state);
    }
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onLeave(listener: LeaveListener): () => void {
    this.leaveListeners.add(listener);
    return () => {
      this.leaveListeners.delete(listener);
    };
  }

  onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  send(type: string, payload?: unknown): void {
    this.room?.send(type, payload);
  }

  sendInput(input: Omit<PlayerInput, "seq">): void {
    const room = this.room;
    if (!room) {
      return;
    }

    this.inputSequence = (this.inputSequence + 1) >>> 0;
    room.send(INPUT_MESSAGE, {
      ...input,
      seq: this.inputSequence,
    });
  }

  async leave(consented = true): Promise<void> {
    const room = this.room;
    this.room = null;
    if (!room) {
      return;
    }

    try {
      await room.leave(consented);
    } catch {
      /* the room may already be closed */
    }
  }

  disconnect(): void {
    void this.leave();
  }

  private bindRoom(room: GameRoom): void {
    this.room = room;
    this.inputSequence = 0;

    room.onStateChange((state) => {
      this.emitState(state);
    });

    room.onLeave((code, reason) => {
      if (this.room === room) {
        this.room = null;
      }
      for (const listener of this.leaveListeners) {
        listener(code, reason);
      }
    });

    room.onError((code, message) => {
      this.emitError(message ? `${code}: ${message}` : `${code}`);
    });

    for (const type of SERVER_BROADCASTS) {
      room.onMessage(type, () => {
        /* authoritative state is read from room.state; broadcasts are informational */
      });
    }

    if (room.state) {
      this.emitState(room.state);
    }
  }

  private emitState(state: GameState): void {
    for (const listener of this.stateListeners) {
      listener(state);
    }
  }

  private emitError(message: string): void {
    for (const listener of this.errorListeners) {
      listener(message);
    }
  }
}

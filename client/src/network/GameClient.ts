import { Client } from "@colyseus/sdk";
import {
  ALL_SERVER_BROADCASTS,
  ARENA_ROOM_NAME,
  DEFAULT_CHASSIS_ID,
  GameMode,
  GameState,
  INPUT_MESSAGE,
  REMATCH_MESSAGE,
  ROOM_CODE,
  SERVER_MESSAGES,
  type HitConfirmMessage,
  generateRoomCode,
  parseRoomCode,
  quickMatchRoomName,
  type ChassisId,
  type PlayerInput,
} from "shared";
import {
  DEFAULT_PLAYER_NAME,
  DEFAULT_SERVER_URL,
  RECONNECT_MIN_UPTIME_MS,
} from "./constants";

export interface GameClientOptions {
  name?: string;
  chassis?: ChassisId;
  /** Quick match mode. When set (and no roomCode/createPrivate), joins quick match room. */
  mode?: GameMode;
  /**
   * Private room code: the room to join, or (with `createPrivate`) the code to
   * create the room under. A fresh code is generated when absent/invalid.
   */
  roomCode?: string;
  /** Create a new private room for mode. */
  createPrivate?: boolean;
  /** Whether bots fill the room the player creates (or quick-matches into). */
  fillBots?: boolean;
}

type StateListener = (state: GameState) => void;
type LeaveListener = (code: number, reason?: string) => void;
type ErrorListener = (message: string) => void;
type HitListener = (message: HitConfirmMessage) => void;

export interface GameRoom {
  readonly sessionId: string;
  readonly roomId: string;
  readonly name?: string;
  readonly state: GameState;
  /** SDK auto-reconnection settings (present on real SDK rooms). */
  reconnection?: { minUptime: number };
  send(type: string, payload?: unknown): void;
  leave(consented?: boolean): unknown;
  onStateChange(callback: (state: GameState) => void): unknown;
  onLeave(callback: (code: number, reason?: string) => void): unknown;
  onError(callback: (code: number, message?: string) => void): unknown;
  onMessage(type: string, callback: (message: unknown) => void): unknown;
}

export class GameClient {
  private readonly client: Client;
  private room: GameRoom | null = null;
  private readonly stateListeners = new Set<StateListener>();
  private readonly leaveListeners = new Set<LeaveListener>();
  private readonly errorListeners = new Set<ErrorListener>();
  private readonly hitListeners = new Set<HitListener>();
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
    });
    return this.roomId;
  }

  async joinPrivateRoom(
    roomCode: string,
    options: GameClientOptions = {},
  ): Promise<void> {
    const code = parseRoomCode(roomCode);
    if (!code) {
      throw new Error(
        `Room code must be ${ROOM_CODE.minLength}-${ROOM_CODE.maxLength} letters or numbers.`,
      );
    }

    await this.connect({
      ...options,
      roomCode: code,
      createPrivate: false,
    });
  }

  requestRematch(): void {
    this.send(REMATCH_MESSAGE);
  }

  private async joinRoom(options: GameClientOptions): Promise<GameRoom> {
    const mode = options.mode ?? GameMode.FFA;
    const payload = {
      name: options.name ?? DEFAULT_PLAYER_NAME,
      chassis: options.chassis ?? DEFAULT_CHASSIS_ID,
      mode,
      ...(typeof options.fillBots === "boolean" ? { fillBots: options.fillBots } : {}),
    };
    const roomCode = parseRoomCode(options.roomCode);

    if (options.createPrivate) {
      return (await this.client.create<GameState>(
        ARENA_ROOM_NAME,
        { ...payload, code: roomCode ?? generateRoomCode(), private: true },
        GameState,
      )) as unknown as GameRoom;
    }

    if (roomCode) {
      return (await this.client.joinById<GameState>(
        roomCode,
        payload,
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

  /** Damage this client dealt (hit markers / damage numbers). */
  onHit(listener: HitListener): () => void {
    this.hitListeners.add(listener);
    return () => {
      this.hitListeners.delete(listener);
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

  /** Sends one input frame; returns its sequence number (0 when not connected). */
  sendInput(input: Omit<PlayerInput, "seq">): number {
    const room = this.room;
    if (!room) {
      return 0;
    }

    this.inputSequence = (this.inputSequence + 1) >>> 0;
    room.send(INPUT_MESSAGE, {
      ...input,
      seq: this.inputSequence,
    });
    return this.inputSequence;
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
    if (room.reconnection) {
      room.reconnection.minUptime = RECONNECT_MIN_UPTIME_MS;
    }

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

    room.onMessage(SERVER_MESSAGES.hitConfirm, (message: unknown) => {
      const hits = (message as Partial<HitConfirmMessage> | null)?.hits;
      if (!Array.isArray(hits)) return;
      for (const listener of this.hitListeners) listener({ hits });
    });

    for (const type of ALL_SERVER_BROADCASTS) {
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

import { ChassisId, GameMode, parseGameMode, parseRoomCode } from "shared";
import { GameClient } from "../network/GameClient";
import {
  DEFAULT_PLAYER_NAME,
  DEFAULT_SERVER_URL,
} from "../network/constants";
import { GameScene } from "./GameScene";

const MAX_CONNECT_ATTEMPTS = 6;
const RETRY_DELAY_MS = 2000;

function parseChassis(params: URLSearchParams): ChassisId {
  const value = params.get("chassis");
  if (!value) {
    return ChassisId.Standard;
  }

  const numeric = Number(value);
  if (
    numeric === ChassisId.Standard ||
    numeric === ChassisId.Scout ||
    numeric === ChassisId.Heavy
  ) {
    return numeric;
  }

  switch (value.toLowerCase()) {
    case "scout":
      return ChassisId.Scout;
    case "heavy":
      return ChassisId.Heavy;
    default:
      return ChassisId.Standard;
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function bootstrapGame(): Promise<void> {
  const host = document.getElementById("app") ?? document.body;

  document.documentElement.style.height = "100%";
  document.body.style.margin = "0";
  document.body.style.overflow = "hidden";
  document.body.style.background = "#050810";

  host.style.position = "fixed";
  host.style.inset = "0";
  host.style.width = "100vw";
  host.style.height = "100vh";
  host.style.maxWidth = "none";
  host.style.margin = "0";
  host.style.border = "none";
  host.style.overflow = "hidden";
  host.style.background = "#050810";
  host.replaceChildren();

  const params = new URLSearchParams(window.location.search);
  const endpoint = params.get("server") ?? DEFAULT_SERVER_URL;
  const client = new GameClient(endpoint);
  const scene = await GameScene.create({ host, client });

  // ?mode=ffa|tdm|gungame picks the quick-match queue; ?room=CODE joins a private room.
  const roomCode = parseRoomCode(params.get("room"));
  const options = {
    name: params.get("name") ?? DEFAULT_PLAYER_NAME,
    chassis: parseChassis(params),
    mode: parseGameMode(params.get("mode")) ?? GameMode.FFA,
    ...(roomCode ? { roomCode } : {}),
  };

  let attempts = 0;

  const attemptConnection = async (): Promise<void> => {
    attempts += 1;
    try {
      await client.connect(options);
      scene.setStatus("CONEXIÓN ESTABLECIDA", 1.6);
    } catch (error) {
      if (attempts >= MAX_CONNECT_ATTEMPTS) {
        scene.setStatus(
          `NO SE PUDO CONECTAR: ${describeError(error)}`,
          20,
        );
        return;
      }

      scene.setStatus(
        `REINTENTANDO CONEXIÓN (${attempts}/${MAX_CONNECT_ATTEMPTS})`,
        2,
      );
      window.setTimeout(() => {
        if (!client.connected) {
          void attemptConnection();
        }
      }, RETRY_DELAY_MS);
    }
  };

  await attemptConnection();
}

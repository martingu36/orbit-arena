import { GameClient, type GameRoom } from "../network/GameClient";
import { GameScene } from "./GameScene";

interface OrbitArenaWindow {
  orbitRoom?: GameRoom | null;
}

interface OrbitRoomEventDetail {
  room: GameRoom | null;
}

let activeScene: GameScene | null = null;

export function unmountGameScene(): void {
  activeScene?.destroy();
  activeScene = null;
}

export async function mountRoomScene(
  room: GameRoom,
  host?: HTMLElement,
): Promise<GameScene> {
  unmountGameScene();

  const target = host ?? document.getElementById("app") ?? document.body;
  const client = GameClient.fromRoom(room);
  const scene = await GameScene.create({ host: target, client });
  activeScene = scene;
  return scene;
}

export function installRoomBridge(host?: HTMLElement): () => void {
  const handleRoomEvent = (event: Event): void => {
    const detail = (event as CustomEvent<OrbitRoomEventDetail>).detail;
    if (detail?.room) {
      void mountRoomScene(detail.room, host);
    } else {
      unmountGameScene();
    }
  };

  window.addEventListener("orbit:room", handleRoomEvent);

  const attachedRoom = (window as OrbitArenaWindow).orbitRoom;
  if (attachedRoom) {
    void mountRoomScene(attachedRoom, host);
  }

  return () => {
    window.removeEventListener("orbit:room", handleRoomEvent);
    unmountGameScene();
  };
}

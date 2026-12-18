/**
 * World-space centre of the camera, published every frame by GameScene so
 * DOM overlays (e.g. the HUD's off-screen rival sensor) can project world
 * coordinates to the screen. The world is drawn at 1:1 scale.
 */
export const cameraView = { x: 0, y: 0, ready: false };

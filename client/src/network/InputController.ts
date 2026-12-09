import { clamp } from "shared";

const CAPTURED_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
]);

export interface MovementAxes {
  x: number;
  y: number;
}

export interface PointerPosition {
  x: number;
  y: number;
}

export class InputController {
  private readonly target: HTMLElement;
  private readonly keys = new Set<string>();
  private readonly buttons = new Set<number>();
  private pointerX = 0;
  private pointerY = 0;
  private readonly disposers: Array<() => void> = [];

  constructor(target: HTMLElement) {
    this.target = target;

    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    this.target.addEventListener("pointerdown", this.handlePointerDown);
    this.target.addEventListener("contextmenu", this.handleContextMenu);

    this.disposers.push(
      () => window.removeEventListener("keydown", this.handleKeyDown),
      () => window.removeEventListener("keyup", this.handleKeyUp),
      () => window.removeEventListener("blur", this.handleBlur),
      () => window.removeEventListener("pointermove", this.handlePointerMove),
      () => window.removeEventListener("pointerup", this.handlePointerUp),
      () =>
        this.target.removeEventListener("pointerdown", this.handlePointerDown),
      () =>
        this.target.removeEventListener("contextmenu", this.handleContextMenu),
    );
  }

  get isFiring(): boolean {
    return this.buttons.has(0);
  }

  get isUsingSkill(): boolean {
    return this.buttons.has(2) || this.keys.has("Space");
  }

  getAxes(): MovementAxes {
    let x = 0;
    let y = 0;

    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) {
      x -= 1;
    }
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) {
      x += 1;
    }
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) {
      y -= 1;
    }
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) {
      y += 1;
    }

    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }

    return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
  }

  getPointer(): PointerPosition {
    return { x: this.pointerX, y: this.pointerY };
  }

  reset(): void {
    this.keys.clear();
    this.buttons.clear();
  }

  dispose(): void {
    for (const dispose of this.disposers) {
      dispose();
    }
    this.disposers.length = 0;
    this.reset();
  }

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false;
    }

    const tag = target.tagName;
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      target.isContentEditable
    );
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.isTypingTarget(event.target)) {
      return;
    }

    if (CAPTURED_KEYS.has(event.code)) {
      event.preventDefault();
    }

    this.keys.add(event.code);
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private handleBlur = (): void => {
    this.reset();
  };

  private handlePointerMove = (event: PointerEvent): void => {
    const rect = this.target.getBoundingClientRect();
    this.pointerX = event.clientX - rect.left;
    this.pointerY = event.clientY - rect.top;
  };

  private handlePointerDown = (event: PointerEvent): void => {
    const rect = this.target.getBoundingClientRect();
    this.pointerX = event.clientX - rect.left;
    this.pointerY = event.clientY - rect.top;

    if (event.button === 0 || event.button === 2) {
      this.buttons.add(event.button);
      event.preventDefault();
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    this.buttons.delete(event.button);
  };

  private handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
}

import type { Intent } from '../sim/types';

export interface KeyMap {
  left: string; right: string; up: string; down: string;
  normal: string; reverse: string; stance: string; crouch: string;
}
export const P1_KEYS: KeyMap = {
  left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS',
  normal: 'KeyJ', reverse: 'KeyK', stance: 'KeyL', crouch: 'ShiftLeft',
};
export const P2_KEYS: KeyMap = {
  left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  normal: 'Numpad1', reverse: 'Numpad2', stance: 'Numpad3', crouch: 'Numpad0',
};

const DEADZONE = 0.25;

// "standard" Gamepad mapping: 0=bottom face (Cross/A), 1=right (Circle/B), 2=left (Square/X),
// 7=right trigger, 12..15=d-pad. Mirrors BB2's O / X / Square / R2 layout.
const PAD = { reverse: 0, normal: 1, stance: 2, crouch: 7, up: 12, down: 13, left: 14, right: 15 };

export class InputManager {
  private down = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.down.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    target.addEventListener('blur', () => this.down.clear()); // don't get stuck keys
  }

  /** Call once per sim tick. padIndex null = keyboard only. Pads appear after a first button press. */
  read(keys: KeyMap, padIndex: number | null): Intent {
    const k = (c: string) => this.down.has(c);
    let moveX = (k(keys.right) ? 1 : 0) - (k(keys.left) ? 1 : 0);
    let moveZ = (k(keys.up) ? 1 : 0) - (k(keys.down) ? 1 : 0);
    let attackNormal = k(keys.normal);
    let attackReverse = k(keys.reverse);
    let stanceCycle = k(keys.stance);
    let crouch = k(keys.crouch);

    const pad = padIndex !== null ? navigator.getGamepads()[padIndex] : null;
    if (pad) {
      let ax = pad.axes[0] ?? 0, ay = -(pad.axes[1] ?? 0);
      const mag = Math.hypot(ax, ay);
      if (mag < DEADZONE) { ax = 0; ay = 0; }
      else { const sc = (mag - DEADZONE) / (1 - DEADZONE) / mag; ax *= sc; ay *= sc; }
      const b = (i: number) => pad.buttons[i]?.pressed ?? false;
      ax += (b(PAD.right) ? 1 : 0) - (b(PAD.left) ? 1 : 0);
      ay += (b(PAD.up) ? 1 : 0) - (b(PAD.down) ? 1 : 0);
      if (Math.hypot(ax, ay) > Math.hypot(moveX, moveZ)) { moveX = ax; moveZ = ay; }
      attackNormal ||= b(PAD.normal);
      attackReverse ||= b(PAD.reverse);
      stanceCycle ||= b(PAD.stance);
      crouch ||= b(PAD.crouch);
    }
    return { moveX, moveZ, attackNormal, attackReverse, stanceCycle, crouch };
  }
}

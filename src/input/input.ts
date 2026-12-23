import type { Intent } from '../sim/types';

export interface KeyMap {
  left: string; right: string; up: string; down: string;
  normal: string; reverse: string; jump: string; dodge: string; catch: string; throw: string;
  jumpAlt?: string;
}

/**
 * Solo / online keyboard layout, shaped like the pad (2026-12-23). Left hand moves and changes stance;
 * the right hand's I J K M is the face-button diamond (I = top △, J = left □, K = right ○, M = bottom ✕:
 * on a staggered keyboard the four make an exact diamond), U above-left is L1 (catch) and O above-right
 * is R1 (throw), so the on-screen prompts match the keys. Space also jumps.
 */
export const P1_KEYS: KeyMap = {
  left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS',
  normal: 'KeyJ', reverse: 'KeyI', dodge: 'KeyK', jump: 'KeyM', catch: 'KeyU', throw: 'KeyO', jumpAlt: 'Space',
};
/** Second player on the same keyboard (local only). No numpad needed, for laptops and the Deck. */
export const P2_KEYS: KeyMap = {
  left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  normal: 'Comma', reverse: 'Semicolon', jump: 'Slash', dodge: 'Period', catch: 'ShiftRight', throw: 'Quote',
};

const DEADZONE = 0.25;

// "standard" Gamepad mapping: 0 = bottom face (Cross/A), 1 = right (Circle/B),
// 2 = left (Square/X), 3 = top (Triangle/Y), 4/5 = L1/R1, 12..15 = d-pad.
const PAD = { jump: 0, dodge: 1, normal: 2, reverse: 3, catch: 4, throw: 5, up: 12, down: 13, left: 14, right: 15 };

export class InputManager {
  private down = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than one tick is never missed. */
  private tapped = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Slash') e.preventDefault();
      this.down.add(e.code);
      this.tapped.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.down.delete(e.code));
    target.addEventListener('blur', () => this.down.clear()); // don't get stuck keys
  }

  /** Call once per sim tick per player, then endTick(). padIndex null = keyboard only. */
  read(keys: KeyMap, padIndex: number | null): Intent {
    const k = (c: string) => this.down.has(c) || this.tapped.has(c);
    let moveX = (k(keys.right) ? 1 : 0) - (k(keys.left) ? 1 : 0);
    let moveY = (k(keys.up) ? 1 : 0) - (k(keys.down) ? 1 : 0);
    let attackNormal = k(keys.normal);
    let attackReverse = k(keys.reverse);
    let jump = k(keys.jump) || (!!keys.jumpAlt && k(keys.jumpAlt));
    let dodge = k(keys.dodge);
    let catchB = k(keys.catch);
    let throwB = k(keys.throw);

    const pad = padIndex !== null ? navigator.getGamepads()[padIndex] : null;
    if (pad) {
      let ax = pad.axes[0] ?? 0, ay = -(pad.axes[1] ?? 0);
      const mag = Math.hypot(ax, ay);
      if (mag < DEADZONE) { ax = 0; ay = 0; }
      else { const sc = (mag - DEADZONE) / (1 - DEADZONE) / mag; ax *= sc; ay *= sc; }
      const b = (i: number) => pad.buttons[i]?.pressed ?? false;
      ax += (b(PAD.right) ? 1 : 0) - (b(PAD.left) ? 1 : 0);
      ay += (b(PAD.up) ? 1 : 0) - (b(PAD.down) ? 1 : 0);
      if (Math.abs(ax) > Math.abs(moveX)) moveX = Math.max(-1, Math.min(1, ax));
      if (Math.abs(ay) > Math.abs(moveY)) moveY = Math.max(-1, Math.min(1, ay));
      attackNormal ||= b(PAD.normal);
      attackReverse ||= b(PAD.reverse);
      jump ||= b(PAD.jump);
      dodge ||= b(PAD.dodge);
      catchB ||= b(PAD.catch);
      throwB ||= b(PAD.throw);
    }
    return { moveX, moveY, attackNormal, attackReverse, jump, dodge, catch: catchB, throw: throwB };
  }

  endTick(): void { this.tapped.clear(); }
}

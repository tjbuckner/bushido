import type { Fighter } from '../sim/fighter';
import { NO_INTENT, type Intent } from '../sim/types';

/**
 * Control levels, chosen per player (each local input slot has its own). They live in the input
 * layer: a filter between the pad/keyboard and the game, so the sim, bots and the other player never
 * know. A lower level only takes options away, never gives help, so mixed levels stay fair, and online
 * it's simply the filtered input that gets sent.
 *
 * - beginner: walk, stance up/down, the two cuts, sidestep. No catch / shove / throw / dirt kick, no
 *   jump, no charged cuts (a cut is one press), no hold-to-sheathe, no roll or turn off the sidestep.
 *   Catch still works while disarmed, to pick your sword back up.
 * - normal: adds jump, catch, shove, throw (its own button). Still no dirt kick, sheathe or charged cuts.
 * - expert: everything (the raw input).
 */
export type ControlLevel = 'beginner' | 'normal' | 'expert';
export const CONTROL_LEVELS: readonly ControlLevel[] = ['beginner', 'normal', 'expert'];
export const CONTROL_INFO: Record<ControlLevel, { name: string; sub: string }> = {
  beginner: { name: 'Beginner', sub: 'Move, stance, two cuts and sidestep. Nothing else to remember.' },
  normal: { name: 'Normal', sub: 'Adds jump, catch, shove and throw. No hidden combos.' },
  expert: { name: 'Expert', sub: 'Everything: dirt kick (Down + Catch), hold Up to sheathe, hold a cut to charge it.' },
};

const KEY = 'chanbara.controls';
/** Saved levels for local slots 0 and 1 (default: normal). */
export function loadControls(): [ControlLevel, ControlLevel] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown[];
    const pick = (x: unknown): ControlLevel => (CONTROL_LEVELS.includes(x as ControlLevel) ? (x as ControlLevel) : 'normal');
    return [pick(v[0]), pick(v[1])];
  } catch { return ['normal', 'normal']; }
}
export function saveControls(c: [ControlLevel, ControlLevel]): void {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ }
}

/** One per input slot: remembers the last raw input, to turn holds into single presses. */
export class ControlFilter {
  private prev: Intent = NO_INTENT;
  private muteDown = false;   // Down is ignored until released (it came with a Catch: no dirt kick, no stray stance change)

  filter(raw: Intent, level: ControlLevel, f: Fighter | null): Intent {
    const prev = this.prev;
    this.prev = raw;
    if (level === 'expert') return raw;
    const out = { ...raw };
    // A cut is one press: holding the button doesn't charge it.
    out.attackNormal = raw.attackNormal && !prev.attackNormal;
    out.attackReverse = raw.attackReverse && !prev.attackReverse;
    // Up only counts as a press (stance up); holding it never sheathes.
    if (raw.moveY > 0.5) out.moveY = prev.moveY > 0.5 ? 0 : raw.moveY;
    // Catch with Down held would be the dirt kick: make it a plain catch, and ignore that Down until it's
    // released (letting it through again a frame later would read as a fresh stance-down press).
    if (raw.catch && !prev.catch && raw.moveY < -0.5) this.muteDown = true;
    if (raw.moveY >= -0.5) this.muteDown = false;
    if (this.muteDown) out.moveY = 0;
    if (level === 'beginner') {
      out.jump = false;
      out.throw = false;
      if (!f?.disarmed) out.catch = false;                  // still picks up a dropped sword
      if (raw.dodge && !prev.dodge) out.moveX = 0;          // a plain sidestep, never a roll or a turn
    }
    return out;
  }
}

/** The live levels for local slots 0 and 1 (shared by the game loop and the menus). */
export const CONTROLS: [ControlLevel, ControlLevel] = loadControls();
/** Step a slot's level (menus: left/right) and save it. */
export function cycleControl(slot: 0 | 1, d: number): void {
  const i = CONTROL_LEVELS.indexOf(CONTROLS[slot]);
  CONTROLS[slot] = CONTROL_LEVELS[(i + (d < 0 ? CONTROL_LEVELS.length - 1 : 1)) % CONTROL_LEVELS.length]!;
  saveControls(CONTROLS);
}

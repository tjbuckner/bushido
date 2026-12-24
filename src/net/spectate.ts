import type { Intent } from '../sim/types';
import { unpackIntent } from './rollback';

/**
 * Watching a party match: plays the host's feed of confirmed inputs (party.ts) through the same
 * deterministic Match the fighters run, a few frames behind them. No predictions, so no rollbacks:
 * spectators never slow the fighters down. Behind by a lot (joined mid-match, or a hiccup), it
 * fast-forwards; those frames are flagged so effects and sounds don't fire for them.
 */
export class Spectator {
  private ins: number[] = [];   // flattened [slot0, slot1, ...] per frame
  frame = 0;                    // next frame to play
  private started = false;
  static readonly LEAD = 6;     // frames kept in hand to ride out network jitter
  static readonly BULK = 240;   // further behind than this: fast-forward

  constructor(private step: (inputs: Intent[]) => void, private onStep: (frame: number, catchingUp: boolean) => void, readonly slots = 2) {}

  push(start: number, ins: readonly number[]): void {
    const have = this.ins.length / this.slots;
    if (start > have) return;                         // a gap can't happen on a reliable channel; ignore if it does
    this.ins.push(...ins.slice((have - start) * this.slots));
  }

  get buffered(): number { return this.ins.length / this.slots - this.frame; }

  /** Call once per 60 Hz tick. Returns how many frames were played. */
  tick(): number {
    const b = this.buffered;
    if (!this.started) { if (b < Spectator.LEAD) return 0; this.started = true; }
    const bulk = b > Spectator.BULK;
    const n = b <= 0 ? 0 : bulk ? Math.min(b - Spectator.LEAD, 600) : b > 20 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const f = this.frame;
      const frameIns: Intent[] = [];
      for (let s = 0; s < this.slots; s++) frameIns.push(unpackIntent(this.ins[f * this.slots + s] ?? 0));
      this.step(frameIns);
      this.frame++;
      this.onStep(f, bulk);
    }
    return n;
  }

  /** Packed inputs played so far (for the replay recorder). */
  played(): number[] { return this.ins.slice(0, this.frame * this.slots); }
}



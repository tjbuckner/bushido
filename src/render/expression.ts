/**
 * Which face a fighter pulls this frame (faces.ts paints them). Presentation only: reads the
 * fighter's state, plus reactions main.ts feeds in from sim events. Blinks use Math.random, which
 * is fine here (render side).
 */
import type { Fighter } from '../sim/fighter';
import type { Expression } from './faces';

/** Stronger reactions override weaker ones while they last. */
const RANK: Record<Expression, number> = { neutral: 0, blink: 0, talkA: 1, talkO: 1, yell: 2, grimace: 3, shock: 4, dead: 5 };
const TALK: Expression[] = ['talkA', 'neutral', 'talkO', 'talkA', 'neutral', 'talkO', 'neutral'];

export class FaceDriver {
  private hold: { e: Expression; t: number } | null = null;
  private blinkIn = 1.5 + Math.random() * 3;
  private blinkT = 0;
  private talkT = 0;

  /** A sim event happened to this fighter: hold `e` for `secs` (unless something stronger is showing). */
  react(e: Expression, secs: number): void {
    if (!this.hold || RANK[e] >= RANK[this.hold.e]) this.hold = { e, t: secs };
  }

  /** dt in seconds of game time; talking = mouth flaps (intro line, victory shout). */
  update(f: Fighter, dt: number, talking: boolean): Expression {
    if (f.state.t === 'dead') { this.hold = null; return 'dead'; }
    if (this.hold) {
      this.hold.t -= dt;
      if (this.hold.t > 0) return this.hold.e;
      this.hold = null;
    }
    const s = f.state;
    // Kiai: yell through a held charge and the swing itself (startup + active), not the recovery.
    if (s.t === 'attack' && ((s.held && (s.charge ?? 0) > 0) || s.frame < s.move.startup + s.move.active)) return 'yell';
    if (s.t === 'stagger') return s.down ? 'shock' : 'grimace';
    if (talking) { this.talkT += dt; return TALK[Math.floor(this.talkT * 9) % TALK.length]!; }
    this.talkT = 0;
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blinkT = 0.12; this.blinkIn = 2 + Math.random() * 4; }
    if (this.blinkT > 0) { this.blinkT -= dt; return 'blink'; }
    return 'neutral';
  }
}

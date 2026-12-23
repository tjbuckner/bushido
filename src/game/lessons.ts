/**
 * Guided lessons in the training room: six short goals against the scripted dummy (training.ts), each
 * unlocking the next. Render-free (main.ts draws the panel), so tests can drive it with a world.
 * Text uses [sq] [tri] [ci] [x] [l1] button tokens, drawn as glyphs + keys by main.ts.
 */
import type { World } from '../sim/world';
import type { Ruleset } from '../sim/rules';
import type { DummyConfig } from './training';

export interface Lesson {
  jp: string; title: string; text: string;
  dummy: Partial<DummyConfig>;
  need: number;
  /** Progress made this tick (0 if none). `seen` keeps per-lesson memory (e.g. stances visited). */
  progress(w: World, you: number, seen: Set<string>): number;
  /** Skipped when this rule is off (e.g. no catches in the Beginner preset). */
  rule?: keyof Ruleset;
}

const events = (w: World) => w.events;
export const LESSONS: Lesson[] = [
  { jp: '斬る', title: 'CUT', text: 'Walk in and cut the dummy: [sq] slash, [tri] thrust. One clean cut ends a round.', dummy: { behaviour: 'guard', stance: 'high' }, need: 2,
    progress: (w, you) => events(w).filter((e) => e.type === 'hit' && e.attacker === you).length },
  { jp: '構え', title: 'STANCE', text: 'Up and down change your stance: high, mid, low. Visit high and low. Each stance has its own cuts.', dummy: { behaviour: 'guard' }, need: 2,
    progress: (w, you, seen) => { const s = w.fighters[you]?.stance; if (!s || s === 'mid' || seen.has(s)) return 0; seen.add(s); return 1; } },
  { jp: '防ぐ', title: 'BLOCK', text: 'The dummy cuts on a rhythm. Stay in mid stance and don\u2019t move: your held sword is in the way and blocks it. Block twice.', dummy: { behaviour: 'attack', stance: 'mid', reverse: true, period: 90 }, need: 2,
    progress: (w, you) => events(w).filter((e) => e.type === 'clash' && ((e.block && e.b === you) || (e.perfect && e.by === you))).length },
  { jp: '見切り', title: 'DODGE', text: 'Press [ci] just as its cut starts: a perfect dodge freezes the attacker, so cut it back. One perfect dodge.', dummy: { behaviour: 'attack', stance: 'mid', period: 90 }, need: 1,
    progress: (w, you) => events(w).filter((e) => e.type === 'evade' && e.defender === you).length },
  { jp: '取る', title: 'CATCH', text: 'Hold [l1] in the cut\u2019s stance just before it lands to catch the blade. Catch one cut.', dummy: { behaviour: 'attack', stance: 'mid', period: 100 }, need: 1, rule: 'catches',
    progress: (w, you) => events(w).filter((e) => e.type === 'catch' && e.catcher === you).length },
  { jp: '勝負', title: 'DUEL', text: 'Now it blocks and cuts back. Find an opening and take it down twice.', dummy: { behaviour: 'block → attack', stance: 'mid' }, need: 2,
    progress: (w, you) => events(w).filter((e) => e.type === 'hit' && e.attacker === you && e.fatal).length },
];

/** Lessons that apply under these rules, in order. */
export const lessonsFor = (rules: Ruleset): Lesson[] => LESSONS.filter((l) => !l.rule || rules[l.rule]);

export class LessonRun {
  k = 0; prog = 0; doneAt = -1;
  seen = new Set<string>();
  constructor(readonly list: Lesson[], private readonly you = 0) {}
  get lesson(): Lesson | undefined { return this.list[this.k]; }
  get finished(): boolean { return this.k >= this.list.length; }
  /** Call after each tick. Returns true on the tick the current lesson is completed. */
  step(w: World): boolean {
    const l = this.lesson;
    if (!l || this.doneAt >= 0) return false;
    this.prog = Math.min(l.need, this.prog + l.progress(w, this.you, this.seen));
    if (this.prog >= l.need) { this.doneAt = w.tick; return true; }
    return false;
  }
  next(): void { this.k++; this.prog = 0; this.doneAt = -1; this.seen = new Set(); }
}

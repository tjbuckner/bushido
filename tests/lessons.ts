// Guided lessons (src/game/lessons.ts): each goal can actually be completed on the real sim.
import { Match, type Side } from '../src/game/match';
import { Dummy, defaultDummy } from '../src/game/training';
import { LESSONS, LessonRun, lessonsFor } from '../src/game/lessons';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';
import { NO_INTENT, type Intent } from '../src/sim/types';
import type { World } from '../src/sim/world';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };

/** Play lesson k with your intents from `you`; returns the progress reached. */
function play(k: number, you: (t: number, w: World) => Intent, ticks = 900, gap = 1.9): number {
  const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
  const m = new Match([human(0), human(1)], 1e9, 1, { ...DEFAULT_RULES, startGap: gap }, 'duel');
  const run = new LessonRun(LESSONS);
  for (let i = 0; i < k; i++) run.next();
  const d = new Dummy();
  d.cfg = { ...defaultDummy(), ...run.lesson!.dummy };
  for (let t = 0, ft = 0; t < ticks && run.doneAt < 0; t++) {
    if (m.phase !== 'fight') { m.step([NO_INTENT, NO_INTENT]); continue; }
    m.step([you(ft++, m.world), d.intent(m.world)]);
    run.step(m.world);
  }
  return run.doneAt >= 0 ? run.lesson!.need : run.prog;
}
const every = (n: number, i: Partial<Intent>) => (t: number): Intent => (t % n === 0 ? { ...NO_INTENT, ...i } : NO_INTENT);

check(play(0, every(40, { attackNormal: true })) === 2, 'CUT: two cuts on the guarding dummy complete it');
check(play(1, (t) => ({ ...NO_INTENT, moveY: t % 30 < 4 ? (t % 120 < 30 ? 1 : -1) : 0 }), 300) === 2, 'STANCE: visiting high and low completes it');
check(play(2, () => NO_INTENT) === 2, 'BLOCK: standing in the dummy\u2019s stance blocks its cuts');
check(play(2, (t) => ({ ...NO_INTENT, moveY: t < 3 ? 1 : 0 })) < 2, 'BLOCK: in the wrong stance you don\u2019t block');
// DODGE: some press timing (frames after the dummy's swing starts) gives a perfect dodge.
const hits: number[] = [];
for (let fr = 0; fr < 14 && !hits.length; fr++) if (play(3, (_t, w) => ({ ...NO_INTENT, dodge: w.fighters[1]!.state.t === 'attack' && (w.fighters[1]!.state as { frame: number }).frame === fr }), 900, 2.2) === 1) hits.push(fr);
check(hits.length > 0, `DODGE: a well-timed dodge completes it (press on the dummy's swing frame ${hits[0]})`);
check(lessonsFor({ ...DEFAULT_RULES, catches: false }).every((l) => l.title !== 'CATCH'), 'CATCH is skipped when catches are off');
check(lessonsFor({ ...DEFAULT_RULES, catches: true }).length === LESSONS.length, 'all lessons with catches on');
process.exit(failed ? 1 : 0);

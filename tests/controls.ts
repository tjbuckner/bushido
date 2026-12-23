// Control levels (src/input/controls.ts): each filters one player's input before the game sees it.
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { ControlFilter, type ControlLevel } from '../src/input/controls';
import { DEFAULT_RULES, SHEATHE } from '../src/sim/rules';
import { NO_INTENT, type Intent } from '../src/sim/types';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
/** A fight at `gap`, player 0 on `level`; feeds raw inputs through the filter, returns the event types. */
function play(level: ControlLevel, inputs: (t: number) => Intent, n: number, gap = 1.8) {
  const m = new Match([human(0), human(1)], 5, 1, { ...DEFAULT_RULES, startGap: gap, chargedCuts: true }, 'duel');
  while (m.phase !== 'fight') m.step([NO_INTENT, NO_INTENT]);
  const filt = new ControlFilter(), f = m.world.fighters[0]!;
  const ev: string[] = []; const states = new Set<string>(); let maxCharge = 0;
  for (let t = 0; t < n; t++) {
    m.step([filt.filter(inputs(t), level, f), NO_INTENT]);
    for (const e of m.world.events) ev.push(e.type);
    states.add(f.state.t + (f.state.t === 'shove' && f.state.dirt ? ':dirt' : ''));
    if (f.state.t === 'attack') maxCharge = Math.max(maxCharge, f.state.charge ?? 0);
  }
  return { m, f, ev, states, maxCharge };
}
const CATCH: Intent = { ...NO_INTENT, catch: true };
const DIRT: Intent = { ...NO_INTENT, catch: true, moveY: -1 };
const UP: Intent = { ...NO_INTENT, moveY: 1 };

check(play('beginner', (t) => (t === 0 ? CATCH : NO_INTENT), 20).states.has('catch') === false, 'beginner: Catch does nothing');
check(play('normal', (t) => (t === 0 ? CATCH : NO_INTENT), 20).states.has('catch'), 'normal: Catch catches');
check(play('beginner', () => ({ ...NO_INTENT, jump: true }), 20).f.pos.y === 0 && play('normal', (t) => ({ ...NO_INTENT, jump: t === 0 }), 10).f.pos.y > 0, 'beginner has no jump; normal does');
{
  const held = (lv: ControlLevel) => play(lv, (t) => ({ ...NO_INTENT, attackNormal: t < 40 }), 60, 4).maxCharge;
  check(held('normal') === 0 && held('expert') > 0, `holding a cut charges it only in expert (normal ${held('normal')}, expert ${held('expert')})`);
}
{
  const n = play('normal', (t) => (t < 4 ? DIRT : NO_INTENT), 30);
  check(!n.states.has('shove:dirt') && n.f.stance === 'mid', `normal: Down + Catch is a plain catch, stance kept (${[...n.states].join(',')}, ${n.f.stance})`);
  const e = play('expert', (t) => (t === 0 ? DIRT : NO_INTENT), 30);
  check(e.states.has('shove:dirt'), 'expert: Down + Catch kicks dirt');
}
{
  const hold = (lv: ControlLevel) => play(lv, (t) => (t === 0 ? UP : t < 20 ? NO_INTENT : t < 20 + SHEATHE.hold + 4 ? UP : NO_INTENT), 80, 4).f.sheathed;
  check(!hold('normal') && hold('expert'), 'holding Up at high sheathes only in expert');
}
{
  // Beginner disarmed: Catch still picks the sword up (it's the only way back).
  const r = play('beginner', () => NO_INTENT, 1, 4);
  const filt = new ControlFilter(); r.f.disarmed = true;
  check(filt.filter(CATCH, 'beginner', r.f).catch, 'beginner: Catch still works while disarmed (pick up)');
}
process.exit(failed ? 1 : 0);

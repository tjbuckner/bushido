// Training room: each dummy behaviour really does its job on the real sim, and the readout reports it.
import { Match, type Side } from '../src/game/match';
import { Dummy, type Behaviour } from '../src/game/training';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';
import { NO_INTENT, type Intent } from '../src/sim/types';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };

function run(behaviour: Behaviour, you: (t: number) => Intent, ticks = 600, gap = 2.0) {
  const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
  const m = new Match([human(0), human(1)], 1e9, 1, { ...DEFAULT_RULES, startGap: gap }, 'duel');
  while (m.phase !== 'fight') m.step([NO_INTENT, NO_INTENT]);
  const d = new Dummy();
  d.cfg.behaviour = behaviour;
  const seen: string[] = [];
  const states = new Set<string>();
  let adv: number | null = null;
  for (let t = 0; t < ticks && m.phase === 'fight'; t++) {
    m.step([you(t), d.intent(m.world)]);
    d.observe(m.world);
    states.add(m.world.fighters[1]!.state.t);
    if (d.last && seen.at(-1) !== d.last) seen.push(d.last);
    if (d.advantage !== null) adv = d.advantage;
  }
  return { seen, states, adv };
}
const tap = (at: number, i: Partial<Intent>) => (t: number): Intent => (t === at ? { ...NO_INTENT, ...i } : NO_INTENT);

const att = run('attack', () => NO_INTENT, 400, 1.6);
check(att.states.has('attack'), `attack: the dummy swings (${[...att.states]})`);
const dod = run('dodge', tap(30, { attackNormal: true }));
check(dod.states.has('dodge'), `dodge: the dummy steps aside when you cut (${dod.seen.join(' / ') || 'no events'})`);
const blk = run('block → attack', tap(30, { attackNormal: true }), 300, 1.9);
check(blk.seen.some((s) => s.includes('blocked')) && blk.states.has('attack'), `block → attack: blocks then answers (${blk.seen.join(' / ')})`);
const g = run('guard', tap(30, { attackNormal: true }), 300, 1.9);
check(g.adv !== null, `guard: frame advantage measured after the exchange (${g.seen.join(' / ')}, ${g.adv})`);
const c = run('catch', tap(30, { attackNormal: true }), 300, 1.9);
check(c.states.has('catch'), `catch: the dummy tries to catch your cut (${c.seen.join(' / ')})`);
process.exit(failed ? 1 : 0);

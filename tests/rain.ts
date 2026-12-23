// Rain Village (STAGE_HAZARDS.rain.slick): knockback slides further in the mud, only with hazards on.
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';
import { NO_INTENT } from '../src/sim/types';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
/** P0 shoves P1; how far P1 ends up sliding. */
function shove(stage: string, hazards = true): number {
  const m = new Match([human(0), human(1)], 5, 1, { ...DEFAULT_RULES, hazards, startGap: 0.8 }, 'duel', stage);
  while (m.phase !== 'fight') m.step([NO_INTENT, NO_INTENT]);
  const x0 = m.world.fighters[1]!.pos.x;
  for (let t = 0; t < 60; t++) m.step([t === 0 ? { ...NO_INTENT, catch: true, moveX: 1 } : NO_INTENT, NO_INTENT]);
  return m.world.fighters[1]!.pos.x - x0;
}
const dry = shove('dojo'), mud = shove('rain'), off = shove('rain', false);
check(dry > 0.3, `a shove pushes them back (${dry.toFixed(2)} m)`);
check(mud > dry * 1.3, `in the mud it slides further (${mud.toFixed(2)} vs ${dry.toFixed(2)} m)`);
check(Math.abs(off - dry) < 0.01, 'with stage hazards off, mud is like any floor');
process.exit(failed ? 1 : 0);

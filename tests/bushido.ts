// Bushido code (Ruleset.bushidoCode, decided in Match.step): kills on a downed or fleeing enemy are
// DISHONOURED in the round log; fair kills aren't; the title and switch follow.
import { Match, type Side } from '../src/game/match';
import { rankOf } from '../src/game/rank';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES, type Ruleset } from '../src/sim/rules';
import { NO_INTENT, type Intent } from '../src/sim/types';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });

/** P0 cuts P1 (set up by `setup` each tick until the cut lands); returns the first round's log row. */
function kill(setup: (m: Match) => void, p1: Intent = NO_INTENT, rules: Ruleset = DEFAULT_RULES, chase = 0) {
  const m = new Match([human(0), human(1)], 5, 1, { ...rules, startGap: 1.6 }, 'duel');
  while (m.phase !== 'fight') m.step([NO_INTENT, NO_INTENT]);
  for (let t = 0; t < 400 && !m.log.length; t++) {
    if (m.world.fighters[1]!.state.t !== 'dead') setup(m);
    m.step([{ ...NO_INTENT, moveX: chase, attackNormal: t % 30 === 0 }, p1]);
  }
  return m.log[0];
}
const fair = kill(() => {});
check(!!fair && fair.winner === 0 && fair.dishonour === -1, `a fair kill is honourable (${fair?.how}, dishonour ${fair?.dishonour})`);
const downed = kill((m) => { const f = m.world.fighters[1]!; if (f.state.t !== 'stagger') f.state = { t: 'stagger', frame: 0, duration: 120, down: true }; });
check(downed?.dishonour === 0 && downed.why === 'downed', `cutting a downed enemy is DISHONOURED (${downed?.why})`);
// Sneak attack: P0 presses a cut during the bow, runs in and cuts the still-bowing P1.
{
  const m = new Match([human(0), human(1)], 5, 1, { ...DEFAULT_RULES, bowAttack: true, startGap: 2.4 }, 'duel');
  let t = 0;
  while (m.phase === 'intro' && t < 400) { m.step([{ ...NO_INTENT, moveX: 1, attackNormal: t % 25 === 0 }, NO_INTENT]); t++; }
  for (let k = 0; k < 10; k++) m.step([NO_INTENT, NO_INTENT]);
  const r = m.log[0];
  check(m.broke[0] === true || !!r, 'pressing a cut during the bow breaks it');
  check(r?.winner === 0 && r.dishonour === 0 && r.why === 'bow', `a kill during the bow is DISHONOURED (${r?.why}, winner ${r?.winner}, at tick ${t})`);
}
{
  const m = new Match([human(0), human(1)], 5, 1, { ...DEFAULT_RULES, bowAttack: true, startGap: 2.4 }, 'duel');
  for (let t = 0; m.phase === 'intro'; t++) m.step([{ ...NO_INTENT, moveX: 1 }, NO_INTENT]);
  check(Math.abs(m.world.fighters[0]!.pos.x + 1.2) < 0.01, 'walking during the bow does nothing (only a cut breaks it)');
}
const off = kill((m) => { const f = m.world.fighters[1]!; if (f.state.t !== 'stagger') f.state = { t: 'stagger', frame: 0, duration: 120, down: true }; }, NO_INTENT, { ...DEFAULT_RULES, bushidoCode: false });
{
  const m = new Match([human(0), human(1)], 5, 1, { ...DEFAULT_RULES, startGap: 2.4 }, 'duel');
  for (let t = 0; m.phase === 'intro'; t++) m.step([{ ...NO_INTENT, attackNormal: t % 25 === 0 }, NO_INTENT]);
  check(!m.broke[0], 'sneak attack is off by default: a cut press during the bow does nothing');
}
check(off?.dishonour === -1, 'with the code off, nothing is dishonoured');
check(rankOf(downed ? [downed] : [], 0, 'duel')?.name === 'DISHONOURED', 'the results title is DISHONOURED');
process.exit(failed ? 1 : 0);

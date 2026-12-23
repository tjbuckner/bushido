// Sheathe mid-fight (Ruleset.sheathe): Up at high sheathes; the next cut is a faster draw-cut from mid;
// no guard while sheathed; any stance change draws; the switch turns it off.
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES, SHEATHE, type Ruleset } from '../src/sim/rules';
import { NO_INTENT, type Intent } from '../src/sim/types';
import { guardSegment } from '../src/sim/combat';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
function fight(rules: Ruleset = DEFAULT_RULES, gap = 4) {
  const m = new Match([human(0), human(1)], 5, 1, { ...rules, startGap: gap }, 'duel');
  while (m.phase !== 'fight') m.step([NO_INTENT, NO_INTENT]);
  return m;
}
const UP: Intent = { ...NO_INTENT, moveY: 1 };
/** Up to high, then hold Up to sheathe; wait it out. */
function sheathe(m: Match, hold = SHEATHE.hold + 2) {
  m.step([UP, NO_INTENT]); for (let t = 0; t < 20; t++) m.step([NO_INTENT, NO_INTENT]);
  for (let t = 0; t < hold; t++) m.step([UP, NO_INTENT]);
  m.step([NO_INTENT, NO_INTENT]); for (let t = 0; t < SHEATHE.time + 2; t++) m.step([NO_INTENT, NO_INTENT]);
}
{
  const m = fight(); sheathe(m);
  const f = m.world.fighters[0]!;
  check(f.sheathed && f.stance === 'high', 'holding Up at high stance sheathes the sword');
  m.step([{ ...NO_INTENT, attackNormal: true }, NO_INTENT]);
  const s = f.state;
  const mid = f.weapon.moves.find((mv) => mv.stance === 'mid' && mv.kind === 'normal')!;
  check(s.t === 'attack' && !!s.draw && s.move.startup === Math.max(SHEATHE.minStartup, mid.startup - SHEATHE.faster) && !f.sheathed,
    `a cut press is a draw-cut: the mid cut, faster (startup ${s.t === 'attack' ? s.move.startup : '?'} vs ${mid.startup})`);
}
{
  const m = fight(); sheathe(m, 3);
  check(!m.world.fighters[0]!.sheathed, "a tap of Up at high doesn’t sheathe (no accidents)");
}
{
  const m = fight(); sheathe(m);
  m.step([{ ...NO_INTENT, moveY: -1 }, NO_INTENT]);
  check(!m.world.fighters[0]!.sheathed, 'a stance change draws the sword');
}
{
  // Guards block geometrically with the held blade (guardSegment): sheathed, there is none.
  const m = fight(); const f = m.world.fighters[0]!;
  const drawn = guardSegment(f); f.sheathed = true; const sh = guardSegment(f);
  check(drawn !== null && sh === null, 'sheathed, there is no guard blade to block with');
}
{
  const m = fight({ ...DEFAULT_RULES, sheathe: false }); sheathe(m);
  check(!m.world.fighters[0]!.sheathed, 'with the rule off, Up at high does nothing');
}
process.exit(failed ? 1 : 0);

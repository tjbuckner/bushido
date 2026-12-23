// Dying blow (Ruleset.dyingBlow): a body kill on a fighter mid-swing leaves their swing live; if it
// lands both die (a trade); head kills and spent swings are instant; the switch turns it off.
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES, type Ruleset } from '../src/sim/rules';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const bot = (level: number): Side => ({ name: 'b', look: MUSASHI, costume: 0, control: { kind: 'bot', level }, wins: 0 });
function sweep(rules: Ruleset) {
  let dying = 0, last = 0, trades = 0, rounds = 0, headDying = 0, stuck = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const m = new Match([bot(7), bot(7)], 5, seed, rules, 'duel');
    let t = 0;
    for (; t < 60 * 60 * 6 && m.phase !== 'over'; t++) {
      m.step([]);
      for (const e of m.world.events) if (e.type === 'hit') { if (e.dying) { dying++; if (e.zone === 'head') headDying++; } if (e.last && e.fatal) last++; }
      if (m.world.fighters.some((f) => f.dying > 40)) stuck++;
    }
    rounds += m.log.length; trades += m.log.filter((r) => r.how === 'trade').length;
  }
  return { dying, last, trades, rounds, headDying, stuck };
}
const on = sweep(DEFAULT_RULES);
check(on.dying > 0, `dying blows happen (${on.dying} in ${on.rounds} rounds)`);
check(on.headDying === 0, 'head kills are always instant');
check(on.last > 0 && on.trades >= on.last, `a fatal dying blow is scored as a trade (${on.last} fatal last cuts, ${on.trades} trades)`);
check(on.stuck === 0, 'nobody stays dying past the window');
const off = sweep({ ...DEFAULT_RULES, dyingBlow: false });
check(off.dying === 0, 'with the rule off, kills are instant');
process.exit(failed ? 1 : 0);

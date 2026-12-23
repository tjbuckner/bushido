// The iai bot style (Yojimbo): sheathes out of range and lands draw-cuts, stays deterministic, and is
// no pushover against a default bot of the same level. Part of `npm run check`.
import { Bot } from '../src/bot/bot';
import { KATANA } from '../src/sim/data/katana';
import { DEFAULT_RULES } from '../src/sim/rules';
import { createDuel, stepWorld } from '../src/sim/world';

let failures = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; };

function round(seed: number, flip: boolean) {
  const w = createDuel(KATANA, KATANA, DEFAULT_RULES.startGap);
  const iaiSlot = flip ? 1 : 0;
  const bots = [0, 1].map((i) => new Bot(i, 7, seed * 2 + i + 1, i === iaiSlot ? 'iai' : 'default'));
  let sheathes = 0, draws = 0, drawKills = 0, wasSheathed = false;
  for (let t = 0; t < 3600; t++) {
    stepWorld(w, bots.map((b) => b.think(w)));
    const me = w.fighters[iaiSlot]!;
    if (me.sheathed && !wasSheathed) sheathes++;
    wasSheathed = me.sheathed;
    for (const e of w.events) if (e.type === 'hit' && e.attacker === iaiSlot && e.draw) { draws++; if (e.fatal) drawKills++; }
    const dead = w.fighters.map((f) => f.state.t === 'dead');
    if (dead[0] || dead[1]) {
      return { sheathes, draws, drawKills, iaiWon: !dead[iaiSlot] && dead[1 - iaiSlot]!, json: JSON.stringify(w) };
    }
  }
  return { sheathes, draws, drawKills, iaiWon: false, json: JSON.stringify(w) };
}

let sheathes = 0, draws = 0, drawKills = 0, wins = 0;
const N = 40;
for (let s = 0; s < N; s++) {
  const r = round(s, s % 2 === 1);
  sheathes += r.sheathes; draws += r.draws; drawKills += r.drawKills; if (r.iaiWon) wins++;
}
console.log(`  ${N} rounds L7 iai vs L7 default: ${sheathes} sheathes, ${draws} draw-cut hits (${drawKills} kills), iai won ${wins}`);
check('the iai bot sheathes (at least one per two rounds)', sheathes >= N / 2);
check('the iai bot lands draw-cuts', draws >= N / 8);
check('the iai bot wins at least a third of rounds against a default bot', wins >= N / 3);
check('iai bot rounds are deterministic', round(7, false).json === round(7, false).json);
process.exit(failures ? 1 : 0);

// Round flow: bots play a first-to-3 match through intro -> fight -> outcome -> next round -> over.
import { Match } from '../src/game/match';
import type { Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}

const side = (name: string, level: number, costume: number): Side =>
  ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
const m = new Match([side('A', 6, 0), side('B', 6, 1)], 3, 42);
const phases = new Set<string>();
let slowmoSeen = false;
for (let t = 0; t < 60 * 60 * 5 && m.phase !== 'over'; t++) {
  m.step([]);
  phases.add(m.phase);
  if (m.timeScale < 1) slowmoSeen = true;
}
console.log(`rounds ${m.round}, score ${m.sides[0].wins}-${m.sides[1].wins}, log: ${m.log.map((r) => `${r.winner < 0 ? 'draw' : 'AB'[r.winner]}/${r.how}/${(r.ticks / 60).toFixed(1)}s`).join(' ')}`);
check('match reaches game over', m.phase === 'over');
check('someone reached 3 wins', m.sides.some((s) => s.wins === 3));
check('every round was logged', m.log.length === m.round);
check('went through intro, fight and outcome', ['intro', 'fight', 'outcome'].every((p) => phases.has(p)));
check('kill cam slow motion happened', slowmoSeen);
m.rematch();
check('rematch resets the score', m.sides.every((s) => s.wins === 0) && m.round === 1 && m.phase === 'intro');

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

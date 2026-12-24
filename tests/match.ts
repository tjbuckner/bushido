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
console.log(`rounds ${m.round}, score ${m.sides[0]!.wins}-${m.sides[1]!.wins}, log: ${m.log.map((r) => `${r.winner < 0 ? 'draw' : 'AB'[r.winner]}/${r.how}/${(r.ticks / 60).toFixed(1)}s`).join(' ')}`);
check('match reaches game over', m.phase === 'over');
check('someone reached 3 wins', m.sides.some((s) => s.wins === 3));
check('every round was logged', m.log.length === m.round);
check('went through intro, fight and outcome', ['intro', 'fight', 'outcome'].every((p) => phases.has(p)));
check('kill cam slow motion happened', slowmoSeen);
m.rematch();
check('rematch resets the score', m.sides.every((s) => s.wins === 0) && m.round === 1 && m.phase === 'intro');

// Tug of war: bots play until someone runs off the last screen.
{
  const run = (seed: number) => {
    const t = new Match([side('A', 7, 0), side('B', 7, 1)], 99, seed, undefined, 'tug');
    const screens = new Set<number>();
    let ticks = 0, runnerChanges = 0, last = -1;
    for (; ticks < 60 * 60 * 10 && t.phase !== 'over'; ticks++) {
      t.step([]);
      screens.add(t.tug.screen);
      if (t.runner !== last) { runnerChanges++; last = t.runner; }
    }
    return { t, screens, ticks, runnerChanges };
  };
  const a = run(5), b = run(5);
  console.log(`tug: winner ${'AB'[a.t.tug.winner] ?? '-'} after ${(a.ticks / 60).toFixed(0)}s, kills ${a.t.log.length}, screens visited ${[...a.screens].sort((x, y) => x - y).join(',')}, right of way changed ${a.runnerChanges - 1}x`);
  check('tug: someone runs off the last screen and wins', a.t.phase === 'over' && a.t.tug.winner >= 0);
  check('tug: the fight moved across several screens', a.screens.size >= 3);
  check('tug: same seed, same match (deterministic)', a.ticks === b.ticks && a.t.tug.winner === b.t.tug.winner && a.t.log.length === b.t.log.length);
  const snap = a.t.snapshot();
  a.t.rematch();
  a.t.restore(snap);
  check('tug: snapshot/restore keeps the tug state', a.t.phase === 'over' && a.t.tug.winner === b.t.tug.winner);
}

// Relay (teamSize > 1): teammates take turns.
{
  // Duel: the side that loses a round sends in its next member; the winner stays.
  const d = new Match([side('A', 9, 0), side('B', 3, 1)], 3, 7, undefined, 'duel', 'dojo', 3);
  let rotations = 0, wrongRotation = 0, prevUp = [...d.up], prevLog = 0;
  for (let t = 0; t < 60 * 60 * 5 && d.phase !== 'over'; t++) {
    d.step([]);
    if (d.log.length > prevLog) {
      const r = d.log[d.log.length - 1]!;
      [0, 1].forEach((i) => {
        const moved = d.up[i] !== prevUp[i];
        if (moved) rotations++;
        if (moved !== (r.winner !== i)) wrongRotation++;      // losers (and both, in a trade) pass it on
      });
      prevUp = [...d.up]; prevLog = d.log.length;
    }
  }
  check('relay duel: losers pass the pad, winners stay on', rotations > 0 && wrongRotation === 0);
  check('relay duel: the member number cycles 1..3', d.up.every((u) => u >= 0 && u < 3) && d.memberName(0).startsWith('A·'));
  // Tug: each death passes it on; snapshot/restore keeps who's up.
  const t2 = new Match([side('A', 7, 0), side('B', 7, 1)], 99, 5, undefined, 'tug', 'dojo', 2);
  let deaths = 0;
  for (let k = 0; k < 60 * 60 * 3 && t2.phase !== 'over'; k++) { const before = t2.log.length; t2.step([]); deaths += t2.log.length - before; }
  const kills = t2.log.filter((r) => r.winner >= 0);
  const expected = [0, 1].map((i) => t2.log.reduce((n, r) => n + (r.winner !== i ? 1 : 0), 0) % 2);
  check('relay tug: every death hands over to the next member', deaths > 0 && kills.length > 0 && t2.up.every((u, i) => u === expected[i]));
  const snap = t2.snapshot(); const up = [...t2.up];
  t2.up = [1 - up[0]!, 1 - up[1]!];
  t2.restore(snap);
  check('relay: snapshot/restore keeps who is up', t2.up[0] === up[0] && t2.up[1] === up[1]);
}

// Winner stays on (queue): the loser hands over the controller and joins the back of the line.
{
  const k = new Match([side('A', 6, 0), side('B', 6, 1)], 3, 11, undefined, 'duel', 'dojo', 1, 4);
  let ok = true, prevLog = 0, prevSeat = [...k.king!.seat];
  for (let t = 0; t < 60 * 60 * 10 && k.phase !== 'over'; t++) {
    k.step([]);
    if (k.log.length > prevLog) {
      const r = k.log[k.log.length - 1]!, kk = k.king!;
      if (r.winner >= 0 && (kk.wins[prevSeat[r.winner]!] ?? 0) < 3) {   // not the winning round: nobody rotates then
        if (kk.seat[r.winner] !== prevSeat[r.winner]) ok = false;                      // the winner stays
        if (kk.seat[1 - r.winner] === prevSeat[1 - r.winner]) ok = false;              // the loser is replaced
        if (kk.line[kk.line.length - 1] !== prevSeat[1 - r.winner]) ok = false;        // ...and waits at the back
      }
      if (new Set([...kk.seat, ...kk.line]).size !== 4) ok = false;                    // nobody lost or doubled
      prevSeat = [...kk.seat]; prevLog = k.log.length;
    }
  }
  const champ = k.king!.wins.findIndex((w) => w >= 3);
  check('winner stays on: winners keep the seat, losers go to the back of the line', ok && k.log.length >= 3);
  check('winner stays on: the first player to 3 wins takes the match', k.phase === 'over' && champ >= 0 && k.memberName(k.matchWinner) === `P${champ + 1}`);
  const snap = k.snapshot(); k.rematch();
  const reset = k.king!.wins.every((w) => w === 0);
  k.restore(snap);
  const back: number = k.king!.wins[champ] ?? -1;
  check('winner stays on: rematch resets the line; restore brings it back', reset && back === 3);
}

// Brawl: four fighters, everyone for themselves; a round goes to the last one standing.
{
  const run = () => {
    const sides: Side[] = [0, 1, 2, 3].map((i) => ({ name: 'ABCD'[i]!, look: MUSASHI, costume: i % 2, control: { kind: 'bot' as const, level: 6 }, wins: 0 }));
    const b = new Match(sides, 3, 21);
    let ok = true, prev = 0;
    for (let t = 0; t < 60 * 60 * 15 && b.phase !== 'over'; t++) {
      b.step([]);
      if (b.log.length > prev) {
        prev = b.log.length;
        const r = b.log[prev - 1]!, standing = b.world.fighters.filter((f) => f.state.t !== 'dead');
        if (standing.length > 1 || (r.winner >= 0 && standing[0] !== b.world.fighters[r.winner])) ok = false;
      }
    }
    return { ok, over: b.phase === 'over', log: b.log.map((r) => r.winner + ':' + r.ticks).join(' '), teams: new Set(b.world.fighters.map((f) => f.team)).size };
  };
  const one = run(), two = run();
  check('brawl: 4 fighters on 4 teams, each round won by the last one standing', one.ok && one.teams === 4 && one.over);
  check('brawl: same seed, same rounds', one.log === two.log);
}

// 2v2 (Match.teams): sides alternate teams; a round ends only when a whole team is down; teammates
// share every win; nobody is ever cut by a teammate.
{
  const run = (seed: number) => {
    const b = new Match([side('A1', 6, 0), side('B1', 6, 1), side('A2', 6, 0), side('B2', 6, 1)], 3, seed, undefined, 'duel', 'dojo', 1, 0, true);
    let ok = true, friendly = 0, prev = 0, standingAtEnd = '';
    for (let t = 0; t < 60 * 60 * 10 && b.phase !== 'over'; t++) {
      b.step([]);
      for (const e of b.world.events) if (e.type === 'hit' && b.world.fighters[e.attacker]?.team === b.world.fighters[e.defender]?.team) friendly++;
      if (b.log.length > prev) {
        prev = b.log.length;
        const r = b.log[prev - 1]!, up = b.world.fighters.filter((f) => f.state.t !== 'dead');
        standingAtEnd += `${up.map((f) => f.team).join('')}|`;
        if (new Set(up.map((f) => f.team)).size > 1 || (r.winner >= 0 && up.some((f) => f.team !== r.winner))) ok = false;
      }
    }
    const shared = b.sides[0]!.wins === b.sides[2]!.wins && b.sides[1]!.wins === b.sides[3]!.wins;
    return { ok, friendly, shared, over: b.phase === 'over', winner: b.matchWinner, teams: b.world.fighters.map((f) => f.team).join(''), log: b.log.map((r) => r.winner + ':' + r.ticks).join(' '), standingAtEnd };
  };
  const one = run(5), two = run(5);
  console.log(`2v2: winner team ${one.winner}, rounds ${one.log}, standing at each round's end ${one.standingAtEnd}`);
  check('2v2: teams 0101, the match ends with one winning team', one.teams === '0101' && one.over && (one.winner === 0 || one.winner === 1));
  check('2v2: each round ends only when one team is left (and it wins)', one.ok);
  check('2v2: teammates share their wins', one.shared);
  check('2v2: no friendly fire', one.friendly === 0);
  check('2v2: same seed, same rounds', one.log === two.log);
  const odd = new Match([side('A', 6, 0), side('B', 6, 1), side('C', 6, 0)], 3, 1, undefined, 'duel', 'dojo', 1, 0, true);
  check('2v2: an odd number of sides falls back to a free-for-all', !odd.teams && new Set(odd.world.fighters.map((f) => f.team)).size === 3);
}

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

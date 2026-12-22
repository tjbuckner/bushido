// Iaijutsu draw (src/game/iai.ts): the earlier press wins with a real cut, a press before the signal
// faults, bots react by level, neither side is favoured, and snapshots restore it exactly.
import { Match, INTRO_TICKS } from '../src/game/match';
import type { Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { NO_INTENT } from '../src/sim/types';
import type { Intent } from '../src/sim/types';
import { reactionMs } from '../src/game/iai';
import { hashWorld } from '../src/sim/snapshot';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}
const bot = (name: string, level: number): Side => ({ name, look: MUSASHI, costume: 0, control: { kind: 'bot', level }, wins: 0 });
const human = (name: string, slot: number): Side => ({ name, look: MUSASHI, costume: 0, control: { kind: 'human', slot }, wins: 0 });
const PRESS: Intent = { ...NO_INTENT, attackNormal: true };

/** Play one round; press(slot, fightTick, signalAt) says whether that human holds a cut button. */
function round(sides: Side[], seed: number, press: (slot: number, t: number, sig: number) => boolean) {
  const m = new Match(sides, 1, seed, undefined, 'iai');
  for (let k = 0; k < INTRO_TICKS + 900 && m.phase !== 'outcome' && m.phase !== 'over'; k++) {
    const t = m.phase === 'fight' ? m.phaseTick : -1, sig = m.iai!.signalAt;
    m.step([0, 1].map((s) => (t >= 0 && press(s, t, sig) ? PRESS : NO_INTENT)));
  }
  const winner = m.log[0]?.winner ?? -2;
  return { m, winner, how: m.log[0]?.how ?? 'none', result: m.lastResult };
}

// 1. Two humans: the earlier press wins, by a real fatal cut, and the reaction time is reported.
for (const [a, b] of [[10, 14], [14, 10], [20, 21], [21, 20]] as const) {
  const r = round([human('A', 0), human('B', 1)], 7, (s, t, sig) => t >= sig + (s === 0 ? a : b));
  const want = a < b ? 0 : 1;
  check(`press ${a} vs ${b} ticks after the signal: ${'AB'[want]} wins (${r.result}, ${r.how})`, r.winner === want && r.how !== 'none');
  check(`  reaction reported as ${Math.round((Math.min(a, b) * 1000) / 60)} ms`, reactionMs(r.m.iai!, want) === Math.round((Math.min(a, b) * 1000) / 60));
}
// 2. Same tick: neither is favoured (the round still ends, or both recoil and it carries on).
{
  const r = round([human('A', 0), human('B', 1)], 9, (_s, t, sig) => t >= sig + 15 && t < sig + 18);
  check(`same-tick draw favours nobody (winner ${r.winner}, ${r.result || 'no result'})`, r.winner !== 0 && r.winner !== 1);
}
// 3. Too soon: pressing before the signal faults, and the other one cuts you down.
{
  const r = round([human('A', 0), human('B', 1)], 11, (s, t) => s === 0 && t >= 30 && t < 34);
  check(`early press faults (${r.result})`, r.winner === 1 && r.m.iai!.fault === 0 && /too soon/.test(r.result));
  const r2 = round([human('A', 0), human('B', 1)], 11, (s, t) => s === 1 && t >= 30 && t < 34);
  check('  ...mirrored', r2.winner === 0 && r2.m.iai!.fault === 1);
}
// 4. Bots: a level-9 bot beats a level-1 bot nearly always, from either side; reaction in range.
{
  let wins9 = 0, n = 0, rt9: number[] = [];
  for (let seed = 1; seed <= 20; seed++) for (const flip of [false, true]) {
    const sides = flip ? [bot('L1', 1), bot('L9', 9)] : [bot('L9', 9), bot('L1', 1)];
    const r = round(sides, seed, () => false);
    const i9 = flip ? 1 : 0;
    n++;
    if (r.winner === i9) { wins9++; const ms = reactionMs(r.m.iai!, i9); if (ms !== null) rt9.push(ms); }
  }
  check(`level 9 beats level 1 in ${wins9}/${n}`, wins9 >= n * 0.85);
  const avg = rt9.reduce((a, b) => a + b, 0) / Math.max(1, rt9.length);
  check(`level 9 reaction ~200-300 ms (avg ${avg.toFixed(0)})`, avg > 190 && avg < 320);
}
// 5. Human vs bot: a fast human (12 ticks = 200 ms) beats a level-5 bot.
{
  const r = round([human('A', 0), bot('B', 5)], 3, (s, t, sig) => s === 0 && t >= sig + 12);
  check(`200 ms human beats level 5 (${r.result})`, r.winner === 0);
}
// 6. Snapshot / restore mid-wait and mid-draw gives the same result.
{
  const sides = () => [human('A', 0), human('B', 1)];
  const press = (s: number, t: number, sig: number) => t >= sig + (s === 0 ? 13 : 16);
  const a = new Match(sides(), 1, 5, undefined, 'iai'), b = new Match(sides(), 1, 5, undefined, 'iai');
  let snapAt = -1, snap = null as ReturnType<Match['snapshot']> | null;
  const step = (m: Match) => { const t = m.phase === 'fight' ? m.phaseTick : -1; m.step([0, 1].map((s) => (t >= 0 && press(s, t, m.iai!.signalAt) ? PRESS : NO_INTENT))); };
  for (let k = 0; k < INTRO_TICKS + 600; k++) {
    step(a);
    if (a.phase === 'fight' && a.phaseTick === a.iai!.signalAt + 14 && !snap) { snap = a.snapshot(); snapAt = k; }
  }
  b.restore(snap!);
  for (let k = snapAt + 1; k < INTRO_TICKS + 600; k++) step(b);
  check('snapshot mid-draw restores to the same world', hashWorld(a.world) === hashWorld(b.world) && a.lastResult === b.lastResult);
}
if (failures) { console.log(`${failures} failure(s)`); process.exit(1); }

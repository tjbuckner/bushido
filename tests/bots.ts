// Bot-vs-bot matches: checks that higher levels really are stronger, and that bot matches are
// deterministic (same seeds = same match). Run with `npm run bots`; part of `npm run check`.
import { Bot } from '../src/bot/bot';
import { KATANA } from '../src/sim/data/katana';
import { createDuel, stepWorld } from '../src/sim/world';
import { DEFAULT_RULES } from '../src/sim/rules';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}

const MAX_TICKS = 60 * 60; // a minute per round

/** Returns 0 or 1 for the winner, -1 for a draw/timeout, plus the final world as JSON. */
function match(l0: number, l1: number, seed: number): { winner: number; ticks: number; json: string } {
  const w = createDuel(KATANA, KATANA, DEFAULT_RULES.startGap);   // rounds start where real matches do
  const bots = [new Bot(0, l0, seed * 2 + 1), new Bot(1, l1, seed * 2 + 2)];
  for (let t = 0; t < MAX_TICKS; t++) {
    stepWorld(w, bots.map((b) => b.think(w)));
    const dead = w.fighters.map((f) => f.state.t === 'dead');
    if (dead[0] || dead[1]) {
      // Let a few ticks pass so a simultaneous trade (double KO) still counts as a draw.
      for (let k = 0; k < 2; k++) stepWorld(w, bots.map((b) => b.think(w)));
      const d0 = w.fighters[0]!.state.t === 'dead', d1 = w.fighters[1]!.state.t === 'dead';
      return { winner: d0 && d1 ? -1 : d0 ? 1 : 0, ticks: t, json: JSON.stringify(w) };
    }
  }
  return { winner: -1, ticks: MAX_TICKS, json: JSON.stringify(w) };
}

function series(l0: number, l1: number, n: number) {
  let w0 = 0, w1 = 0, draws = 0, ticks = 0;
  for (let s = 0; s < n; s++) {
    // Alternate sides so neither level always gets fighter 0.
    const flip = s % 2 === 1;
    const r = match(flip ? l1 : l0, flip ? l0 : l1, s);
    ticks += r.ticks;
    const winnerIsL0 = r.winner === -1 ? null : (r.winner === 0) !== flip;
    if (winnerIsL0 === null) draws++; else if (winnerIsL0) w0++; else w1++;
  }
  return { w0, w1, draws, avgSeconds: ticks / n / 60 };
}

const N = 60;
console.log(`level matchups, ${N} rounds each (wins / losses / draws, avg round length)`);
const results: Record<string, ReturnType<typeof series>> = {};
for (const [a, b] of [[9, 1], [9, 5], [5, 1], [5, 5], [3, 1], [7, 3]] as const) {
  // L5 vs L1 is a small edge (~55-58%): 60 rounds is too few to see it reliably, so play more.
  const r = series(a, b, a === 5 && b === 1 ? N * 3 : N);
  results[`${a}v${b}`] = r;
  console.log(`  L${a} vs L${b}: ${r.w0} / ${r.w1} / ${r.draws}   ${r.avgSeconds.toFixed(1)}s`);
}
check('L9 beats L1 at least 75% of rounds', results['9v1']!.w0 >= N * 0.75);
check('L9 beats L5 more often than not', results['9v5']!.w0 > results['9v5']!.w1);
check('L5 beats L1 more often than not', results['5v1']!.w0 > results['5v1']!.w1);
check('rounds usually end (under 25% timeouts at L5 v L5)', results['5v5']!.draws < N * 0.25);
check('bot matches are deterministic', match(6, 4, 99).json === match(6, 4, 99).json);

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

// Tug-of-war balance check: bot matches, how often right of way changes hands and who kills whom.
import { Match } from '../src/game/match';
import type { Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
const side = (name: string, level: number, costume: number): Side => ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
const [la, lb] = [Number(process.argv[2] ?? 7), Number(process.argv[3] ?? 7)];
let runnerKills = 0, defenderKills = 0, total = 0;
for (let seed = 1; seed <= 20; seed++) {
  const t = new Match([side('A', la, 0), side('B', lb, 1)], 99, seed, undefined, 'tug');
  let ticks = 0, prevRunner = -1, flips = 0;
  for (; ticks < 60 * 60 * 6 && t.phase !== 'over'; ticks++) {
    const before = t.runner, n = t.log.length;
    t.step([]);
    if (t.log.length > n) {
      const k = t.log[t.log.length - 1]!.winner;
      if (before >= 0 && k >= 0) { if (k === before) runnerKills++; else defenderKills++; }
    }
    if (t.runner !== prevRunner) { if (prevRunner >= 0) flips++; prevRunner = t.runner; }
  }
  total += ticks;
  console.log(`seed ${seed}: winner ${'AB'[t.tug.winner] ?? '-'} ${(ticks / 60).toFixed(0)}s kills ${t.log.length} flips ${flips}`);
}
console.log(`kills by the runner ${runnerKills}, by the defender ${defenderKills}; avg match ${(total / 20 / 60).toFixed(0)}s`);

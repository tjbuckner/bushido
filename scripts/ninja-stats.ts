/**
 * Ninja balance: Fūma Kotarō (ninjatō) against Musashi (katana), bots at the same level, both sides of
 * the field. Prints the ninja's round win rate and how the rounds ended. ~50% = balanced.
 *   npx tsx scripts/ninja-stats.ts [level] [rounds]
 */
import { Match, type Side } from '../src/game/match';
import { MUSASHI, NINJA } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';

const level = Number(process.argv[2] ?? 7), ROUNDS = Number(process.argv[3] ?? 200);
let wins = 0, played = 0;
const how: Record<string, number> = {};
for (const seed of [1, 2]) {
  const side = (look: typeof NINJA, name: string): Side => ({ name, look, costume: 0, control: { kind: 'bot', level }, wins: 0 });
  const sides = seed === 1 ? [side(NINJA, 'N'), side(MUSASHI, 'M')] : [side(MUSASHI, 'M'), side(NINJA, 'N')];
  const nSlot = seed === 1 ? 0 : 1;
  const m = new Match(sides, 1e9, seed * 91, DEFAULT_RULES);
  while (m.log.length < ROUNDS / 2) {
    m.step([]);
    if (m.phase === 'fight' && m.roundTicks > 60 * 60) m.timeout();
  }
  for (const r of m.log.slice(0, ROUNDS / 2)) {
    played++;
    if (r.winner === nSlot) wins++;
    const k = `${r.winner === nSlot ? 'ninja' : r.winner < 0 ? 'none' : 'musashi'} by ${r.how}`;
    how[k] = (how[k] ?? 0) + 1;
  }
}
console.log(`level ${level}: ninja wins ${(100 * wins / played).toFixed(1)}% of ${played} rounds`);
for (const [k, n] of Object.entries(how).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ${n}`);

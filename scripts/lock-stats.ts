/**
 * Blade lock (Ruleset.bladeLock): how often bots lock, how long locks last, who wins (by level),
 * and how often the winner then kills the loser.
 *   npx tsx scripts/lock-stats.ts [levelA] [levelB] [rounds]
 */
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES, LOCK } from '../src/sim/rules';
if (process.env.WINDOW) (LOCK as { window: number }).window = Number(process.env.WINDOW);

const la = Number(process.argv[2] ?? 7), lb = Number(process.argv[3] ?? 7), ROUNDS = Number(process.argv[4] ?? 100);
let locks = 0, ticks = 0, aWins = 0, ties = 0, finished = 0, firstSeed = -1;
const side = (name: string, level: number, costume: number): Side => ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
for (const seed of [1, 2]) {
  const m = new Match(seed === 1 ? [side('A', la, 0), side('B', lb, 1)] : [side('B', lb, 1), side('A', la, 0)], 1e9, seed * 31, DEFAULT_RULES);
  const aSlot = seed === 1 ? 0 : 1;
  let start = -1, winner = -1, at = 0;
  while (m.log.length < ROUNDS / 2) {
    m.step([]);
    for (const e of m.world.events) {
      if (e.type === 'lock') { locks++; start = m.world.tick; if (firstSeed < 0) firstSeed = seed * 31; }
      if (e.type === 'lockbreak') { ticks += m.world.tick - start; if (e.tie) ties++; else { if (e.winner === aSlot) aWins++; winner = e.winner; at = m.world.tick; } }
      if (e.type === 'hit' && e.fatal && winner >= 0 && e.attacker === winner && m.world.tick - at < 90) { finished++; winner = -1; }
    }
    if (winner >= 0 && m.world.tick - at >= 90) winner = -1;
    if (m.phase === 'fight' && m.roundTicks > 60 * 60) m.timeout();
  }
}
console.log(`L${la} vs L${lb}, ${ROUNDS} rounds: ${locks} locks (${(locks / ROUNDS).toFixed(2)}/round), avg ${(ticks / Math.max(1, locks) / 60).toFixed(1)} s, A won ${aWins}, ties ${ties}, winner killed within 1.5 s: ${finished}. first lock seed ${firstSeed}`);

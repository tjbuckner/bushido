/**
 * Charged cuts (Ruleset.chargedCuts): does charging pay? Bot A charges a share of its attacks, bot B
 * never does; same levels. Prints A's round win rate per charge share and how rounds ended.
 *   npx tsx scripts/charge-stats.ts [level] [rounds]
 */
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { BOT_CHARGE } from '../src/bot/bot';
import { DEFAULT_RULES } from '../src/sim/rules';

const level = Number(process.argv[2] ?? 7), ROUNDS = Number(process.argv[3] ?? 200);
import { CHARGE } from '../src/sim/rules';
const fulls = process.env.FULLS ? process.env.FULLS.split(',').map(Number) : [CHARGE.full];
for (const full of fulls) for (const share of process.env.SHARES ? process.env.SHARES.split(',').map(Number) : [0, 0.2, 0.5, 1]) {
  CHARGE.full = full;
  BOT_CHARGE.bySlot = [share, 0];
  let wins = 0, played = 0, charged = 0, clashWins = 0;
  for (const seed of [1, 2]) {
    const side = (name: string, costume: number): Side => ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
    // Swap sides on the second seed so starting position can't favour A.
    const m = new Match(seed === 1 ? [side('A', 0), side('B', 1)] : [side('B', 1), side('A', 0)], 1e9, seed * 77, DEFAULT_RULES);
    if (seed === 2) BOT_CHARGE.bySlot = [0, share];
    const aSlot = seed === 1 ? 0 : 1;
    while (m.log.length < ROUNDS / 2) {
      m.step([]);
      for (const e of m.world.events) if (e.type === 'clash' && e.charged !== undefined) { charged++; if (e.charged === aSlot) clashWins++; }
      if (m.phase === 'fight' && m.roundTicks > 60 * 60) m.timeout();
    }
    for (const r of m.log.slice(0, ROUNDS / 2)) { played++; if (r.winner === aSlot) wins++; }
  }
  console.log(`full ${full}: A charges ${String(share * 100).padStart(3)}% of attacks: A wins ${(100 * wins / played).toFixed(1)}% of ${played} rounds; charged clashes ${charged} (A won ${clashWins})`);
}

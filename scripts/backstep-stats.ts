/**
 * Bots and the back-step: A may back-step when the oracle picks it, B never does (same level).
 * Prints A's win rate and how often A back-stepped, per oracle bonus for the back-step.
 *   npx tsx scripts/backstep-stats.ts [level] [rounds]   (env BONUS=0,1,2 NEUTRAL=0,0.3: oracle bonus, chance to hop out when crowded)
 */
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { BOT_BACKSTEP } from '../src/bot/bot';
import { DEFAULT_RULES } from '../src/sim/rules';

const level = Number(process.argv[2] ?? 7), ROUNDS = Number(process.argv[3] ?? 200);
for (const bonus of (process.env.BONUS ?? '1').split(',').map(Number)) for (const neutral of (process.env.NEUTRAL ?? '0.3').split(',').map(Number)) for (const on of [false, true]) {
  BOT_BACKSTEP.bonus = bonus; BOT_BACKSTEP.neutral = neutral;
  let wins = 0, played = 0, steps = 0, ticks = 0;
  for (const seed of [1, 2]) {
    const aSlot = seed === 1 ? 0 : 1;
    BOT_BACKSTEP.bySlot = aSlot === 0 ? [on, false] : [false, on];
    const side = (name: string, costume: number): Side => ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
    const m = new Match(aSlot === 0 ? [side('A', 0), side('B', 1)] : [side('B', 1), side('A', 0)], 1e9, seed * 31, DEFAULT_RULES);
    let was = false;
    while (m.log.length < ROUNDS / 2) {
      m.step([]);
      const st = m.world.fighters[aSlot]!.state.t === 'backstep';
      if (st && !was) steps++;
      was = st;
      if (m.phase === 'fight' && m.roundTicks > 3600) m.timeout();
    }
    for (const r of m.log.slice(0, ROUNDS / 2)) { played++; ticks += r.ticks; if (r.winner === aSlot) wins++; }
  }
  console.log(`bonus ${bonus} neutral ${neutral} A back-steps ${on ? 'on ' : 'off'}: A wins ${(100 * wins / played).toFixed(1)}%  back-steps/round ${(steps / played).toFixed(2)}  round ${(ticks / played / 60).toFixed(1)}s`);
}

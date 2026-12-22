/**
 * How dodges turn out in bot-vs-bot play: npx tsx scripts/dodge-stats.ts [rounds]
 * Every dodge is followed for 60 ticks and sorted: perfect dodge, hit after a perfect dodge (the
 * same swing still landing), hit mid-dodge, hit in the dodge's recovery, or nothing happened.
 */
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';

const ROUNDS = Number(process.argv[2] ?? 150);
const side = (name: string, level: number, costume: number): Side => ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
const out = { dodges: 0, perfect: 0, hitAfterPerfect: 0, hitMidDodge: 0, hitInRecovery: 0, hitLater: 0, hitLaterPerfect: 0, clean: 0 };
for (const [la, lb] of [[7, 7], [9, 5], [5, 5]] as const) {
  const m = new Match([side('A', la, 0), side('B', lb, 1)], 1e9, 99, { ...DEFAULT_RULES });
  const open: { who: number; t: number; perfect: boolean; done: boolean }[] = [];
  let t = 0;
  while (m.log.length < ROUNDS) {
    const before = m.world.fighters.map((f) => f.state.t);
    m.step([]);
    t++;
    m.world.fighters.forEach((f, i) => { if (f.state.t === 'dodge' && before[i] !== 'dodge') { open.push({ who: f.id, t, perfect: false, done: false }); out.dodges++; } });
    for (const e of m.world.events) {
      if (e.type === 'evade') for (const d of open) if (!d.done && d.who === e.defender) d.perfect = true;
      if (e.type === 'hit') for (const d of open) {
        if (d.done || d.who !== e.defender) continue;
        const f = m.world.fighters.find((x) => x.id === e.defender)!;
        const st = f.state.t === 'dodge' ? (f.state.frame < 22 ? 'mid' : 'rec') : 'later';
        d.done = true;
        if (d.perfect && st === 'later') out.hitLaterPerfect++;
        else if (d.perfect) out.hitAfterPerfect++;
        else if (st === 'mid') out.hitMidDodge++;
        else if (st === 'rec') out.hitInRecovery++;
        else out.hitLater++;
      }
    }
    for (const d of open) if (!d.done && t - d.t > 60) { d.done = true; if (d.perfect) out.perfect++; else out.clean++; }
    if (m.phase === 'fight' && m.roundTicks > 60 * 30) m.timeout();
  }
}
const pct = (n: number) => `${((100 * n) / out.dodges).toFixed(0)}%`;
console.log(`dodges ${out.dodges}: perfect & safe ${pct(out.perfect)} · hit by the same swing after a perfect dodge ${pct(out.hitAfterPerfect)} · hit mid-dodge ${pct(out.hitMidDodge)} · hit in dodge recovery ${pct(out.hitInRecovery)} · hit within 1 s after a perfect dodge ${pct(out.hitLaterPerfect)} · after a plain dodge ${pct(out.hitLater)} · nothing ${pct(out.clean)}`);

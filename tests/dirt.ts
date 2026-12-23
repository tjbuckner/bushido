// Dirt kick (Ruleset.dirtKick): Down + Catch blinds an enemy in front and in reach; blinded fighters
// can't catch; a sidestep avoids it; a kill on a blinded enemy is dishonourable.
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES, DIRT, type Ruleset } from '../src/sim/rules';
import { NO_INTENT, type Intent } from '../src/sim/types';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const human = (slot: number): Side => ({ name: `P${slot}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
function fight(gap: number, rules: Ruleset = DEFAULT_RULES) {
  const m = new Match([human(0), human(1)], 5, 1, { ...rules, startGap: gap }, 'duel');
  while (m.phase !== 'fight') m.step([NO_INTENT, NO_INTENT]);
  return m;
}
const KICK: Intent = { ...NO_INTENT, moveY: -1, catch: true };
const run = (m: Match, n: number, a: (t: number) => Intent, b: (t: number) => Intent = () => NO_INTENT) => {
  const ev: string[] = [];
  for (let t = 0; t < n; t++) { m.step([a(t), b(t)]); for (const e of m.world.events) ev.push(e.type); }
  return ev;
};
{
  const m = fight(1.8);
  const ev = run(m, 12, (t) => (t === 0 ? KICK : NO_INTENT));
  check(ev.includes('dirt') && m.world.fighters[1]!.blind > 0, `a dirt kick in reach blinds (${m.world.fighters[1]!.blind} frames left)`);
  check(m.world.fighters[0]!.state.t === 'shove', 'the kicker is still recovering (punishable)');
}
{
  const m = fight(1.8);
  run(m, 12, (t) => (t === 0 ? KICK : NO_INTENT));
  run(m, 2, () => NO_INTENT, (t) => (t === 0 ? { ...NO_INTENT, catch: true } : NO_INTENT));
  check(m.world.fighters[1]!.state.t !== 'catch', 'a blinded fighter can\u2019t catch');
}
{
  const m = fight(3.5);
  const ev = run(m, 12, (t) => (t === 0 ? KICK : NO_INTENT));
  check(!ev.includes('dirt'), `out of reach (${DIRT.reach} m) it misses`);
}
{
  const m = fight(1.8);
  const ev = run(m, 12, (t) => (t === 0 ? KICK : NO_INTENT), (t) => (t === 0 ? { ...NO_INTENT, dodge: true } : NO_INTENT));
  check(!ev.includes('dirt'), 'a sidestep out of the line avoids it');
}
{
  const m = fight(1.8, { ...DEFAULT_RULES, dirtKick: false });
  const ev = run(m, 12, (t) => (t === 0 ? KICK : NO_INTENT));
  check(!ev.includes('dirt'), 'with the rule off, Down + Catch does no dirt kick');
}
{
  const m = fight(1.8);
  run(m, 50, (t) => (t === 0 ? KICK : t === 44 ? { ...NO_INTENT, moveY: 1 } : NO_INTENT));   // (Down also dropped us to low: back to mid)
  for (let t = 0; t < 120 && !m.log.length; t++) m.step([{ ...NO_INTENT, moveX: 0.4, attackNormal: t % 25 === 0 }, NO_INTENT]);
  check(m.log[0]?.dishonour === 0 && m.log[0]?.why === 'blinded', `a kill on a blinded enemy is DISHONOURED (${m.log[0]?.why})`);
}
{
  // Down + Catch together, or Catch held then Down: the kick, and the stance stays where it was.
  const m = fight(1.8); const f = m.world.fighters[0]!;
  run(m, 3, (t) => (t === 0 ? { ...NO_INTENT, catch: true } : { ...NO_INTENT, catch: true, moveY: t === 2 ? -1 : 0 }));
  run(m, 3, () => NO_INTENT);
  const v = run(m, 2, (t) => (t === 0 ? KICK : NO_INTENT));
  check(f.stance === 'mid', `a dirt kick doesn't drop your stance (stance ${f.stance}, ${v.join(',')})`);
}
{
  // Down first, Catch a few frames later: the stance drop is undone.
  const m = fight(1.8); const f = m.world.fighters[0]!;
  const ev = run(m, 6, (t) => (t < 4 ? { ...NO_INTENT, moveY: -1 } : { ...NO_INTENT, moveY: -1, catch: t === 4 }));
  run(m, 40, () => NO_INTENT);
  check(f.stance === 'mid' && ev.length >= 0 && m.world.fighters[1]!.blind > 0, `Down then Catch: dirt kick, stance put back (stance ${f.stance}, blind ${m.world.fighters[1]!.blind})`);
}
process.exit(failed ? 1 : 0);

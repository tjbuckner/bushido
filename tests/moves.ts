// Sticky facing, sidestep + back (turn), roll past, and the bare-handed blade catch (rules.ts).
import { createDuel, createWorld, stepWorld } from '../src/sim/world';
import type { World } from '../src/sim/world';
import { KATANA } from '../src/sim/data/katana';
import { FISTS } from '../src/sim/data/fists';
import { DEFAULT_RULES, TURN } from '../src/sim/rules';
import type { Ruleset } from '../src/sim/rules';
import { NO_INTENT } from '../src/sim/types';
import type { Intent } from '../src/sim/types';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}
const I = (p: Partial<Intent>): Intent => ({ ...NO_INTENT, ...p });
const run = (w: World, n: number, at: (t: number) => Intent[]) => { for (let t = 0; t < n; t++) stepWorld(w, at(t)); };

// Roll past: from 1.2 m apart, Sidestep + Forward ends up on the other side, then turns to face them.
for (const who of [0, 1]) {
  const w = createDuel(KATANA, KATANA, 1.2, DEFAULT_RULES);
  const me = w.fighters[who]!, other = w.fighters[1 - who]!;
  const side0 = Math.sign(other.pos.x - me.pos.x);
  run(w, 50, (t) => w.fighters.map((_, i) => (i === who && t === 1 ? I({ dodge: true, moveX: me.facing }) : NO_INTENT)));
  check(`fighter ${who} rolls past (${me.pos.x.toFixed(2)} vs ${other.pos.x.toFixed(2)}), now facing them`,
    Math.sign(other.pos.x - me.pos.x) === -side0 && me.facing === Math.sign(other.pos.x - me.pos.x) && me.state.t === 'idle');
}
{
  const w = createDuel(KATANA, KATANA, 1.2, { ...DEFAULT_RULES, rollPast: false });
  const x0 = w.fighters[0]!.pos.x;
  run(w, 50, (t) => [t === 1 ? I({ dodge: true, moveX: 1 }) : NO_INTENT, NO_INTENT]);
  check('rule off: Sidestep + Forward is a plain sidestep', w.fighters[0]!.pos.x < w.fighters[1]!.pos.x && Math.abs(w.fighters[0]!.pos.x - x0) < 0.4);
}

// Sticky facing with an enemy on each side: A keeps B until C is clearly closer.
const three = (rules: Ruleset, cx: number) => createWorld([
  { weapon: KATANA, team: 0, x: 0, facing: 1 }, { weapon: KATANA, team: 1, x: 1.5, facing: -1 }, { weapon: KATANA, team: 1, x: cx, facing: 1 },
], undefined, rules);
{
  const w = three(DEFAULT_RULES, -2.4);
  run(w, 2, () => [NO_INTENT, NO_INTENT, NO_INTENT]);
  check('A faces B (the nearer one)', w.fighters[0]!.facing === 1 && w.fighters[0]!.target === 1);
  w.fighters[2]!.pos.x = -1.3;                         // a little nearer than B, not by the margin
  run(w, 2, () => [NO_INTENT, NO_INTENT, NO_INTENT]);
  check('C a little nearer: A keeps facing B', w.fighters[0]!.facing === 1 && w.fighters[0]!.target === 1);
  const old = three({ ...DEFAULT_RULES, stickyFacing: false }, -1.3);
  run(old, 2, () => [NO_INTENT, NO_INTENT, NO_INTENT]);
  check('  (rule off: A flips to C)', old.fighters[0]!.facing === -1);
  w.fighters[2]!.pos.x = -0.6;                         // clearly nearer
  run(w, 2, () => [NO_INTENT, NO_INTENT, NO_INTENT]);
  check('C clearly nearer: A turns to C', w.fighters[0]!.facing === -1 && w.fighters[0]!.target === 2);
}
// Sidestep + Back with someone behind: turn round to them, locked briefly.
{
  const w = three(DEFAULT_RULES, -1.9);
  run(w, 2, () => [NO_INTENT, NO_INTENT, NO_INTENT]);
  run(w, 1, () => [I({ dodge: true, moveX: -1 }), NO_INTENT, NO_INTENT]);
  const a = w.fighters[0]!;
  check(`turn: A faces C at once, not sidestepping, can't cut for ${TURN.lock} frames`, a.facing === -1 && a.state.t === 'idle' && a.stanceT >= TURN.lock - 1);
  run(w, 3, () => [NO_INTENT, NO_INTENT, NO_INTENT]);
  check('turn: C stays the target', a.target === 2 && a.facing === -1);
  const d = createDuel(KATANA, KATANA, 3, DEFAULT_RULES);
  run(d, 4, (t) => [t === 1 ? I({ dodge: true, moveX: -1 }) : NO_INTENT, NO_INTENT]);
  check('nobody behind: Sidestep + Back is a plain sidestep', d.fighters[0]!.state.t === 'dodge' && d.fighters[0]!.facing === 1);
}

// Bare-handed catch: an unarmed fighter catching a cut at its height takes the sword.
const bareCatch = (rules: Ruleset, pressAt: number) => {
  const w = createDuel(KATANA, KATANA, 1.6, rules);
  const a = w.fighters[0]!; a.weapon = FISTS; a.disarmed = true;
  let bare = false;
  for (let t = 0; t < 70; t++) {
    stepWorld(w, [t === pressAt ? I({ catch: true }) : NO_INTENT, t === 2 ? I({ attackNormal: true }) : NO_INTENT]);
    if (w.events.some((e) => e.type === 'catch' && e.bare)) bare = true;
  }
  return { w, bare };
};
{
  const hits = Array.from({ length: 20 }, (_, k) => bareCatch(DEFAULT_RULES, k + 2)).filter((r) => r.bare);
  const r = hits[0];
  check(`bare hands catch the blade (${hits.length} press frames work)`, !!r && hits.length >= 3);
  check('  the catcher now holds the katana, the attacker is empty-handed', !!r && !r.w.fighters[0]!.disarmed && r.w.fighters[0]!.weapon === KATANA && r.w.fighters[1]!.disarmed && r.w.fighters[1]!.weapon === FISTS);
  const off = Array.from({ length: 20 }, (_, k) => bareCatch({ ...DEFAULT_RULES, barehandCatch: false }, k + 2)).filter((x) => x.bare);
  check('rule off: no bare-handed catch', off.length === 0);
}
if (failures) { console.log(`${failures} failure(s)`); process.exit(1); }

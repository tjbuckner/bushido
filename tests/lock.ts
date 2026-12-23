// Blade lock (tsubazeriai): simultaneous swings lock; mashing decides; the loser is left open.
import { createDuel, stepWorld } from '../src/sim/world';
import type { World } from '../src/sim/world';
import { KATANA } from '../src/sim/data/katana';
import { DEFAULT_RULES, LOCK } from '../src/sim/rules';
import { NO_INTENT } from '../src/sim/types';
import type { Intent } from '../src/sim/types';

let failures = 0;
function check(name: string, ok: boolean): void { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; }
const I = (p: Partial<Intent>): Intent => ({ ...NO_INTENT, ...p });

/** Both thrust at the same tick from close range; returns the world once they lock (or after 60 ticks). */
function bind(gap: number, rules = DEFAULT_RULES): World {
  const w = createDuel(KATANA, KATANA, 1.6, rules);
  for (let t = 0; t < 60; t++) {
    stepWorld(w, [t === 2 ? I({ attackReverse: true }) : NO_INTENT, t === 2 + gap ? I({ attackReverse: true }) : NO_INTENT]);
    if (w.fighters[0]!.state.t === 'lock') break;
  }
  return w;
}
/** Mash: fighter i presses every `every[i]` ticks (0 = never). */
function mash(w: World, every: [number, number], n: number): void {
  for (let t = 0; t < n; t++) {
    stepWorld(w, every.map((e) => (e > 0 && t % e === 0 ? I({ attackNormal: true }) : NO_INTENT)));
    if (w.fighters[0]!.state.t !== 'lock') return;
  }
}

{
  const w = bind(0);
  check('same-tick swings lock', w.fighters[0]!.state.t === 'lock' && w.fighters[1]!.state.t === 'lock');
  const gap = Math.abs(w.fighters[1]!.pos.x - w.fighters[0]!.pos.x);
  mash(w, [4, 0], 5);
  check(`held blade to blade at ${LOCK.dist} m (${gap.toFixed(2)})`, Math.abs(Math.abs(w.fighters[1]!.pos.x - w.fighters[0]!.pos.x) - LOCK.dist) < 0.02);
}
check(`swings ${LOCK.window} ticks apart lock too`, bind(LOCK.window).fighters[0]!.state.t === 'lock');
check('rule off: same-tick swings just recoil', bind(0, { ...DEFAULT_RULES, bladeLock: false }).fighters[0]!.state.t !== 'lock');
for (const who of [0, 1]) {
  const w = bind(0);
  const x0 = (w.fighters[0]!.pos.x + w.fighters[1]!.pos.x) / 2;
  const every: [number, number] = who === 0 ? [4, 9] : [9, 4];
  mash(w, every, LOCK.max + 5);
  const win = w.fighters[who]!, lose = w.fighters[1 - who]!;
  const x1 = (w.fighters[0]!.pos.x + w.fighters[1]!.pos.x) / 2;
  check(`fighter ${who} mashes faster and wins: loser open for ${LOCK.open} frames`, lose.state.t === 'stagger' && lose.state.duration === LOCK.open && win.state.t === 'stagger' && win.state.duration === win.weapon.recoilFrames);
  check(`  the pair slid toward the loser`, Math.sign(x1 - x0) === Math.sign(lose.pos.x - win.pos.x));
}
{
  const w = bind(0);
  mash(w, [5, 5], LOCK.max + 40);
  check('equal mashing to the time limit: both recoil', w.fighters.every((f) => f.state.t === 'stagger' && f.state.duration === f.weapon.recoilFrames));
}
{
  // The winner can cut the loser down before they recover.
  const w = bind(0);
  mash(w, [3, 0], LOCK.max);
  let dead = false;
  for (let t = 0; t < LOCK.open && !dead; t++) {
    const me = w.fighters[0]!;
    const go = me.state.t === 'idle';
    stepWorld(w, [go && t % 2 === 0 ? I({ attackReverse: true }) : I({ moveX: me.facing }), NO_INTENT]);
    dead = w.fighters[1]!.state.t === 'dead';
  }
  check(`the winner thrusts the open loser down within ${LOCK.open} frames`, dead);
}
if (failures) { console.log(`${failures} failed`); process.exit(1); }

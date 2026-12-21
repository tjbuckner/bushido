import { KATANA } from '../src/sim/data/katana';
import { createWorld, stepWorld } from '../src/sim/world';
import type { World } from '../src/sim/world';
import { NO_INTENT } from '../src/sim/types';
import type { Intent, MoveDef } from '../src/sim/types';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}

const press = (m: MoveDef): Intent =>
  ({ ...NO_INTENT, attackNormal: m.kind === 'normal', attackReverse: m.kind === 'reverse' });

function outcome(w: World, i: 0 | 1): string {
  const f = w.fighters[i];
  if (f.state.t === 'dead') return 'KILL';
  return (Object.entries(f.wounds).find(([, v]) => v > 0) ?? [])[0] ?? '-';
}

/** `atk` swings `move` at a standing `def` placed `d` metres in front of it. */
function sweep(move: MoveDef, d: number, atk: 0 | 1): string {
  const def = (1 - atk) as 0 | 1;
  const w = createWorld(KATANA, KATANA);
  w.fighters[atk].pos = { x: 0, y: 0, z: 0 };
  w.fighters[def].pos = { x: 0, y: 0, z: d };
  w.fighters[atk].stance = move.stance;
  for (let t = 0; t < 90; t++) {
    const p = t === 0 ? press(move) : NO_INTENT;
    stepWorld(w, atk === 0 ? p : NO_INTENT, atk === 1 ? p : NO_INTENT);
  }
  return outcome(w, def);
}

// 1) Sweep: for each move and spacing, does a swing land, and where?
const DISTS = Array.from({ length: 11 }, (_, i) => (7 + i) / 10); // 0.7 .. 1.7
console.log('move                   dist:outcome');
let symmetric = true;
for (const move of KATANA.moves) {
  const row = DISTS.map((d) => {
    const r0 = sweep(move, d, 0);
    if (sweep(move, d, 1) !== r0) symmetric = false;
    return `${d.toFixed(1)}:${r0}`;
  });
  console.log(move.id.padEnd(22), row.join('  '));
}
check('same result whichever fighter index attacks', symmetric);

// 2) Clashes: both swing from 1.4 m apart; P1 presses `lag` ticks after P0.
//    Letters: C = clash, K = someone killed, h = non-fatal hit, . = nothing.
console.log('\nclash table, rows = P0 move, cols = P1 move, P1 presses 2 ticks later');
const ids = KATANA.moves.map((m) => m.id.replace('katana.', ''));
console.log(''.padEnd(13), ids.map((s) => s.padEnd(12)).join(''));
let clashes = 0;
for (const m0 of KATANA.moves) {
  const cells = KATANA.moves.map((m1) => {
    const w = createWorld(KATANA, KATANA);
    w.fighters[0].pos = { x: 0, y: 0, z: 0 };
    w.fighters[1].pos = { x: 0, y: 0, z: 1.4 };
    w.fighters[0].stance = m0.stance;
    w.fighters[1].stance = m1.stance;
    let sawClash = false;
    for (let t = 0; t < 90; t++) {
      stepWorld(w, t === 0 ? press(m0) : NO_INTENT, t === 2 ? press(m1) : NO_INTENT);
      if (w.fighters.some((f) => f.state.t === 'stagger') && !sawClash &&
          w.fighters.every((f) => Object.values(f.wounds).every((v) => v === 0))) sawClash = true;
    }
    const dead = w.fighters.some((f) => f.state.t === 'dead');
    const hurt = w.fighters.some((f) => Object.values(f.wounds).some((v) => v > 0));
    if (sawClash) clashes++;
    return (sawClash ? 'C' : '') + (dead ? 'K' : hurt ? 'h' : sawClash ? '' : '.');
  });
  console.log(m0.id.replace('katana.', '').padEnd(13), cells.map((c) => c.padEnd(12)).join(''));
}
check('blades can clash (swept blade-vs-blade works)', clashes > 0);

// 3) Determinism: identical input script twice -> identical state.
function run(): string {
  const w = createWorld(KATANA, KATANA);
  for (let t = 0; t < 300; t++) {
    const a: Intent = { ...NO_INTENT, moveZ: t < 60 ? 1 : 0, attackNormal: t === 70 || t === 150 };
    const b: Intent = { ...NO_INTENT, moveZ: t < 40 ? 1 : 0, attackReverse: t === 80 };
    stepWorld(w, a, b);
  }
  return JSON.stringify(w);
}
check('deterministic', run() === run());

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

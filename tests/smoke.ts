import { createFighter } from '../src/sim/fighter';
import { KATANA } from '../src/sim/data/katana';
import { createWorld, stepWorld } from '../src/sim/world';
import { NO_INTENT } from '../src/sim/types';
import type { Intent, Stance } from '../src/sim/types';

// 1) Sweep: for each move and spacing, does an attack from P0 land, and where?
console.log('move                    dist -> outcome');
for (const move of KATANA.moves) {
  const row: string[] = [];
  for (let d = 0.7; d <= 1.7; d += 0.1) {
    const w = createWorld(KATANA, KATANA);
    w.fighters[0].pos = { x: 0, y: 0, z: 0 };
    w.fighters[1].pos = { x: 0, y: 0, z: d };
    w.fighters[0].stance = move.stance as Stance;
    const press: Intent = { ...NO_INTENT, attackNormal: move.kind === 'normal', attackReverse: move.kind === 'reverse' };
    for (let t = 0; t < 90; t++) {
      stepWorld(w, t === 0 ? press : NO_INTENT, NO_INTENT);
    }
    const f1 = w.fighters[1];
    const hit = (Object.entries(f1.wounds).find(([, v]) => v > 0) ?? [])[0];
    row.push(`${d.toFixed(1)}:${f1.state.t === 'dead' ? 'KILL' : hit ?? '-'}`);
  }
  console.log(move.id.padEnd(22), row.join('  '));
}

// 2) Determinism: identical input script twice -> identical state.
function run(): string {
  const w = createWorld(KATANA, KATANA);
  for (let t = 0; t < 300; t++) {
    const a: Intent = { ...NO_INTENT, moveZ: t < 60 ? 1 : 0, attackNormal: t === 70 || t === 150 };
    const b: Intent = { ...NO_INTENT, moveZ: t < 40 ? 1 : 0, attackReverse: t === 80 };
    stepWorld(w, a, b);
  }
  return JSON.stringify(w);
}
console.log('deterministic:', run() === run());
void createFighter;

import { resolveCombat } from './combat';
import type { Fighter } from './fighter';
import { createFighter, stepFighter } from './fighter';
import type { Intent, WeaponDef } from './types';

export interface World { fighters: [Fighter, Fighter]; tick: number }

export function createWorld(w0: WeaponDef, w1: WeaponDef): World {
  const f0 = createFighter(0, w0, 0, -1.5);
  const f1 = createFighter(1, w1, 0, 1.5);
  return { fighters: [f0, f1], tick: 0 };
}

const MIN_SEPARATION = 0.5;

/** Advance exactly one 60 Hz tick. Deterministic: same inputs in = same world out. */
export function stepWorld(w: World, i0: Intent, i1: Intent): void {
  const [a, b] = w.fighters;
  stepFighter(a, i0, b);
  stepFighter(b, i1, a);

  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
  const d = Math.hypot(dx, dz);
  if (d > 0 && d < MIN_SEPARATION) {
    const push = (MIN_SEPARATION - d) / 2;
    a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push;
    b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push;
  }

  resolveCombat(a, b);
  w.tick++;
}

import type { Joints } from '../sim/skeleton';
import { LIMB } from '../sim/skeleton';
import type { Vec3 } from '../sim/types';

/**
 * Foot locking (presentation only). The sim moves a fighter's root during lunges, stance changes and
 * shoves while the pose keeps the feet at fixed offsets from it, so planted feet skate. Here a foot
 * that touches down stays at that spot on the floor (along the field) until the pose wants it more
 * than FOOT.step away; then it takes a quick lifted step to where the pose wants it. The knee is re-solved
 * with two-bone IK so the leg keeps its length and bends the same way.
 */
/** m the pose may pull a planted foot before it steps. 0.14 from scripts/footlock-stats.ts: ~1.5 steps/s
 *  in a fight with feet ~1.6 cm off the pose on average (0.08 patters; 0.22 visibly stretches the stance). */
export const FOOT = { step: 0.14 };
const STEP_TIME = 0.11;   // s for the step
const LIFT = 0.06;        // m the foot rises mid-step
const GROUND = 0.07;      // a pose foot below this height counts as planted

interface FootState { x: number | null; from: number; t: number }   // locked world x; step from / progress
export interface FootLock { L: FootState; R: FootState }
export const newFootLock = (): FootLock => ({ L: { x: null, from: 0, t: 1 }, R: { x: null, from: 0, t: 1 } });

/**
 * @param j       the pose (fighter-local: z forward), modified in place and returned
 * @param rootX   fighter world x;  facing ±1 maps local z to world x
 * @param active  false (airborne, dead, walking...) releases both feet to the pose
 */
export function lockFeet(st: FootLock, j: Joints, rootX: number, facing: number, dt: number, active: boolean): Joints {
  for (const side of ['L', 'R'] as const) {
    const s = st[side];
    const foot = side === 'L' ? j.footL : j.footR, hip = side === 'L' ? j.hipL : j.hipR, knee = side === 'L' ? j.kneeL : j.kneeR;
    const want = rootX + foot.z * facing;
    if (!active || foot.y > GROUND) { s.x = null; s.t = 1; continue; }
    if (s.x === null) { s.x = want; s.t = 1; continue; }
    if (s.t >= 1 && Math.abs(want - s.x) > FOOT.step) { s.from = s.x; s.t = 0; }      // too far: step
    let x = s.x, y = foot.y;
    if (s.t < 1) {
      s.t = Math.min(1, s.t + dt / STEP_TIME);
      const e = s.t * s.t * (3 - 2 * s.t);
      x = s.from + (want - s.from) * e; y += LIFT * 4 * s.t * (1 - s.t);
      if (s.t >= 1) { s.x = want; x = want; }
    }
    const target: Vec3 = { x: foot.x, y, z: (x - rootX) * facing };
    solveLeg(hip, knee, foot, target);
  }
  return j;
}

/** Two-bone IK: put the foot at `target` (pulled in if out of reach), the knee bending toward where it was. */
function solveLeg(hip: Vec3, knee: Vec3, foot: Vec3, target: Vec3): void {
  const a = LIMB.thigh, b = LIMB.shin;
  let dx = target.x - hip.x, dy = target.y - hip.y, dz = target.z - hip.z;
  let d = Math.hypot(dx, dy, dz) || 1e-6;
  const max = (a + b) * 0.999;
  if (d > max) { const k = max / d; dx *= k; dy *= k; dz *= k; d = max; }
  const ux = dx / d, uy = dy / d, uz = dz / d;
  // Bend direction: the old knee's offset from the hip-foot line.
  let px = knee.x - hip.x, py = knee.y - hip.y, pz = knee.z - hip.z;
  const along = px * ux + py * uy + pz * uz;
  px -= ux * along; py -= uy * along; pz -= uz * along;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-5) { px = 0; py = 0; pz = 1; pl = 1; }     // straight leg: bend forward
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  knee.x = hip.x + ux * x + (px / pl) * h; knee.y = hip.y + uy * x + (py / pl) * h; knee.z = hip.z + uz * x + (pz / pl) * h;
  foot.x = hip.x + dx; foot.y = hip.y + dy; foot.z = hip.z + dz;
}

import type { Joints } from '../sim/skeleton';
import type { Vec3, Zone } from '../sim/types';

/**
 * Procedural hit reactions (presentation only): after a non-fatal hit the part that was hit jerks
 * away from the blow and settles back within ~0.4 s. Layered on the pose like the foot lock.
 */
export interface Flinch { zone: Zone; t: number; away: number }   // away: local z sign, away from the attacker

/** Quick rise, slower fall: peaks ~0.75 around 50 ms, ~0 by 0.45 s. */
const shape = (t: number) => (1 - Math.exp(-t * 45)) * Math.exp(-t * 7);

const shift = (p: Vec3, x: number, y: number, z: number): Vec3 => ({ x: p.x + x, y: p.y + y, z: p.z + z });

/** Returns a new pose with the flinch applied (the input is not modified). */
export function applyFlinch(j: Joints, fl: Flinch | null): Joints {
  if (!fl || fl.t > 0.5) return j;
  const k = shape(fl.t), s = fl.away * k;
  const o: Joints = { ...j };
  type Point = Exclude<{ [K in keyof Joints]-?: Joints[K] extends Vec3 ? K : never }[keyof Joints], undefined>;
  const move = (keys: Point[], x: number, y: number, z: number) => { for (const key of keys) o[key] = shift(j[key], x, y, z); };
  switch (fl.zone) {
    case 'head':   // the head snaps back on the neck
      move(['head'], 0, -0.02 * k, s * 0.1); move(['neck'], 0, 0, s * 0.03); break;
    case 'torso':  // the whole upper body recoils, hips a little
      move(['neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR'], 0, -0.02 * k, s * 0.07);
      move(['head'], 0, -0.02 * k, s * 0.1); move(['hips'], 0, 0, s * 0.02); break;
    case 'armL': move(['elbowL', 'handL'], 0, 0.03 * k, s * 0.1); break;
    case 'armR': move(['elbowR', 'handR'], 0, 0.03 * k, s * 0.1); break;
    case 'legL': move(['kneeL'], 0, -0.04 * k, s * 0.05); move(['hips', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR', 'hipL', 'hipR'], 0, -0.05 * k, 0); break;
    case 'legR': move(['kneeR'], 0, -0.04 * k, s * 0.05); move(['hips', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR', 'hipL', 'hipR'], 0, -0.05 * k, 0); break;
  }
  return o;
}

import type { Joints } from '../sim/skeleton';
import type { Vec3 } from '../sim/types';

/**
 * Clash bounce (presentation only), layered on the sim's stagger pose for ~0.4 s after blades meet:
 *  1. recoil: the sword hands are knocked away from the contact point
 *  2. shudder: the blade rings, a fast decaying wobble across its line
 *  3. the clash's loser is flung open (blade thrown up and back); the winner only kicks a little
 *  4. same-tick clashes bind first (blades pressed together ~80 ms), then both spring apart
 */
export interface Bounce { t: number; role: 'win' | 'lose' | 'bind'; contact: Vec3 }   // contact: fighter-local

const ROLE = { win: 0.07, lose: 0.24, bind: 0.16 };       // m the hands are thrown at the peak
const BIND = 0.08;                                        // s the blades stay pressed in a bind

const norm = (x: number, y: number, z: number): Vec3 => { const l = Math.hypot(x, y, z) || 1; return { x: x / l, y: y / l, z: z / l }; };

export function applyBounce(j: Joints, b: Bounce | null): Joints {
  if (!b || b.t > 0.6) return j;
  let t = b.t;
  let press = 0;
  if (b.role === 'bind') { if (t < BIND) press = Math.sin((t / BIND) * Math.PI * 0.5); t = Math.max(0, t - BIND); }
  const k = (1 - Math.exp(-t * 40)) * Math.exp(-t * 6.5);   // throw: quick out, slower back
  const amp = ROLE[b.role] * k;
  // Away from the contact, mostly back (local -z) and up: the blade is knocked back along the other blade.
  const away = norm(j.handR.x - b.contact.x, j.handR.y - b.contact.y + 0.25, j.handR.z - b.contact.z - 0.3);
  const dx = away.x * amp - 0, dy = away.y * amp, dz = away.z * amp + press * 0.03;   // a bind leans in a little first
  const o: Joints = { ...j };
  const mv = (p: Vec3, s: number): Vec3 => ({ x: p.x + dx * s, y: p.y + dy * s, z: p.z + dz * s });
  o.handR = mv(j.handR, 1); o.elbowR = mv(j.elbowR, 0.5);
  if (j.handL) { o.handL = mv(j.handL, 1); o.elbowL = mv(j.elbowL, 0.5); }
  // The blade tips away too (flung open for the loser), with a ringing shudder across its line.
  const ring = 0.05 * Math.sin(b.t * 95) * Math.exp(-b.t * 9) * (b.role === 'win' ? 0.6 : 1);
  const tip = amp * (b.role === 'lose' ? 3.5 : 2);
  // A direction across the blade in its swing plane (perpendicular to dir, in the y-z plane).
  const side = norm(0, -j.dir.z, j.dir.y);
  o.dir = norm(j.dir.x + away.x * tip + side.x * ring, j.dir.y + away.y * tip + side.y * ring, j.dir.z + away.z * tip + side.z * ring);
  return o;
}

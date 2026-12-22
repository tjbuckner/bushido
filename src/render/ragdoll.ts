import type { Joints } from '../sim/skeleton';
import type { Vec3, Zone } from '../sim/types';

/**
 * Verlet ragdoll for deaths (presentation only, like ribbons: it never feeds the sim).
 * Every joint becomes a point; sticks keep bone lengths, cross-braces keep the torso and pelvis
 * rigid, and "at least" sticks stop knees and elbows folding flat. Gravity, a floor with friction,
 * and a kick from the killing blow at the part that was hit. Works in the puppet's local joint
 * space (x right, y up, z forward, floor at y = 0), so the puppet just draws toJoints().
 */

type P = 'hips' | 'neck' | 'head' | 'shoulderL' | 'elbowL' | 'handL' | 'shoulderR' | 'elbowR' | 'handR'
  | 'hipL' | 'kneeL' | 'footL' | 'hipR' | 'kneeR' | 'footR';
const POINTS: P[] = ['hips', 'neck', 'head', 'shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR', 'hipL', 'kneeL', 'footL', 'hipR', 'kneeR', 'footR'];
const BONES: [P, P][] = [
  ['hips', 'neck'], ['neck', 'head'], ['neck', 'shoulderL'], ['neck', 'shoulderR'],
  ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'],
  ['hips', 'hipL'], ['hips', 'hipR'], ['hipL', 'kneeL'], ['kneeL', 'footL'], ['hipR', 'kneeR'], ['kneeR', 'footR'],
  // braces: torso box, pelvis, head on the shoulders
  ['shoulderL', 'shoulderR'], ['hipL', 'hipR'], ['shoulderL', 'hipL'], ['shoulderR', 'hipR'],
  ['shoulderL', 'hipR'], ['shoulderR', 'hipL'], ['head', 'shoulderL'], ['head', 'shoulderR'],
];
/** Limbs may bend but not fold completely: keep at least this share of the straight length. */
const MIN: [P, P, number][] = [['hipL', 'footL', 0.55], ['hipR', 'footR', 0.55], ['shoulderL', 'handL', 0.45], ['shoulderR', 'handR', 0.45], ['head', 'hips', 0.95]];
const RADIUS: Partial<Record<P, number>> = { head: 0.11, neck: 0.08, hips: 0.1, shoulderL: 0.07, shoulderR: 0.07 };
const HIT_POINTS: Record<Zone, P[]> = {
  head: ['head', 'neck'], torso: ['neck', 'shoulderL', 'shoulderR', 'hips'],
  armL: ['elbowL', 'shoulderL'], armR: ['elbowR', 'shoulderR'], legL: ['kneeL', 'hipL'], legR: ['kneeR', 'hipR'],
};

interface V { x: number; y: number; z: number }
const len = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class Ragdoll {
  private pos = {} as Record<P, V>;
  private old = {} as Record<P, V>;
  private rest: { a: P; b: P; d: number }[] = [];
  private mins: { a: P; b: P; d: number }[] = [];
  private acc = 0;
  private dir: Vec3;

  /**
   * @param j       the pose at the moment of death
   * @param back    local z direction to throw the body (-1 = backwards)
   * @param zone    where the killing blow landed (gets the strongest kick)
   */
  constructor(j: Joints, back: number, zone: Zone | null) {
    const step = 1 / 60;
    for (const k of POINTS) {
      const p = j[k];
      // Everyone gets a little backward drift; the hit part a real shove, plus some sideways scatter.
      const hit = zone && HIT_POINTS[zone].includes(k) ? 1 : 0;
      // Thrown back like a fighting-game KO: the whole body lifts and flies, the hit part hardest.
      const vz = back * (2.0 + 2.4 * hit), vy = 1.6 + 0.9 * hit, vx = (Math.random() - 0.5) * 0.6 * (0.3 + hit);
      this.pos[k] = { x: p.x, y: p.y, z: p.z };
      this.old[k] = { x: p.x - vx * step, y: p.y - vy * step, z: p.z - vz * step };
    }
    for (const [a, b] of BONES) this.rest.push({ a, b, d: len(this.pos[a], this.pos[b]) });
    for (const [a, b, share] of MIN) {
      const chain = a === 'head' ? len(this.pos.head, this.pos.hips) : len(this.pos[a], this.pos[b]) + 0.0001;
      // straight length = sum of the two bones in the chain
      const mid = (a.startsWith('hip') ? (a === 'hipL' ? 'kneeL' : 'kneeR') : a.startsWith('shoulder') ? (a === 'shoulderL' ? 'elbowL' : 'elbowR') : null) as P | null;
      const straight = mid ? len(this.pos[a], this.pos[mid]) + len(this.pos[mid], this.pos[b]) : chain;
      this.mins.push({ a, b, d: straight * share });
    }
    this.dir = j.dir;
  }

  /** Advance by dt seconds (already scaled for slow motion). Fixed 120 Hz steps. */
  update(dt: number): void {
    this.acc = Math.min(this.acc + dt, 0.1);
    const h = 1 / 120;
    while (this.acc >= h) { this.acc -= h; this.step(h); }
  }

  private step(h: number): void {
    const g = -9.8 * h * h;
    for (const k of POINTS) {
      const p = this.pos[k], o = this.old[k];
      const vx = (p.x - o.x) * 0.995, vy = (p.y - o.y) * 0.995, vz = (p.z - o.z) * 0.995;
      o.x = p.x; o.y = p.y; o.z = p.z;
      p.x += vx; p.y += vy + g; p.z += vz;
    }
    for (let it = 0; it < 8; it++) {
      for (const c of this.rest) this.solve(c.a, c.b, c.d, false);
      for (const c of this.mins) this.solve(c.a, c.b, c.d, true);
      for (const k of POINTS) {
        const p = this.pos[k], o = this.old[k], r = RADIUS[k] ?? 0.05;
        if (p.y < r) {
          // A small bounce off the floor the first hard landing, then friction.
          const vy = p.y - o.y;
          p.y = r;
          o.y = vy < -0.02 ? p.y + vy * 0.28 : p.y;      // restitution: up ~28% of the landing speed
          o.x = p.x - (p.x - o.x) * 0.6; o.z = p.z - (p.z - o.z) * 0.6;
        }
      }
    }
  }

  private solve(a: P, b: P, d: number, atLeast: boolean): void {
    const pa = this.pos[a], pb = this.pos[b];
    const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z;
    const cur = Math.hypot(dx, dy, dz) || 1e-6;
    if (atLeast && cur >= d) return;
    const k = ((cur - d) / cur) * 0.5;
    pa.x += dx * k; pa.y += dy * k; pa.z += dz * k;
    pb.x -= dx * k; pb.y -= dy * k; pb.z -= dz * k;
  }

  toJoints(): Joints {
    const P = this.pos;
    const v = (k: P): Vec3 => ({ x: P[k].x, y: P[k].y, z: P[k].z });
    const norm = (x: number, y: number, z: number): Vec3 => { const l = Math.hypot(x, y, z) || 1; return { x: x / l, y: y / l, z: z / l }; };
    // Facing of the chest and pelvis: right x up.
    const fwd = (l: P, r: P, top: P, bottom: P): Vec3 => {
      const rx = P[r].x - P[l].x, ry = P[r].y - P[l].y, rz = P[r].z - P[l].z;
      const ux = P[top].x - P[bottom].x, uy = P[top].y - P[bottom].y, uz = P[top].z - P[bottom].z;
      return norm(ry * uz - rz * uy, rz * ux - rx * uz, rx * uy - ry * ux);
    };
    // The sword stays in the hand, carried along with the forearm's turn.
    const fa = norm(P.handR.x - P.elbowR.x, P.handR.y - P.elbowR.y, P.handR.z - P.elbowR.z);
    const d = this.dir, mix = norm(d.x * 0.3 + fa.x, d.y * 0.3 + fa.y, d.z * 0.3 + fa.z);
    return {
      hips: v('hips'), neck: v('neck'), head: v('head'),
      shoulderL: v('shoulderL'), elbowL: v('elbowL'), handL: v('handL'),
      shoulderR: v('shoulderR'), elbowR: v('elbowR'), handR: v('handR'),
      hipL: v('hipL'), kneeL: v('kneeL'), footL: v('footL'),
      hipR: v('hipR'), kneeR: v('kneeR'), footR: v('footR'),
      dir: mix,
      chest: fwd('shoulderL', 'shoulderR', 'neck', 'hips'),
      pelvisFwd: fwd('hipL', 'hipR', 'neck', 'hips'),
    };
  }
}

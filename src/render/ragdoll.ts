import type { Joints } from '../sim/skeleton';
import type { Vec3, Zone } from '../sim/types';

/**
 * Verlet ragdoll for deaths (presentation only, like ribbons: it never feeds the sim).
 * Every joint becomes a point; sticks keep bone lengths, cross-braces keep the torso and pelvis
 * rigid, and "at least" sticks stop knees and elbows folding flat. Gravity, a floor with friction,
 * and a kick from the killing blow at the part that was hit. Works in the puppet's local joint
 * space (x right, y up, z forward, floor at y = 0), so the puppet just draws toJoints().
 */

export type P = 'hips' | 'neck' | 'head' | 'shoulderL' | 'elbowL' | 'handL' | 'shoulderR' | 'elbowR' | 'handR'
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

export interface V { x: number; y: number; z: number }

/**
 * A scripted death is the same ragdoll on strings: each phase pulls some joints toward target positions
 * (stagger, kneel, clutch the throat...) while the solver keeps bone lengths, joint limits and the floor.
 * When the script runs out the strings are cut and the body falls for real. See deaths.ts.
 */
export interface Phase {
  dur: number;                                                   // seconds (Infinity = hold forever)
  targets?: (pose: Record<P, V>) => Partial<Record<P, V>>;       // from the pose when the phase starts
  k?: number;                                                    // pull per 120 Hz step (0..1)
  push?: { pts: P[]; v: V };                                     // velocity added when the phase starts
  event?: string;                                                // reported once when the phase starts
  dir?: V;                                                       // sword direction while scripted (e.g. planted)
  until?: string;                                                // hold here (the clock stops) until open(gate) is called
}
const len = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export class Ragdoll {
  private pos = {} as Record<P, V>;
  private old = {} as Record<P, V>;
  private rest: { a: P; b: P; d: number }[] = [];
  private mins: { a: P; b: P; d: number }[] = [];
  private acc = 0;
  private dir: Vec3;
  private script: Phase[];
  private phase = -1;
  private phaseT = 0;
  private targets: Partial<Record<P, V>> = {};
  private freeT = 0;
  private dirOverride: V | null = null;
  /** Events from script phases since the last read (e.g. 'spray' when the death blow's wound gushes). */
  readonly events: string[] = [];

  /**
   * @param j       the pose at the moment of death
   * @param back    local z direction to throw the body (-1 = backwards)
   * @param zone    where the killing blow landed (gets the strongest kick)
   */
  /** Where there's floor, by body-local z (forward); missing = everywhere. Off the end of a broken bridge there's none. */
  private floor: ((z: number) => boolean) | undefined;

  constructor(j: Joints, back: number, zone: Zone | null, opts: { kick?: number; script?: Phase[]; floor?: (z: number) => boolean } = {}) {
    const step = 1 / 60, kick = opts.kick ?? 1;
    this.floor = opts.floor;
    this.script = opts.script ?? [];
    for (const k of POINTS) {
      const p = j[k];
      // Everyone gets a little backward drift; the hit part a real shove, plus some sideways scatter.
      const hit = zone && HIT_POINTS[zone].includes(k) ? 1 : 0;
      // Thrown back like a fighting-game KO: the whole body lifts and flies, the hit part hardest.
      const vz = back * (2.0 + 2.4 * hit) * kick, vy = (1.6 + 0.9 * hit) * kick, vx = (Math.random() - 0.5) * 0.6 * (0.3 + hit) * kick;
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
    if (this.script.length) this.enter(0);
  }

  private gates = new Set<string>();
  /** Let a phase waiting on `gate` run on (e.g. 'noto': the killer's blade is back in its scabbard). */
  open(gate: string): void { this.gates.add(gate); }
  /** Holding at a gate that hasn't opened. */
  waiting(gate: string): boolean { return this.scripted && this.script[this.phase]!.until === gate && !this.gates.has(gate); }

  /** Still following the script (not yet cut loose). */
  get scripted(): boolean { return this.phase >= 0 && this.phase < this.script.length; }
  /** The body has been free for a while: the death has played out. */
  get settled(): boolean { return !this.scripted && this.freeT > 0.9; }

  private enter(i: number): void {
    this.phase = i; this.phaseT = 0;
    const ph = this.script[i];
    if (!ph) { this.targets = {}; this.dirOverride = null; return; }
    const snap = {} as Record<P, V>;
    for (const k of POINTS) snap[k] = { ...this.pos[k] };
    this.targets = ph.targets ? ph.targets(snap) : {};
    this.dirOverride = ph.dir ?? null;
    if (ph.event) this.events.push(ph.event);
    if (ph.push) for (const k of ph.push.pts) { const o = this.old[k]; o.x -= ph.push.v.x / 60; o.y -= ph.push.v.y / 60; o.z -= ph.push.v.z / 60; }
  }

  /** Advance by dt seconds (already scaled for slow motion). Fixed 120 Hz steps. */
  update(dt: number): void {
    this.acc = Math.min(this.acc + dt, 0.1);
    const h = 1 / 120;
    while (this.acc >= h) { this.acc -= h; this.step(h); }
  }

  private step(h: number): void {
    if (this.scripted) {
      const ph = this.script[this.phase]!;
      if (!ph.until || this.gates.has(ph.until)) this.phaseT += h;
      if (this.phaseT >= ph.dur) this.enter(this.phase + 1);
    } else this.freeT += h;
    const g = -9.8 * h * h;
    for (const k of POINTS) {
      const p = this.pos[k], o = this.old[k];
      const vx = (p.x - o.x) * 0.995, vy = (p.y - o.y) * 0.995, vz = (p.z - o.z) * 0.995;
      o.x = p.x; o.y = p.y; o.z = p.z;
      p.x += vx; p.y += vy + g; p.z += vz;
    }
    // Strings: pull scripted joints toward their targets and bleed off their speed (muscle, not a spring).
    if (this.scripted) {
      const k = this.script[this.phase]!.k ?? 0.1;
      for (const key of POINTS) {
        const t = this.targets[key]; if (!t) continue;
        const p = this.pos[key], o = this.old[key];
        p.x += (t.x - p.x) * k; p.y += (t.y - p.y) * k; p.z += (t.z - p.z) * k;
        o.x = p.x - (p.x - o.x) * 0.6; o.y = p.y - (p.y - o.y) * 0.6; o.z = p.z - (p.z - o.z) * 0.6;
      }
    }
    for (let it = 0; it < 8; it++) {
      for (const c of this.rest) this.solve(c.a, c.b, c.d, false);
      for (const c of this.mins) this.solve(c.a, c.b, c.d, true);
      this.limits();
      for (const k of POINTS) {
        const p = this.pos[k], o = this.old[k], r = RADIUS[k] ?? 0.05;
        if (p.y < r && p.y > r - 0.25 && (!this.floor || this.floor(p.z))) {   // below the deck's lip: already falling
          // A small bounce off the floor the first hard landing, then friction.
          const vy = p.y - o.y;
          p.y = r;
          o.y = vy < -0.02 ? p.y + vy * 0.28 : p.y;      // restitution: up ~28% of the landing speed
          o.x = p.x - (p.x - o.x) * 0.6; o.z = p.z - (p.z - o.z) * 0.6;
        }
      }
    }
  }

  /**
   * Joint limits, so limbs only bend the way real ones do. Measured along the body's own forward
   * (from the pelvis and the spine), so they hold however the body is lying.
   *  - knees bend one way: the knee may not sit behind the hip-foot line;
   *  - elbows the other way: the elbow may not sit in front of the shoulder-hand line (by much);
   *  - hips: the thigh may swing back ~30 degrees at most; the head may tip back only a little.
   */
  private limits(): void {
    const P = this.pos;
    const f = this.forward();
    const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;
    const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
    // Push the middle joint along f by `amt`, and its two neighbours back by half each (keeps momentum).
    const nudge = (mid: P, ends: [P, P], amt: number) => {
      P[mid].x += f.x * amt; P[mid].y += f.y * amt; P[mid].z += f.z * amt;
      for (const e of ends) { P[e].x -= f.x * amt * 0.5; P[e].y -= f.y * amt * 0.5; P[e].z -= f.z * amt * 0.5; }
    };
    // Offset of joint m from the line a-b, along forward.
    const side = (a: P, m: P, b: P) => {
      const ab = sub(P[b], P[a]), am = sub(P[m], P[a]);
      const l2 = dot(ab, ab) || 1e-6, t = dot(am, ab) / l2;
      const off = { x: am.x - ab.x * t, y: am.y - ab.y * t, z: am.z - ab.z * t };
      return dot(off, f);
    };
    for (const [h, k, ft] of [['hipL', 'kneeL', 'footL'], ['hipR', 'kneeR', 'footR']] as [P, P, P][]) {
      const s = side(h, k, ft);
      if (s < 0) nudge(k, [h, ft], -s);                           // knee bent backwards: straighten it
      // Thigh swung far behind the body: limit to about 30 degrees past straight down the spine.
      const down = sub(P.hips, P.neck), thigh = sub(P[k], P[h]);
      const dl = Math.hypot(down.x, down.y, down.z) || 1, tl = Math.hypot(thigh.x, thigh.y, thigh.z) || 1;
      const back = -dot(thigh, f) / tl, along = dot(thigh, down) / (tl * dl);
      if (back > 0.5 && along < 0.87) nudge(k, [h, h], (back - 0.5) * tl);
    }
    for (const [sh, el, hd] of [['shoulderL', 'elbowL', 'handL'], ['shoulderR', 'elbowR', 'handR']] as [P, P, P][]) {
      const s = side(sh, el, hd);
      if (s > 0.03) nudge(el, [sh, hd], -(s - 0.03));             // elbow bent the wrong way
    }
    // The head may tip back a little, not fold onto the back.
    const spine = sub(P.neck, P.hips), neck = sub(P.head, P.neck);
    const nl = Math.hypot(neck.x, neck.y, neck.z) || 1, sl = Math.hypot(spine.x, spine.y, spine.z) || 1;
    if (-dot(neck, f) / nl > 0.45 && dot(neck, spine) / (nl * sl) < 0.9) nudge('head', ['neck', 'neck'], (-dot(neck, f) / nl - 0.45) * nl);
  }

  /** The body's forward: (right x up) from the hips and the spine. */
  private forward(): V {
    const P = this.pos;
    const rx = P.hipR.x - P.hipL.x, ry = P.hipR.y - P.hipL.y, rz = P.hipR.z - P.hipL.z;
    const ux = P.neck.x - P.hips.x, uy = P.neck.y - P.hips.y, uz = P.neck.z - P.hips.z;
    const x = ry * uz - rz * uy, y = rz * ux - rx * uz, z = rx * uy - ry * ux;
    const l = Math.hypot(x, y, z) || 1;
    return { x: x / l, y: y / l, z: z / l };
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
    const d = this.dirOverride ?? this.dir, mix = this.dirOverride ? norm(d.x, d.y, d.z) : norm(d.x * 0.3 + fa.x, d.y * 0.3 + fa.y, d.z * 0.3 + fa.z);
    return {
      hips: v('hips'), neck: v('neck'), head: v('head'),
      shoulderL: v('shoulderL'), elbowL: v('elbowL'), handL: v('handL'),
      shoulderR: v('shoulderR'), elbowR: v('elbowR'), handR: v('handR'),
      hipL: v('hipL'), kneeL: v('kneeL'), footL: v('footL'),
      hipR: v('hipR'), kneeR: v('kneeR'), footR: v('footR'),
      dir: mix, grip: v('handR'),
      chest: fwd('shoulderL', 'shoulderR', 'neck', 'hips'),
      pelvisFwd: fwd('hipL', 'hipR', 'neck', 'hips'),
    };
  }
}

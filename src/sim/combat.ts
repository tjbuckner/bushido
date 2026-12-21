import { HUMAN_BODY } from './body';
import type { Fighter } from './fighter';
import { forward, right } from './fighter';
import type { Vec3, Zone } from './types';
import { ZONES, v3 } from './types';

export interface Seg { a: Vec3; b: Vec3 }
export interface Capsule extends Seg { r: number }

const sub = (p: Vec3, q: Vec3): Vec3 => v3(p.x - q.x, p.y - q.y, p.z - q.z);
const dot = (p: Vec3, q: Vec3) => p.x * q.x + p.y * q.y + p.z * q.z;
const lerp = (p: Vec3, q: Vec3, t: number): Vec3 =>
  v3(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.z + (q.z - p.z) * t);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** fighter-local (x right, y up, z forward) -> world */
export function toWorld(f: Fighter, p: Vec3): Vec3 {
  const fw = forward(f.yaw), rg = right(f.yaw);
  return v3(f.pos.x + rg.x * p.x + fw.x * p.z, f.pos.y + p.y, f.pos.z + rg.z * p.x + fw.z * p.z);
}

/** The live blade this tick, or null if the fighter isn't in active frames. */
export function bladeSegment(f: Fighter): Seg | null {
  const s = f.state;
  if (s.t !== 'attack') return null;
  const m = s.move;
  if (s.frame < m.startup || s.frame >= m.startup + m.active) return null;
  const t = m.active <= 1 ? 0 : (s.frame - m.startup) / (m.active - 1);
  return {
    a: toWorld(f, lerp(m.from.base, m.to.base, clamp01(t))),
    b: toWorld(f, lerp(m.from.tip, m.to.tip, clamp01(t))),
  };
}

// Placeholder skeleton until real rigs exist. Replace with bone-attached capsules later.
const LOCAL: Record<Zone, { a: Vec3; b: Vec3; r: number }> = {
  head:  { a: v3(0, 1.65, 0),        b: v3(0, 1.65, 0),        r: 0.12 },
  torso: { a: v3(0, 1.05, 0),        b: v3(0, 1.45, 0),        r: 0.20 },
  armL:  { a: v3(-0.30, 1.40, 0.05), b: v3(-0.35, 1.00, 0.10), r: 0.07 },
  armR:  { a: v3(0.30, 1.40, 0.05),  b: v3(0.35, 1.00, 0.10),  r: 0.07 },
  legL:  { a: v3(-0.12, 0.10, 0),    b: v3(-0.12, 0.85, 0),    r: 0.10 },
  legR:  { a: v3(0.12, 0.10, 0),     b: v3(0.12, 0.85, 0),     r: 0.10 },
};

export function bodyCapsules(f: Fighter): Record<Zone, Capsule> {
  const k = f.crouching ? 0.6 : 1;
  const out = {} as Record<Zone, Capsule>;
  for (const z of ZONES) {
    const c = LOCAL[z];
    out[z] = {
      a: toWorld(f, v3(c.a.x, c.a.y * k, c.a.z)),
      b: toWorld(f, v3(c.b.x, c.b.y * k, c.b.z)),
      r: c.r,
    };
  }
  return out;
}

/** Closest points between segments p1-q1 and p2-q2 (Ericson, Real-Time Collision Detection). */
export function closestSegSeg(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const EPS = 1e-9;
  let s = 0, t = 0;
  if (a <= EPS && e <= EPS) { s = 0; t = 0; }
  else if (a <= EPS) { s = 0; t = clamp01(f / e); }
  else {
    const c = dot(d1, r);
    if (e <= EPS) { t = 0; s = clamp01(-c / a); }
    else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); }
      else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  const c1 = lerp(p1, q1, s), c2 = lerp(p2, q2, t);
  const diff = sub(c1, c2);
  return { dist2: dot(diff, diff), s, t };
}

interface Hit { attacker: Fighter; defender: Fighter; zone: Zone; clean: boolean }

function findHit(att: Fighter, def: Fighter): Hit | null {
  if (att.state.t !== 'attack' || att.state.hasHit) return null;
  const blade = bladeSegment(att);
  if (!blade) return null;
  const caps = bodyCapsules(def);
  let best: { zone: Zone; d2: number; s: number } | null = null;
  for (const zone of ZONES) {
    const c = caps[zone];
    const { dist2, s } = closestSegSeg(blade.a, blade.b, c.a, c.b);
    const reach = c.r + att.weapon.bladeRadius;
    if (dist2 <= reach * reach && (!best || dist2 < best.d2)) best = { zone, d2: dist2, s };
  }
  if (!best) return null;
  return { attacker: att, defender: def, zone: best.zone, clean: best.s >= att.weapon.cleanHitMinS };
}

function applyHit(h: Hit): void {
  const { attacker: att, defender: def, zone, clean } = h;
  if (att.state.t === 'attack') att.state.hasHit = true;
  if (def.state.t === 'dead') return;
  def.wounds[zone] += att.weapon.zoneDamage[zone] * (clean ? att.weapon.cleanMultiplier : 1);
  const rule = HUMAN_BODY[zone];
  if (def.wounds[zone] >= rule.limit) {
    if (rule.fatal) { def.state = { t: 'dead' }; return; }
    if (rule.effect === 'dropWeapon') def.disarmed = true;
  }
  def.state = { t: 'stagger', frame: 0, duration: def.weapon.staggerFrames };
}

/**
 * Blade-on-blade. This is MY reading of BB2's rules, not a spec; tune it against the game:
 *  - opposite attack kinds in the same stance = "Perfect Defense": the swing that started
 *    later intercepts, attacker gets the long stagger, defender only a short recoil.
 *  - otherwise the intercepting swing is the one left open.
 */
function resolveClash(a: Fighter, b: Fighter): void {
  if (a.state.t !== 'attack' || b.state.t !== 'attack') return;
  const sa = a.state, sb = b.state;
  const [atk, def] = sa.frame >= sb.frame ? [a, b] : [b, a]; // further along = the attacker
  const perfect = sa.move.kind !== sb.move.kind && sa.move.stance === sb.move.stance;
  const loser = perfect ? atk : def;
  const winner = perfect ? def : atk;
  loser.state = { t: 'stagger', frame: 0, duration: loser.weapon.staggerFrames };
  winner.state = { t: 'stagger', frame: 0, duration: winner.weapon.recoilFrames };
}

export function resolveCombat(a: Fighter, b: Fighter): void {
  const ba = bladeSegment(a), bb = bladeSegment(b);
  if (ba && bb) {
    const { dist2 } = closestSegSeg(ba.a, ba.b, bb.a, bb.b);
    const reach = a.weapon.bladeRadius + b.weapon.bladeRadius;
    if (dist2 <= reach * reach) { resolveClash(a, b); return; }
  }
  // Collect first, apply second, so simultaneous hits can trade (double KO is legal).
  const hits = [findHit(a, b), findHit(b, a)].filter((h): h is Hit => h !== null);
  for (const h of hits) applyHit(h);
}

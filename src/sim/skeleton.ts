import type { Fighter } from './fighter';
import { grounded } from './fighter';
import type { Capsule, Stance, Vec3, WeaponDef, Zone } from './types';
import { v3 } from './types';

/**
 * The body, as the sim sees it. One pose drives both the hit capsules and the rendered model, so a
 * hit lands exactly where it looks like it should. Pure sim code: only + - * / sqrt.
 * All positions are fighter-local (x right, y up, z forward), metres.
 */

export const LIMB = { torso: 0.55, upperArm: 0.28, foreArm: 0.27, thigh: 0.43, shin: 0.43, shoulder: 0.19, hip: 0.11 };

/** Where the hands, feet and hips go. Elbows and knees are solved from this by IK. */
export interface Pose {
  hips: Vec3;
  lean: number;              // forward lean of the torso, metres at the neck
  handR: Vec3;
  dir: Vec3;                 // weapon direction from the right hand (any length)
  handL: Vec3 | null;        // null = left hand holds the grip (two-handed)
  footL: Vec3;
  footR: Vec3;
}

export interface Joints {
  hips: Vec3; neck: Vec3; head: Vec3;
  shoulderL: Vec3; elbowL: Vec3; handL: Vec3;
  shoulderR: Vec3; elbowR: Vec3; handR: Vec3;
  hipL: Vec3; kneeL: Vec3; footL: Vec3;
  hipR: Vec3; kneeR: Vec3; footR: Vec3;
  dir: Vec3;                 // normalised weapon direction
}

const add = (a: Vec3, b: Vec3) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: Vec3, b: Vec3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const scale = (a: Vec3, s: number) => v3(a.x * s, a.y * s, a.z * s);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: Vec3) => Math.sqrt(dot(a, a));
const norm = (a: Vec3, fallback = v3(0, 0, 1)) => { const l = len(a); return l > 1e-9 ? scale(a, 1 / l) : fallback; };
const lerp = (a: Vec3, b: Vec3, t: number) => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
/** Smoothstep: eases in and out, polynomial (no trig). */
const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

/** Two-bone IK: where the elbow/knee goes so both segments keep their length. */
export function solveJoint(root: Vec3, target: Vec3, a: number, b: number, pole: Vec3): { joint: Vec3; end: Vec3 } {
  const d = sub(target, root);
  const full = len(d);
  const dir = full > 1e-6 ? scale(d, 1 / full) : v3(0, -1, 0);
  const l = Math.min(Math.max(full, 1e-4), a + b - 1e-4);
  const x = (a * a - b * b + l * l) / (2 * l);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const p = norm(sub(pole, scale(dir, dot(pole, dir))));
  return { joint: add(add(root, scale(dir, x)), scale(p, h)), end: add(root, scale(dir, l)) };
}

const STANCE_BEND: Record<Stance, number> = { high: 0, mid: 0.03, low: 0.08 };

/** Standing guard for a weapon and stance. */
export function guardPose(weapon: Pick<WeaponDef, 'guard' | 'twoHanded' | 'offGuard'>, stance: Stance, crouching = false): Pose {
  const g = weapon.guard[stance];
  const bend = STANCE_BEND[stance] + (crouching ? 0.32 : 0);
  const hipsY = 0.92 - bend;
  return {
    hips: v3(0, hipsY, 0),
    lean: stance === 'low' || crouching ? 0.08 : 0.03,
    handR: add(g.hand, v3(0, -bend * 0.6, 0)),
    dir: g.dir,
    handL: weapon.twoHanded ? null : weapon.offGuard?.[stance] ?? v3(-0.24, hipsY + 0.1, 0.08),
    footR: v3(0.13, 0.07, 0.2),
    footL: v3(-0.13, 0.07, -0.22),
  };
}

/** The fighter's pose this tick, from its state. */
export function poseOf(f: Fighter): Pose {
  const s = f.state;
  const base = guardPose(f.weapon, f.stance, f.crouching);
  let p: Pose = base;

  if (s.t === 'attack') {
    const m = s.move;
    const g = { hand: base.handR, dir: norm(base.dir) };
    const from = { hand: m.from.base, dir: norm(sub(m.from.tip, m.from.base)) };
    const to = { hand: m.to.base, dir: norm(sub(m.to.tip, m.to.base)) };
    let hand: Vec3, dir: Vec3;
    if (s.frame < m.startup) {
      const u = ease(s.frame / m.startup);
      hand = lerp(g.hand, from.hand, u); dir = lerp(g.dir, from.dir, u);
    } else if (s.frame < m.startup + m.active) {
      const u = m.active <= 1 ? 0 : Math.min(1, (s.frame - m.startup) / (m.active - 1));
      hand = lerp(from.hand, to.hand, u); dir = lerp(from.dir, to.dir, u);
    } else {
      const u = ease((s.frame - m.startup - m.active) / m.recovery);
      hand = lerp(to.hand, g.hand, u); dir = lerp(to.dir, g.dir, u);
    }
    p = { ...base, handR: hand, dir, lean: base.lean + 0.06 };
  } else if (s.t === 'stagger') {
    const k = 1 - s.frame / s.duration;            // recoil, easing back to guard
    p = { ...base, handR: add(base.handR, v3(0.05 * k, -0.12 * k, -0.15 * k)), lean: base.lean - 0.1 * k };
  }
  if (!grounded(f)) {                                // tuck the legs in the air
    p = { ...p, footL: add(p.footL, v3(0, 0.25, 0.1)), footR: add(p.footR, v3(0, 0.3, 0.05)) };
  }
  if (f.disarmed) p = { ...p, handR: v3(0.24, p.hips.y + 0.08, 0.05), dir: v3(0, -1, 0), handL: v3(-0.24, p.hips.y + 0.1, 0.08) };
  return p;
}

export function solvePose(p: Pose, offHand: number): Joints {
  const up = norm(v3(0, LIMB.torso, p.lean));
  const neck = add(p.hips, scale(up, LIMB.torso));
  const head = add(neck, v3(0, 0.17, p.lean * 0.3));
  const shoulderR = add(neck, v3(LIMB.shoulder, -0.07, 0));
  const shoulderL = add(neck, v3(-LIMB.shoulder, -0.07, 0));
  const armR = solveJoint(shoulderR, p.handR, LIMB.upperArm, LIMB.foreArm, v3(0.6, -1, -0.3));
  const dir = norm(p.dir);
  const targetL = p.handL ?? sub(armR.end, scale(dir, offHand));
  const armL = solveJoint(shoulderL, targetL, LIMB.upperArm, LIMB.foreArm, v3(-0.6, -1, -0.3));
  const hipR = add(p.hips, v3(LIMB.hip, -0.04, 0));
  const hipL = add(p.hips, v3(-LIMB.hip, -0.04, 0));
  const legR = solveJoint(hipR, p.footR, LIMB.thigh, LIMB.shin, v3(0.1, 0, 1));
  const legL = solveJoint(hipL, p.footL, LIMB.thigh, LIMB.shin, v3(-0.1, 0, 1));
  return {
    hips: p.hips, neck, head,
    shoulderL, elbowL: armL.joint, handL: armL.end,
    shoulderR, elbowR: armR.joint, handR: armR.end,
    hipL, kneeL: legL.joint, footL: legL.end,
    hipR, kneeR: legR.joint, footR: legR.end,
    dir,
  };
}

export interface BodyPart { zone: Zone; cap: Capsule }

/** Hit capsules for a solved skeleton, fighter-local. Each arm and leg is two capsules. */
export function partsOf(j: Joints): BodyPart[] {
  const c = (zone: Zone, a: Vec3, b: Vec3, r: number): BodyPart => ({ zone, cap: { a, b, r } });
  return [
    c('head', j.head, j.head, 0.12),
    c('torso', add(j.hips, v3(0, 0.12, 0)), sub(j.neck, v3(0, 0.08, 0)), 0.19),
    c('armL', j.shoulderL, j.elbowL, 0.065), c('armL', j.elbowL, j.handL, 0.055),
    c('armR', j.shoulderR, j.elbowR, 0.065), c('armR', j.elbowR, j.handR, 0.055),
    c('legL', j.hipL, j.kneeL, 0.09), c('legL', j.kneeL, j.footL, 0.075),
    c('legR', j.hipR, j.kneeR, 0.09), c('legR', j.kneeR, j.footR, 0.075),
  ];
}

import type { Fighter } from './fighter';
import { BACKSTEP, CATCH, KICK, LOCK, PICKUP, SHOVE, SLIDE, THROW_HEIGHT } from './rules';
import { gripsLeft, grounded, legsOut, throwDef, zoneDisabled } from './fighter';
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
  /** Sword arm cut: the left hand holds the sword at handR's target and handL is where the right hand hangs. */
  leftGrip?: boolean;
  footL: Vec3;
  footR: Vec3;
  /** Chest turn toward +x, as a slope (tan of the angle; no trig in the sim). Default: follow the hands. */
  twist?: number;
}

export interface Joints {
  hips: Vec3; neck: Vec3; head: Vec3;
  shoulderL: Vec3; elbowL: Vec3; handL: Vec3;
  shoulderR: Vec3; elbowR: Vec3; handR: Vec3;
  hipL: Vec3; kneeL: Vec3; footL: Vec3;
  hipR: Vec3; kneeR: Vec3; footR: Vec3;
  dir: Vec3;                 // normalised weapon direction
  grip: Vec3;                // the hand holding the sword (handR, or handL after a sword-arm switch)
  leftGrip?: boolean;        // the left hand holds the sword (render: attach the weapon there)
  chest: Vec3;               // which way the chest faces (the torso turns into a swing)
  pelvisFwd: Vec3;           // which way the hips face (they follow the chest part of the way)
}

const add = (a: Vec3, b: Vec3) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const sub = (a: Vec3, b: Vec3) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const scale = (a: Vec3, s: number) => v3(a.x * s, a.y * s, a.z * s);
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: Vec3) => Math.sqrt(dot(a, a));
const norm = (a: Vec3, fallback = v3(0, 0, 1)) => { const l = len(a); return l > 1e-9 ? scale(a, 1 / l) : fallback; };
const lerp = (a: Vec3, b: Vec3, t: number) => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
/** A bump that rises from 0 at c - w to 1 at c and back to 0 at c + w (polynomial). */
const hump = (t: number, c: number, w: number) => { const d = (t - c) / w; return d * d < 1 ? (1 - d * d) * (1 - d * d) : 0; };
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

/** How far the hips must drop (knees bend) for the right hand to reach its target: low cuts crouch. */
function reachDrop(p: Pose): number {
  if (p.handR.y > p.hips.y + 0.1) return 0;          // only cuts aimed below the waist crouch
  const sh = v3(p.hips.x + LIMB.shoulder, p.hips.y + LIMB.torso - 0.07, p.hips.z + p.lean);
  const dx = p.handR.x - sh.x, dz = p.handR.z - sh.z;
  const reach = (LIMB.upperArm + LIMB.foreArm) * 0.94;
  const h2 = dx * dx + dz * dz;
  const allowed = h2 < reach * reach ? Math.sqrt(reach * reach - h2) : 0;
  return Math.min(0.32, Math.max(0, sh.y - p.handR.y - allowed));
}

/** The fighter's pose this tick, from its state. */
export function poseOf(f: Fighter): Pose {
  const s = f.state;
  let base = guardPose(f.weapon, f.stance, f.crouching);
  if (f.stanceT > 0 && f.stanceFrom !== f.stance) {
    // Changing stance: the guard moves from the old stance to the new one over rules.stanceFrames.
    const from = guardPose(f.weapon, f.stanceFrom, f.crouching), u = 1 - f.stanceT / Math.max(1, f.stanceDur);
    base = blendPose(from, base, ease(Math.max(0, Math.min(1, u))));
  }
  let p: Pose = base;

  if (s.t === 'attack') {
    const m = s.move;
    const g = { hand: base.handR, dir: norm(base.dir) };
    const from = { hand: m.from.base, dir: norm(sub(m.from.tip, m.from.base)) };
    const to = { hand: m.to.base, dir: norm(sub(m.to.tip, m.to.base)) };
    // Animation, not just interpolation: the wind-up coils a little past the start pose and settles
    // there before the blade can clash; the cut leans the body in and steps the front foot; after the
    // blade stops cutting the swing follows through, then eases back to guard. The cutting frames
    // (and the parry window before them) are unchanged.
    let hand: Vec3, dir: Vec3, lean: number, step: number;
    const swing = sub(to.hand, from.hand), swingDir = sub(to.dir, from.dir);
    if (s.frame < m.startup) {
      const t = s.frame / m.startup;
      const coil = hump(t, 0.62, 0.28) * 0.14;            // over-rotate into the wind-up, back by ~90%
      const u = Math.min(1, ease(t / 0.9));
      hand = sub(lerp(g.hand, from.hand, u), scale(swing, coil)); dir = sub(lerp(g.dir, from.dir, u), scale(swingDir, coil));
      lean = base.lean - 0.05 * hump(t, 0.6, 0.4);        // draw back...
      step = 0;
    } else if (s.frame < m.startup + m.active) {
      const u = m.active <= 1 ? 0 : Math.min(1, (s.frame - m.startup) / (m.active - 1));
      hand = lerp(from.hand, to.hand, u); dir = lerp(from.dir, to.dir, u);
      lean = base.lean + 0.04 + 0.08 * u;                 // ...and throw the body into the cut
      step = ease(u);
    } else {
      const t = (s.frame - m.startup - m.active) / m.recovery, u = ease(t);
      const follow = hump(t, 0.16, 0.2) * 0.16;           // carry on past the end of the cut
      hand = add(lerp(to.hand, g.hand, u), scale(swing, follow)); dir = add(lerp(to.dir, g.dir, u), scale(swingDir, follow));
      lean = base.lean + 0.12 * (1 - u);
      step = 1 - ease(t / 0.8);
    }
    p = { ...base, handR: hand, dir, lean,
      footR: add(base.footR, v3(0, 0, 0.12 * step)), footL: add(base.footL, v3(0, 0, 0.04 * step)),
      hips: add(base.hips, v3(0, -0.02 * step, 0.04 * step)) };
    p = { ...p, hips: add(p.hips, v3(0, -reachDrop(p), 0)) };
  } else if (s.t === 'catch') {
    // The sword comes across the body at the catch height, edge out, both hands forward. In during
    // the startup, held while live, eased back to guard over the recovery.
    const total = CATCH.startup + CATCH.active;
    const u = s.frame < total ? Math.min(1, ease(s.frame / CATCH.startup)) : 1 - ease((s.frame - total) / CATCH.recovery);
    const y = s.stance === 'high' ? 1.62 : s.stance === 'mid' ? 1.2 : 0.86;
    const hand = v3(0.16, y, 0.4), dir = v3(-1, s.stance === 'high' ? 0.25 : 0.1, 0.35);
    p = { ...base, handR: lerp(base.handR, hand, u), dir: lerp(norm(base.dir), norm(dir), u), lean: base.lean + 0.05 * u };
  } else if (s.t === 'shove' && s.dirt) {
    // Dirt kick: guard held, weight back, the front foot scoops up and flicks forward off the ground.
    const u = s.frame < SHOVE.startup ? ease(s.frame / SHOVE.startup)
      : s.frame < SHOVE.startup + SHOVE.active ? 1 : 1 - ease((s.frame - SHOVE.startup - SHOVE.active) / 32);
    const flick = s.frame >= SHOVE.startup ? 1 : 0.3;
    p = { ...base, lean: base.lean - 0.1 * u,
      footR: add(base.footR, v3(0, 0.08 + 0.3 * u * flick, 0.25 * u + 0.25 * u * flick)), hips: add(base.hips, v3(0, -0.04 * u, -0.06 * u)) };
  } else if (s.t === 'shove') {
    // Sword hand pulled back to the hip, off hand thrust forward at chest height, body behind it.
    const u = s.frame < SHOVE.startup ? ease(s.frame / SHOVE.startup)
      : s.frame < SHOVE.startup + SHOVE.active ? 1 : 1 - ease((s.frame - SHOVE.startup - SHOVE.active) / SHOVE.recovery);
    const push = s.frame >= SHOVE.startup && s.frame < SHOVE.startup + SHOVE.active + 4 ? 1 : 0.6;
    p = { ...base,
      handR: lerp(base.handR, v3(0.26, 0.98, -0.02), u), dir: lerp(norm(base.dir), v3(0.1, -0.6, 1), u),
      handL: lerp(v3(-0.2, 1.1, 0.25), v3(-0.02, 1.3, 0.5 + 0.08 * push), u),
      lean: base.lean + 0.12 * u * push,
      footR: add(base.footR, v3(0, 0, 0.14 * u)), hips: add(base.hips, v3(0, -0.03 * u, 0.06 * u)) };
  } else if (s.t === 'throw') {
    // Wind up (draw back), whip forward at the release frame, follow through and ease back to guard.
    const td = throwDef(f, s.kind), st = td?.startup ?? 1, rec = td?.recovery ?? 1, y = THROW_HEIGHT[s.stance];
    const wind = s.frame < st ? ease(s.frame / (st * 0.75)) : 0;
    const out = s.frame < st ? 0 : s.frame < st + 4 ? ease((s.frame - st + 1) / 4) : 1 - ease((s.frame - st - 4) / Math.max(1, rec - 4));
    if (s.kind === 'side') {
      // The left hand draws the wakizashi from the hip, cocks it by the ear and flings it; the katana stays up in the right.
      const back = v3(-0.22, Math.max(y + 0.15, 1.3), -0.22), fwd = v3(-0.04, y, 0.58);
      const hand = s.frame < st ? lerp(v3(-0.2, base.hips.y, 0.12), back, wind) : lerp(back, fwd, Math.min(1, out * 2));
      p = { ...base, handL: s.frame < st || out > 0.3 ? hand : base.handL ?? hand, lean: base.lean - 0.06 * wind + 0.1 * out,
        handR: add(base.handR, v3(0.04 * wind, 0, -0.08 * wind)), footR: add(base.footR, v3(0, 0, 0.14 * out)) };
    } else {
      // The katana goes back over the shoulder in both hands and is hurled point first.
      const back = { hand: v3(0.08, 1.78, -0.12), dir: v3(0, 0.3, 1) }, fwd = { hand: v3(0.04, y, 0.55), dir: v3(0, 0, 1) };
      const hand = s.frame < st ? lerp(base.handR, back.hand, wind) : lerp(back.hand, fwd.hand, out);
      const dir = s.frame < st ? lerp(norm(base.dir), back.dir, wind) : lerp(back.dir, fwd.dir, out);
      p = { ...base, handR: hand, dir, lean: base.lean - 0.1 * wind + 0.16 * out, footR: add(base.footR, v3(0, 0, 0.16 * out)),
        hips: add(base.hips, v3(0, -0.03 * out, 0.05 * out)) };
    }
  } else if (s.t === 'backstep') {
    // A low hop back: weight on the back foot, lead foot pulled in, guard held, body leaning away.
    const t = Math.min(1, s.frame / BACKSTEP.move), d = s.frame < BACKSTEP.move ? hump(t, 0.3, 0.5) : 1 - ease((s.frame - BACKSTEP.move) / BACKSTEP.recovery);
    p = { ...base, lean: base.lean - 0.1 * d, hips: add(base.hips, v3(0, 0.04 * hump(t, 0.35, 0.4) - 0.04 * d, -0.06 * d)),
      footR: add(base.footR, v3(0, 0.06 * hump(t, 0.3, 0.3), -0.18 * d)), handR: add(base.handR, v3(0, 0.02 * d, -0.06 * d)) };
  } else if (s.t === 'pickup') {
    // Bend down, reach to the floor in front, come back up.
    const t = s.frame / PICKUP.total, d = t < 0.5 ? ease(t / 0.5) : 1 - ease((t - 0.5) / 0.5);
    p = { ...base, hips: add(base.hips, v3(0, -0.4 * d, 0)), lean: base.lean + 0.3 * d,
      handR: lerp(base.handR, v3(0.15, 0.18, 0.4), d), dir: lerp(norm(base.dir), v3(0, -0.3, 1), d),
      footR: add(base.footR, v3(0, 0, 0.15 * d)) };
  } else if (s.t === 'kick') {
    // Flying kick: the right leg shoots out forward and down, the left tucked, body leaning back,
    // sword held back out of the way. After landing: crouched on the landing, slowly rising.
    const out = Math.min(1, s.frame / 5);
    if (s.land === undefined) {
      p = { ...base, lean: -0.2 * out, hips: add(base.hips, v3(0, 0.02, -0.05 * out)),
        footR: lerp(base.footR, v3(0.08, base.hips.y - 0.66, 0.66), out), footL: lerp(base.footL, v3(-0.12, base.hips.y - 0.35, -0.05), out),
        handR: add(base.handR, v3(0.06 * out, 0.12 * out, -0.2 * out)) };
    } else {
      const total = s.hit ? KICK.hitRecovery : KICK.whiffRecovery, d = 1 - ease(s.land / total);
      p = { ...base, hips: add(base.hips, v3(0, -0.3 * d, 0)), lean: base.lean + 0.12 * d,
        footR: add(base.footR, v3(0, 0, 0.2 * d)), handR: add(base.handR, v3(0, -0.2 * d, -0.05 * d)) };
    }
  } else if (s.t === 'slide') {
    // Baseball slide: lying back on one hip, the lead leg out ahead, sword held low along the body.
    const t = s.frame / SLIDE.move, d = s.frame < SLIDE.move ? Math.min(1, t / 0.15) : 1 - ease((s.frame - SLIDE.move) / SLIDE.recovery);
    const low = guardPose(f.weapon, 'low', true);
    p = { ...low, hips: lerp(low.hips, v3(0, 0.3, -0.1), d), lean: low.lean - 1.1 * d,
      footR: lerp(low.footR, v3(0.1, 0.08, 0.75), d), footL: lerp(low.footL, v3(-0.12, 0.08, 0.35), d),
      handR: lerp(low.handR, v3(0.3, 0.45, 0.15), d), dir: lerp(norm(low.dir), v3(0.1, 0.15, 1), d) };
  } else if (s.t === 'lock') {
    // Blade lock: guards pressed together at chest height, blades up and crossed, leaning into it
    // (harder when winning), knees bent, a small strain shake.
    const lead = Math.max(-1, Math.min(1, s.bal / LOCK.win)), sh = (s.frame % 6 < 3 ? 1 : -1) * 0.01;
    p = { ...base, handR: v3(0.08, 1.24 + sh + 0.05 * lead, 0.42 + 0.06 * lead), dir: norm(v3(0.12, 0.8, 0.5 + 0.1 * lead)),
      lean: base.lean + 0.14 + 0.1 * lead, hips: add(base.hips, v3(0, -0.07 - 0.16 * Math.max(0, -lead), 0.02 * lead)),   // the one losing is pressed down onto bent knees
      footL: add(base.footL, v3(0, 0, -0.14)), footR: add(base.footR, v3(0, 0, 0.04)) };
  } else if (s.t === 'stagger' && s.down) {
    // Knocked down: sit back hard, then get up over the last third.
    const t = s.frame / s.duration, d = t < 0.65 ? Math.min(1, t / 0.12) : 1 - ease((t - 0.65) / 0.35);
    p = { ...base, hips: add(base.hips, v3(0, -0.42 * d, -0.12 * d)), lean: base.lean - 0.22 * d,
      handR: add(base.handR, v3(0.08 * d, -0.25 * d, -0.1 * d)), footR: add(base.footR, v3(0, 0, 0.25 * d)), footL: add(base.footL, v3(0, 0, 0.1 * d)) };
  } else if (s.t === 'stagger') {
    const k = 1 - s.frame / s.duration;            // recoil, easing back to guard
    p = { ...base, handR: add(base.handR, v3(0.05 * k, -0.12 * k, -0.15 * k)), lean: base.lean - 0.1 * k };
  }
  if (f.weapon.twoHanded && zoneDisabled(f, 'armL') && s.t !== 'dead') {
    // Off-hand arm cut: it lets go of the hilt and hangs; the sword is swung one-handed.
    p = { ...p, handL: v3(-0.26, p.hips.y - 0.04, 0.06) };
  }
  if (gripsLeft(f) && s.t !== 'dead') {
    // Sword arm cut: the left hand takes the sword, the right arm hangs.
    p = { ...p, handL: v3(0.24, p.hips.y - 0.14, -0.06), leftGrip: true };
  }
  if (legsOut(f) === 2 && s.t !== 'dead') {
    // Both legs cut: down on the knees, still fighting. Everything above the hips drops with them
    // (so high cuts can pass over); the shins lie on the floor behind.
    const drop = 0.42;
    p = { ...p, hips: add(p.hips, v3(0, -drop, -0.05)), handR: add(p.handR, v3(0, -drop * 0.85, 0)),
      handL: p.handL ? add(p.handL, v3(0, -drop * 0.85, 0)) : null,
      footR: v3(0.14, 0.06, -0.3), footL: v3(-0.14, 0.06, -0.42), lean: p.lean + 0.04 };
  }
  if (!grounded(f) && s.t !== 'kick') {             // tuck the legs in the air
    p = { ...p, footL: add(p.footL, v3(0, 0.25, 0.1)), footR: add(p.footR, v3(0, 0.3, 0.05)) };
  }
  return p;
}

function blendPose(a: Pose, b: Pose, u: number): Pose {
  const L = (x: Vec3, y: Vec3) => lerp(x, y, u);
  return {
    ...b,
    handR: L(a.handR, b.handR), dir: norm(L(a.dir, b.dir)), hips: L(a.hips, b.hips),
    footL: L(a.footL, b.footL), footR: L(a.footR, b.footR), lean: a.lean + (b.lean - a.lean) * u,
    handL: a.handL && b.handL ? L(a.handL, b.handL) : b.handL,
  };
}

/** Rotation about y toward +x by the angle whose tangent is k: forward and right unit vectors. */
function turn(k: number): { fwd: Vec3; right: Vec3 } {
  const c = 1 / Math.sqrt(1 + k * k), s = k * c;
  return { fwd: v3(s, 0, c), right: v3(c, 0, -s) };
}
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** How far the chest turns toward the hands: real swordsmen cut with the body, not just the arms. */
export const TWIST = { bias: 0.12, gain: 0.55, max: 0.8, pelvis: 0.4 };

export function solvePose(p: Pose, offHand: number): Joints {
  const dir = norm(p.dir);
  // The chest turns to face the grip (the point between the hands), so arms reach forward from the
  // shoulders instead of crossing through the chest; the hips follow part of the way.
  const grip = sub(p.handR, scale(dir, offHand * 0.5));
  const k = p.twist ?? clamp(TWIST.bias + (grip.x / Math.max(grip.z, 0.12)) * TWIST.gain, -TWIST.max, TWIST.max);
  const chest = turn(k), pelvis = turn(k * TWIST.pelvis);
  const up = norm(add(scale(chest.fwd, p.lean), v3(0, LIMB.torso, 0)));
  const neck = add(p.hips, scale(up, LIMB.torso));
  // Leaning far back (the slide) the head follows the spine; the old offset left it floating behind the shoulders.
  // Normal leans keep the original offset (unchanged hit capsules); the two meet near lean -0.3.
  const head = p.lean >= -0.3 ? add(neck, v3(0, 0.17, p.lean * 0.3)) : add(neck, scale(up, 0.17));
  const shoulderR = add(add(neck, scale(chest.right, LIMB.shoulder)), v3(0, -0.07, 0));
  const shoulderL = add(add(neck, scale(chest.right, -LIMB.shoulder)), v3(0, -0.07, 0));
  // Elbows bend out and down, in the chest's frame.
  const pole = (side: number, out: number, fwd: number) => add(add(scale(chest.right, side * out), v3(0, -1, 0)), scale(chest.fwd, fwd));
  // The sword arm reaches for the grip; the other hand holds below it on the hilt (or hangs).
  const side = p.leftGrip ? -1 : 1;
  const sword = solveJoint(p.leftGrip ? shoulderL : shoulderR, p.handR, LIMB.upperArm, LIMB.foreArm, pole(side, 0.8, 0.15));
  const otherTarget = p.handL ?? sub(sword.end, scale(dir, offHand));
  const other = solveJoint(p.leftGrip ? shoulderR : shoulderL, otherTarget, LIMB.upperArm, LIMB.foreArm, pole(-side, 1.3, 0.1));
  const armR = p.leftGrip ? other : sword, armL = p.leftGrip ? sword : other;
  const hipR = add(add(p.hips, scale(pelvis.right, LIMB.hip)), v3(0, -0.04, 0));
  const hipL = add(add(p.hips, scale(pelvis.right, -LIMB.hip)), v3(0, -0.04, 0));
  const legR = solveJoint(hipR, p.footR, LIMB.thigh, LIMB.shin, v3(0.1, 0, 1));
  const legL = solveJoint(hipL, p.footL, LIMB.thigh, LIMB.shin, v3(-0.1, 0, 1));
  return {
    hips: p.hips, neck, head,
    shoulderL, elbowL: armL.joint, handL: armL.end,
    shoulderR, elbowR: armR.joint, handR: armR.end,
    hipL, kneeL: legL.joint, footL: legL.end,
    hipR, kneeR: legR.joint, footR: legR.end,
    dir, grip: sword.end, leftGrip: p.leftGrip, chest: chest.fwd, pelvisFwd: pelvis.fwd,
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

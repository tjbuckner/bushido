import type { Pose } from '../sim/skeleton';
import { guardPose } from '../sim/skeleton';
import type { Stance, Vec3 } from '../sim/types';
import { v3 } from '../sim/types';
import type { WeaponLook } from './puppet';

/**
 * Presentation-only animation: idle breathing for menus, victory poses. These never affect the
 * sim; in a match the sim pose is drawn as-is, and these only play when the outcome is decided.
 */

const lerp = (a: Vec3, b: Vec3, t: number) => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const norm = (a: Vec3) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return v3(a.x / l, a.y / l, a.z / l); };
const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const add = (a: Vec3, b: Vec3) => v3(a.x + b.x, a.y + b.y, a.z + b.z);

/** Guard pose with breathing, a slow weight shift and a little blade wobble. */
export function idlePose(weapon: WeaponLook, stance: Stance, t: number): Pose {
  const p = guardPose(weapon, stance);
  const breathe = Math.sin(t * 2.2) * 0.01;
  const shift = Math.sin(t * 0.7) * 0.02;
  return {
    ...p,
    hips: add(p.hips, v3(shift, breathe * 0.6, 0)),
    handR: add(p.handR, v3(shift * 0.5, breathe, Math.sin(t * 1.3) * 0.01)),
    dir: add(p.dir, v3(Math.sin(t * 1.1) * 0.03, Math.sin(t * 1.7) * 0.02, 0)),
    handL: p.handL ? add(p.handL, v3(0, breathe, 0)) : null,
  };
}

/**
 * The katana scabbard (saya) worn at the left hip, in pelvis space: its mouth and the direction into it.
 * From art/blender/characters.py scabbard(pv, (-0.17, 0.05, 0.15), (-0.21, -0.4, -0.44), ...).
 * reach = hand-to-tip (bladeStart + bladeLength); home = hand-to-mouth when sheathed (hand on the handle, ~12 cm
 * above the guard: closer puts the forearm through the belly).
 */
export const SAYA = { mouth: v3(-0.17, 0.05, 0.15), into: norm(v3(-0.04, -0.45, -0.59)), reach: 0.79, home: 0.13 };

interface Key { t: number; hand: Vec3; dir: Vec3; handL?: Vec3 | null; hips?: number }

function playKeys(keys: Key[], base: Pose, t: number): Pose {
  let i = 0;
  while (i < keys.length - 1 && t > keys[i + 1]!.t) i++;
  const a = keys[i]!, b = keys[Math.min(i + 1, keys.length - 1)]!;
  const u = b.t > a.t ? ease((t - a.t) / (b.t - a.t)) : 1;
  const hipsA = a.hips ?? base.hips.y, hipsB = b.hips ?? base.hips.y;
  const handL = a.handL === undefined && b.handL === undefined ? base.handL
    : lerp(a.handL ?? base.handL ?? v3(-0.24, 1.0, 0.08), b.handL ?? base.handL ?? v3(-0.24, 1.0, 0.08), u);
  return {
    ...base,
    hips: v3(base.hips.x, hipsA + (hipsB - hipsA) * u, base.hips.z),
    handR: lerp(a.hand, b.hand, u), dir: lerp(a.dir, b.dir, u), handL,
  };
}

/**
 * Victory pose, `t` seconds after the win. Katana: chiburi (flick the blood off) then noto (slide
 * the blade home into the scabbard at the left hip), the classic chanbara finish. Everyone else
 * raises their weapon.
 */
export function victoryPose(weapon: WeaponLook, t: number): Pose {
  const base = guardPose(weapon, 'mid');
  const g = weapon.guard.mid;
  if (weapon.id === 'katana') {
    // Noto: the blade goes home through the scabbard's real mouth (koiguchi). The mouth and the
    // scabbard's axis come from the model (SAYA, pelvis space); the left hand holds the mouth, the
    // blade always passes through it, and swings into line with the scabbard as it slides in.
    const hipsY = (t >= 2.15 ? 0.93 : base.hips.y);
    const mouth = v3(base.hips.x + SAYA.mouth.x, hipsY + SAYA.mouth.y, base.hips.z + SAYA.mouth.z);
    const into = SAYA.into;
    const approach = norm(v3(-0.6, -0.12, -0.79));                  // flatter: the hand can reach out in front
    const through = (dir: Vec3, d: number) => v3(mouth.x - dir.x * d, mouth.y - dir.y * d, mouth.z - dir.z * d);  // hand with the blade d m through the mouth
    const L = SAYA.reach;
    const grip = v3(mouth.x - 0.02, mouth.y + 0.03, mouth.z - 0.01);  // left hand round the mouth
    const mid = norm(lerp(approach, into, 0.5));
    // During the slide the blade turns from the approach into line while the hand comes in along it.
    if (t > 2.15 && t < 3.05) {
      const u = ease((t - 2.15) / 0.9), dir = norm(lerp(approach, into, u)), d = L + (SAYA.home - L) * u;
      return { ...base, hips: v3(base.hips.x, hipsY, base.hips.z), handR: through(dir, d), dir, handL: grip };
    }
    return playKeys([
      { t: 0.0, hand: g.hand, dir: g.dir },
      { t: 0.4, hand: v3(0.22, 1.5, 0.32), dir: v3(0.3, 0.75, 0.5) },                                   // raise for the chiburi
      { t: 0.58, hand: v3(0.4, 1.0, 0.3), dir: v3(0.6, -0.7, 0.4) },                                     // snap: flick the blood off
      { t: 1.3, hand: v3(0.4, 1.0, 0.3), dir: v3(0.6, -0.7, 0.4), handL: grip },                         // zanshin; left hand takes the scabbard mouth
      { t: 1.85, hand: through(approach, L + 0.06), dir: approach, handL: grip },                         // blade across the body, tip just short of the mouth
      { t: 2.15, hand: through(approach, L), dir: approach, handL: grip },                                // a beat: the tip finds the mouth
      { t: 3.05, hand: through(into, SAYA.home), dir: into, handL: grip, hips: 0.93 },                   // (the slide above) home
      { t: 3.5, hand: through(into, SAYA.home - 0.01), dir: into, handL: grip, hips: 0.94 },             // hand rests on the hilt
    ], base, t);
  }
  return playKeys([
    { t: 0, hand: g.hand, dir: g.dir },
    { t: 0.5, hand: v3(0.12, 1.85, 0.1), dir: v3(0, 1, 0.15), handL: v3(-0.3, 1.5, 0.15) },
    { t: 3, hand: v3(0.12, 1.85, 0.1), dir: v3(0, 1, 0.15), handL: v3(-0.3, 1.5, 0.15) },
  ], base, t);
}

/**
 * The bow before a duel (rei), `t` from 0 to 1: lower the blade to the side, tip down, bow from the
 * hips, hold, and rise back into guard. Presentation only, played over the round intro.
 */
export function bowPose(weapon: WeaponLook, stance: Stance, t: number): Pose {
  const g = guardPose(weapon, stance);
  const down = t < 0.35 ? ease(t / 0.35) : t < 0.62 ? 1 : 1 - ease((t - 0.62) / 0.38);
  const blade = t < 0.8 ? Math.min(1, ease(t / 0.2)) : 1 - ease((t - 0.8) / 0.2);
  const lowHand = v3(0.24, 0.9, 0.14), lowDir = v3(0.1, -0.9, 0.4);
  return {
    ...g,
    handR: lerp(g.handR, lowHand, blade),
    dir: lerp(g.dir, lowDir, blade),
    handL: g.handL ? lerp(g.handL, v3(-0.2, 0.86, 0.12), blade) : g.handL,
    lean: g.lean + 0.45 * down,
    hips: add(g.hips, v3(0, -0.02 * down, -0.05 * down)),
  };
}

/** Distance covered by one full step cycle (both feet), metres. */
export const STRIDE = 1.0;
/**
 * The guarded walk, layered on a sim pose (presentation only). `phase` is distance travelled
 * forward (local) divided by STRIDE, so feet never slide: each foot is planted for PLANT of the
 * cycle (drifting back relative to the body exactly as fast as the body moves) and swings forward
 * through the rest, lifted ~10 cm so the knee bends (the IK does the knee); the feet are half a
 * cycle apart. The hips dip on each step and shift a little over the planted foot.
 * Walking backwards runs the phase backwards. `amount` 0..1 blends it in and out.
 * (It was a low suriashi slide: at walk speed that was ten tiny steps a second, lifted less than
 * a pixel at 240 lines, so the feet looked like they never moved.)
 */
export function walkPose(p: Pose, phase: number, amount: number): Pose {
  if (amount <= 0.001) return p;
  const PLANT = 0.55, reach = STRIDE * PLANT / 2;
  const foot = (ph: number) => {
    const u = ph - Math.floor(ph);                                   // 0..1 in the cycle
    if (u < PLANT) return { z: reach - (u / PLANT) * 2 * reach, y: 0 };                  // planted
    const s = (u - PLANT) / (1 - PLANT);                             // swinging forward
    return { z: -reach + ease(s) * 2 * reach, y: 0.1 * Math.sin(Math.PI * Math.min(1, s * 1.15)) };
  };
  const r = foot(phase), l = foot(phase + 0.5);
  const bob = 0.022 * Math.abs(Math.sin(Math.PI * 2 * phase));
  const shift = 0.018 * Math.sin(Math.PI * 2 * phase);              // weight over the planted foot
  return {
    ...p,
    footR: add(p.footR, v3(0, r.y * amount, r.z * amount)),
    footL: add(p.footL, v3(0, l.y * amount, l.z * amount)),
    hips: add(p.hips, v3(shift * amount, -bob * amount, 0)),
  };
}

/** Distance covered by one full running cycle (two strides), metres. */
export const RUN_STRIDE = 1.5;
/**
 * The chanbara charge (presentation only): low and leaning in, quick strides with the knees up,
 * the sword carried low in front, tip forward and down, ready to cut. \`phase\` = distance / RUN_STRIDE.
 * Each foot is planted for ~40% of the cycle (drifting back at body speed) and swings through,
 * knee high, for the rest.
 */
export function runPose(p: Pose, phase: number, amount: number): Pose {
  if (amount <= 0.001) return p;
  const PLANT = 0.4, half = RUN_STRIDE / 2;
  const foot = (ph: number) => {
    const u = ph - Math.floor(ph);
    if (u < PLANT) return { z: half * 0.5 - (u / PLANT) * half, y: 0 };                 // planted, sliding back
    const s = (u - PLANT) / (1 - PLANT);                                                 // swing through
    return { z: -half * 0.5 + ease(s) * half, y: 0.24 * Math.sin(Math.PI * s) };         // knee up
  };
  const r = foot(phase), l = foot(phase + 0.5);
  const bob = 0.035 * Math.abs(Math.sin(Math.PI * 2 * phase));
  const sway = 0.03 * Math.sin(Math.PI * 2 * phase);
  const a = amount;
  const blend = (x: Vec3, y: Vec3) => lerp(x, y, a);
  return {
    ...p,
    footR: add(p.footR, v3(0, r.y * a, r.z * a)),
    footL: add(p.footL, v3(0, l.y * a, l.z * a)),
    hips: add(p.hips, v3(0, (-0.07 - bob) * a, 0.05 * a)),
    lean: p.lean + 0.26 * a,
    handR: blend(p.handR, v3(0.16 + sway, 0.98 - bob, 0.32)),
    dir: blend(p.dir, v3(0.05, -0.38, 1)),
  };
}

/**
 * A limp over the walk cycle (one leg cut): while the hurt leg carries the weight the hips sink
 * and the body leans; that foot drags instead of lifting. Presentation only.
 */
export function limpPose(p: Pose, phase: number, amount: number, hurtRight: boolean): Pose {
  if (amount <= 0.001) return p;
  const ph = phase + (hurtRight ? 0 : 0.5);
  const u = ph - Math.floor(ph);
  const load = u < 0.5 ? Math.sin(Math.PI * (u / 0.5)) : 0;          // weight on the hurt leg
  const foot = hurtRight ? 'footR' : 'footL';
  return {
    ...p,
    hips: add(p.hips, v3(0, -0.06 * load * amount, 0)),
    lean: p.lean + 0.07 * load * amount,
    [foot]: { ...p[foot], y: p[foot].y - 0.03 * amount * (u >= 0.5 ? 1 : 0) },  // drag: no lift on the swing
  };
}

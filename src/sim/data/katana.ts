import type { BladeKey, MoveDef, WeaponDef } from '../types';
import { v3 } from '../types';

const BLADE_LEN = 0.75; // ~29.5in blade

/** Build a blade pose from a hand position and a (non-normalised) direction. */
function key(bx: number, by: number, bz: number, dx: number, dy: number, dz: number): BladeKey {
  const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  return {
    base: v3(bx, by, bz),
    tip: v3(bx + (dx / l) * BLADE_LEN, by + (dy / l) * BLADE_LEN, bz + (dz / l) * BLADE_LEN),
  };
}

// ALL NUMBERS ARE PLACEHOLDERS to be tuned in the debug view.
// The two buttons by direction: square (normal) cuts across (horizontal/diagonal), triangle
// (reverse) cuts along the vertical (overhead, thrust, rising). Perfect Defense = the other button
// in the same stance, i.e. crossing the incoming cut.
const moves: MoveDef[] = [
  // HIGH: diagonal / overhead
  { id: 'katana.high.normal',  name: 'Diagonal', kanji: '袈裟', kind: 'normal',  stance: 'high', startup: 12, active: 5, recovery: 24, lunge: 0.4,
    from: key(0.45, 1.20, 0.25, 0.8, 0.5, 0.4),  to: key(-0.20, 1.35, 0.60, -0.7, -0.2, 1) },
  { id: 'katana.high.reverse', name: 'Overhead', kanji: '唐竹', kind: 'reverse', stance: 'high', startup: 14, active: 5, recovery: 22, lunge: 0.5,
    from: key(0.10, 1.65, 0.20, 0, 1, 0.3),      to: key(0.10, 1.25, 0.65, 0, -0.5, 1) },
  // MID: horizontal slash / thrust
  { id: 'katana.mid.normal',   name: 'Slash', kanji: '横薙ぎ', kind: 'normal',  stance: 'mid',  startup: 12, active: 6, recovery: 20, lunge: 0.45,
    from: key(0.45, 1.20, 0.30, 0.9, 0, 0.4),    to: key(-0.20, 1.20, 0.55, -0.9, 0, 0.5) },
  // The thrust: longest reach, narrowest line (easy to sidestep), a little longer to recover.
  { id: 'katana.mid.reverse',  name: 'Thrust', kanji: '突き', kind: 'reverse', stance: 'mid',  startup: 15, active: 6, recovery: 24, lunge: 0.15,
    from: key(-0.02, 1.12, -0.05, 0, 0.05, 1),   to: key(-0.02, 1.18, 0.40, 0, 0.02, 1) },
  // LOW: low sweep / rising cut
  { id: 'katana.low.normal',   name: 'Low sweep', kanji: '薙ぎ払い', kind: 'normal',  stance: 'low',  startup: 11, active: 5, recovery: 22, lunge: 0.35,
    from: key(0.45, 0.60, 0.30, 0.9, -0.1, 0.4), to: key(-0.20, 0.60, 0.45, -0.9, -0.1, 0.5) },
  { id: 'katana.low.reverse',  name: 'Rising cut', kanji: '切り上げ', kind: 'reverse', stance: 'low',  startup: 10, active: 5, recovery: 22, lunge: 0.35,
    from: key(0.30, 0.50, 0.40, 0.5, -0.3, 1),   to: key(-0.10, 1.30, 0.60, -0.4, 0.8, 0.6) },
];

export const KATANA: WeaponDef = {
  id: 'katana',
  name: 'Katana',
  twoHanded: true,
  offHand: 0.13,
  guard: {
    high: { hand: v3(0.05, 1.72, 0.2), dir: v3(0, 0.85, -0.45) },   // jodan: raised overhead
    mid:  { hand: v3(0.05, 1.1, 0.38), dir: v3(0, 0.45, 1) },       // chudan: tip at the throat, left fist a fist in front of the navel
    low:  { hand: v3(0.05, 0.98, 0.36), dir: v3(0, -0.5, 1) },      // gedan: tip toward the knees
  },
  bladeStart: 0.04,
  bladeLength: BLADE_LEN,
  bladeRadius: 0.04,
  cleanHitMinS: 0.35,
  cleanMultiplier: 2,
  zoneDamage: { head: 1, torso: 1, armL: 1, armR: 1, legL: 1, legR: 1 },
  walkSpeed: 2.2,
  runSpeed: 5.5,
  crouchSpeedMul: 0.5,
  staggerFrames: 40,
  recoilFrames: 14,
  moves,
  // Thrown point first at the stance's height (Ruleset.throws). The wakizashi goes first and the
  // katana stays in hand (numbers from an npm run experiment sweep, 2026-12-22); the katana itself is slower to throw but flies further, and leaves you
  // bare-handed. Both kill on the head or body and put a limb out of action.
  sidearm: { name: 'Wakizashi', startup: 18, recovery: 22, speed: 10, range: 7, radius: 0.03,
    zoneDamage: { head: 2, torso: 2, armL: 2, armR: 2, legL: 2, legR: 2 } },
  throwable: { name: 'Katana', startup: 26, recovery: 30, speed: 11, range: 10, radius: 0.04,
    zoneDamage: { head: 2, torso: 2, armL: 2, armR: 2, legL: 2, legR: 2 } },
};

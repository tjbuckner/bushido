import type { BladeKey, MoveDef, WeaponDef } from '../types';
import { v3 } from '../types';

/**
 * Bare hands, for a disarmed fighter. Non-lethal (weapon data flag): a punch staggers and pushes
 * but never wounds, can't block a blade and never clashes with one. The "blade" is the fist itself.
 */
const FIST = 0.12;
function key(bx: number, by: number, bz: number, dx: number, dy: number, dz: number): BladeKey {
  const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  return { base: v3(bx, by, bz), tip: v3(bx + (dx / l) * FIST, by + (dy / l) * FIST, bz + (dz / l) * FIST) };
}
const H: Record<'high' | 'mid' | 'low', number> = { high: 1.52, mid: 1.3, low: 1.05 };
const moves: MoveDef[] = (['high', 'mid', 'low'] as const).flatMap((stance): MoveDef[] => {
  const y = H[stance];
  return [
    { id: `fists.${stance}.normal`, name: 'Jab', kanji: '突き', kind: 'normal', stance, startup: 6, active: 3, recovery: 14, lunge: 0.2,
      from: key(0.08, y, 0.22, 0, 0, 1), to: key(0.08, y, 0.62, 0, 0, 1) },
    { id: `fists.${stance}.reverse`, name: 'Hook', kanji: '鉤突き', kind: 'reverse', stance, startup: 8, active: 3, recovery: 16, lunge: 0.15,
      from: key(0.38, y - 0.05, 0.18, -0.4, 0, 1), to: key(-0.12, y, 0.55, -1, 0, 0.4) },
  ];
});

export const FISTS: WeaponDef = {
  id: 'fists',
  name: 'Fists',
  lethal: false,
  twoHanded: false,
  offHand: 0,
  guard: {
    high: { hand: v3(0.12, 1.5, 0.28), dir: v3(0, 0.3, 1) },
    mid: { hand: v3(0.12, 1.32, 0.3), dir: v3(0, 0.3, 1) },
    low: { hand: v3(0.12, 1.12, 0.3), dir: v3(0, 0.2, 1) },
  },
  offGuard: { high: v3(-0.12, 1.48, 0.24), mid: v3(-0.12, 1.32, 0.24), low: v3(-0.12, 1.15, 0.24) },
  bladeStart: -0.04,
  bladeLength: FIST,
  bladeRadius: 0.06,
  cleanHitMinS: 2,
  cleanMultiplier: 1,
  zoneDamage: { head: 0, torso: 0, armL: 0, armR: 0, legL: 0, legR: 0 },
  walkSpeed: 2.4,
  runSpeed: 5.8,
  crouchSpeedMul: 0.5,
  staggerFrames: 26,
  recoilFrames: 12,
  moves,
};

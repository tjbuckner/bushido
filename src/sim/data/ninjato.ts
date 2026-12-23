import type { BladeKey, MoveDef, WeaponDef } from '../types';
import { v3 } from '../types';
import { KATANA } from './katana';

/**
 * Ninjatō: a short straight sword. The same six cuts as the katana (same lines, so the same reads and
 * Perfect Defenses), but a shorter blade, quicker startup and recovery, and quicker feet: the ninja
 * has to get inside the katana's reach, and wins the race once there. Kunai are the thrown sidearm.
 * ALL NUMBERS ARE PLACEHOLDERS: balance with a bot-vs-bot run (scripts/ninja-stats.ts).
 */
export const NINJATO_LEN = 0.56;
const K = NINJATO_LEN / KATANA.bladeLength;

/** The katana pose with the blade shortened toward the hand (same hand path, same direction). */
const shorten = (b: BladeKey): BladeKey => ({
  base: b.base,
  tip: v3(b.base.x + (b.tip.x - b.base.x) * K, b.base.y + (b.tip.y - b.base.y) * K, b.base.z + (b.tip.z - b.base.z) * K),
});

export const NINJATO_FEEL = { startup: -3, recovery: -4, minStartup: 7, lunge: 1.15 };

const moves: MoveDef[] = KATANA.moves.map((m) => ({
  ...m,
  id: m.id.replace('katana.', 'ninjato.'),
  startup: Math.max(NINJATO_FEEL.minStartup, m.startup + NINJATO_FEEL.startup),
  recovery: m.recovery + NINJATO_FEEL.recovery,
  lunge: m.lunge * NINJATO_FEEL.lunge,
  from: shorten(m.from),
  to: shorten(m.to),
}));

export const NINJATO: WeaponDef = {
  ...KATANA,
  id: 'ninjato',
  name: 'Ninjatō',
  bladeLength: NINJATO_LEN,
  bladeRadius: 0.035,
  walkSpeed: 2.6,
  runSpeed: 6.3,
  staggerFrames: 42,      // a light blade: knocked about a little longer when it loses a clash
  moves,
  // Kunai first (fast, short range, one at a time from a pouch: the sim throws the sidearm once), then the sword.
  sidearm: { name: 'Kunai', startup: 12, recovery: 16, speed: 13, range: 6, radius: 0.025,
    zoneDamage: { head: 2, torso: 2, armL: 2, armR: 2, legL: 1, legR: 1 } },
  throwable: { name: 'Ninjatō', startup: 22, recovery: 26, speed: 12, range: 9, radius: 0.035,
    zoneDamage: { head: 2, torso: 2, armL: 2, armR: 2, legL: 2, legR: 2 } },
};

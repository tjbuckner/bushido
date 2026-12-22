import type { BodyRule, Zone } from './types';

/**
 * Default human body. Legs cripple like BB1's (BB2 dropped it): one leg out = a limp, both = on your
 * knees. Ruleset.legWounds = false caps leg wounds below the limit instead (BB2 behaviour).
 */
export const HUMAN_BODY: Record<Zone, BodyRule> = {
  head:  { limit: 2,  fatal: true,  effect: 'none' },
  torso: { limit: 2,  fatal: true,  effect: 'none' },
  armL:  { limit: 2,  fatal: false, effect: 'weakenAttack' },
  armR:  { limit: 2,  fatal: false, effect: 'dropWeapon' },
  legL:  { limit: 2,  fatal: false, effect: 'slow' },
  legR:  { limit: 2,  fatal: false, effect: 'slow' },
};

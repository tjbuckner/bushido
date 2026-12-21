import type { BodyRule, Zone } from './types';

/**
 * Default human body. BB2 removed crippling leg wounds (BB1 had them), so legs are
 * effectively unlimited here. Flip `limit` + `effect` on the legs to get BB1 behaviour.
 */
export const HUMAN_BODY: Record<Zone, BodyRule> = {
  head:  { limit: 2,  fatal: true,  effect: 'none' },
  torso: { limit: 2,  fatal: true,  effect: 'none' },
  armL:  { limit: 2,  fatal: false, effect: 'weakenAttack' },
  armR:  { limit: 2,  fatal: false, effect: 'dropWeapon' },
  legL:  { limit: 99, fatal: false, effect: 'none' },
  legR:  { limit: 99, fatal: false, effect: 'none' },
};

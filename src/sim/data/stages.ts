/**
 * Stage hazards as data (Ruleset.hazards). One per stage; src/sim/hazards.ts runs them. Timed hazards
 * follow a fixed schedule from the start of the round (pure functions of the tick), so they need no
 * extra world state and every peer agrees. Ticks at 60 Hz.
 */
export interface StageHazards {
  id: string;
  /** Knocked past the end of the arena (staggered, not walking): you fall off. A kill. */
  ringOut?: boolean;
  /** Knocked into a wall: this many extra frames of stagger. */
  wallSplat?: number;
  /** Wind gusts: every `every` ticks, `warn` ticks of warning, then `blow` ticks pushing everyone at
   *  `speed` m/s (half that crouching). Direction varies from gust to gust. */
  gust?: { every: number; warn: number; blow: number; speed: number };
  /** A bamboo stalk topples across the line: `warn` ticks of creaking, then it lands; anyone within
   *  `width` m of where it lands (and not sidestepping) is knocked down. Never kills. */
  faller?: { every: number; warn: number; width: number; knockdown: number };
  /** Slick ground (mud, ice): knockback from hits, shoves and kicks slides this many times further. */
  slick?: number;
}

export const STAGE_HAZARDS: Record<string, StageHazards> = {
  dojo: { id: 'dojo', wallSplat: 24 },
  bamboo: { id: 'bamboo', faller: { every: 540, warn: 75, width: 0.6, knockdown: 40 } },
  snow: { id: 'snow', ringOut: true },
  grass: { id: 'grass', gust: { every: 420, warn: 60, blow: 54, speed: 1.4 } },
  rain: { id: 'rain', slick: 1.5 },
  beach: { id: 'beach', slick: 1.3 },   // wet sand at the waterline
};

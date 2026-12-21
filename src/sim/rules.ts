// Global feel constants. Per-weapon numbers live in src/sim/data; these apply to everyone.
// ALL NUMBERS ARE PLACEHOLDERS to be tuned in the debug view.

export const TICK_RATE = 60;

/** Within this distance of an enemy you walk and auto-face them; beyond it you run. */
export const ENGAGE_RANGE = 3.5;

export const GRAVITY = 22;            // m/s^2 (a bit floatier than real, like most action games)
export const JUMP_VELOCITY = 6.2;     // m/s, about a 0.85 m hop

export const DODGE_FRAMES = 22;
export const DODGE_DEPTH = 0.9;       // metres into the background at the peak

/** Presses are remembered this long, so pressing slightly before you can act still counts. */
export const INPUT_BUFFER_FRAMES = 6;

/**
 * Hitstop: both fighters freeze for a few frames on impact. It's what makes a hit *feel*
 * heavy (Sakurai's term; every Smash hit does it). It lives in the sim, not the renderer,
 * so it is deterministic and identical for every player online.
 */
export const HITSTOP = { hit: 8, kill: 24, clash: 7, perfect: 14 } as const;

/** Enemies on the same plane can't overlap closer than this. Allies pass through each other. */
export const MIN_SEPARATION = 0.5;

/**
 * Design switches that change how the game plays. They live in the World (not as globals) so
 * the experiment runner can compare variants side by side, and so online play can agree on them.
 */
export interface Ruleset {
  /** A clean cut that strikes an arm keeps going and can still reach the head/body behind it. */
  armPassThrough: boolean;
  /**
   * Your held sword is solid (Nidhogg-style): a cut that meets an idle fighter's guarding blade is
   * blocked. The attacker is knocked back and left open; stance choice now matters on defence.
   */
  guardBlocks: boolean;
  /**
   * Parry window: a swing's blade can *clash* this many frames before it can *cut*. Lets a
   * counter-swing thrown into an incoming attack meet it (Bushido Blade's parry), instead of
   * needing both blades live on the exact same frames.
   */
  parryWindow: number;
}
export const DEFAULT_RULES: Ruleset = { armPassThrough: false, guardBlocks: true, parryWindow: 6 };

/** Frames an attacker is left open after being blocked by a guard. */
export const BLOCKED_FRAMES = 22;

import type { Ruleset } from '../sim/rules';
import type { Intent } from '../sim/types';
import { NO_INTENT } from '../sim/types';

/**
 * Iaijutsu draw (a bonus mode; the duel at the end of Sanjuro): two fighters face each other in a low,
 * hand-on-the-hilt stance. After a random wait a signal flashes; the first to press a cut draws and
 * strikes. Pressing before the signal is a fault: you freeze and the other one cuts you down.
 *
 * The cut itself is real: on a press the fighter does the "rising draw" below (low -> high stance,
 * then a reverse cut) through the normal sim, so the earlier press lands first, frame for frame, and
 * the same code works online. Lives in Match.step (deterministic: everything comes from the seed and
 * the synced inputs). Reaction times are counted in ticks (1 tick = 16.7 ms).
 */
export const IAI = {
  minWait: 110,          // ticks after the fight starts before the signal can come (~1.8 s)
  maxWait: 360,          // ...and the latest (~6 s)
  rePress: 40,           // after a same-moment draw (both recoil), ticks until you can cut again
} as const;

/** Rules for the draw: a gap where the rising draw kills cleanly (a stance x gap sweep measured
 * 1.4-1.8 m: high reverse cut vs low or mid guard = head or torso), and nothing that blocks it. */
export const IAI_RULES: Partial<Ruleset> = {
  startGap: 1.6, guardBlocks: false, catches: false, perfectDodge: false, armPassThrough: true,
  throws: false, stanceFrames: 0, hazards: false, legWounds: false, stanceFlick: false, knockback: false,
};

/** The rising draw: stance up, release, up again (low -> mid -> high), then the reverse cut. */
const DRAW: Partial<Intent>[] = [{ moveY: 1 }, {}, { moveY: 1 }, {}, { attackReverse: true }];
const CUT = DRAW.length - 1;

export interface IaiState {
  signalAt: number;       // fight tick the signal shows
  press: number[];        // fight tick each side drew (-1 = not yet)
  first: number[];        // their first draw (for the reaction time; press moves on a re-press)
  fault: number;          // side that pressed too soon (-1 = none)
  held: boolean[];        // was a cut button down last tick (presses count on the way down)
  botAt: number[];        // fight tick each bot draws (-1 = human)
}

/** Small integer hash (imul only, so every browser agrees). */
function mix(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * Bot reaction in ticks: level 1 about 550 ms, level 9 about 200 ms, a little jitter. Weak bots
 * sometimes jump the gun (-1 = they fault at a random moment before the signal: see iaiRound).
 */
export function botReaction(level: number, seed: number, round: number, side: number): number {
  const h = mix(seed * 31 + round, side + 7);
  const base = 35 - Math.round((level - 1) * 2.75);        // 35 ticks at 1 ... 13 at 9
  return base + (h % 6);
}

export function iaiRound(seed: number, round: number, botLevels: (number | null)[]): IaiState {
  const signalAt = IAI.minWait + (mix(seed, round) % (IAI.maxWait - IAI.minWait));
  const botAt = botLevels.map((lv, i) => {
    if (lv === null) return -1;
    const h = mix(seed + 101 * i, round * 7 + 3);
    if (lv <= 3 && h % 100 < 12) return IAI.minWait / 2 + (h >>> 8) % (signalAt - IAI.minWait / 2);   // jumps the gun
    return signalAt + botReaction(lv, seed, round, i);
  });
  return { signalAt, press: botLevels.map(() => -1), first: botLevels.map(() => -1), fault: -1, held: botLevels.map(() => false), botAt };
}

export const cloneIai = (s: IaiState): IaiState => ({ ...s, press: [...s.press], first: [...s.first], held: [...s.held], botAt: [...s.botAt] });

/** Reaction time of side i in ms (null: hasn't drawn, or faulted). */
export function reactionMs(s: IaiState, i: number): number | null {
  const p = s.first[i]!;
  return p < 0 || s.fault === i || p < s.signalAt ? null : Math.round(((p - s.signalAt) * 1000) / 60);
}

/**
 * This fight tick's intents. `raw[i]` is what side i pressed (bots: ignored, they use botAt);
 * `idle[i]` whether that fighter can act (for a re-press after a same-moment draw).
 */
export function iaiIntents(s: IaiState, t: number, raw: Intent[], idle: boolean[]): Intent[] {
  const n = raw.length;
  // Who pressed this tick (on the way down), decided for everyone before anyone acts.
  const edge = raw.map((r, i) => {
    if (s.botAt[i]! >= 0) return t === s.botAt[i];
    const down = !!(r.attackNormal || r.attackReverse);
    const e = down && !s.held[i];
    s.held[i] = down;
    return e;
  });
  // Too soon: one early press faults and hands the other side the draw on that tick. Two early
  // presses on the same tick favour nobody, so they're both ignored and the wait goes on.
  if (s.fault < 0 && t < s.signalAt) {
    const early = edge.flatMap((e, i) => (e ? [i] : []));
    if (early.length === 1) {
      s.fault = early[0]!;
      for (let i = 0; i < n; i++) if (i !== s.fault) { s.press[i] = t; s.first[i] = t; }
    }
  }
  if (t >= s.signalAt) for (let i = 0; i < n; i++) {
    if (!edge[i] || i === s.fault) continue;
    if (s.press[i]! < 0) { s.press[i] = t; s.first[i] = t; }
    else if (t - s.press[i]! > IAI.rePress && idle[i]) s.press[i] = t - CUT;   // cut again (already in high stance)
  }
  return raw.map((_, i) => {
    const p = s.press[i]!;
    if (p < 0 || i === s.fault) return NO_INTENT;
    const step = DRAW[t - p];
    return step ? { ...NO_INTENT, ...step } : NO_INTENT;
  });
}

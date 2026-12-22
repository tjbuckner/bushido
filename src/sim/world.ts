import type { SimEvent } from './combat';
import { bladeSegment, resolveCombat, resolveShoves } from './combat';
import type { Fighter } from './fighter';
import { createFighter, isAlive, stepFighter } from './fighter';
import { DEFAULT_RULES, MIN_SEPARATION } from './rules';
import type { Ruleset } from './rules';
import type { Intent, WeaponDef } from './types';
import { NO_INTENT } from './types';

export interface World {
  fighters: Fighter[];
  tick: number;
  events: SimEvent[];          // what happened during the last tick (cleared every tick)
  bounds: { min: number; max: number };   // walls at the ends of the arena (x)
  rules: Ruleset;
  /** Tug-of-war only: which side has right of way (runs for its end; team 0 runs to +x), -1 = nobody yet.
   *  Set by the match; bots read it. Replaced, never mutated (snapshots share it). */
  tug?: { runner: number };
}

export interface FighterSetup { weapon: WeaponDef; team: number; x: number; facing: 1 | -1 }

export function createWorld(setups: readonly FighterSetup[], bounds = { min: -7, max: 7 }, rules: Ruleset = DEFAULT_RULES): World {
  return {
    bounds,
    rules,
    fighters: setups.map((s, i) => createFighter(i, s.team, s.weapon, s.x, s.facing)),
    tick: 0,
    events: [],
  };
}

/** Standard 1v1: fighter 0 on the left facing right, fighter 1 on the right facing left. */
export function createDuel(w0: WeaponDef, w1: WeaponDef, gap = 3, rules: Ruleset = DEFAULT_RULES): World {
  return createWorld([
    { weapon: w0, team: 0, x: -gap / 2, facing: 1 },
    { weapon: w1, team: 1, x: gap / 2, facing: -1 },
  ], undefined, rules);
}

/** Nearest living enemy by x distance; ties go to the lower id (only matters with 3+ fighters). */
function nearestEnemy(f: Fighter, all: readonly Fighter[]): Fighter | null {
  let best: Fighter | null = null, bestD = Infinity;
  for (const o of all) {
    if (o.team === f.team || !isAlive(o)) continue;
    const d = Math.abs(o.pos.x - f.pos.x);
    if (d < bestD) { best = o; bestD = d; }
  }
  return best;
}

/** Advance exactly one 60 Hz tick. Deterministic: same inputs in = same world out. */
export function stepWorld(w: World, intents: readonly Intent[]): void {
  w.events = [];
  const fs = w.fighters;
  // Everyone picks their target from start-of-tick positions, so step order gives no advantage.
  const foes = fs.map((f) => nearestEnemy(f, fs));
  fs.forEach((f, i) => stepFighter(f, intents[i] ?? NO_INTENT, w.tick, foes[i] ?? null, w.rules));

  // Enemies standing on the same plane can't overlap. Push both apart equally.
  for (let i = 0; i < fs.length; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const a = fs[i]!, b = fs[j]!;
      if (a.team === b.team || !isAlive(a) || !isAlive(b)) continue;
      if (Math.abs(a.pos.z - b.pos.z) > 0.4) continue;           // one of them is dodging past
      const dx = b.pos.x - a.pos.x;
      const d = Math.abs(dx);
      if (d > 0 && d < MIN_SEPARATION) {
        const push = ((MIN_SEPARATION - d) / 2) * (dx > 0 ? 1 : -1);
        a.pos.x -= push;
        b.pos.x += push;
      }
    }
  }

  for (const f of fs) f.pos.x = Math.max(w.bounds.min, Math.min(w.bounds.max, f.pos.x));

  resolveCombat(fs, w.events, w.rules);
  resolveShoves(fs, w.events);
  for (const f of fs) f.pos.x = Math.max(w.bounds.min, Math.min(w.bounds.max, f.pos.x));   // a shove can push into a wall
  for (const f of fs) { f.lastBlade = bladeSegment(f); f.lastClashBlade = bladeSegment(f, w.rules.parryWindow); }
  w.tick++;
}

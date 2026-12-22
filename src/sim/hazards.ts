import type { SimEvent } from './combat';
import type { StageHazards } from './data/stages';
import type { Fighter } from './fighter';
import { isAlive, legsOut } from './fighter';
import { TICK_RATE } from './rules';
import { v3 } from './types';
import type { World } from './world';

/** Small integer hash (exact in every browser: Math.imul is 32-bit integer maths). 0..1. */
function hash01(k: number, salt: number): number {
  let h = Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** The gust in effect at `tick` (warning or blowing), or null. Pure: the renderer calls it too. */
export function gustAt(hz: StageHazards, tick: number): { dir: 1 | -1; phase: 'warn' | 'blow'; u: number } | null {
  const g = hz.gust;
  if (!g) return null;
  const k = Math.floor(tick / g.every) - 1;           // the first gust comes one period in
  if (k < 0) return null;
  const t = tick - (k + 1) * g.every;                  // ticks since this gust's warning began
  const dir = hash01(k, 1) < 0.5 ? -1 : 1;
  if (t < g.warn) return { dir, phase: 'warn', u: t / g.warn };
  if (t < g.warn + g.blow) return { dir, phase: 'blow', u: (t - g.warn) / g.blow };
  return null;
}

/** The falling stalk around `tick`: x where it lands, `u` 0..1 through the warning (1 = impact). */
export function fallerAt(hz: StageHazards, tick: number, bounds: { min: number; max: number }): { x: number; u: number; impact: boolean; k: number } | null {
  const f = hz.faller;
  if (!f) return null;
  const k = Math.floor((tick + f.warn) / f.every) - 1;
  if (k < 0) return null;
  const at = (k + 1) * f.every;                        // impact tick
  const t = tick - (at - f.warn);
  if (t < 0 || t > f.warn) return null;
  const span = Math.min(3.5, (bounds.max - bounds.min) / 2 - 1);
  return { x: (hash01(k, 2) * 2 - 1) * span, u: t / f.warn, impact: t === f.warn, k };
}

/**
 * One tick of stage hazards. Runs after fighters move and before the walls clamp positions, so a
 * knocked-back fighter past the end of the arena can be seen there.
 */
export function stepHazards(w: World, events: SimEvent[]): void {
  const hz = w.stage;
  if (!hz || !w.rules.hazards) return;
  const fs = w.fighters;
  const tug = !!w.tug;                                  // tug of war: the ends are screen exits, not edges
  const g = gustAt(hz, w.tick);
  if (g?.phase === 'blow' && hz.gust) {
    for (const f of fs) {
      if (!isAlive(f) || f.hitstop > 0 || f.state.t === 'dodge') continue;
      const brace = f.crouching || legsOut(f) === 2 ? 0.5 : 1;
      f.pos.x += g.dir * hz.gust.speed * brace / TICK_RATE;
    }
  }
  const fall = fallerAt(hz, w.tick, w.bounds);
  if (fall?.impact && hz.faller) {
    const hit: Fighter[] = fs.filter((f) => isAlive(f) && f.state.t !== 'dodge' && Math.abs(f.pos.x - fall.x) <= hz.faller!.width);
    for (const f of hit) {
      f.state = legsOut(f) === 2 ? { t: 'stagger', frame: 0, duration: f.weapon.staggerFrames } : { t: 'stagger', frame: 0, duration: hz.faller.knockdown, down: true };
      f.push += (f.pos.x >= fall.x ? 1 : -1) * 0.4;
      f.hitstop = Math.max(f.hitstop, 4);
    }
    events.push({ type: 'hazard', kind: 'faller', at: v3(fall.x, 0, 0), hit: hit.map((f) => f.id) });
  }
  for (const f of fs) {
    if (!isAlive(f) || f.state.t !== 'stagger') continue;
    const out = f.pos.x < w.bounds.min ? -1 : f.pos.x > w.bounds.max ? 1 : 0;
    if (!out) continue;
    if (hz.ringOut && !tug) {
      f.state = { t: 'dead' };
      f.push = 0;
      events.push({ type: 'ringout', fighter: f.id, at: v3(out > 0 ? w.bounds.max : w.bounds.min, 0, f.pos.z) });
    } else if (hz.wallSplat && !tug && f.push * out > 0) {
      f.state.duration += hz.wallSplat;                 // pinned against the wall a moment longer
      f.push = 0;
      f.hitstop = Math.max(f.hitstop, 6);
      events.push({ type: 'hazard', kind: 'wall', at: v3(out > 0 ? w.bounds.max : w.bounds.min, 1.1, f.pos.z), hit: [f.id] });
    }
  }
}

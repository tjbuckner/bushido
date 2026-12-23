import type { SimEvent } from './combat';
import { bladeSegment, closestSegSeg, guardSegment, resolveCombat, resolveKicks, resolveShoves, stepLocks } from './combat';
import type { Fighter } from './fighter';
import { createFighter, isAlive, stepFighter, zoneDisabled } from './fighter';
import { DEFAULT_RULES, ENGAGE_RANGE, FLICK, MIN_SEPARATION, PICKUP, STICKY } from './rules';
import { FISTS } from './data/fists';
import type { Ruleset } from './rules';
import type { Intent, WeaponDef } from './types';
import type { Projectile } from './throws';
import type { StageHazards } from './data/stages';
import { stepHazards } from './hazards';
import { resolveThrows } from './throws';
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
  /** Weapons lying on the floor (knocked out of a hand). Replaced, never mutated. */
  drops: readonly Drop[];
  /** Thrown blades in flight (throws.ts). Replaced, never mutated. */
  projectiles: readonly Projectile[];
  /** Where the fight is (static data): its hazards run when rules.hazards. Set by the match. */
  stage?: StageHazards;
}

export interface Drop { weapon: WeaponDef; owner: number; x: number; z: number }

export interface FighterSetup { weapon: WeaponDef; team: number; x: number; facing: 1 | -1 }

export function createWorld(setups: readonly FighterSetup[], bounds = { min: -7, max: 7 }, rules: Ruleset = DEFAULT_RULES): World {
  return {
    bounds,
    rules,
    fighters: setups.map((s, i) => createFighter(i, s.team, s.weapon, s.x, s.facing)),
    tick: 0,
    events: [],
    drops: [],
    projectiles: [],
  };
}

/** Standard 1v1: fighter 0 on the left facing right, fighter 1 on the right facing left. */
export function createDuel(w0: WeaponDef, w1: WeaponDef, gap = 3, rules: Ruleset = DEFAULT_RULES): World {
  return createWorld([
    { weapon: w0, team: 0, x: -gap / 2, facing: 1 },
    { weapon: w1, team: 1, x: gap / 2, facing: -1 },
  ], undefined, rules);
}

const reachable = (f: Fighter, d: Drop) => Math.abs(d.x - f.pos.x) <= PICKUP.reach && Math.abs(d.z - f.pos.z) <= 0.3;

/** Nearest living enemy by x distance. A tie (3+ fighters) goes to the one in front, never by id. */
function nearestEnemy(f: Fighter, all: readonly Fighter[]): Fighter | null {
  let best: Fighter | null = null, bestD = Infinity;
  for (const o of all) {
    if (o.team === f.team || !isAlive(o)) continue;
    const d = Math.abs(o.pos.x - f.pos.x);
    const ahead = (o.pos.x - f.pos.x) * f.facing > 0;
    if (d < bestD || (d === bestD && ahead)) { best = o; bestD = d; }
  }
  return best;
}

/**
 * Sticky facing: keep your current target while it's alive and within STICKY.keep, unless another
 * enemy is STICKY.margin closer. Right after a turn (target -2) take the nearest enemy ahead.
 * Decided from start-of-tick positions for everyone at once, so nobody is favoured by index.
 */
function stickyTarget(f: Fighter, all: readonly Fighter[]): Fighter | null {
  const near = nearestEnemy(f, all);
  if (f.target === -2) {
    let best: Fighter | null = null, bestD = Infinity;
    for (const o of all) {
      if (o.team === f.team || !isAlive(o) || (o.pos.x - f.pos.x) * f.facing <= 0) continue;
      const d = Math.abs(o.pos.x - f.pos.x);
      if (d < bestD) { best = o; bestD = d; }
    }
    return best ?? near;
  }
  const cur = f.target >= 0 ? all.find((o) => o.id === f.target) : undefined;
  if (cur && cur.team !== f.team && isAlive(cur)) {
    const dc = Math.abs(cur.pos.x - f.pos.x);
    if (dc <= STICKY.keep && (!near || near === cur || Math.abs(near.pos.x - f.pos.x) + STICKY.margin > dc)) return cur;
  }
  return near;
}

/** Advance exactly one 60 Hz tick. Deterministic: same inputs in = same world out. */
export function stepWorld(w: World, intents: readonly Intent[]): void {
  w.events = [];
  const fs = w.fighters;
  // Everyone picks their target from start-of-tick positions, so step order gives no advantage.
  const foes = fs.map((f) => (w.rules.stickyFacing ? stickyTarget(f, fs) : nearestEnemy(f, fs)));
  if (w.rules.stickyFacing) fs.forEach((f, i) => { f.target = foes[i]?.id ?? -1; });
  // An enemy behind you in range (Sidestep + Back turns round to face them).
  const behind = fs.map((f) => fs.some((o) => o.team !== f.team && isAlive(o) && (o.pos.x - f.pos.x) * f.facing < 0 && Math.abs(o.pos.x - f.pos.x) <= ENGAGE_RANGE));
  // Pick-ups: a disarmed, idle fighter standing over a dropped weapon who presses catch bends to grab it.
  fs.forEach((f, i) => {
    const it = intents[i] ?? NO_INTENT;
    if (!f.disarmed || f.state.t !== 'idle' || f.hitstop > 0 || f.pos.y > 0 || !it.catch || f.prev.catch) return;
    if (zoneDisabled(f, 'armL') && zoneDisabled(f, 'armR')) return;   // no hand left to hold it
    if (w.drops.some((d) => reachable(f, d))) f.state = { t: 'pickup', frame: 0 };
  });
  // Stance flick: which enemy pairs have guard blades touching at the start of the tick.
  const touching: [Fighter, Fighter][] = [];
  if (w.rules.stanceFlick) {
    const guards = fs.map((f) => (f.weapon.lethal !== false && f.stanceT === 0 && f.hitstop === 0 ? guardSegment(f) : null));
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      const a = guards[i], b = guards[j];
      if (!a || !b || fs[i]!.team === fs[j]!.team) continue;
      const r = fs[i]!.weapon.bladeRadius + fs[j]!.weapon.bladeRadius + FLICK.reach;
      if (closestSegSeg(a.a, a.b, b.a, b.b).dist2 <= r * r) touching.push([fs[i]!, fs[j]!]);
    }
  }
  // Blade lock: who pressed an attack button this tick (before stepFighter overwrites last tick's intent).
  const mash = fs.map((f, i) => { const it = intents[i] ?? NO_INTENT; return f.state.t === 'lock' && ((it.attackNormal && !f.prev.attackNormal) || (it.attackReverse && !f.prev.attackReverse)); });
  const stanceBefore = fs.map((f) => f.stance);
  fs.forEach((f, i) => stepFighter(f, intents[i] ?? NO_INTENT, w.tick, foes[i] ?? null, w.rules, behind[i]));
  const flicked = fs.map((f, i) => f.state.t === 'idle' && f.stance !== stanceBefore[i]);
  const flicks: { by: Fighter; on: Fighter }[] = [];
  for (const [a, b] of touching) {
    const fa = flicked[fs.indexOf(a)]!, fb = flicked[fs.indexOf(b)]!;
    if (fa === fb) continue;                                  // neither, or both at once: blades just slide
    const [by, on] = fa ? [a, b] : [b, a];
    if (!on.disarmed && on.state.t === 'idle') flicks.push({ by, on });
  }

  stepLocks(fs, mash, w.events, w.rules);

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

  stepHazards(w, w.events);
  for (const f of fs) f.pos.x = Math.max(w.bounds.min, Math.min(w.bounds.max, f.pos.x));

  // Slick ground (stage hazard): this tick's new knockback slides further.
  const slick = w.rules.hazards && w.stage?.slick ? w.stage.slick : 0;
  const pushBefore = slick ? fs.map((f) => f.push) : null;
  resolveCombat(fs, w.events, w.rules);
  resolveShoves(fs, w.events);
  resolveKicks(fs, w.events);
  if (pushBefore) fs.forEach((f, i) => { f.push = pushBefore[i]! + (f.push - pushBefore[i]!) * slick; });
  for (const { by, on } of flicks) {
    if (on.disarmed || on.state.t === 'dead') continue;
    on.disarmed = true;
    w.events.push({ type: 'disarm', fighter: on.id, at: { x: (by.pos.x + on.pos.x) / 2, y: 1.2, z: on.pos.z }, flick: by.id });
  }
  if (w.rules.throws || w.projectiles.length) resolveThrows(w, w.events);
  // Weapons knocked out of a hand land at the fighter's feet, a little in front; bare hands from now on.
  for (const e of w.events) {
    if (e.type !== 'disarm') continue;
    const f = fs[e.fighter]!;
    const away = e.flick !== undefined ? -f.facing * FLICK.fly : f.facing * 0.35;   // a flick sends it flying behind them
    w.drops = [...w.drops, { weapon: f.weapon, owner: f.id, x: Math.max(w.bounds.min, Math.min(w.bounds.max, f.pos.x + away)), z: 0 }];
    f.weapon = FISTS;
  }
  // The grab frame of a pick-up: take the nearest weapon in reach.
  for (const f of fs) {
    if (f.state.t !== 'pickup' || f.state.frame !== PICKUP.grab || f.hitstop > 0) continue;
    let best = -1, bestD = Infinity;
    w.drops.forEach((d, k) => { const dd = Math.abs(d.x - f.pos.x); if (reachable(f, d) && dd < bestD) { best = k; bestD = dd; } });
    if (best < 0) continue;
    const d = w.drops[best]!;
    w.drops = w.drops.filter((_, k) => k !== best);
    f.weapon = d.weapon; f.disarmed = false;
    w.events.push({ type: 'pickup', fighter: f.id, at: { x: d.x, y: 0.05, z: d.z } });
  }
  for (const f of fs) f.pos.x = Math.max(w.bounds.min, Math.min(w.bounds.max, f.pos.x));   // a shove can push into a wall
  for (const f of fs) { f.lastBlade = bladeSegment(f); f.lastClashBlade = bladeSegment(f, w.rules.parryWindow); }
  w.tick++;
}

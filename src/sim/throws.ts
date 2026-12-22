import { HUMAN_BODY } from './body';
import type { SimEvent } from './combat';
import { bladeSegment, bodyParts, closestSegSeg, woundOutcome } from './combat';
import { FISTS } from './data/fists';
import type { Fighter } from './fighter';
import { throwDef, zoneDisabled } from './fighter';
import { CATCH, HITSTOP, THROW_HEIGHT, TICK_RATE } from './rules';
import type { Stance, ThrowDef, Vec3, WeaponDef, Zone } from './types';
import { v3 } from './types';
import type { Drop, World } from './world';

/**
 * Thrown blades (Ruleset.throws). Catch + Back throws the weapon's sidearm first (Musashi's
 * wakizashi: he keeps his katana), then the sword itself (he's disarmed and fights with his fists
 * or picks a sword up). A thrown blade flies straight along the fighting line at the height of the
 * thrower's stance, point first. Every tick its path is tested against each enemy, earliest contact
 * first: a guarding blade or a live swing deflects it, a catch at that height snatches it out of the
 * air, a body capsule takes the wound. A dodge steps the body off the line, so it passes.
 * Replaced, never mutated (snapshots share the array), like World.drops.
 */
export interface Projectile {
  id: number;                // tick * 16 + owner: unique, deterministic
  owner: number;
  team: number;
  kind: 'side' | 'main';
  def: ThrowDef;
  weapon: WeaponDef | null;  // the sword itself (main throws): lands as a drop
  stance: Stance;            // the height it was thrown at (a catch must match it)
  x: number; y: number; z: number;
  dir: 1 | -1;               // flying toward +x or -x
  travelled: number;         // metres so far
}

/** The blade leaves the hand this far in front of the thrower. */
const RELEASE_AHEAD = 0.45;

const enemies = (a: { team: number }, b: Fighter) => a.team !== b.team;

/** One tick of thrown blades: release, fly, hit. Runs after melee combat in stepWorld. */
export function resolveThrows(w: World, events: SimEvent[]): void {
  const fs = w.fighters;
  let proj = w.projectiles;
  // Releases: fighters on their release frame let go.
  const released: Projectile[] = [];
  for (const f of fs) {
    const s = f.state;
    if (s.t !== 'throw' || f.hitstop > 0) continue;
    const td = throwDef(f, s.kind);
    if (!td || s.frame !== td.startup) continue;
    const x = f.pos.x + f.facing * RELEASE_AHEAD;
    const p: Projectile = { id: w.tick * 16 + f.id, owner: f.id, team: f.team, kind: s.kind, def: td,
      weapon: s.kind === 'main' ? f.weapon : null, stance: s.stance, x, y: f.pos.y + THROW_HEIGHT[s.stance], z: f.pos.z, dir: f.facing, travelled: 0 };
    released.push(p);
    if (s.kind === 'side') f.sidearm = false;
    else { f.weapon = FISTS; f.disarmed = true; }
    events.push({ type: 'throw', fighter: f.id, kind: s.kind, at: v3(p.x, p.y, p.z) });
  }
  if (!proj.length && !released.length) return;
  proj = [...proj, ...released];

  // Flight and contacts: collected first, then applied, so fighter order never matters.
  const next: Projectile[] = [];
  const drops: Drop[] = [];
  // Blade meets blade (Ruleset.throwClash): enemy throws at the same height, flying at each other,
  // whose paths overlap this tick both stop where they meet. Tested on every pair, so symmetric.
  const clashed = new Set<number>();
  if (w.rules.throwClash ?? true) {
    for (let i = 0; i < proj.length; i++) for (let j = i + 1; j < proj.length; j++) {
      const a = proj[i]!, b = proj[j]!;
      if (a.team === b.team || a.stance !== b.stance || a.dir === b.dir) continue;
      const r = a.def.radius + b.def.radius;
      if ((a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z) > r * r * 4) continue;
      const gap = (b.x - a.x) * a.dir;                                     // distance between them along a's flight
      const close = (a.def.speed + b.def.speed) / TICK_RATE + r;           // how far they close this tick
      if (gap < -r || gap > close) continue;
      const mid = (a.x + b.x) / 2;
      for (const [p, o] of [[a, b], [b, a]] as const) {
        clashed.add(p.id);
        events.push({ type: 'deflect', owner: p.owner, by: o.owner, kind: p.kind, caught: false, at: v3(mid, p.y, p.z) });
        if (p.weapon) drops.push(landAt(w, p, mid));
      }
    }
  }
  const hits: { p: Projectile; f: Fighter; zone: Zone; at: Vec3 }[] = [];
  for (const p of proj) {
    if (clashed.has(p.id)) continue;
    const step = p.def.speed / TICK_RATE;
    const from = v3(p.x, p.y, p.z), to = v3(p.x + p.dir * step, p.y, p.z);
    // Earliest contact along this tick's path (s = 0..1), over every enemy and every way to stop it.
    let best: { s: number; f: Fighter; how: 'deflect' | 'catch' | 'body'; zone?: Zone } | null = null;
    const consider = (s: number, f: Fighter, how: 'deflect' | 'catch' | 'body', zone?: Zone) => {
      // Ties: blades before bodies (a guard in front of the chest stops it), then the lower x
      // distance (then the fighter's id, only reachable with two enemies in exactly one spot).
      if (!best || s < best.s || (s === best.s && how !== 'body' && best.how === 'body')) best = { s, f, how, zone };
    };
    for (const f of fs) {
      if (!enemies(p, f) || f.state.t === 'dead') continue;
      const g = bladeSegment(f);                          // a live swing knocks it out of the air
      if (g && f.weapon.lethal !== false) {
        const c = closestSegSeg(from, to, g.a, g.b);
        const r = p.def.radius + f.weapon.bladeRadius;
        if (c.dist2 <= r * r) consider(c.s, f, 'deflect');
      }
      const st = f.state;
      // A catch at the throw's height snatches it; a guard at that height, facing it, bats it aside.
      const catching = st.t === 'catch' && st.stance === p.stance && st.frame >= CATCH.startup && st.frame < CATCH.startup + CATCH.active;
      const guarding = st.t === 'idle' && !f.disarmed && f.stanceT === 0 && f.stance === p.stance && f.facing === -p.dir && f.weapon.lethal !== false;
      for (const part of bodyParts(f)) {
        const c = closestSegSeg(from, to, part.cap.a, part.cap.b);
        const r = p.def.radius + part.cap.r;
        if (c.dist2 <= r * r) consider(c.s, f, catching ? 'catch' : guarding ? 'deflect' : 'body', part.zone);
      }
    }
    const b = best as { s: number; f: Fighter; how: 'deflect' | 'catch' | 'body'; zone?: Zone } | null;
    if (b) {
      const at = v3(from.x + (to.x - from.x) * b.s, p.y, p.z);
      if (b.how === 'body') hits.push({ p, f: b.f, zone: b.zone!, at });
      else events.push({ type: 'deflect', owner: p.owner, by: b.f.id, kind: p.kind, caught: b.how === 'catch', at });
      if (b.how !== 'body') { b.f.hitstop = Math.max(b.f.hitstop, HITSTOP.clash); }
      if (p.weapon) drops.push(landAt(w, p, at.x));
      continue;
    }
    const travelled = p.travelled + step;
    const x = to.x;
    if (travelled >= p.def.range || x <= w.bounds.min || x >= w.bounds.max) {
      events.push({ type: 'land', owner: p.owner, kind: p.kind, at: v3(Math.max(w.bounds.min, Math.min(w.bounds.max, x)), 0, p.z) });
      if (p.weapon) drops.push(landAt(w, p, x));
      continue;
    }
    next.push({ ...p, x, travelled });
  }
  for (const h of hits) wound(h.p, h.f, h.zone, h.at, fs, events, w);
  w.projectiles = next;
  if (drops.length) w.drops = [...w.drops, ...drops];
}

function landAt(w: World, p: Projectile, x: number): Drop {
  return { weapon: p.weapon!, owner: p.owner, x: Math.max(w.bounds.min, Math.min(w.bounds.max, x)), z: 0 };
}

/** A thrown blade's wound: like a cut (combat.ts applyHit), with the throw's own damage table. */
function wound(p: Projectile, def: Fighter, zone: Zone, at: Vec3, fs: readonly Fighter[], events: SimEvent[], w: World): void {
  if (def.state.t === 'dead') return;
  def.wounds[zone] += p.def.zoneDamage[zone];
  const rule = HUMAN_BODY[zone];
  if (!(w.rules.legWounds ?? true) && rule.effect === 'slow') def.wounds[zone] = Math.min(def.wounds[zone], rule.limit - 1);
  const disabled = def.wounds[zone] >= rule.limit;
  const { fatal, damage } = woundOutcome(def, zone, p.def.zoneDamage[zone], disabled, w.rules);
  const bothArms = zoneDisabled(def, 'armL') && zoneDisabled(def, 'armR');
  const drops = disabled && (rule.effect === 'dropWeapon' ? !w.rules.swordArmSwitch || bothArms : zone === 'armL' && bothArms);
  if (drops && !def.disarmed) { def.disarmed = true; events.push({ type: 'disarm', fighter: def.id, at }); }
  def.state = fatal ? { t: 'dead' } : { t: 'stagger', frame: 0, duration: def.weapon.staggerFrames };
  const stop = fatal ? HITSTOP.kill : HITSTOP.hit;
  def.hitstop = Math.max(def.hitstop, stop);
  const thrower = fs[p.owner];
  if (thrower) thrower.hitstop = Math.max(thrower.hitstop, stop);
  events.push({ type: 'hit', attacker: p.owner, defender: def.id, zone, clean: true, fatal, at, thrown: p.kind, damage });
}

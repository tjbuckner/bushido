import { FISTS } from './data/fists';
import { HUMAN_BODY } from './body';
import type { Fighter } from './fighter';
import { isCharged, legsOut, zoneDisabled } from './fighter';
import { BLOCKED_FRAMES, CATCH, CHARGE, EVADE_FREEZE, HITSTOP, HP, KICK, KNOCK, LOCK, PERFECT_DODGE_FRAMES, DIRT, DYING, SHOVE } from './rules';
import type { Ruleset } from './rules';
import type { Capsule, Seg, Vec3, Zone } from './types';
import { v3 } from './types';
import type { BodyPart, Joints } from './skeleton';
import { partsOf, poseOf, solvePose } from './skeleton';

export type { Capsule, Seg };

// The sim uses only + - * / and Math.sqrt (all exactly specified by IEEE 754), never
// sin/cos/atan2/hypot, whose results can differ between browsers and would desync online play.
const sub = (p: Vec3, q: Vec3): Vec3 => v3(p.x - q.x, p.y - q.y, p.z - q.z);
const dot = (p: Vec3, q: Vec3) => p.x * q.x + p.y * q.y + p.z * q.z;
const dist = (p: Vec3, q: Vec3) => Math.sqrt(dot(sub(p, q), sub(p, q)));
const lerp = (p: Vec3, q: Vec3, t: number): Vec3 =>
  v3(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.z + (q.z - p.z) * t);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Fighter-local (x right, y up, z forward) -> world. Facing +x means local right is world -z. */
export function toWorld(f: Fighter, p: Vec3): Vec3 {
  return v3(f.pos.x + f.facing * p.z, f.pos.y + p.y, f.pos.z - f.facing * p.x);
}

/** The live blade this tick, or null if the fighter isn't in active frames. Taken from the pose. */
export function bladeSegment(f: Fighter, early = 0): Seg | null {
  const s = f.state;
  if (s.t !== 'attack') return null;
  const m = s.move;
  if (s.frame < m.startup - early || s.frame >= m.startup + m.active) return null;
  const j = jointsOf(f);
  const w = f.weapon;
  const at = (d: number) => v3(j.grip.x + j.dir.x * d, j.grip.y + j.dir.y * d, j.grip.z + j.dir.z * d);
  return { a: toWorld(f, at(w.bladeStart)), b: toWorld(f, at(w.bladeStart + w.bladeLength)) };
}

export const jointsOf = (f: Fighter): Joints => solvePose(poseOf(f), f.weapon.offHand);

/** The blade an idle, armed fighter is holding in guard (it can block when rules.guardBlocks). */
export function guardSegment(f: Fighter): Seg | null {
  if (f.state.t !== 'idle' || f.disarmed || f.sheathed) return null;   // sheathed: nothing to block with
  const j = jointsOf(f);
  const w = f.weapon;
  const at = (d: number) => v3(j.grip.x + j.dir.x * d, j.grip.y + j.dir.y * d, j.grip.z + j.dir.z * d);
  return { a: toWorld(f, at(w.bladeStart)), b: toWorld(f, at(w.bladeStart + w.bladeLength)) };
}

/** Hit capsules in world space, from the same pose the renderer draws. */
export function bodyParts(f: Fighter): BodyPart[] {
  return partsOf(jointsOf(f)).map((p) => ({
    zone: p.zone, cap: { a: toWorld(f, p.cap.a), b: toWorld(f, p.cap.b), r: p.cap.r },
  }));
}

/** Closest points between segments p1-q1 and p2-q2 (Ericson, Real-Time Collision Detection). */
export function closestSegSeg(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  const EPS = 1e-9;
  let s = 0, t = 0;
  if (a <= EPS && e <= EPS) { s = 0; t = 0; }
  else if (a <= EPS) { s = 0; t = clamp01(f / e); }
  else {
    const c = dot(d1, r);
    if (e <= EPS) { t = 0; s = clamp01(-c / a); }
    else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); }
      else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  const c1 = lerp(p1, q1, s), c2 = lerp(p2, q2, t);
  const diff = sub(c1, c2);
  return { dist2: dot(diff, diff), s, t };
}

// ---------------------------------------------------------------------------------------
// Swept blades. A blade can move 20+ cm in one 60 Hz tick, more than an arm is thick, so
// testing only this tick's pose lets swings pass through limbs and through each other.
// Instead we sample the motion between last tick's pose and this tick's in sub-steps.

/** How far the blade may move between samples. Thinner than the thinnest capsule. */
const SWEEP_STEP = 0.04;
const MAX_SUBSTEPS = 16;

interface Sweep { prev: Seg | null; cur: Seg }

function sweepOf(f: Fighter): Sweep | null {
  const cur = bladeSegment(f);
  return cur ? { prev: f.lastBlade, cur } : null;
}

/** Blade sweep for clash tests: starts `parryWindow` frames before the blade can cut. */
function clashSweepOf(f: Fighter, rules: Ruleset): Sweep | null {
  const cur = bladeSegment(f, rules.parryWindow);
  return cur ? { prev: f.lastClashBlade, cur } : null;
}

function substeps(sw: Sweep | null): number {
  if (!sw || !sw.prev) return 1;
  const d = Math.max(dist(sw.prev.a, sw.cur.a), dist(sw.prev.b, sw.cur.b));
  return Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(d / SWEEP_STEP)));
}

/** Blade pose at sub-step k of n (k = n is this tick's pose). */
function sweepAt(sw: Sweep, k: number, n: number): Seg {
  if (!sw.prev) return sw.cur;
  const t = k / n;
  return { a: lerp(sw.prev.a, sw.cur.a, t), b: lerp(sw.prev.b, sw.cur.b, t) };
}

/** Things that happened this tick, for the renderer (sparks, blood, sound) and the game rules. */
export type SimEvent =
  | { type: 'hit'; attacker: number; defender: number; zone: Zone; clean: boolean; fatal: boolean; at: Vec3; blunt?: boolean; thrown?: 'side' | 'main'; damage?: number; dying?: boolean; last?: boolean; draw?: boolean }   // draw: an iai draw-cut   // dying: the victim gets a dying blow; last: this hit WAS a dying blow   // damage: HP lost (HP mode)
  | { type: 'lock'; a: number; b: number; at: Vec3 }                                      // blade lock starts (world.ts steps it)
  | { type: 'lockbreak'; winner: number; loser: number; tie: boolean }                    // tie: both recoil
  | { type: 'clash'; a: number; b: number; perfect: boolean; by?: number; at: Vec3; block?: boolean; charged?: number }  // block: a = attacker, b = guard; charged: a full charge won it
  | { type: 'evade'; attacker: number; defender: number; at: Vec3 }                       // a perfect dodge
  | { type: 'catch'; catcher: number; attacker: number; critical: boolean; at: Vec3; bare?: boolean }     // a caught cut (bare: caught in bare hands, the sword changes hands)
  | { type: 'dirt'; kicker: number; target: number; at: Vec3 }                            // dirt kicked in the target's eyes (DIRT)
  | { type: 'shove'; shover: number; target: number; at: Vec3 }                           // a knockdown
  | { type: 'kick'; kicker: number; target: number; at: Vec3; caught?: boolean }          // dive kick: knockdown, or caught (the kicker goes down)
  | { type: 'disarm'; fighter: number; at: Vec3; flick?: number }                         // weapon knocked out of the hand (flick: by that fighter's stance flick)
  | { type: 'pickup'; fighter: number; at: Vec3 }
  | { type: 'throw'; fighter: number; kind: 'side' | 'main'; at: Vec3 }                    // a blade leaves the hand (throws.ts)
  | { type: 'deflect'; owner: number; by: number; kind: 'side' | 'main'; caught: boolean; at: Vec3 }   // a thrown blade stopped by a blade or caught
  | { type: 'land'; owner: number; kind: 'side' | 'main'; at: Vec3 }
  | { type: 'hazard'; kind: 'faller' | 'wall'; at: Vec3; hit: number[] }                  // a stage hazard went off (hazards.ts)
  | { type: 'ringout'; fighter: number; at: Vec3 };                                       // knocked off the end of the stage: a kill                      // a thrown blade fell short or hit a wall                                        // weapon picked back up

interface Hit { attacker: Fighter; defender: Fighter; zone: Zone; clean: boolean; k: number; d2: number; at: Vec3 }

/** Earliest sub-step at which att's blade touches def's body. */
function findHit(att: Fighter, def: Fighter, sw: Sweep, n: number, rules: Ruleset): Hit | null {
  const cut = att.state.t === 'attack' ? att.state.cut ?? [] : [];
  // A limb that's already out of action (and can't kill) no longer shields what's behind it.
  const gone = (z: Zone) => rules.disabledLimbsPassThrough && !HUMAN_BODY[z].fatal && def.wounds[z] >= HUMAN_BODY[z].limit;
  const parts = bodyParts(def).filter((p) => !cut.includes(`${def.id}:${p.zone}`) && !gone(p.zone));
  for (let k = 1; k <= n; k++) {
    const blade = sweepAt(sw, k, n);
    let best: Hit | null = null;
    for (const { zone, cap: c } of parts) {
      const { dist2, s } = closestSegSeg(blade.a, blade.b, c.a, c.b);
      const reach = c.r + att.weapon.bladeRadius;
      if (dist2 <= reach * reach && (!best || dist2 < best.d2)) {
        best = {
          attacker: att, defender: def, zone, k, d2: dist2,
          clean: s >= att.weapon.cleanHitMinS, at: lerp(blade.a, blade.b, s),
        };
      }
    }
    if (best) return best;
  }
  return null;
}

function applyHit(h: Hit, events: SimEvent[], rules: Ruleset): void {
  const { attacker: att, defender: def, zone, clean } = h;
  const passThrough = rules.armPassThrough && clean && (zone === 'armL' || zone === 'armR');
  if (att.state.t === 'attack') {
    if (passThrough) (att.state.cut ??= []).push(`${def.id}:${zone}`);   // keep cutting
    else att.state.hasHit = true;
  }
  if (def.state.t === 'dead') return;
  if (att.weapon.lethal === false) {
    // Bare hands: a stagger and a shove back, no wound.
    def.state = { t: 'stagger', frame: 0, duration: att.weapon.staggerFrames };
    knock(def, att, KNOCK.punch, rules);
    att.hitstop = Math.max(att.hitstop, HITSTOP.clash);
    def.hitstop = Math.max(def.hitstop, HITSTOP.clash);
    events.push({ type: 'hit', attacker: att.id, defender: def.id, zone, clean: false, fatal: false, at: h.at, blunt: true });
    return;
  }
  def.wounds[zone] += att.weapon.zoneDamage[zone] * (clean ? att.weapon.cleanMultiplier : 1);
  const rule = HUMAN_BODY[zone];
  // Without crippling leg wounds (BB2), a leg can be hurt but never put out of action.
  if (!(rules.legWounds ?? true) && rule.effect === 'slow') def.wounds[zone] = Math.min(def.wounds[zone], rule.limit - 1);
  const disabled = def.wounds[zone] >= rule.limit;
  const { fatal, damage } = woundOutcome(def, zone, att.weapon.zoneDamage[zone] * (clean ? att.weapon.cleanMultiplier : 1), disabled, rules);
  // The sword arm drops the sword, unless (swordArmSwitch) the other hand can take it; losing the
  // hand that holds it last always disarms.
  const bothArms = zoneDisabled(def, 'armL') && zoneDisabled(def, 'armR');
  const drops = disabled && (rule.effect === 'dropWeapon' ? !rules.swordArmSwitch || bothArms : zone === 'armL' && bothArms);
  if (drops && !def.disarmed) { def.disarmed = true; events.push({ type: 'disarm', fighter: def.id, at: h.at }); }
  // Dying blow: a glancing kill, or a body kill on someone mid-swing, leaves one last cut (DYING). Never twice.
  const dying = fatal && rules.dyingBlow && !rules.hpMode && def.dying === 0 && !def.disarmed && zone !== 'head'
    && (!clean || (def.state.t === 'attack' && !def.state.hasHit && def.state.frame < def.state.move.startup + def.state.move.active));   // a live swing, not a spent one
  const last = att.dying > 0, wasDying = def.dying > 0;
  if (dying) { def.dying = DYING.window; if (def.state.t !== 'attack') def.state = { t: 'idle' }; }
  else if (fatal || def.dying > 0) { def.dying = 0; def.state = { t: 'dead' }; }
  else def.state = { t: 'stagger', frame: 0, duration: def.weapon.staggerFrames };
  if (!fatal && !(def.state.t === 'dead')) knock(def, att, KNOCK.wound, rules);
  const stop = fatal ? HITSTOP.kill : HITSTOP.hit;
  att.hitstop = Math.max(att.hitstop, stop);
  def.hitstop = Math.max(def.hitstop, stop);
  events.push({ type: 'hit', attacker: att.id, defender: def.id, zone, clean, fatal: fatal || wasDying, at: h.at, damage, dying: dying || undefined, last: last || undefined, draw: (att.state.t === 'attack' && att.state.draw) || undefined });
}

/**
 * Does this wound kill? Bushido Blade: a head or body wound past its limit does. HP mode
 * (Ruleset.hpMode): the wound costs HP instead, and only HP reaching 0 kills.
 */
export function woundOutcome(def: Fighter, zone: Zone, severity: number, disabled: boolean, rules: Ruleset): { fatal: boolean; damage?: number } {
  if (!rules.hpMode) return { fatal: disabled && HUMAN_BODY[zone].fatal };
  const damage = Math.min(def.hp, HP.perWound[zone] * severity);
  def.hp -= damage;
  return { fatal: def.hp <= 0, damage };
}

/**
 * Blade-on-blade. This is MY reading of BB2's rules, not a spec; tune it against the game.
 * "Attacker" = the swing that started first; "interceptor" = the one that started later.
 *  - Opposite kinds, same stance = Perfect Defense: attacker gets the long stagger,
 *    interceptor only a short recoil.
 *  - Anything else (same kind, OR different stances) = the interceptor is left open.
 *  - Both started on the same tick = neither side earned it; both get the short recoil.
 */
/** Queue a push of `m` metres for `f`, directly away from `from` (no index bias: same x falls back to f's own back). */
function knock(f: Fighter, from: Fighter, m: number, rules: Ruleset): void {
  if (!rules.knockback || f.state.t === 'dead') return;
  const away = f.pos.x > from.pos.x ? 1 : f.pos.x < from.pos.x ? -1 : -f.facing;
  f.push += away * m;
}

/**
 * Blade locks, one tick (after everyone stepped). `mash[i]`: fighter i pressed an attack button this
 * tick. Each pair's balance moves by the difference in presses (the same number, opposite signs, for
 * both: no index bias); they're held at LOCK.dist apart, slide toward the one losing, and break at
 * LOCK.win net presses or after LOCK.max ticks: the loser is shoved back, open; a dead tie, both recoil.
 */
export function stepLocks(fs: Fighter[], mash: readonly boolean[], events: SimEvent[], rules: Ruleset): void {
  for (let i = 0; i < fs.length; i++) {
    const a = fs[i]!, sa = a.state;
    if (sa.t !== 'lock') continue;
    const j = fs.findIndex((x) => x.id === sa.with), b = fs[j];
    const sb = b?.state;
    if (!b || !sb || sb.t !== 'lock' || sb.with !== a.id) { a.state = { t: 'stagger', frame: 0, duration: a.weapon.recoilFrames }; continue; }
    if (j < i) continue;                                     // each pair once; the maths below is symmetric
    const d = (mash[i] ? 1 : 0) - (mash[j] ? 1 : 0);
    sa.bal += d; sb.bal -= d;
    // Held blade to blade, sliding toward the loser.
    const dir = b.pos.x > a.pos.x ? 1 : b.pos.x < a.pos.x ? -1 : a.facing;
    const lead = Math.max(-1, Math.min(1, sa.bal / LOCK.win));
    const mid = (a.pos.x + b.pos.x) / 2 + dir * lead * LOCK.drift;
    a.pos.x = mid - dir * LOCK.dist / 2; b.pos.x = mid + dir * LOCK.dist / 2;
    if (Math.abs(sa.bal) < LOCK.win && sa.frame < LOCK.max) continue;
    if (sa.bal === 0) {
      a.state = { t: 'stagger', frame: 0, duration: a.weapon.recoilFrames };
      b.state = { t: 'stagger', frame: 0, duration: b.weapon.recoilFrames };
      knock(a, b, KNOCK.clash, rules); knock(b, a, KNOCK.clash, rules);
      events.push({ type: 'lockbreak', winner: a.id, loser: b.id, tie: true });
      continue;
    }
    const [win, lose] = sa.bal > 0 ? [a, b] : [b, a];
    win.state = { t: 'stagger', frame: 0, duration: win.weapon.recoilFrames };
    lose.state = { t: 'stagger', frame: 0, duration: LOCK.open };
    if (rules.knockback) lose.push += (lose.pos.x > win.pos.x ? 1 : -1) * LOCK.knock;
    win.hitstop = Math.max(win.hitstop, HITSTOP.clash); lose.hitstop = Math.max(lose.hitstop, HITSTOP.clash);
    events.push({ type: 'lockbreak', winner: win.id, loser: lose.id, tie: false });
  }
}

function resolveClash(a: Fighter, b: Fighter, at: Vec3, events: SimEvent[], rules: Ruleset): void {
  if (a.state.t !== 'attack' || b.state.t !== 'attack') return;
  const sa = a.state, sb = b.state;
  let perfect = sa.startTick !== sb.startTick &&
    sa.move.kind !== sb.move.kind && sa.move.stance === sb.move.stance;
  // Charged cuts: a full charge beats an uncharged blade, unless it's met by a Perfect Defense
  // thrown late (the interceptor's blade live for at most CHARGE.pdWindow frames).
  const ca = isCharged(sa), cb = isCharged(sb);
  if (ca !== cb) {
    const [ch, other] = ca ? [a, b] : [b, a];
    const os = other.state as Extract<typeof sa, { t: 'attack' }>;
    const interceptorIsOther = perfect && os.startTick > (ch.state as typeof sa).startTick;
    const live = os.frame - (os.move.startup - rules.parryWindow);
    if (!(interceptorIsOther && live <= CHARGE.pdWindow)) {
      perfect = false;
      other.state = { t: 'stagger', frame: 0, duration: other.weapon.staggerFrames };
      ch.state = { t: 'stagger', frame: 0, duration: ch.weapon.recoilFrames };
      knock(other, ch, KNOCK.clashLoser, rules); knock(ch, other, KNOCK.clash, rules);
      a.hitstop = Math.max(a.hitstop, HITSTOP.clash); b.hitstop = Math.max(b.hitstop, HITSTOP.clash);
      events.push({ type: 'clash', a: a.id, b: b.id, perfect: false, at, charged: ch.id });
      return;
    }
  }
  // Swings that met at nearly the same moment, neither earning it: the blades lock.
  if (rules.bladeLock && !perfect && Math.abs(sa.startTick - sb.startTick) <= LOCK.window && a.weapon.lethal !== false && b.weapon.lethal !== false) {
    a.state = { t: 'lock', frame: 0, with: b.id, bal: 0 };
    b.state = { t: 'lock', frame: 0, with: a.id, bal: 0 };
    a.hitstop = Math.max(a.hitstop, HITSTOP.clash); b.hitstop = Math.max(b.hitstop, HITSTOP.clash);
    events.push({ type: 'lock', a: a.id, b: b.id, at });
    return;
  }
  if (sa.startTick === sb.startTick) {
    a.state = { t: 'stagger', frame: 0, duration: a.weapon.recoilFrames };
    b.state = { t: 'stagger', frame: 0, duration: b.weapon.recoilFrames };
    knock(a, b, KNOCK.clash, rules); knock(b, a, KNOCK.clash, rules);
  } else {
    const [atk, def] = sa.startTick < sb.startTick ? [a, b] : [b, a];
    const loser = perfect ? atk : def;
    const winner = perfect ? def : atk;
    loser.state = { t: 'stagger', frame: 0, duration: loser.weapon.staggerFrames };
    winner.state = { t: 'stagger', frame: 0, duration: winner.weapon.recoilFrames };
    knock(loser, winner, perfect ? KNOCK.perfect : KNOCK.clashLoser, rules);
    knock(winner, loser, KNOCK.clash, rules);
  }
  const stop = perfect ? HITSTOP.perfect : HITSTOP.clash;
  a.hitstop = Math.max(a.hitstop, stop);
  b.hitstop = Math.max(b.hitstop, stop);
  const by = perfect ? (sa.startTick < sb.startTick ? b.id : a.id) : undefined;   // the interceptor wins a perfect defense
  events.push({ type: 'clash', a: a.id, b: b.id, perfect, by, at });
}

const enemies = (a: Fighter, b: Fighter) => a.team !== b.team;

/**
 * Resolve every blade this tick. Works for any number of fighters (1v1, relay, brawl).
 * Order of operations, all within one tick's sub-steps:
 *  1. Find the earliest blade-on-blade contact for each fighter.
 *  2. A body hit counts only if it happened before that fighter's blade was caught.
 *     Hits are collected, then applied together, so two hits in one tick trade (double KO).
 *  3. Clashes resolve afterwards, earliest first, only between fighters still swinging.
 */
export function resolveCombat(fighters: readonly Fighter[], events: SimEvent[], rules: Ruleset): void {
  const sweeps = fighters.map(sweepOf);
  const clashSweeps = fighters.map((f) => clashSweepOf(f, rules));
  const n = Math.max(1, ...sweeps.map(substeps), ...clashSweeps.map(substeps));

  const clashes: { i: number; j: number; k: number; at: Vec3 }[] = [];
  const kClash = fighters.map(() => Infinity);
  for (let i = 0; i < fighters.length; i++) {
    for (let j = i + 1; j < fighters.length; j++) {
      const si = clashSweeps[i], sj = clashSweeps[j];
      if (!si || !sj || !enemies(fighters[i]!, fighters[j]!)) continue;
      if (fighters[i]!.weapon.lethal === false || fighters[j]!.weapon.lethal === false) continue;   // fists never clash
      if (!sweeps[i] && !sweeps[j]) continue;          // two parries-in-waiting don't clash
      const fi = fighters[i]!.state, fj = fighters[j]!.state;
      const crossing = fi.t === 'attack' && fj.t === 'attack' && fi.move.stance === fj.move.stance && fi.move.kind !== fj.move.kind;
      const reach = Math.max(fighters[i]!.weapon.bladeRadius + fighters[j]!.weapon.bladeRadius, crossing ? rules.crossReach ?? 0 : 0);
      for (let k = 1; k <= n; k++) {
        const pa = sweepAt(si, k, n), pb = sweepAt(sj, k, n);
        const c = closestSegSeg(pa.a, pa.b, pb.a, pb.b);
        if (c.dist2 <= reach * reach) {
          clashes.push({ i, j, k, at: lerp(pa.a, pa.b, c.s) });
          kClash[i] = Math.min(kClash[i]!, k);
          kClash[j] = Math.min(kClash[j]!, k);
          break;
        }
      }
    }
  }

  // Guards: the earliest sub-step at which each attacker's blade meets an idle enemy's held sword.
  const blocks: { i: number; j: number; k: number; at: Vec3 }[] = [];
  const kBlock = fighters.map(() => Infinity);
  if (rules.guardBlocks) {
    fighters.forEach((att, i) => {
      const sw = sweeps[i];
      if (!sw || att.state.t !== 'attack' || att.state.hasHit) return;
      fighters.forEach((def, j) => {
        if (!enemies(att, def)) return;
        const g = guardSegment(def);
        if (!g) return;
        const reach = att.weapon.bladeRadius + def.weapon.bladeRadius;
        for (let k = 1; k <= Math.min(n, kClash[i]! - 1); k++) {
          const p = sweepAt(sw, k, n);
          const c = closestSegSeg(p.a, p.b, g.a, g.b);
          if (c.dist2 <= reach * reach) {
            if (k < kBlock[i]!) { kBlock[i] = k; blocks.push({ i, j, k, at: lerp(p.a, p.b, c.s) }); }
            break;
          }
        }
      });
    });
  }

  // Catches: a cut that would land on a catcher holding at the same height is caught instead.
  const caught: { att: Fighter; def: Fighter; h: Hit }[] = [];
  fighters.forEach((att, i) => {
    const sw = sweeps[i];
    if (!sw || att.state.t !== 'attack' || att.state.hasHit || isCharged(att.state)) return;   // a full charge breaks a catch
    for (const def of fighters) {
      const ds = def.state;
      if (!enemies(att, def) || ds.t !== 'catch' || ds.stance !== att.state.move.stance) continue;
      if (ds.brace) {   // braced (Ruleset.holdBlock): blocked like a guard, at the point it would have struck
        const h = findHit(att, def, sw, n, rules);
        if (h && h.k < kClash[i]! && h.k < kBlock[i]!) { kBlock[i] = h.k; blocks.push({ i, j: fighters.indexOf(def), k: h.k, at: h.at }); break; }
        continue;
      }
      if (ds.frame < CATCH.startup || ds.frame >= CATCH.startup + CATCH.active) continue;
      const h = findHit(att, def, sw, n, rules);
      if (h && h.k < kClash[i]! && h.k < kBlock[i]!) { caught.push({ att, def, h }); break; }
    }
  });
  const isCaught = (f: Fighter) => caught.some((c) => c.att === f);

  const hits: Hit[] = [];
  fighters.forEach((att, i) => {
    if (isCaught(att)) return;
    const sw = sweeps[i];
    if (!sw || att.state.t !== 'attack' || att.state.hasHit) return;
    let best: Hit | null = null; // one target per swing: the earliest, then the closest
    for (const def of fighters) {
      if (def === att || !enemies(att, def) || def.state.t === 'dead') continue;
      const h = findHit(att, def, sw, n, rules);
      if (h && (!best || h.k < best.k || (h.k === best.k && h.d2 < best.d2))) best = h;
    }
    if (best && best.k < kClash[i]! && best.k < kBlock[i]!) hits.push(best);
  });
  for (const h of hits) applyHit(h, events, rules);
  for (const { att, def, h } of caught) {
    if (def.state.t !== 'catch' || att.state.t === 'dead') continue;     // the catcher was cut down this tick
    // Bare hands (Ruleset.barehandCatch): shiraha-dori. The blade is caught between the palms and
    // wrenched away: the catcher takes the attacker's sword, the attacker staggers empty-handed.
    if (def.disarmed && rules.barehandCatch) {
      events.push({ type: 'catch', catcher: def.id, attacker: att.id, critical: false, at: h.at, bare: true });
      def.weapon = att.weapon; def.disarmed = false;
      att.weapon = FISTS; att.disarmed = true;
      att.state = { t: 'stagger', frame: 0, duration: CATCH.deflectStagger };
      knock(att, def, KNOCK.deflect, rules);
      def.state = { t: 'idle' };
      att.hitstop = Math.max(att.hitstop, HITSTOP.perfect);
      def.hitstop = Math.max(def.hitstop, HITSTOP.perfect);
      continue;
    }
    const critical = def.state.frame - CATCH.startup < CATCH.critical;
    events.push({ type: 'catch', catcher: def.id, attacker: att.id, critical, at: h.at });
    if (critical && rules.hpMode && att.hp > HP.riposte) {
      // HP mode: the riposte is a heavy cut, not always the end.
      att.hp -= HP.riposte;
      att.state = { t: 'stagger', frame: 0, duration: CATCH.deflectStagger };
      knock(att, def, KNOCK.deflect, rules);
      att.hitstop = def.hitstop = HITSTOP.hit;
      events.push({ type: 'hit', attacker: def.id, defender: att.id, zone: 'torso', clean: true, fatal: false, at: h.at, damage: HP.riposte });
      def.state = { t: 'idle' };
    } else if (critical) {
      // Lethal riposte: the catcher turns the blade and cuts back.
      if (rules.hpMode) att.hp = 0;
      att.wounds.torso = Math.max(att.wounds.torso, HUMAN_BODY.torso.limit);
      att.state = { t: 'dead' };
      att.hitstop = def.hitstop = HITSTOP.kill;
      events.push({ type: 'hit', attacker: def.id, defender: att.id, zone: 'torso', clean: true, fatal: true, at: h.at });
      def.state = { t: 'idle' };
    } else {
      att.state = { t: 'stagger', frame: 0, duration: CATCH.deflectStagger };
      knock(att, def, KNOCK.deflect, rules);
      def.state = { t: 'idle' };
      att.hitstop = Math.max(att.hitstop, HITSTOP.perfect);
      def.hitstop = Math.max(def.hitstop, HITSTOP.perfect);
    }
  }
  // Perfect dodges: a live blade passes through where a dodging enemy would be standing.
  if (rules.perfectDodge) fighters.forEach((att, i) => {
    const sw = sweeps[i];
    if (!sw || att.state.t !== 'attack' || att.state.hasHit) return;
    for (const def of fighters) {
      const ds = def.state;
      if (!enemies(att, def) || ds.t !== 'dodge' || ds.evaded || ds.frame > PERFECT_DODGE_FRAMES) continue;
      const onLine: Fighter = { ...def, pos: { ...def.pos, z: 0 } };
      const h = findHit(att, onLine, sw, n, rules);
      if (!h) continue;
      ds.evaded = true;
      att.state.hasHit = true;            // the dodged swing is spent: after the freeze it can't catch the dodger back on the line
      att.hitstop = Math.max(att.hitstop, EVADE_FREEZE * (isCharged(att.state) ? CHARGE.dodgeFreeze : 1));
      events.push({ type: 'evade', attacker: att.id, defender: def.id, at: h.at });
    }
  });

  clashes.sort((p, q) => p.k - q.k);
  for (const c of clashes) resolveClash(fighters[c.i]!, fighters[c.j]!, c.at, events, rules);

  for (const b of blocks) {
    const att = fighters[b.i]!, def = fighters[b.j]!;
    if (att.state.t !== 'attack' || b.k !== kBlock[b.i] || !(def.state.t === 'idle' || (def.state.t === 'catch' && def.state.brace))) continue;
    att.state = { t: 'stagger', frame: 0, duration: BLOCKED_FRAMES };
    knock(att, def, KNOCK.block, rules);
    att.hitstop = Math.max(att.hitstop, HITSTOP.clash);
    def.hitstop = Math.max(def.hitstop, HITSTOP.clash);
    events.push({ type: 'clash', a: att.id, b: def.id, perfect: false, at: b.at, block: true });
  }
}

/**
 * Shoves land on their first live frame. A shove knocks down an enemy within reach on the same plane
 * who is idle, catching, shoving, staggered or recovering from a swing; a cut that is already coming
 * (startup or active) beats it, and so does being in the air or mid-dodge. Collected, then applied,
 * so two shoves on the same tick knock both down.
 */
export function resolveShoves(fighters: readonly Fighter[], events: SimEvent[]): void {
  const landed: { s: Fighter; t: Fighter }[] = [];
  const dirtied: { s: Fighter; t: Fighter }[] = [];
  for (const s of fighters) {
    if (s.state.t !== 'shove' || s.state.frame !== SHOVE.startup || s.hitstop > 0 || s.state.landed) continue;
    if (s.state.dirt) {   // dirt kick: everyone in front, on the line and in reach (dodging out of the line avoids it)
      for (const t of fighters) {
        if (!enemies(s, t) || t.state.t === 'dead' || Math.abs(t.pos.z - s.pos.z) > DIRT.depth) continue;
        if ((t.pos.x - s.pos.x) * s.facing < 0 || Math.abs(t.pos.x - s.pos.x) > DIRT.reach) continue;
        dirtied.push({ s, t });
      }
      continue;
    }
    for (const t of fighters) {
      if (!enemies(s, t) || t.state.t === 'dead' || t.state.t === 'dodge' || t.pos.y > 0) continue;
      if (Math.abs(t.pos.z - s.pos.z) > 0.3 || (t.pos.x - s.pos.x) * s.facing < 0 || Math.abs(t.pos.x - s.pos.x) > SHOVE.reach) continue;
      const ts = t.state;
      if (ts.t === 'attack' && ts.frame < ts.move.startup + ts.move.active) continue;   // the cut wins
      landed.push({ s, t });
      break;
    }
  }
  for (const { s, t } of dirtied) {
    if (s.state.t === 'shove') s.state.landed = true;
    t.blind = DIRT.blind;
    events.push({ type: 'dirt', kicker: s.id, target: t.id, at: v3((s.pos.x + t.pos.x) / 2, 1.5, t.pos.z) });
  }
  for (const { s, t } of landed) {
    if (s.state.t === 'shove') s.state.landed = true;   // still on its live frame after the hit-pause: don't land again
    // Already on their knees (both legs cut): can't be knocked down further, only pushed back.
    t.state = legsOut(t) === 2 ? { t: 'stagger', frame: 0, duration: t.weapon.recoilFrames } : { t: 'stagger', frame: 0, duration: SHOVE.knockdown, down: true };
    t.push += s.facing * SHOVE.push;
    t.hitstop = Math.max(t.hitstop, HITSTOP.hit);
    s.hitstop = Math.max(s.hitstop, HITSTOP.hit);
    events.push({ type: 'shove', shover: s.id, target: t.id, at: v3((s.pos.x + t.pos.x) / 2, 1.1, s.pos.z) });
  }
}

/** The kicking foot (right) in world space. */
function kickFoot(f: Fighter): Vec3 { const j = jointsOf(f); return toWorld(f, j.footR); }

/** Distance from point p to segment a-b. */
function pointSeg(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a), t = clamp01(dot(sub(p, a), ab) / Math.max(1e-9, dot(ab, ab)));
  return dist(p, lerp(a, b, t));
}

/**
 * Dive kicks (Ruleset.diveKick). The foot meets a body: a knockdown that never kills. A catch that's
 * live beats it (the kicker is pulled down instead); a cut in its live frames wins outright (the
 * blade already had its chance in resolveCombat). Decided from start-of-resolution state, so
 * two kickers meeting each other resolve the same either way round.
 */
export function resolveKicks(fighters: readonly Fighter[], events: SimEvent[]): void {
  const landed: { k: Fighter; t: Fighter; at: Vec3; caught: boolean }[] = [];
  for (const k of fighters) {
    const ks = k.state;
    if (ks.t !== 'kick' || ks.hit || ks.land !== undefined || k.hitstop > 0) continue;
    const foot = kickFoot(k);
    for (const t of fighters) {
      if (!enemies(k, t) || t.state.t === 'dead' || t.state.t === 'dodge') continue;
      if (Math.abs(t.pos.z - k.pos.z) > 0.3) continue;
      if (!bodyParts(t).some((p) => pointSeg(foot, p.cap.a, p.cap.b) < p.cap.r + KICK.reach)) continue;
      const ts = t.state;
      if (ts.t === 'attack' && ts.frame >= ts.move.startup && ts.frame < ts.move.startup + ts.move.active) continue;
      const caught = ts.t === 'catch' && ts.frame >= CATCH.startup && ts.frame < CATCH.startup + CATCH.active;
      landed.push({ k, t, at: foot, caught });
      break;
    }
  }
  for (const { k, t, at, caught } of landed) {
    if (k.state.t === 'kick') k.state.hit = true;
    if (caught) {
      // Caught by the leg and thrown down: the kicker lands on their back.
      k.state = { t: 'stagger', frame: 0, duration: KICK.knockdown, down: true };
      k.push -= k.facing * KICK.push;
    } else {
      t.state = legsOut(t) === 2 ? { t: 'stagger', frame: 0, duration: t.weapon.recoilFrames } : { t: 'stagger', frame: 0, duration: KICK.knockdown, down: true };
      t.push += k.facing * KICK.push;
      k.vy = KICK.bounce;                        // springs off them
    }
    t.hitstop = Math.max(t.hitstop, HITSTOP.hit);
    k.hitstop = Math.max(k.hitstop, HITSTOP.hit);
    events.push({ type: 'kick', kicker: k.id, target: t.id, at, caught: caught || undefined });
  }
}

import type { FState, Fighter } from '../sim/fighter';
import { PICKUP, SHEATHE, SHOVE } from '../sim/rules';
import { createFighter, grounded, isAlive, legsOut, zoneDisabled } from '../sim/fighter';
import { jointsOf } from '../sim/combat';
import type { AttackKind, Intent, MoveDef, Stance, WeaponDef } from '../sim/types';
import { NO_INTENT, STANCES } from '../sim/types';
import type { World } from '../sim/world';
import { createDuel, stepWorld } from '../sim/world';
import type { Ruleset } from '../sim/rules';

/**
 * Practice bot, with Smash-style difficulty levels 1..9.
 *
 * The bot is a fake controller: each tick it looks at the world and returns an Intent, exactly
 * like a human's keyboard. It never touches the sim directly, so it can't cheat on mechanics.
 * What makes it human-like is that it only sees the world as it was `reaction` ticks ago, it
 * only reconsiders its plan every few ticks, and it rolls dice (seeded, so matches replay
 * exactly) for whether it notices openings, reads attacks, or makes mistakes.
 */

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 9;

export interface BotTuning {
  reaction: number;      // ticks of delay before it "sees" anything
  thinkEvery: number;    // ticks between neutral-game decisions
  aggression: number;    // chance per decision to attack when in range
  read: number;          // chance to react to an incoming swing at all
  parry: number;         // given a reaction: chance to try a counter-swing (else dodge/back off)
  punish: number;        // chance to attack an enemy stuck in recovery
  spacingError: number;  // metres of slop in where it tries to stand
  mistake: number;       // chance per decision to swing at nothing
  moveScale: number;     // how hard it pushes the stick
  charge: number;        // chance an attack is held to a full charge (Ruleset.chargedCuts)
  roll: number;          // chance a close sidestep is a roll past instead (Ruleset.rollPast)
  mash: number;          // presses per second in a blade lock (Ruleset.bladeLock)
}
/** Experiments: force every bot's charge chance, or one per fighter slot (-1 / missing = the level's). */
export const BOT_CHARGE = { override: -1, bySlot: [] as number[] };
/** Dev (&roll=1): force every bot's roll-past chance (-1 = the level's). */
export const BOT_ROLL = { override: -1 };

const L1: BotTuning = {
  reaction: 40, thinkEvery: 40, aggression: 0.08, read: 0.05, parry: 0.1, punish: 0.05,
  spacingError: 0.7, mistake: 0.35, moveScale: 0.4, charge: 0, roll: 0, mash: 4.5,
};
const L9: BotTuning = {
  reaction: 5, thinkEvery: 5, aggression: 0.35, read: 0.95, parry: 0.85, punish: 0.95,
  spacingError: 0.06, mistake: 0.02, moveScale: 1, charge: 0.1, roll: 0.3, mash: 8.5,
};

export function tuningFor(level: number): BotTuning {
  const t = (Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, level)) - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL);
  const out = {} as BotTuning;
  for (const k of Object.keys(L1) as (keyof BotTuning)[]) out[k] = L1[k] + (L9[k] - L1[k]) * t;
  out.reaction = Math.round(out.reaction);
  out.thinkEvery = Math.max(1, Math.round(out.thinkEvery));
  return out;
}

/** Small seeded PRNG (mulberry32). The bot never uses Math.random, so bot matches replay exactly. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How far in front of the fighter a move can reach: the furthest blade tip over its active frames
 * (measured on the real posed skeleton), plus the lunge, plus roughly a body radius. Cached.
 */
const reachCache = new Map<MoveDef, number>();
export function moveReach(weapon: WeaponDef, m: MoveDef): number {
  let r = reachCache.get(m);
  if (r === undefined) {
    const f = createFighter(0, 0, weapon, 0, 1);
    f.stance = m.stance;
    let tip = 0;
    for (let fr = m.startup; fr < m.startup + m.active; fr++) {
      f.state = { t: 'attack', move: m, frame: fr, startTick: 0, hasHit: false };
      const j = jointsOf(f);
      tip = Math.max(tip, j.grip.z + j.dir.z * (weapon.bladeStart + weapon.bladeLength));
    }
    r = tip + m.lunge + 0.12;
    reachCache.set(m, r);
  }
  return r;
}
const weaponReach = (w: WeaponDef) => Math.max(...w.moves.map((m) => moveReach(w, m)));

type Phase = 'startup' | 'active' | 'recovery';
interface Seen {
  alive: boolean; team: number; weapon: WeaponDef; x: number; stance: Stance; state: FState['t'];
  move: MoveDef | null; startTick: number; phase: Phase | null;
  kneeling: boolean;            // both legs cut: on their knees (a shove only pushes them)
}

function observe(f: Fighter): Seen {
  const s = f.state;
  let phase: Phase | null = null;
  if (s.t === 'attack') {
    const m = s.move;
    phase = s.frame < m.startup ? 'startup' : s.frame < m.startup + m.active ? 'active' : 'recovery';
  }
  return {
    alive: isAlive(f), team: f.team, weapon: f.weapon, x: f.pos.x, stance: f.stance, state: s.t,
    move: s.t === 'attack' ? s.move : null, startTick: s.t === 'attack' ? s.startTick : -1, phase, kneeling: legsOut(f) === 2,
  };
}

// ------------------------------------------------------------------------------------------
// Defensive oracle: "an enemy started move M, d metres away, `delta` frames ago, and I'm in
// stance S: what should I do?" Answered by test-running each response in a throwaway world and
// scoring the result. Cached, so each situation is simulated once. Deterministic.

export type Response = AttackKind | 'hold' | 'dodge' | 'back' | 'backstep' | 'catch' | 'brace';
// Order matters on ties: when nothing changes the outcome, prefer the safest choice.
const RESPONSES: Response[] = ['hold', 'dodge', 'backstep', 'back', 'catch', 'normal', 'reverse', 'brace'];
/** Experiments: per fighter slot, false = this bot never back-steps (missing = it does). */
export const BOT_BACKSTEP = { bySlot: [] as boolean[], bonus: 1, neutral: 0.3 };
const responseCache = new Map<string, Response>();

export function bestResponse(rules: Ruleset, mine: WeaponDef, stance: Stance, theirs: WeaponDef, move: MoveDef, dist: number, delta: number, backstep = true): Response {
  const d = Math.round(dist * 10) / 10;
  const key = `${JSON.stringify(rules)}|${mine.id}|${stance}|${theirs.id}|${move.id}|${d}|${delta}|${backstep}|${BOT_BACKSTEP.bonus}`;
  const hit = responseCache.get(key);
  if (hit) return hit;
  let best: Response = 'back', bestScore = -Infinity;
  for (const r of RESPONSES) {
    if (r === 'backstep' && !backstep) continue;
    if (r === 'brace' && !rules.holdBlock) continue;   // hold to block (Ruleset.holdBlock): press catch and keep it held
    const w = createDuel(theirs, mine, d, rules);
    const [att, me] = w.fighters as [Fighter, Fighter];
    att.stance = move.stance;
    me.stance = stance;
    let score = 0;
    for (let t = 0; t < 50; t++) {
      const ia: Intent = t === 0 ? { ...NO_INTENT, attackNormal: move.kind === 'normal', attackReverse: move.kind === 'reverse' } : NO_INTENT;
      let im: Intent = NO_INTENT;
      if (t === delta && r !== 'hold' && r !== 'back') im = { ...NO_INTENT, attackNormal: r === 'normal', attackReverse: r === 'reverse', dodge: r === 'dodge', catch: r === 'catch' || r === 'brace' };
      if (r === 'brace' && t > delta) im = { ...NO_INTENT, catch: true };
      if (r === 'back' && t >= delta) im = { ...NO_INTENT, moveX: 1 };   // fighter 1 starts on the right: +x is away
      if (r === 'backstep' && (t === delta || t === delta + 2)) im = { ...NO_INTENT, moveX: 1 };   // double tap away
      stepWorld(w, [ia, im]);
      for (const e of w.events) {
        if (e.type === 'clash' && e.block && e.b === me.id) score += 3;
        else if (e.type === 'clash' && e.perfect) score += 4;
        else if (e.type === 'evade' && e.defender === me.id) score += 3;
        else if (e.type === 'catch' && e.catcher === me.id) score += e.critical ? 5 : 3;
        else if (e.type === 'clash') score -= 1;
      }
    }
    const wounds = (f: Fighter) => Object.values(f.wounds).reduce((a, b) => a + b, 0);
    score += me.state.t === 'dead' ? -10 : -3 * wounds(me);
    score += att.state.t === 'dead' ? 6 : 2 * wounds(att);
    if (r === 'back' || r === 'backstep') score -= 0.5;   // giving ground is the fallback, not the plan
    // A back-step that leaves the attacker swinging at air sets up a punish (walking back is too slow to).
    if (r === 'backstep' && wounds(me) === 0 && att.state.t !== 'dead') score += BOT_BACKSTEP.bonus;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  responseCache.set(key, best);
  return best;
}

/**
 * Fighting styles. 'iai' (Yojimbo): with Ruleset.sheathe, sheathe out of range, walk in with the hand on
 * the hilt and draw-cut (faster startup) when the enemy steps into reach or swings; never fidget the
 * stance while sheathed (any stance change draws). The style comes from the character, so replays agree.
 */
export type BotStyle = 'default' | 'iai';
export const BOT_STYLE_BY_CHAR: Record<string, BotStyle> = { yojimbo: 'iai' };

export class Bot {
  readonly tuning: BotTuning;
  private rng: () => number;
  private mashT = 0;
  private history: Seen[][] = [];
  private last: Intent = NO_INTENT;
  private nextThink = 0;
  private desired = 1.2;                    // preferred distance to the target
  private wantStance: Stance = 'mid';
  private queued: AttackKind | 'dodge' | 'catch' | 'shove' | 'throw' | 'dirt' | null = null;
  private guardStance: Stance | null = null;   // holding guard against a throw: the height to guard at
  private sawWindup = false;                    // already reacted to the target's current throw wind-up
  /** Experiments: scale every bot's throw rate (Ruleset.throws). */
  static throwRate = 0.15;
  /** Dirt kicks (Ruleset.dirtKick), x aggression, when the target stands still just outside shove range. Dev: &dirt=1. */
  static dirtRate = 0.04;
  /** Experiments: chance per decision (x aggression) to flick when blades are crossed (Ruleset.stanceFlick). */
  static flickRate = 1;   // npx tsx logs/throwtune.ts sweep, 2026-12-22: keeps round length and skill gaps near throws-off
  /** Chance per neutral decision (x aggression) to jump in with a dive kick / run in with a slide. */
  static kickRate = 0.3;    // logs/kickstats.ts, 100 rounds x 4 matchups: round length and skill gaps as with them off
  static slideRate = 0.3;
  private kickSeq = -1;        // >= 0: jumped, waiting for the top of the jump to kick
  private slideSeq = -1;       // >= 0: tapping forward twice to sprint, then Down
  private charging: { kind: AttackKind; left: number; fresh: boolean } | null = null;   // holding an attack button to charge it
  private retreatUntil = -1;
  private stepSeq = -1;        // >= 0: tapping back twice for a back-step (tick of the sequence)
  private holdUntil = -1;
  private braceUntil = -1;                // hold to block: keep Catch held until this tick
  private judged = new Set<string>();       // enemy swings already reacted to / punished

  private sheatheSeq = -1;     // >= 0: pressing then holding Up at high to sheathe (iai style)
  private wantSheathe = false; // iai: decided to sheathe; get to high stance first
  /** Chance per neutral decision (x aggression) for an iai bot out of range to sheathe. */
  static sheatheRate = 0.6;

  constructor(readonly id: number, readonly level: number, seed: number, readonly style: BotStyle = 'default') {
    this.tuning = tuningFor(level);
    this.rng = seededRng(seed);
  }

  think(w: World): Intent {
    this.history.push(w.fighters.map(observe));
    if (this.history.length > 64) this.history.shift();
    const me = w.fighters[this.id];
    if (!me || !isAlive(me)) return (this.last = NO_INTENT);

    const T = this.tuning;
    const seen = this.history[Math.max(0, this.history.length - 1 - T.reaction)]!;
    const target = this.pickTarget(me, seen);
    const out: Intent = { ...NO_INTENT };
    // Blade lock: mash attack at the level's rate (a little uneven), releasing between presses.
    if (me.state.t === 'lock') {
      this.mashT += (T.mash / 60) * (0.7 + 0.6 * this.rng());
      if (this.mashT >= 1 && !this.last.attackNormal) { out.attackNormal = true; this.mashT -= 1; }
      this.last = out; return out;
    }
    this.mashT = 0;
    // Tug of war: with right of way, run for our end whenever nobody stands in the way.
    const goal = w.tug && w.tug.runner === me.team ? (me.team === 0 ? 1 : -1) : 0;
    if (goal && me.state.t === 'idle' && (!target || (target.x - me.pos.x) * goal < -0.3)) {
      out.moveX = goal;
      return this.finish(out);
    }
    // Disarmed with a weapon on the floor: go and get it (unless the enemy is right on top of it).
    if (me.disarmed && w.drops.length && me.state.t === 'idle' && !(zoneDisabled(me, 'armL') && zoneDisabled(me, 'armR'))) {
      const d = w.drops.reduce((a, b) => (Math.abs(b.x - me.pos.x) < Math.abs(a.x - me.pos.x) ? b : a));
      const gap = d.x - me.pos.x;
      const contested = target && Math.abs(target.x - d.x) < 0.6 && this.rng() < 0.5;
      if (!contested) {
        if (Math.abs(gap) <= PICKUP.reach * 0.8) { out.catch = !this.last.catch; return this.finish(out); }
        out.moveX = gap > 0 ? 1 : -1;
        return this.finish(out);
      }
    }
    if (!target) return this.finish(out);

    const dx = target.x - me.pos.x;
    const dist = Math.abs(dx);
    const toward = dx >= 0 ? 1 : -1;
    // Dirt in the eyes (DIRT): no reads at all. Back off, and swing blindly if they sound close.
    if (me.blind > 0) {
      if (me.state.t === 'idle' && grounded(me)) {
        if (dist < 1.8 && !this.last.attackNormal && this.rng() < 0.05) out.attackNormal = true;
        else out.moveX = -toward * 0.7;
      }
      return this.finish(out);
    }
    const myMove = (k: AttackKind) => me.weapon.moves.find((m) => m.stance === me.stance && m.kind === k);
    const inRange = (k: AttackKind) => { const m = myMove(k); return !!m && dist <= moveReach(me.weapon, m); };
    const canAct = me.state.t === 'idle' && grounded(me);
    const swingId = `${target.startTick}:${target.x.toFixed(2)}`;

    // Dive kick in progress: jump, then Down + cut near the top of the jump.
    if (this.kickSeq >= 0) {
      this.kickSeq++;
      if (this.kickSeq === 1) { if (canAct && !this.last.jump) out.jump = true; else this.kickSeq = -1; return this.finish(out); }
      if (!grounded(me) && me.state.t === 'idle' && me.vy < 1) { out.moveY = -1; out.attackNormal = true; this.kickSeq = -1; this.last = out; return out; }
      if (this.kickSeq > 30 || grounded(me)) this.kickSeq = -1;
      return this.finish(out);
    }
    // Slide in progress: forward, release, forward (sprint), then Down while running.
    if (this.slideSeq >= 0) {
      const s = this.slideSeq++;
      if (me.state.t !== 'idle' || s > 12) { this.slideSeq = -1; return this.finish(out); }
      out.moveX = s === 1 ? 0 : toward;
      if (s >= 4 && me.sprint) { out.moveY = -1; this.slideSeq = -1; this.last = out; return out; }
      return this.finish(out);
    }
    // A dive kick is coming: catch the leg or cut it out of the air (if we read it).
    if (target.state === 'kick' && canAct && dist < 3.2 && !this.judged.has(`k${swingId}`)) {
      this.judged.add(`k${swingId}`);
      if (this.rng() < T.read) this.queued = this.rng() < T.parry ? 'catch' : 'dodge';
    }

    // Iai: putting the sword away (press Up at high, then hold it SHEATHE.hold frames).
    if (this.sheatheSeq >= 0) {
      const s = this.sheatheSeq++;
      const near = target.phase === 'startup' && dist < 2.6;
      if (me.sheathed || !canAct && s > 0 || near || s > SHEATHE.hold + 6 || me.stance !== 'high') { this.sheatheSeq = -1; }
      else { out.moveY = s === 0 && this.last.moveY !== 0 ? 0 : 1; if (s === 0 && this.last.moveY !== 0) this.sheatheSeq = 0; this.last = out; return out; }
    }
    const iai = this.style === 'iai' && w.rules.sheathe;
    const drawMove = (k: AttackKind) => me.weapon.moves.find((m) => m.stance === 'mid' && m.kind === k);
    const drawReach = (k: AttackKind) => { const m = drawMove(k); return m ? moveReach(me.weapon, m) : 0; };
    if (iai && me.sheathed && canAct && !this.queued) {
      // Hand on the hilt: the draw-cut is the answer to everything in reach; otherwise edge in.
      const k: AttackKind = this.rng() < 0.5 ? 'normal' : 'reverse';
      const swinging = target.phase === 'startup' && target.move && dist <= moveReach(target.weapon, target.move) + 0.3;
      if (swinging && !this.judged.has(swingId)) {
        this.judged.add(swingId);
        if (this.rng() < T.read) { if (dist <= drawReach(k) && this.rng() < T.parry) this.queued = k; else this.retreatUntil = w.tick + 12; }
      } else if (dist <= drawReach(k) && target.state !== 'attack' && w.tick >= this.nextThink) {
        this.nextThink = w.tick + T.thinkEvery;
        if (this.rng() < T.aggression * 1.5) this.queued = k;
      }
      this.desired = drawReach('normal') * 0.9;
    }

    // 0) A thrown blade is flying at us (seen `reaction` ticks after it left the hand): guard at its
    //    height if there's time to get there, else dodge.
    if (target?.state !== 'throw') this.sawWindup = false;
    if (canAct && w.rules.throws) {
      // The wind-up gives the height away: get into that guard before the blade arrives.
      if (target?.state === 'throw' && !this.sawWindup) {
        this.sawWindup = true;
        if (this.rng() < T.read) { this.guardStance = target.stance; this.holdUntil = w.tick + 40; this.queued = null; }
      }
      for (const p of w.projectiles) {
        const key = `p${p.id}`;
        if (p.team === me.team || (p.x - me.pos.x) * p.dir > 0 || this.judged.has(key) || Math.floor(p.id / 16) > w.tick - T.reaction) continue;
        this.judged.add(key);
        if (this.rng() >= T.read) continue;
        const eta = (Math.abs(p.x - me.pos.x) - 0.3) / (p.def.speed / 60);
        if (me.stance === p.stance || eta > w.rules.stanceFrames + 3) { this.guardStance = p.stance; this.holdUntil = w.tick + Math.ceil(eta) + 6; this.queued = null; }
        else this.queued = 'dodge';
      }
    }

    if (canAct && !this.queued) {
      // 1) An enemy swing is coming and we'd be in range of it: maybe react. The bot asks the sim
      //    which response works from here (counter-swing, hold guard, dodge, back off) and, if it
      //    reads the attack at all, picks the best one with probability `parry`.
      if (target.phase === 'startup' && target.move && dist <= moveReach(target.weapon, target.move) + 0.3 &&
          !this.judged.has(swingId)) {
        this.judged.add(swingId);
        if (this.rng() < T.read) {
          const delta = w.tick - target.startTick;
          const best = bestResponse(w.rules, me.weapon, me.stance, target.weapon, target.move, dist, delta, BOT_BACKSTEP.bySlot[this.id] ?? true);
          const pick: Response = this.rng() < T.parry ? best : this.rng() < 0.5 ? 'dodge' : 'back';
          if (pick === 'hold') this.holdUntil = w.tick + 18;
          else if (pick === 'backstep') this.stepSeq = 0;
          else if (pick === 'back') this.retreatUntil = w.tick + 12;
          else if (pick === 'brace') { this.queued = 'catch'; this.braceUntil = w.tick + 30; }
          else this.queued = pick;
        }
      }
      // 2) The enemy whiffed and is stuck in recovery: punish.
      else if (target.phase === 'recovery' && !this.judged.has(swingId)) {
        this.judged.add(swingId);
        const k: AttackKind = this.rng() < 0.5 ? 'normal' : 'reverse';
        if (inRange(k) && this.rng() < T.punish) this.queued = k;
      }
      // 3) Neutral game: pick a spacing and stance, sometimes commit to an attack.
      else if (w.tick >= this.nextThink) {
        this.nextThink = w.tick + T.thinkEvery;
        this.desired = weaponReach(me.weapon) * 0.85 + (this.rng() * 2 - 1) * T.spacingError;
        if (this.rng() < 0.25) this.wantStance = STANCES[Math.floor(this.rng() * STANCES.length)]!;
        const k: AttackKind = this.rng() < 0.5 ? 'normal' : 'reverse';
        const shoveable = w.rules.catches && dist <= SHOVE.reach && (target.state === 'idle' || target.state === 'catch') && !target.kneeling && legsOut(me) < 2;
        // Out of sword range: sometimes throw, at a height the target isn't guarding. The katana itself
        // (disarming) only rarely, once the wakizashi is gone.
        const throwable = w.rules.throws && !me.disarmed && dist > 2.6 && dist < 7 && (me.sidearm ? !!me.weapon.sidearm : !!me.weapon.throwable && this.rng() < 0.15);
        // Blades crossed (same mid or low stance, close): flick up or down to knock the sword away.
        const crossed = w.rules.stanceFlick && !me.disarmed && target.state === 'idle' && me.stance === target.stance && me.stance !== 'high' && dist <= 2.1;
        if (iai && !me.sheathed && !me.disarmed && dist > weaponReach(me.weapon) + 0.3 && target.state !== 'attack' && this.rng() < T.aggression * Bot.sheatheRate) {
          this.wantSheathe = true;
        }
        else if (crossed && this.rng() < T.aggression * Bot.flickRate) this.wantStance = this.rng() < 0.5 ? 'high' : me.stance === 'mid' ? 'low' : 'mid';
        else if (throwable && this.rng() < T.aggression * Bot.throwRate) {
          const open = STANCES.filter((s) => s !== target.stance);
          this.wantStance = open[Math.floor(this.rng() * open.length)] ?? 'mid';
          this.queued = 'throw';
        }
        else if (shoveable && this.rng() < T.aggression * 1.5) this.queued = 'shove';
        else if (w.rules.diveKick && dist > 1.9 && dist < 2.6 && target.state === 'idle' && legsOut(me) === 0 && this.rng() < T.aggression * Bot.kickRate) this.kickSeq = 0;
        else if (w.rules.slide && dist > 2.8 && dist < 4 && target.stance !== 'low' && target.state === 'idle' && legsOut(me) === 0 && this.rng() < T.aggression * Bot.slideRate) this.slideSeq = 0;
        else if (w.rules.dirtKick && dist > 1.0 && dist < 1.9 && target.state === 'idle' && legsOut(me) === 0 && this.rng() < T.aggression * Bot.dirtRate) this.queued = 'dirt';
        else if (inRange(k) && target.state !== 'attack' && this.rng() < T.aggression) this.queued = k;
        else if (this.rng() < T.mistake) this.queued = k;
        // Crowded: hop back out to our spacing instead of walking.
        else if ((BOT_BACKSTEP.bySlot[this.id] ?? true) && dist < this.desired - 0.5 && legsOut(me) === 0 && this.rng() < BOT_BACKSTEP.neutral) this.stepSeq = 0;
      }
    }

    // Movement: hold the preferred distance (or back off after a scare).
    if (canAct && w.tick < this.holdUntil) {                          // stand firm: let the guard block it
      if (this.guardStance && me.stance !== this.guardStance) out.moveY = STANCES.indexOf(this.guardStance) > STANCES.indexOf(me.stance) ? 1 : -1;
      return this.finish(out);
    }
    this.guardStance = null;
    if (canAct) {
      let mx = 0;
      if (w.tick < this.retreatUntil) mx = -toward;
      else if (dist > this.desired + 0.1) mx = toward;
      else if (dist < this.desired - 0.15) mx = -toward;
      out.moveX = mx * T.moveScale;

      if (me.sheathed) { /* any stance press would draw the sword */ }
      else if (me.crouching) out.moveY = 1;
      else if (me.stance !== this.wantStance && (!this.queued || this.queued === 'throw')) {
        out.moveY = STANCES.indexOf(this.wantStance) > STANCES.indexOf(me.stance) ? 1 : -1;
      }
    }

    // Iai: go to high, then start the sheathe (press + hold Up); give up if the enemy closes in.
    if (this.wantSheathe) {
      if (me.sheathed || me.disarmed || dist < weaponReach(me.weapon) * 0.8) this.wantSheathe = false;
      else if (canAct && me.stance === 'high' && me.stanceT === 0 && !me.crouching && this.sheatheSeq < 0) { this.wantSheathe = false; this.sheatheSeq = 0; }
      else this.wantStance = 'high';
    }
    // Back-step: a double tap away from the enemy.
    if (this.stepSeq >= 0) {
      out.moveX = this.stepSeq % 2 === 1 ? -toward : 0;   // release, tap, release, tap: both taps are fresh presses
      if (++this.stepSeq > 3) this.stepSeq = -1;
      return this.finish(out);
    }
    // Fire queued actions as fresh presses (a button held from last tick wouldn't register).
    if (this.queued && canAct) {
      if (this.queued === 'dodge') {
        // Stick released (held forward/back would roll or turn), except a chosen roll past a close enemy.
        if (!this.last.dodge) {
          const roll = w.rules.rollPast && target && Math.abs(target.x - me.pos.x) < 1.8 && (BOT_ROLL.override >= 0 ? BOT_ROLL.override : T.roll) > 0 && this.rng() < (BOT_ROLL.override >= 0 ? BOT_ROLL.override : T.roll);
          out.dodge = true; out.moveX = roll ? me.facing : 0; this.queued = null;
        }
      }
      else if (this.queued === 'throw') {
        // Wait until we're in the chosen stance, then the throw button (or Catch + Back under the old rule).
        if (me.stance === this.wantStance && me.stanceT === 0 && !this.last.catch && !this.last.throw) {
          if (w.rules.throwButton) out.throw = true; else { out.catch = true; out.moveX = -me.facing; }
          out.moveY = 0; this.queued = null;
        }
      }
      else if (this.queued === 'dirt') {
        if (!this.last.catch) { out.catch = true; out.moveX = 0; out.moveY = -1; this.queued = null; }
      }
      else if (this.queued === 'catch' || this.queued === 'shove') {
        if (!this.last.catch) { out.catch = true; out.moveX = this.queued === 'shove' ? me.facing : 0; this.queued = null; }
      }
      else if (this.queued === 'normal') { if (!this.last.attackNormal) { out.attackNormal = true; this.startCharge('normal', w); this.queued = null; } }
      else if (!this.last.attackReverse) { out.attackReverse = true; this.startCharge('reverse', w); this.queued = null; }
    }
    // Keep holding a charging attack's button until it's full (then let go: the cut goes).
    if (this.charging) {
      if (this.charging.left-- > 0 && (me.state.t === 'attack' || this.charging.fresh)) { this.charging.fresh = false; if (this.charging.kind === 'normal') out.attackNormal = true; else out.attackReverse = true; }
      else this.charging = null;
    }
    if (me.state.t === 'catch' && w.tick < this.braceUntil) out.catch = true;   // braced: keep holding
    if (this.judged.size > 32) this.judged.clear();
    return this.finish(out);
  }

  private startCharge(kind: AttackKind, w: World): void {
    const p = BOT_CHARGE.bySlot[this.id] ?? (BOT_CHARGE.override >= 0 ? BOT_CHARGE.override : this.tuning.charge);
    if (w.rules.chargedCuts && this.rng() < p) this.charging = { kind, left: 30, fresh: true };   // windup (~5) + full charge (18) + slack
  }

  private pickTarget(me: Fighter, seen: Seen[]): Seen | null {
    let best: Seen | null = null;
    for (const s of seen) {
      if (!s.alive || s.team === me.team) continue;
      const d = Math.abs(s.x - me.pos.x), bd = best ? Math.abs(best.x - me.pos.x) : Infinity;
      if (d < bd || (d === bd && (s.x - me.pos.x) * me.facing > 0)) best = s;   // a tie goes to the one in front, never by index
    }
    return best;
  }

  /** Stance changes need a fresh press too: never hold up/down two ticks in a row. */
  private finish(out: Intent): Intent {
    if (out.moveY !== 0 && this.last.moveY !== 0) out.moveY = 0;
    this.last = out;
    return out;
  }
}

/** Forget cached reaches and reactions (after frame data or feel constants change: the ?tune=1 panel). */
export function clearBotCaches(): void { reachCache.clear(); responseCache.clear(); }

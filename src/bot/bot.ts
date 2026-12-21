import type { FState, Fighter } from '../sim/fighter';
import { grounded, isAlive } from '../sim/fighter';
import type { AttackKind, Intent, MoveDef, Stance, WeaponDef } from '../sim/types';
import { NO_INTENT, STANCES } from '../sim/types';
import type { World } from '../sim/world';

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
}

const L1: BotTuning = {
  reaction: 40, thinkEvery: 40, aggression: 0.08, read: 0.05, parry: 0.1, punish: 0.05,
  spacingError: 0.7, mistake: 0.35, moveScale: 0.4,
};
const L9: BotTuning = {
  reaction: 9, thinkEvery: 5, aggression: 0.35, read: 0.9, parry: 0.45, punish: 0.95,
  spacingError: 0.06, mistake: 0.02, moveScale: 1,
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

/** How far in front of the fighter a move can reach, roughly (tip + lunge + a body radius). */
export function moveReach(m: MoveDef): number {
  return Math.max(m.from.tip.z, m.to.tip.z) + m.lunge + 0.15;
}
const weaponReach = (w: WeaponDef) => Math.max(...w.moves.map(moveReach));

type Phase = 'startup' | 'active' | 'recovery';
interface Seen {
  alive: boolean; team: number; x: number; stance: Stance; state: FState['t'];
  move: MoveDef | null; startTick: number; phase: Phase | null;
}

function observe(f: Fighter): Seen {
  const s = f.state;
  let phase: Phase | null = null;
  if (s.t === 'attack') {
    const m = s.move;
    phase = s.frame < m.startup ? 'startup' : s.frame < m.startup + m.active ? 'active' : 'recovery';
  }
  return {
    alive: isAlive(f), team: f.team, x: f.pos.x, stance: f.stance, state: s.t,
    move: s.t === 'attack' ? s.move : null, startTick: s.t === 'attack' ? s.startTick : -1, phase,
  };
}

const opposite = (k: AttackKind): AttackKind => (k === 'normal' ? 'reverse' : 'normal');

export class Bot {
  readonly tuning: BotTuning;
  private rng: () => number;
  private history: Seen[][] = [];
  private last: Intent = NO_INTENT;
  private nextThink = 0;
  private desired = 1.2;                    // preferred distance to the target
  private wantStance: Stance = 'mid';
  private queued: AttackKind | 'dodge' | null = null;
  private retreatUntil = -1;
  private judged = new Set<string>();       // enemy swings already reacted to / punished

  constructor(readonly id: number, readonly level: number, seed: number) {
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
    if (!target) return this.finish(out);

    const dx = target.x - me.pos.x;
    const dist = Math.abs(dx);
    const toward = dx >= 0 ? 1 : -1;
    const myMove = (k: AttackKind) => me.weapon.moves.find((m) => m.stance === me.stance && m.kind === k);
    const inRange = (k: AttackKind) => { const m = myMove(k); return !!m && dist <= moveReach(m); };
    const canAct = me.state.t === 'idle' && grounded(me);
    const swingId = `${target.startTick}:${target.x.toFixed(2)}`;

    if (canAct && !this.queued) {
      // 1) An enemy swing is coming and we'd be in range of it: maybe react.
      if (target.phase === 'startup' && target.move && dist <= moveReach(target.move) + 0.3 &&
          !this.judged.has(swingId)) {
        this.judged.add(swingId);
        if (this.rng() < T.read) {
          const r = this.rng();
          if (r < T.parry && me.stance === target.move.stance) this.queued = opposite(target.move.kind);
          else if (r < T.parry + 0.35) this.queued = 'dodge';
          else this.retreatUntil = w.tick + 12;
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
        if (inRange(k) && target.state !== 'attack' && this.rng() < T.aggression) this.queued = k;
        else if (this.rng() < T.mistake) this.queued = k;
      }
    }

    // Movement: hold the preferred distance (or back off after a scare).
    if (canAct) {
      let mx = 0;
      if (w.tick < this.retreatUntil) mx = -toward;
      else if (dist > this.desired + 0.1) mx = toward;
      else if (dist < this.desired - 0.15) mx = -toward;
      out.moveX = mx * T.moveScale;

      if (me.crouching) out.moveY = 1;
      else if (me.stance !== this.wantStance && !this.queued) {
        out.moveY = STANCES.indexOf(this.wantStance) > STANCES.indexOf(me.stance) ? 1 : -1;
      }
    }

    // Fire queued actions as fresh presses (a button held from last tick wouldn't register).
    if (this.queued && canAct) {
      if (this.queued === 'dodge') { if (!this.last.dodge) { out.dodge = true; this.queued = null; } }
      else if (this.queued === 'normal') { if (!this.last.attackNormal) { out.attackNormal = true; this.queued = null; } }
      else if (!this.last.attackReverse) { out.attackReverse = true; this.queued = null; }
    }
    if (this.judged.size > 32) this.judged.clear();
    return this.finish(out);
  }

  private pickTarget(me: Fighter, seen: Seen[]): Seen | null {
    let best: Seen | null = null;
    for (const s of seen) {
      if (!s.alive || s.team === me.team) continue;
      if (!best || Math.abs(s.x - me.pos.x) < Math.abs(best.x - me.pos.x)) best = s;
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

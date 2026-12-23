/**
 * The referee as teacher: when a technique is done TO a player, the hint line above their buttons
 * names it and says how to do it yourself (the first few times only, in Learning prompt mode).
 * Names match the side callouts, How to Play and the lessons, so players learn one vocabulary.
 * Render-free: main.ts feeds it world events and shows `line()` in the prompt hint.
 */
import type { SimEvent } from '../sim/combat';

export const TEACH = {
  perfectDefense: { name: 'PERFECT DEFENSE', how: 'answer a cut with the <b>other</b> cut (□ ↔ △) in the same stance' },
  perfectDodge: { name: 'PERFECT DODGE', how: '<b>○</b> just as their cut starts, then cut them while they\u2019re frozen' },
  catch: { name: 'CATCH', how: '<b>L1</b> in their stance just before the blade lands (later = riposte)' },
  shove: { name: 'SHOVE', how: '<b>L1 + forward</b> knocks down someone who\u2019s catching' },
  punish: { name: 'PUNISH', how: 'cut while they recover from a miss or stagger' },
  counter: { name: 'COUNTER', how: 'cut first while they wind up a slow cut' },
  flick: { name: 'FLICK', how: 'blades crossed? change stance (<b>↑/↓</b>) to knock their sword away' },
  charged: { name: 'CHARGED CUT', how: '<b>hold</b> □ or △ to charge: a full charge wins clashes and breaks catches' },
  diveKick: { name: 'DIVE KICK', how: 'jump (<b>✕</b>), then <b>↓ + cut</b> in the air' },
  bladeCatch: { name: 'SHIRAHA-DORI', how: 'no sword? <b>L1</b> at their cut\u2019s height takes the blade' },
  lock: { name: 'BLADE LOCK', how: 'mash <b>both cuts</b> faster than them' },
  iai: { name: 'IAI DRAW-CUT', how: 'at high stance press <b>↑</b> to sheathe; your next cut draws much faster (but no guard while sheathed)' },
  dirt: { name: 'DIRT KICK', how: '<b>↓ + L1</b> blinds them, but it\u2019s slow to recover and dishonourable' },
} as const;
export type TeachKey = keyof typeof TEACH;

/** Which technique (if any) this event did to `victim`. `was` = what the victim was doing the tick before. */
export function taught(e: SimEvent, victim: number, was?: string): TeachKey | null {
  switch (e.type) {
    case 'clash':
      if (e.perfect && e.by !== undefined && e.by !== victim && (e.a === victim || e.b === victim)) return 'perfectDefense';
      if (e.charged !== undefined && e.charged !== victim && (e.a === victim || e.b === victim)) return 'charged';
      return null;
    case 'evade': return e.attacker === victim ? 'perfectDodge' : null;
    case 'catch': return e.catcher !== victim ? (e.bare ? 'bladeCatch' : 'catch') : null;
    case 'shove': return e.shover !== victim ? 'shove' : null;
    case 'dirt': return e.target === victim ? 'dirt' : null;
    case 'kick': return !e.caught && e.target === victim ? 'diveKick' : null;
    case 'disarm': return e.flick !== undefined && e.fighter === victim ? 'flick' : null;
    case 'lockbreak': return !e.tie && e.loser === victim ? 'lock' : null;
    case 'hit': return e.defender !== victim || e.thrown ? null : e.draw && !e.fatal ? 'iai' : e.fatal ? null : was === 'windup' ? 'counter' : was === 'recovery' || was === 'stagger' ? 'punish' : null;
    default: return null;
  }
}

/** Seen counts persist (localStorage) so the referee stops explaining what you already know. */
export class Teacher {
  static readonly TIMES = 3;
  private seen: Partial<Record<TeachKey, number>> = {};
  private shown = new Map<number, { key: TeachKey; until: number }>();
  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null = null) {
    try { this.seen = JSON.parse(store?.getItem('chanbara.taught') ?? '{}') as typeof this.seen; } catch { this.seen = {}; }
  }
  /** A technique was done to fighter `victim` at time `now` (seconds). Returns true if it will be explained. */
  saw(key: TeachKey, victim: number, now: number): boolean {
    if ((this.seen[key] ?? 0) >= Teacher.TIMES) return false;
    this.seen[key] = (this.seen[key] ?? 0) + 1;
    try { this.store?.setItem('chanbara.taught', JSON.stringify(this.seen)); } catch { /* private mode */ }
    this.shown.set(victim, { key, until: now + 4 });
    return true;
  }
  /** The referee's line for this fighter right now, or null. */
  line(victim: number, now: number): string | null {
    const s = this.shown.get(victim);
    if (!s || now > s.until) return null;
    const t = TEACH[s.key];
    return `They used <b>${t.name}</b>: ${t.how}`;
  }
  /** Dev: show a line regardless of counts. */
  force(key: TeachKey, victim: number, now: number): void { this.shown.set(victim, { key, until: now + 4 }); }
  clear(): void { this.shown.clear(); }
}

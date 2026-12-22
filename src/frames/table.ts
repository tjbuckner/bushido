/**
 * Frame data and matchups, measured on the real sim (no renderer). Used by frames.html and
 * scripts/frames.ts. Every number here comes from running stepWorld, so it stays true as moves are
 * tuned.
 */
import { createDuel, stepWorld } from '../sim/world';
import { NO_INTENT, type Intent, type MoveDef, type Stance, type WeaponDef } from '../sim/types';
import { DEFAULT_RULES, type Ruleset } from '../sim/rules';
import { chargePoint } from '../sim/fighter';
import { moveReach } from '../bot/bot';

export interface MoveRow {
  move: MoveDef;
  total: number;
  clashFrom: number;     // first frame the blade can meet another (startup - parryWindow)
  chargeAt: number;      // frame a held cut waits on to charge
  reach: number;         // metres in front of the fighter (blade tip over active frames + lunge)
}

export function moveTable(weapon: WeaponDef, rules: Ruleset = DEFAULT_RULES): MoveRow[] {
  return weapon.moves.map((m) => ({
    move: m, total: m.startup + m.active + m.recovery,
    clashFrom: Math.max(0, m.startup - rules.parryWindow), chargeAt: chargePoint(m, rules),
    reach: moveReach(weapon, m),
  }));
}

/** Who came out ahead: 0 = A (row), 1 = B (column), -1 = nobody. */
export interface Outcome { winner: 0 | 1 | -1; how: string; tick: number }

const press = (m: MoveDef): Intent => ({ ...NO_INTENT, attackNormal: m.kind === 'normal', attackReverse: m.kind === 'reverse' });

/**
 * A presses `a` on tick 0, B presses `b` on tick `delayB` (negative: B first), `gap` metres apart.
 * With `b` null, B stands still in `guard` stance. Reports the first thing that decides the exchange.
 */
export function exchange(weapon: WeaponDef, a: MoveDef, b: MoveDef | null, gap: number, delayB: number,
  guard: Stance = 'mid', rules: Ruleset = DEFAULT_RULES): Outcome {
  const w = createDuel(weapon, weapon, gap, rules);
  const [fa, fb] = [w.fighters[0]!, w.fighters[1]!];
  fa.stance = fa.stanceFrom = a.stance;
  fb.stance = fb.stanceFrom = b ? b.stance : guard;
  const tA = delayB < 0 ? -delayB : 0, tB = delayB < 0 ? 0 : delayB;
  for (let t = 0; t < 150; t++) {
    stepWorld(w, [t === tA ? press(a) : NO_INTENT, b && t === tB ? press(b) : NO_INTENT]);
    // Both cut on the same tick: a trade (the worse wound loses).
    const hits = w.events.flatMap((e) => (e.type === 'hit' ? [e] : []));
    const word = (e: (typeof hits)[number]) => {
      const zone = e.zone === 'armL' || e.zone === 'armR' ? 'arm' : e.zone === 'legL' || e.zone === 'legR' ? 'leg' : e.zone;
      return e.fatal ? `kill (${zone})` : `${zone} cut`;
    };
    if (hits.length > 1 && hits[0]!.attacker !== hits[1]!.attacker) {
      const [h0, h1] = hits[0]!.attacker === 0 ? [hits[0]!, hits[1]!] : [hits[1]!, hits[0]!];
      const winner = h0.fatal === h1.fatal ? -1 : h0.fatal ? 0 : 1;
      return { winner, how: h0.fatal && h1.fatal ? 'double kill' : `trade: ${word(h0)} / ${word(h1)}`, tick: t };
    }
    if (hits[0]) return { winner: hits[0].attacker as 0 | 1, how: word(hits[0]), tick: t };
    for (const e of w.events) {
      if (e.type === 'clash') {
        if (e.block) return { winner: e.b as 0 | 1, how: 'blocked', tick: t };
        // Whoever is left staggered lost the clash; both recoiling is even.
        const sa = fa.state.t === 'stagger', sb = fb.state.t === 'stagger';
        const how = e.perfect ? 'perfect defense' : e.charged !== undefined ? 'charged clash' : 'clash';
        return { winner: sa === sb ? -1 : sa ? 1 : 0, how: sa === sb ? 'clash, even' : how, tick: t };
      }
      if (e.type === 'evade') return { winner: e.defender as 0 | 1, how: 'evaded', tick: t };
    }
  }
  return { winner: -1, how: 'whiff', tick: 150 };
}

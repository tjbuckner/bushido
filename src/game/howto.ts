/**
 * How to Play: a short attract-style video made of chapters, each a scripted replay on the real sim
 * (two "human" slots pressing buttons on cue). Timings for the hard moments (perfect dodge, Perfect
 * Defense, riposte) aren't hand-tuned: `findTiming` test-runs the chapter and picks the press frame
 * that really produces the event, so the video stays true when frame data changes.
 * Pure (no DOM): main.ts plays the chapters with ReplayPlayer and draws the captions.
 */
import { Match, INTRO_TICKS, type Side } from './match';
import type { ReplayData } from './replay';
import { packIntent } from '../net/rollback';
import { NO_INTENT, type Intent, type Stance } from '../sim/types';
import { DEFAULT_RULES } from '../sim/rules';
import type { SimEvent } from '../sim/combat';
import { MUSASHI } from '../render/characters';

export interface Press { t: number; slot: 0 | 1; i: Partial<Intent>; hold?: number }
export interface Chapter {
  title: string; jp: string;
  caption: string;                 // HTML-ish: [sq] [tri] [ci] [x] [l1] become button glyphs
  gap: number;                     // start distance, metres
  stances: [Stance, Stance];
  presses: Press[];                // t = ticks after the fight starts
  len: number;                     // ticks to show
  slow?: (e: SimEvent) => boolean; // slow motion around the first event matching this
}

const sideOf = (slot: 0 | 1, costume: number): Side => ({ name: slot === 0 ? 'YOU' : 'THEM', look: MUSASHI, costume, control: { kind: 'human', slot }, wins: 0 });

/** Builds the chapter's match: intro skipped, stances set. Returns it ready on fight tick 0. */
export function chapterMatch(ch: Chapter): Match {
  const m = new Match([sideOf(0, 0), sideOf(1, 1)], 9, 1, { ...DEFAULT_RULES, startGap: ch.gap });
  for (let t = 0; t < INTRO_TICKS; t++) m.step([NO_INTENT, NO_INTENT]);
  m.world.fighters.forEach((f, k) => { f.stance = f.stanceFrom = ch.stances[k]!; });
  m.phaseTick = 1000;   // long past the start of the fight: no BEGIN banner
  return m;
}

export function intentsAt(ch: Chapter, t: number): Intent[] {
  const out: Intent[] = [{ ...NO_INTENT }, { ...NO_INTENT }];
  for (const p of ch.presses) if (t >= p.t && t < p.t + (p.hold ?? 1)) Object.assign(out[p.slot]!, p.i);
  return out;
}

/** Runs the chapter headless; returns the tick of the first event matching `want` (or -1). */
export function firstEvent(ch: Chapter, want: (e: SimEvent) => boolean): number {
  const m = chapterMatch(ch);
  for (let t = 0; t < ch.len; t++) {
    m.step(intentsAt(ch, t));
    if (m.world.events.some(want)) return t;
  }
  return -1;
}

/** Tries press frames `from..to` for the press at index `k`; keeps the first that makes `want` happen. */
export function findTiming(ch: Chapter, k: number, from: number, to: number, want: (e: SimEvent) => boolean): Chapter {
  for (let t = from; t <= to; t++) {
    const presses = ch.presses.map((p, j) => (j === k ? { ...p, t } : p));
    const c = { ...ch, presses };
    if (firstEvent(c, want) >= 0) return c;
  }
  return ch;
}

/** The chapter as a replay: an empty intro, then the presses. main.ts fast-forwards the intro and sets
 *  the stances, exactly as chapterMatch does, so it plays out as the timing search saw it. */
export function chapterReplay(ch: Chapter): ReplayData {
  const inputs: number[] = Array.from({ length: INTRO_TICKS * 2 }, () => 0);   // the intro, skipped by the player
  for (let t = 0; t < ch.len; t++) for (const i of intentsAt(ch, t)) inputs.push(packIntent(i));
  return {
    v: 1, date: '', sides: [sideOf(0, 0), sideOf(1, 1)].map((s) => ({ name: s.name, look: s.look.id, costume: s.costume, control: s.control })) as ReplayData['sides'],
    firstTo: 9, seed: 1, rules: { ...DEFAULT_RULES, startGap: ch.gap }, structure: 'duel', slots: 2, inputs, analog: [], hashes: [],
  };
}

const fwd = 1;   // fighter 0 starts on the left: +x is toward the opponent
const back = -1;

export function chapters(): Chapter[] {
  const list: Chapter[] = [
    {
      title: 'MOVE & STANCE', jp: '構え', gap: 4.5, stances: ['mid', 'mid'], len: 200,
      caption: '<b>← →</b> walk &nbsp; <b>↑ ↓</b> change stance: high, mid, low. Your stance decides which cuts you have, and what your guard blocks.',
      presses: [{ t: 10, slot: 0, i: { moveX: fwd }, hold: 50 }, { t: 75, slot: 0, i: { moveY: 1 } }, { t: 115, slot: 0, i: { moveY: -1 } }, { t: 140, slot: 0, i: { moveY: -1 } }, { t: 180, slot: 0, i: { moveY: 1 } }],
    },
    {
      title: 'TWO CUTS PER STANCE', jp: '斬り', gap: 4.2, stances: ['mid', 'mid'], len: 230,
      caption: '[sq] a horizontal or diagonal cut &nbsp; [tri] a vertical cut or thrust. Three stances, six cuts. Out of reach they only cut air.',
      presses: [{ t: 10, slot: 0, i: { attackNormal: true } }, { t: 70, slot: 0, i: { attackReverse: true } }, { t: 130, slot: 0, i: { moveY: 1 } }, { t: 150, slot: 0, i: { attackNormal: true } }],
    },
    {
      title: 'ONE CUT KILLS', jp: '一撃', gap: 1.9, stances: ['high', 'mid'], len: 150,
      caption: 'No health bars. A clean cut to the head or body kills. Arms weaken your cuts or drop your sword; legs slow you down.',
      presses: [{ t: 20, slot: 0, i: { attackReverse: true } }],
      slow: (e) => e.type === 'hit' && e.fatal,
    },
    {
      title: 'PERFECT DODGE', jp: '見切り', gap: 1.7, stances: ['mid', 'mid'], len: 150,
      caption: '[ci] sidestep out of the line. Dodge at the last instant and the attacker freezes, wide open.',
      presses: [{ t: 20, slot: 1, i: { attackNormal: true } }, { t: 22, slot: 0, i: { dodge: true } }],
      slow: (e) => e.type === 'evade',
    },
    {
      title: 'PERFECT DEFENSE', jp: '受け流し', gap: 2.0, stances: ['mid', 'mid'], len: 150,
      caption: 'Same stance, the <i>opposite</i> cut, timed against theirs: their blade is knocked aside and they stagger.',
      presses: [{ t: 20, slot: 1, i: { attackNormal: true } }, { t: 24, slot: 0, i: { attackReverse: true } }],
      slow: (e) => e.type === 'clash' && e.perfect,
    },
    {
      title: 'CATCH & SHOVE', jp: '白刃取り', gap: 1.9, stances: ['mid', 'mid'], len: 160,
      caption: '[l1] catch a cut at your stance\'s height. Catch it late and you riposte. Forward + [l1] shoves: a shove beats a catch.',
      presses: [{ t: 20, slot: 1, i: { attackNormal: true } }, { t: 26, slot: 0, i: { catch: true } }],
      slow: (e) => e.type === 'catch',
    },
    {
      title: 'THROWS', jp: '投げ', gap: 4.5, stances: ['high', 'mid'], len: 120,
      caption: 'Back + [l1] throws at your stance\'s height: your wakizashi first, then your katana (and you fight bare-handed). A guard at that height bats it aside; a catch snatches it; a sidestep lets it pass.',
      presses: [{ t: 10, slot: 0, i: { catch: true, moveX: back } }],
      slow: (e) => e.type === 'hit' && !!e.thrown,
    },
    {
      title: 'FOOTWORK', jp: '足捌き', gap: 4.5, stances: ['mid', 'mid'], len: 200,
      caption: 'Double-tap back: a quick back-step out of reach. Double-tap forward: sprint in.',
      presses: [
        { t: 10, slot: 0, i: { moveX: back } }, { t: 13, slot: 0, i: { moveX: back } },
        { t: 70, slot: 0, i: { moveX: fwd } }, { t: 73, slot: 0, i: { moveX: fwd }, hold: 28 },
      ],
    },
    {
      title: 'CHARGED CUT', jp: '溜め', gap: 2.2, stances: ['mid', 'mid'], len: 170,
      caption: 'Hold a cut to charge it: the blade glints when full. A charged cut wins clashes and breaks catches, but you can be cut while you wait.',
      presses: [{ t: 10, slot: 0, i: { attackNormal: true }, hold: 26 }, { t: 20, slot: 1, i: { attackNormal: true } }],
      slow: (e) => e.type === 'clash',
    },
  ];
  // Let the sim find the frames that really make the big moments happen.
  return list.map((ch) => {
    if (ch.title === 'PERFECT DODGE') return findTiming(ch, 1, 10, 40, (e) => e.type === 'evade');
    if (ch.title === 'PERFECT DEFENSE') return findTiming(ch, 1, 20, 40, (e) => e.type === 'clash' && e.perfect);
    if (ch.title === 'CATCH & SHOVE') return findTiming(ch, 1, 20, 45, (e) => e.type === 'catch' && e.critical);
    if (ch.title === 'CHARGED CUT') return findTiming(ch, 1, 15, 60, (e) => e.type === 'clash' && e.charged === 0);
    return ch;
  });
}

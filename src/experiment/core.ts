/**
 * Design experiments: lots of bot-vs-bot rounds under rule variants, and the numbers that compare
 * them. Pure (no DOM, no fs): used by scripts/experiment.ts and the experiment dashboard page.
 */
import { Match, type RoundLog, type Side } from '../game/match';
import { MUSASHI } from '../render/characters';
import { DEFAULT_RULES, type Ruleset } from '../sim/rules';

export const ROUND_CAP = 60 * 45;            // 45 s without a kill = timeout

export const VARIANTS: Record<string, Ruleset> = {
  'current default':               DEFAULT_RULES,
  'dodge recovery only':           { ...DEFAULT_RULES, perfectDodge: false },
  'current + parry window 10':     { ...DEFAULT_RULES, parryWindow: 10 },
  'no catch / shove':              { ...DEFAULT_RULES, catches: false },
  'no knockback':                  { ...DEFAULT_RULES, knockback: false },
  'no leg wounds (BB2)':           { ...DEFAULT_RULES, legWounds: false },
  'crossing cuts exact (0)':       { ...DEFAULT_RULES, crossReach: 0 },
  'crossing reach 0.5':            { ...DEFAULT_RULES, crossReach: 0.5 },
  'instant stance change':         { ...DEFAULT_RULES, stanceFrames: 0 },
  'stance change 12f':             { ...DEFAULT_RULES, stanceFrames: 12 },
  'dead arms still block':         { ...DEFAULT_RULES, disabledLimbsPassThrough: false },
  'sword arm disarms (BB)':        { ...DEFAULT_RULES, swordArmSwitch: false },
  'no charged cuts':               { ...DEFAULT_RULES, chargedCuts: false },
  'no throws':                     { ...DEFAULT_RULES, throws: false },
  'throws pass through each other': { ...DEFAULT_RULES, throwClash: false },
  'no stance flick':               { ...DEFAULT_RULES, stanceFlick: false },
  'no dive kick or slide':         { ...DEFAULT_RULES, diveKick: false, slide: false },
  'HP-bar mode':                   { ...DEFAULT_RULES, hpMode: true },
  'hold to block':                 { ...DEFAULT_RULES, holdBlock: true },
  'no slide cut':                  { ...DEFAULT_RULES, slideCut: false },
};
export const MATCHUPS: [number, number][] = [[5, 5], [8, 8], [9, 5], [7, 3]];

export interface Row extends RoundLog { variant: string; levelA: number; levelB: number }

/** Play `rounds` rounds of each matchup under `rules`. */
export function runVariant(variant: string, rules: Ruleset, rounds: number, matchups = MATCHUPS, onMatchup?: (done: number) => void, stage = 'dojo'): Row[] {
  const rows: Row[] = [];
  matchups.forEach(([la, lb], k) => {
    const side = (name: string, level: number, costume: number): Side =>
      ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
    const m = new Match([side('A', la, 0), side('B', lb, 1)], 1e9, 1234, rules, 'duel', stage);
    while (m.log.length < rounds) {
      m.step([]);
      if (m.phase === 'fight' && m.roundTicks > ROUND_CAP) m.timeout();
    }
    for (const r of m.log.slice(0, rounds)) rows.push({ ...r, variant, levelA: la, levelB: lb });
    onMatchup?.(k + 1);
  });
  return rows;
}

export interface Summary {
  rounds: number;
  avgSecs: number; medianSecs: number;
  headKills: number; torsoKills: number;          // share of decided rounds
  armCuts: number; disarmRounds: number;           // per round / share of rounds
  clashes: number; perfects: number; blocks: number; evades: number; catches: number; shoves: number;   // per round
  throws: number; throwKills: number; deflects: number; flicks: number;   // per round
  doubleKills: number; timeouts: number;           // share of rounds
  skill95: number; skill73: number;                // share: L9 beats L5, L7 beats L3
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };
const share = (n: number, d: number) => (d ? n / d : 0);

export function summarize(rs: Row[]): Summary {
  const decided = rs.filter((r) => r.winner >= 0);
  const kz = (z: string) => decided.filter((r) => r.how === z).length;
  const skill = (a: number, b: number) => {
    const m = rs.filter((r) => r.levelA === a && r.levelB === b && r.winner >= 0);
    return share(m.filter((r) => r.winner === 0).length, m.length);
  };
  return {
    rounds: rs.length,
    avgSecs: avg(rs.map((r) => r.ticks / 60)), medianSecs: median(rs.map((r) => r.ticks / 60)),
    headKills: share(kz('head'), decided.length), torsoKills: share(kz('torso'), decided.length),
    armCuts: avg(rs.map((r) => (r.hits.armL ?? 0) + (r.hits.armR ?? 0))), disarmRounds: share(rs.filter((r) => r.disarms > 0).length, rs.length),
    clashes: avg(rs.map((r) => r.clashes)), perfects: avg(rs.map((r) => r.perfects)), blocks: avg(rs.map((r) => r.blocks)),
    evades: avg(rs.map((r) => r.evades)), catches: avg(rs.map((r) => r.catches)), shoves: avg(rs.map((r) => r.shoves)),
    throws: avg(rs.map((r) => r.throws)), throwKills: avg(rs.map((r) => r.throwKills)), deflects: avg(rs.map((r) => r.deflects)), flicks: avg(rs.map((r) => r.flicks)),
    doubleKills: share(rs.filter((r) => r.how === 'trade').length, rs.length), timeouts: share(rs.filter((r) => r.how === 'timeout').length, rs.length),
    skill95: skill(9, 5), skill73: skill(7, 3),
  };
}

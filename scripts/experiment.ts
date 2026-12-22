/**
 * Design experiments: play lots of bot-vs-bot rounds under different rule variants and compare.
 *   npm run experiment            (default: 200 rounds per matchup per variant)
 *   npm run experiment -- 500     (more rounds)
 * Writes logs/experiment-<time>.csv (one row per round) and .json, and prints a summary.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Match } from '../src/game/match';
import type { RoundLog, Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';
import type { Ruleset } from '../src/sim/rules';

const ROUNDS = Number(process.argv[2] ?? 200);
const ROUND_CAP = 60 * 45;            // 45 s without a kill = timeout

const OLD_DODGE = { dodgeRecovery: 0, perfectDodge: false };
const VARIANTS: Record<string, Ruleset> = {
  // 'previous default (free dodge)': { ...DEFAULT_RULES, ...OLD_DODGE },
  'dodge recovery only':           { ...DEFAULT_RULES, perfectDodge: false },
  'current default':               DEFAULT_RULES,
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
};
const MATCHUPS: [number, number][] = [[5, 5], [8, 8], [9, 5], [7, 3]];

interface Row extends RoundLog { variant: string; levelA: number; levelB: number }
const rows: Row[] = [];

for (const [variant, rules] of Object.entries(VARIANTS)) {
  for (const [la, lb] of MATCHUPS) {
    const side = (name: string, level: number, costume: number): Side =>
      ({ name, look: MUSASHI, costume, control: { kind: 'bot', level }, wins: 0 });
    const m = new Match([side('A', la, 0), side('B', lb, 1)], 1e9, 1234, rules);
    while (m.log.length < ROUNDS) {
      m.step([]);
      if (m.phase === 'fight' && m.roundTicks > ROUND_CAP) m.timeout();
    }
    for (const r of m.log.slice(0, ROUNDS)) rows.push({ ...r, variant, levelA: la, levelB: lb });
  }
}

// ---- write logs ----------------------------------------------------------------------------
mkdirSync('logs', { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const zones = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const;
const header = ['variant', 'levelA', 'levelB', 'round', 'winner', 'seconds', 'how', ...zones.map((z) => `hits_${z}`), 'clashes', 'perfects', 'blocks', 'disarms'];
const csv = [header.join(',')].concat(rows.map((r) => [
  JSON.stringify(r.variant), r.levelA, r.levelB, r.round, r.winner, (r.ticks / 60).toFixed(2), r.how,
  ...zones.map((z) => r.hits[z] ?? 0), r.clashes, r.perfects, r.blocks, r.disarms,
].join(',')));
writeFileSync(`logs/experiment-${stamp}.csv`, csv.join('\n'));
writeFileSync(`logs/experiment-${stamp}.json`, JSON.stringify({ rounds: ROUNDS, variants: VARIANTS, rows }, null, 1));

// ---- summary ---------------------------------------------------------------------------------
const pct = (n: number, d: number) => `${d ? Math.round((100 * n) / d) : 0}%`.padStart(4);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0; };

console.log(`${ROUNDS} rounds per matchup · matchups ${MATCHUPS.map(([a, b]) => `L${a}vL${b}`).join(' ')}\n`);
for (const variant of Object.keys(VARIANTS)) {
  const rs = rows.filter((r) => r.variant === variant);
  const decided = rs.filter((r) => r.winner >= 0);
  const secs = rs.map((r) => r.ticks / 60);
  const kz = (z: string) => decided.filter((r) => r.how === z).length;
  const armHits = rs.map((r) => (r.hits.armL ?? 0) + (r.hits.armR ?? 0));
  const skill = (a: number, b: number) => {
    const m = rs.filter((r) => r.levelA === a && r.levelB === b && r.winner >= 0);
    return pct(m.filter((r) => r.winner === 0).length, m.length);
  };
  console.log(`== ${variant}`);
  console.log(`  round length     avg ${avg(secs).toFixed(1)}s  median ${median(secs).toFixed(1)}s`);
  console.log(`  killing cut      head ${pct(kz('head'), decided.length)}  torso ${pct(kz('torso'), decided.length)}`);
  console.log(`  arm cuts/round   ${avg(armHits).toFixed(2)}   rounds with a disarm ${pct(rs.filter((r) => r.disarms > 0).length, rs.length)}`);
  console.log(`  clashes/round    ${avg(rs.map((r) => r.clashes)).toFixed(2)}  perfect defenses ${avg(rs.map((r) => r.perfects)).toFixed(2)}  guard blocks ${avg(rs.map((r) => r.blocks)).toFixed(2)}  perfect dodges ${avg(rs.map((r) => r.evades)).toFixed(2)}  catches ${avg(rs.map((r) => r.catches)).toFixed(2)}  shoves ${avg(rs.map((r) => r.shoves)).toFixed(2)}`);
  console.log(`  double kills ${pct(rs.filter((r) => r.how === 'trade').length, rs.length)}   timeouts ${pct(rs.filter((r) => r.how === 'timeout').length, rs.length)}`);
  console.log(`  skill shows?     L9 beats L5 ${skill(9, 5)}   L7 beats L3 ${skill(7, 3)}\n`);
}
console.log(`logs/experiment-${stamp}.csv`);

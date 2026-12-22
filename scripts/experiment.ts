/**
 * Design experiments: play lots of bot-vs-bot rounds under different rule variants and compare.
 *   npm run experiment            (default: 200 rounds per matchup per variant)
 *   npm run experiment -- 500     (more rounds)
 * Writes logs/experiment-<time>.csv (one row per round) and .json, and prints a summary.
 * Variants and the summary live in src/experiment/core.ts (shared with experiment.html).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { MATCHUPS, VARIANTS, runVariant, summarize, type Row } from '../src/experiment/core';

const ROUNDS = Number(process.argv[2] ?? 200);
const rows: Row[] = [];
for (const [variant, rules] of Object.entries(VARIANTS)) rows.push(...runVariant(variant, rules, ROUNDS));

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
const pct = (x: number) => `${Math.round(100 * x)}%`.padStart(4);
console.log(`${ROUNDS} rounds per matchup · matchups ${MATCHUPS.map(([a, b]) => `L${a}vL${b}`).join(' ')}\n`);
for (const variant of Object.keys(VARIANTS)) {
  const s = summarize(rows.filter((r) => r.variant === variant));
  console.log(`== ${variant}`);
  console.log(`  round length     avg ${s.avgSecs.toFixed(1)}s  median ${s.medianSecs.toFixed(1)}s`);
  console.log(`  killing cut      head ${pct(s.headKills)}  torso ${pct(s.torsoKills)}`);
  console.log(`  arm cuts/round   ${s.armCuts.toFixed(2)}   rounds with a disarm ${pct(s.disarmRounds)}`);
  console.log(`  clashes/round    ${s.clashes.toFixed(2)}  perfect defenses ${s.perfects.toFixed(2)}  guard blocks ${s.blocks.toFixed(2)}  perfect dodges ${s.evades.toFixed(2)}  catches ${s.catches.toFixed(2)}  shoves ${s.shoves.toFixed(2)}`);
  console.log(`  throws/round     ${s.throws.toFixed(2)}  throw kills ${s.throwKills.toFixed(2)}  stopped ${s.deflects.toFixed(2)}  flicks ${s.flicks.toFixed(2)}`);
  console.log(`  double kills ${pct(s.doubleKills)}   timeouts ${pct(s.timeouts)}`);
  console.log(`  skill shows?     L9 beats L5 ${pct(s.skill95)}   L7 beats L3 ${pct(s.skill73)}\n`);
}
console.log(`logs/experiment-${stamp}.csv`);

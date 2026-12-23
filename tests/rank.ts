// Victory titles (src/game/rank.ts): each log picks the expected title.
import { rankOf } from '../src/game/rank';
import type { RoundLog } from '../src/game/match';

const r = (winner: number, how: string, extra: Partial<RoundLog> = {}): RoundLog => ({ round: 1, winner, ticks: 600, how, hits: { torso: 1 }, clashes: 0, perfects: 0, blocks: 0, evades: 0, catches: 0, shoves: 0, throws: 0, throwKills: 0, deflects: 0, flicks: 0, disarms: 0, ...extra });
let fail = 0;
const expect = (name: string, log: RoundLog[], want: string | null, structure = 'duel') => {
  const got = rankOf(log, 0, structure)?.name ?? null;
  console.log(`${got === want ? 'PASS' : 'FAIL'}  ${name}: ${got}`);
  if (got !== want) fail++;
};
expect('one cut each', [r(0, 'torso'), r(0, 'head')], 'ONE CUT EACH');
expect('untouched, several cuts', [r(0, 'torso', { hits: { armL: 1, torso: 1 } }), r(0, 'torso')], 'UNTOUCHED');
expect('thrown blade', [r(1, 'torso'), r(0, 'torso', { throwKills: 1 })], 'FLYING BLADE');
expect('head hunter', [r(1, 'torso'), r(0, 'head'), r(0, 'head')], 'HEAD HUNTER');
expect('foresight', [r(1, 'torso'), r(0, 'torso', { evades: 3 })], 'FORESIGHT');
expect('gale', [r(1, 'torso', { ticks: 2000 }), r(0, 'torso', { ticks: 200 }), r(0, 'legL', { ticks: 250 }), r(0, 'torso', { ticks: 100 })], 'GALE');
expect('hard won', [r(1, 'torso'), r(0, 'torso'), r(0, 'armL')], 'HARD WON');
expect('no wins = no title', [r(1, 'torso')], null);
process.exit(fail ? 1 : 0);

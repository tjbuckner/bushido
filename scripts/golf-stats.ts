/**
 * How hard is each hole? A bot that picks good shots but misses like a person (aim and power errors)
 * plays every hole many times. Prints average strokes vs par, hole-in-one and pick-up rates, the
 * spread, and whether an ace is possible at all from the tee (a dense search).
 *   npx tsx scripts/golf-stats.ts [rounds=40] [aimErrorDeg=2.5] [powerError=0.06] [test] [hole=1,4] [file=a.json,b.json]
 * Real play: the golf page also logs every finished hole (localStorage 'chanbara.golf.log', and
 * logs/golf/ on the dev server); this script merges those in when it finds them.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { COURSE, TEST_HOLES } from '../src/golf/holes';
import { fromWater, simulateShot, type Hole, type Vec2 } from '../src/golf/physics';
import { bestShot, distanceField, ringDirs } from '../src/golf/plan';
import { MAX_STROKES } from '../src/golf/round';
import { fromFile, type HoleFile } from '../src/golf/holefile';

const args = process.argv.slice(2).filter((a) => !a.includes('=') && a !== 'test');
const ROUNDS = Number(args[0] ?? 40), AIM = (Number(args[1] ?? 2.5) * Math.PI) / 180, POW = Number(args[2] ?? 0.06);
const only = process.argv.find((a) => a.startsWith('hole='))?.slice(5).split(',').map(Number);   // hole=1,4: just those (1-based)
const files = process.argv.find((a) => a.startsWith('file='))?.slice(5).split(',');   // file=a.json,b.json: hole files instead of the course (mockups)
const HOLES = files ? files.map((f) => fromFile(JSON.parse(readFileSync(f, 'utf8')) as HoleFile)) : (process.argv.includes('test') ? TEST_HOLES : COURSE).filter((_, k) => !only || only.includes(k + 1));
let seed = 12345;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

function play(h: Hole, dist: (p: Vec2) => number, dirs: Vec2[]): { strokes: number; water: number } {
  let pos = { ...h.tee }, tick = 0, strokes = 0, water = 0;
  while (strokes < MAX_STROKES) {
    const s = bestShot(h, pos, tick, dist, dirs, 12);
    const a = Math.atan2(s.dir.x, s.dir.z) + gauss() * AIM;
    const power = Math.max(0.02, Math.min(1, s.power * (1 + gauss() * POW)));
    const r = simulateShot(h, pos, { x: Math.sin(a), z: Math.cos(a) }, power, 240 * 30, tick);
    strokes++; tick += r.steps + 240 * 3;   // a few seconds between putts
    if (r.ball.state === 'sunk') return { strokes, water };
    if (r.ball.state === 'water') { water++; strokes++; fromWater(r.ball); }
    pos = { ...r.ball.pos };
  }
  return { strokes: MAX_STROKES, water };
}

/** Is there any hole-in-one from the tee? 720 directions x 60 powers, at a few moments of the hole clock. */
function aceLines(h: Hole): number {
  let n = 0;
  for (const tick of [0, 120, 240, 360]) for (const dir of ringDirs(720)) for (let i = 1; i <= 60; i++) if (simulateShot(h, h.tee, dir, i / 60, 240 * 30, tick).ball.state === 'sunk') n++;
  return n;
}

// Real play logged by the page (dev server): logs/golf/*.json = { hole, name, par, strokes }[]
const real = new Map<string, number[]>();
const dir = resolve(import.meta.dirname, '../logs/golf');
if (existsSync(dir)) for (const f of readdirSync(dir)) {
  try { for (const r of JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as { name: string; strokes: number }[]) { const a = real.get(r.name) ?? []; a.push(r.strokes); real.set(r.name, a); } } catch { /* skip */ }
}

console.log(`${ROUNDS} rounds per hole, aim error ±${(AIM * 180 / Math.PI).toFixed(1)}°, power error ±${Math.round(POW * 100)}% (1 sigma)\n`);
console.log('hole                 par   avg   ±par  ace%  pickup%  water/rd  spread        ace lines  | real play');
let total = 0, parSum = 0;
for (const [k, h] of HOLES.entries()) {
  const dist = distanceField(h), dirs = ringDirs(48);
  const res = Array.from({ length: ROUNDS }, () => play(h, dist, dirs));
  const st = res.map((r) => r.strokes), avg = st.reduce((a, b) => a + b, 0) / st.length;
  const spread = Array.from({ length: MAX_STROKES }, (_, i) => st.filter((s) => s === i + 1).length);
  const r = real.get(h.name);
  total += avg; parSum += h.par;
  console.log(`${String(k + 1).padStart(2)} ${h.name.padEnd(18)} ${String(h.par).padStart(3)}  ${avg.toFixed(2).padStart(5)}  ${(avg - h.par >= 0 ? '+' : '') + (avg - h.par).toFixed(2)}  ${(spread[0]! / ROUNDS * 100).toFixed(0).padStart(4)}  ${(spread[MAX_STROKES - 1]! / ROUNDS * 100).toFixed(0).padStart(7)}  ${(res.reduce((a, b) => a + b.water, 0) / ROUNDS).toFixed(2).padStart(8)}  ${spread.join(' ').padEnd(16)} ${String(aceLines(h)).padStart(6)}  | ${r ? `${r.length} plays, avg ${(r.reduce((a, b) => a + b, 0) / r.length).toFixed(2)}` : '-'}`);
}
console.log(`\ncourse: par ${parSum}, bot average ${total.toFixed(1)}`);

/**
 * How much planted feet skate along the floor in bot-vs-bot fights, with and without foot locking
 * (src/render/footlock.ts). Prints metres of slide per minute of fighting, and steps per minute.
 *   npx tsx scripts/footlock-stats.ts [minutes]
 */
import { Match, type Side } from '../src/game/match';
import { MUSASHI } from '../src/render/characters';
import { jointsOf } from '../src/sim/combat';
import { FOOT, lockFeet, newFootLock } from '../src/render/footlock';
if (process.env.STEP) FOOT.step = Number(process.env.STEP);

const minutes = Number(process.argv[2] ?? 3);
const side = (name: string, costume: number): Side => ({ name, look: MUSASHI, costume, control: { kind: 'bot', level: 7 }, wins: 0 });
const m = new Match([side('A', 0), side('B', 1)], 1e9, 99);
const locks = [newFootLock(), newFootLock()];
const prev: Record<string, { x: number; y: number } | null> = {};
const lastX: number[] = [];
let rawSlide = 0, lockSlide = 0, steps = 0, ticks = 0, dev = 0, devN = 0;
const GROUND = 0.07;
for (let t = 0; t < minutes * 3600; t++) {
  m.step([]);
  if (m.phase !== 'fight') { for (const k in prev) prev[k] = null; continue; }
  ticks++;
  m.world.fighters.forEach((f, i) => {
    const raw = jointsOf(f);
    // Walking (idle and moving) has its own footwork in the renderer, which turns the lock off.
    const walking = f.state.t === 'idle' && Math.abs(f.pos.x - (lastX[i] ?? f.pos.x)) > 1e-4;
    lastX[i] = f.pos.x;
    const active = f.state.t !== 'dead' && f.pos.y <= 0 && !walking;
    const before = [locks[i]!.L.t, locks[i]!.R.t];
    const locked = lockFeet(locks[i]!, jointsOf(f), f.pos.x, f.facing, 1 / 60, active);
    if (locks[i]!.L.t < 1 && before[0]! >= 1) steps++;
    if (locks[i]!.R.t < 1 && before[1]! >= 1) steps++;
    for (const [tag, j] of [['raw', raw], ['lock', locked]] as const) {
      for (const s of ['L', 'R'] as const) {
        const foot = s === 'L' ? j.footL : j.footR;
        const key = `${tag}${i}${s}`, wx = f.pos.x + foot.z * f.facing, p = prev[key];
        if (p && p.y < GROUND && foot.y < GROUND && active) {
          const d = Math.abs(wx - p.x);
          if (tag === 'raw') rawSlide += d; else lockSlide += d;
        }
        prev[key] = { x: wx, y: foot.y };
        if (tag === 'lock' && active) { const r = s === 'L' ? raw.footL : raw.footR; dev += Math.abs(foot.z - r.z); devN++; }
      }
    }
  });
}
const perMin = (v: number) => (v / (ticks / 3600)).toFixed(2);
console.log(`fighting ${(ticks / 3600).toFixed(1)} min: planted-foot slide raw ${perMin(rawSlide)} m/min, locked ${perMin(lockSlide)} m/min (steps excluded: lifted feet don't count), steps ${perMin(steps)}/min, mean foot offset from pose ${(100 * dev / Math.max(1, devN)).toFixed(1)} cm`);

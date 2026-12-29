// Samurai mini-golf ball physics: stays in bounds, holes are makeable, ground types do what they say.
import { simulateShot, BALL, type Hole } from '../src/golf/physics';
import { HOLES } from '../src/golf/holes';

let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails++; };
const bounds = (h: Hole) => {
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
// Directions on a fan (unit vectors from a table, no trig needed for the test either).
const dirs: { x: number; z: number }[] = [];
for (let k = -40; k <= 40; k++) { const x = k / 40; dirs.push({ x, z: Math.sqrt(Math.max(0, 1 - x * x)) || 0.001 }); }
const powers = Array.from({ length: 20 }, (_, i) => (i + 1) / 20);

for (const h of HOLES) {
  const bb = bounds(h);
  let escaped = 0, stuck = 0, sunk = 0, two = false;
  for (const d of dirs) for (const p of powers) {
    const r = simulateShot(h, h.tee, d, p);
    const b = r.ball;
    if (b.pos.x < bb.x0 - 0.01 || b.pos.x > bb.x1 + 0.01 || b.pos.z < bb.z0 - 0.01 || b.pos.z > bb.z1 + 0.01) escaped++;
    if (b.state === 'rolling') stuck++;
    if (b.state === 'sunk') sunk++;
  }
  // Can it be holed in par? Try a second shot from a few good first-shot spots.
  for (const d of dirs) for (const p of powers) {
    if (two) break;
    const first = simulateShot(h, h.tee, d, p).ball;
    if (first.state === 'sunk') { two = true; break; }
    if (first.state !== 'stopped') continue;
    const to = { x: h.cup.x - first.pos.x, z: h.cup.z - first.pos.z };
    for (let q = 1; q <= 40 && !two; q++) if (simulateShot(h, first.pos, to, q / 40).ball.state === 'sunk') two = true;
  }
  check(escaped === 0, `${h.name}: no shot leaves the walls (${escaped} of ${dirs.length * powers.length} did)`);
  check(stuck === 0, `${h.name}: every shot comes to rest within 30 s`);
  check(two, `${h.name}: makeable in 2 (${sunk} holes-in-one on the fan)`);
}

// Ground types, on the test hole.
const t = HOLES[1]!;
const soft = simulateShot(t, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.3).ball;
check(soft.pos.z < 2.2, `a soft putt up the ramp rolls back down (ended at z ${soft.pos.z.toFixed(2)})`);
const wet = simulateShot(t, { x: 0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball;
check(wet.state === 'water', 'a putt into the pond is lost in the water');
const sandy = simulateShot(t, { x: -0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball, plain = simulateShot(HOLES[0]!, { x: 0, z: 0 }, { x: 0, z: 1 }, 0.4).ball;
check(sandy.pos.z - 3.8 < plain.pos.z - 0, `sand stops the ball sooner (${(sandy.pos.z - 3.8).toFixed(2)} m vs ${plain.pos.z.toFixed(2)} m on felt)`);
const fast = simulateShot({ ...t, zones: [] }, { x: t.cup.x, z: t.cup.z - 2 }, { x: 0, z: 1 }, 1).ball;
check(fast.state !== 'sunk', `a full-power ball lips out over the cup (sink speed ${BALL.sinkSpeed} m/s)`);
const a = JSON.stringify(simulateShot(t, t.tee, { x: 0.2, z: 1 }, 0.83)), b = JSON.stringify(simulateShot(t, t.tee, { x: 0.2, z: 1 }, 0.83));
check(a === b, 'the same shot always ends in the same place');

if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log('golf: all passed');

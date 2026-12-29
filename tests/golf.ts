// Samurai mini-golf: balls stay in bounds and stop, every course hole can be made in par, ground types and the wheel work.
import { simulateShot, gateClosed, BALL, type Hole, type Vec2 } from '../src/golf/physics';
import { COURSE, TEST_HOLES } from '../src/golf/holes';

let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails++; };
const bounds = (h: Hole) => {
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
// Directions all the way round (unit vectors from points on a square: no trig needed).
const ring: Vec2[] = [];
for (let k = 0; k < 48; k++) {
  const t = (k / 48) * 8, s = t % 2 - 1;
  const p = t < 2 ? { x: 1, z: s } : t < 4 ? { x: -s, z: 1 } : t < 6 ? { x: -1, z: -s } : { x: s, z: -1 };
  const l = Math.sqrt(p.x * p.x + p.z * p.z); ring.push({ x: p.x / l, z: p.z / l });
}
const fan: Vec2[] = [];
for (let k = -40; k <= 40; k++) { const x = k / 40; fan.push({ x, z: Math.sqrt(Math.max(0, 1 - x * x)) || 0.001 }); }

/** Even-odd inside test over all walls (inner loops such as towers and the boat count as outside). */
function inside(h: Hole, p: Vec2): boolean {
  let n = false;
  for (const { a, b } of h.walls) if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) / (b.z - a.z)) * (b.x - a.x)) n = !n;
  return n;
}
/** Walking distance to the cup on a 10 cm grid, around walls, posts and water: the search's sense of "closer". */
function distanceField(h: Hole): (p: Vec2) => number {
  const bb = bounds(h), G = 0.1, nx = Math.ceil((bb.x1 - bb.x0) / G), nz = Math.ceil((bb.z1 - bb.z0) / G);
  const at = (i: number, j: number) => ({ x: bb.x0 + (i + 0.5) * G, z: bb.z0 + (j + 0.5) * G });
  const segD = (p: Vec2, a: Vec2, b: Vec2) => { const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1))); const dx = p.x - a.x - ex * t, dz = p.z - a.z - ez * t; return Math.sqrt(dx * dx + dz * dz); };
  const open = (p: Vec2) => inside(h, p) && !h.zones.some((z) => z.water && p.x >= Math.min(z.x0, z.x1) && p.x <= Math.max(z.x0, z.x1) && p.z >= Math.min(z.z0, z.z1) && p.z <= Math.max(z.z0, z.z1))
    && h.walls.every((w) => segD(p, w.a, w.b) > BALL.r * 0.8) && h.posts.every((q) => Math.sqrt((p.x - q.at.x) ** 2 + (p.z - q.at.z) ** 2) > q.r + BALL.r * 0.8);
  const d = new Float64Array(nx * nz).fill(Infinity), ok = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) ok[i * nz + j] = open(at(i, j)) ? 1 : 0;
  const ci = Math.floor((h.cup.x - bb.x0) / G), cj = Math.floor((h.cup.z - bb.z0) / G);
  let q: number[] = [ci * nz + cj];
  d[ci * nz + cj] = 0;
  while (q.length) {
    const next: number[] = [];
    for (const c of q) {
      const i = Math.floor(c / nz), j = c % nz;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const a = i + di, b = j + dj, n = a * nz + b;
        if (a < 0 || b < 0 || a >= nx || b >= nz || !ok[n] || d[n]! <= d[c]! + G) continue;
        d[n] = d[c]! + G; next.push(n);
      }
    }
    q = next;
  }
  return (p) => { const i = Math.floor((p.x - bb.x0) / G), j = Math.floor((p.z - bb.z0) / G); return i < 0 || j < 0 || i >= nx || j >= nz ? Infinity : d[i * nz + j]!; };
}
/** Can a good player make par? A small beam search: each stroke, try shots all round, keep the few that end closest. */
function bestScore(h: Hole): number | null {
  const dist = distanceField(h);
  const powers = Array.from({ length: 12 }, (_, i) => (i + 1) / 12);
  let beam: Vec2[] = [h.tee];
  for (let stroke = 1; stroke <= h.par; stroke++) {
    const ends: { p: Vec2; d: number }[] = [];
    for (const from of beam) for (const dir of ring) for (const pw of powers) {
      const b = simulateShot(h, from, dir, pw).ball;
      if (b.state === 'sunk') return stroke;
      if (b.state === 'stopped') ends.push({ p: b.pos, d: dist(b.pos) });
    }
    ends.sort((a, b) => a.d - b.d);
    beam = [];
    for (const e of ends) { if (beam.length >= 5) break; if (beam.every((p) => Math.abs(p.x - e.p.x) + Math.abs(p.z - e.p.z) > 0.3)) beam.push(e.p); }
  }
  return null;
}

for (const h of [...COURSE, ...TEST_HOLES]) {
  const bb = bounds(h);
  let escaped = 0, stuck = 0;
  for (const d of fan) for (let i = 1; i <= 20; i++) {
    const b = simulateShot(h, h.tee, d, i / 20).ball;
    if (b.pos.x < bb.x0 - 0.01 || b.pos.x > bb.x1 + 0.01 || b.pos.z < bb.z0 - 0.01 || b.pos.z > bb.z1 + 0.01) escaped++;
    if (b.state === 'rolling') stuck++;
  }
  check(escaped === 0, `${h.name}: no shot leaves the course (${escaped} did)`);
  check(stuck === 0, `${h.name}: every shot comes to rest within 30 s`);
}
for (const h of COURSE) {
  const s = bestScore(h);
  check(s !== null, `${h.name} (par ${h.par}): makeable in par (best found: ${s ?? 'over par'})`);
}

// Ground types, on the test hole.
const t = TEST_HOLES[1]!;
const soft = simulateShot(t, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.3).ball;
check(soft.pos.z < 2.2, `a soft putt up the ramp rolls back down (ended at z ${soft.pos.z.toFixed(2)})`);
check(simulateShot(t, { x: 0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball.state === 'water', 'a putt into the pond is lost in the water');
const sandy = simulateShot(t, { x: -0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball, plain = simulateShot(TEST_HOLES[0]!, { x: 0, z: 0 }, { x: 0, z: 1 }, 0.4).ball;
check(sandy.pos.z - 3.8 < plain.pos.z, `sand stops the ball sooner (${(sandy.pos.z - 3.8).toFixed(2)} m vs ${plain.pos.z.toFixed(2)} m on felt)`);
check(simulateShot({ ...t, zones: [] }, { x: t.cup.x, z: t.cup.z - 2 }, { x: 0, z: 1 }, 1).ball.state !== 'sunk', `a full-power ball lips out over the cup (sink speed ${BALL.sinkSpeed} m/s)`);
check(JSON.stringify(simulateShot(t, t.tee, { x: 0.2, z: 1 }, 0.83)) === JSON.stringify(simulateShot(t, t.tee, { x: 0.2, z: 1 }, 0.83)), 'the same shot always ends in the same place');
// The water wheel: blocks the channel when a paddle is down, lets the ball through when it isn't.
const wh = COURSE.find((h) => h.gates?.length)!, g = wh.gates![0]!;
const shut = Array.from({ length: g.period }, (_, k) => k).find((k) => gateClosed(g, k) && gateClosed(g, k + 120))!;
const open = Array.from({ length: g.period }, (_, k) => k).find((k) => !gateClosed(g, k) && !gateClosed(g, k + 200))!;
const blocked = simulateShot(wh, { x: 0, z: 3.6 }, { x: 0, z: 1 }, 0.5, 240 * 30, shut).ball, through = simulateShot(wh, { x: 0, z: 3.6 }, { x: 0, z: 1 }, 0.5, 240 * 30, open).ball;
check(blocked.pos.z < 4.5 && through.pos.z > 4.5, `the wheel blocks a putt when a paddle is down and lets it through between (z ${blocked.pos.z.toFixed(2)} / ${through.pos.z.toFixed(2)})`);

if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log('golf: all passed');

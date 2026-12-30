// Samurai mini-golf: balls stay in bounds and stop, every course hole can be made in par (par 3s in one), ground types and the wheel work.
import { simulateShot, gateClosed, fromWater, BALL, type Hole, type Vec2 } from '../src/golf/physics';
import { COURSE, TEST_HOLES } from '../src/golf/holes';
import { distanceField, ringDirs } from '../src/golf/plan';
import { Round, MAX_STROKES } from '../src/golf/round';

let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails++; };
const bounds = (h: Hole) => {
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
const ring = ringDirs(48);
const fan: Vec2[] = [];
for (let k = -40; k <= 40; k++) { const x = k / 40; fan.push({ x, z: Math.sqrt(Math.max(0, 1 - x * x)) || 0.001 }); }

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
/** A hole-in-one should always be possible, if hard (docs/golf.md checklist): any line from the tee, at a few moments of the hole clock. */
function hasAce(h: Hole): boolean {
  for (const tick of h.gates?.length ? [0, 120, 240, 360] : [0]) for (const dir of ringDirs(720)) for (let i = 1; i <= 40; i++) if (simulateShot(h, h.tee, dir, i / 40, 240 * 30, tick).ball.state === 'sunk') return true;
  return false;
}
for (const h of COURSE.filter((h) => h.par <= 3)) check(hasAce(h), `${h.name}: a hole-in-one is possible`);

// Ground types, on the test hole.
const t = TEST_HOLES[1]!;
const soft = simulateShot(t, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.3).ball;
check(soft.pos.z < 2.2, `a soft putt up the ramp rolls back down (ended at z ${soft.pos.z.toFixed(2)})`);
check(simulateShot(t, { x: 0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball.state === 'water', 'a putt into the pond is lost in the water');
{
  // Dropped beside where it went in (the pond's near edge is z 4.4), on dry ground, not back at the start.
  const wet = simulateShot(t, { x: 0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball;
  fromWater(wet);
  check(wet.state === 'stopped' && wet.pos.z > 4.05 && wet.pos.z < 4.4 && Math.abs(wet.pos.x - 0.9) < 1e-9, `a ball in the water is dropped just before where it went in (z ${wet.pos.z.toFixed(2)})`);
  // Every course water hole: wherever a ball goes in, the drop is dry ground inside the walls.
  let bad = 0, n = 0;
  for (const h of COURSE) if (h.zones.some((z) => z.water)) for (const d of ring) for (const p of [0.35, 0.6, 0.85]) {
    const b = simulateShot(h, h.tee, d, p).ball;
    if (b.state !== 'water') continue;
    n++; fromWater(b);
    const wetHere = h.zones.some((z) => z.water && b.pos.x >= Math.min(z.x0, z.x1) && b.pos.x <= Math.max(z.x0, z.x1) && b.pos.z >= Math.min(z.z0, z.z1) && b.pos.z <= Math.max(z.z0, z.z1));
    const bb = bounds(h);
    if (wetHere || b.pos.x < bb.x0 || b.pos.x > bb.x1 || b.pos.z < bb.z0 || b.pos.z > bb.z1) bad++;
  }
  check(bad === 0, `water drops on the course are always dry and in bounds (${n} splashes, ${bad} bad)`);
}
const sandy = simulateShot(t, { x: -0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball, plain = simulateShot(TEST_HOLES[0]!, { x: 0, z: 0 }, { x: 0, z: 1 }, 0.4).ball;
check(sandy.pos.z - 3.8 < plain.pos.z, `sand stops the ball sooner (${(sandy.pos.z - 3.8).toFixed(2)} m vs ${plain.pos.z.toFixed(2)} m on felt)`);
check(simulateShot({ ...t, zones: [] }, { x: t.cup.x, z: t.cup.z - 2 }, { x: 0, z: 1 }, 1).ball.state !== 'sunk', 'a full-power ball skims over the cup');
// The cup catches: a slow ball that only clips the edge curls in; the same speed wide of the cup rolls by.
{
  const g = { ...TEST_HOLES[0]!, posts: [], zones: [] }, c = g.cup;
  const slowEdge = simulateShot(g, { x: c.x - 0.4, z: c.z + BALL.cupR * 0.8 }, { x: 1, z: 0 }, 0.2).ball;
  const slowWide = simulateShot(g, { x: c.x - 0.4, z: c.z + BALL.cupR * 1.2 }, { x: 1, z: 0 }, 0.2).ball;
  check(slowEdge.state === 'sunk' && slowWide.state !== 'sunk', `a slow ball clipping the edge drops in, one just wide doesn't (${slowEdge.state} / ${slowWide.state})`);
  let firm = 0;   // fastest dead-centre putt that holds, from 1 m out
  for (let p = 0.05; p <= 1; p += 0.01) if (simulateShot(g, { x: c.x - 1, z: c.z }, { x: 1, z: 0 }, p).ball.state === 'sunk') firm = p;
  check(firm > 0.3 && firm < 0.75, `dead centre holds firm putts but not slammed ones (up to ${Math.round(firm * 100)}% power from 1 m)`);
}
check(JSON.stringify(simulateShot(t, t.tee, { x: 0.2, z: 1 }, 0.83)) === JSON.stringify(simulateShot(t, t.tee, { x: 0.2, z: 1 }, 0.83)), 'the same shot always ends in the same place');
// The water wheel: blocks the channel when a paddle is down, lets the ball through when it isn't.
const wh = COURSE.find((h) => h.gates?.length)!, g = wh.gates![0]!;
const shut = Array.from({ length: g.period }, (_, k) => k).find((k) => gateClosed(g, k) && gateClosed(g, k + 120))!;
const open = Array.from({ length: g.period }, (_, k) => k).find((k) => !gateClosed(g, k) && !gateClosed(g, k + 200))!;
const blocked = simulateShot(wh, { x: 0, z: 3.6 }, { x: 0, z: 1 }, 0.5, 240 * 30, shut).ball, through = simulateShot(wh, { x: 0, z: 3.6 }, { x: 0, z: 1 }, 0.5, 240 * 30, open).ball;
check(blocked.pos.z < 4.5 && through.pos.z > 4.5, `the wheel blocks a putt when a paddle is down and lets it through between (z ${blocked.pos.z.toFixed(2)} / ${through.pos.z.toFixed(2)})`);

// The online round: everyone finishes a hole before the next; leavers don't hold it up; standings.
{
  const r = new Round(3);
  r.apply({ t: 'start' }, 'H');
  r.apply({ t: 'done', hole: 0, strokes: 2 }, 'H');
  const waiting = !r.allDone(['H', 'G1']);
  r.apply({ t: 'done', hole: 0, strokes: 12 }, 'G1');
  check(waiting && r.allDone(['H', 'G1']) && r.row('G1')[0] === MAX_STROKES, `a hole ends when everyone is done; strokes cap at ${MAX_STROKES}`);
  r.apply({ t: 'hole', hole: 1 }, 'H');
  r.apply({ t: 'done', hole: 1, strokes: 3 }, 'H');
  check(r.allDone(['H']) && !r.allDone(['H', 'G1']), 'someone who left stops counting (the host passes only who is here)');
  check(r.apply({ t: 'shot', hole: 0, n: 1, from: { x: 0, z: 0 }, dir: { x: 0, z: 1 }, power: 1, tick: 0 }, 'G1') === null, 'a late shot from the last hole is ignored');
  r.apply({ t: 'done', hole: 1, strokes: 2 }, 'G1');
  const st = r.standings(['H', 'G1']);
  check(st[0]!.id === 'H' && st[0]!.total === 5 && st[1]!.total === 10, 'standings: lowest total first');
  check(r.apply({ t: 'hole', hole: 3 }, 'H') === 'over' && !r.playing, 'past the last hole the round is over');
}

if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log('golf: all passed');

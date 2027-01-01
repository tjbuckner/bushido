// Samurai mini-golf: balls stay in bounds and stop, every course hole can be made in par (par 3s in one), ground types and the wheel work.
import { simulateShot, gateClosed, fromWater, terrainAt, newBall, shoot, stepBall, tunnelTicks, tideFactor, wetAt, BALL, BUCKETS, type Hole, type Vec2 } from '../src/golf/physics';
import { COURSE, TEST_HOLES } from '../src/golf/holes';
import { bestScore, hasAce, holeBounds, insideWalls, ringDirs, teeShotFaults } from '../src/golf/plan';
import { Round, MAX_STROKES } from '../src/golf/round';
import { roundAwards } from '../src/golf/scroll';

let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails++; };
{
  // End-of-round awards: the most wins (ties share), nobody gets one that means nothing, one player gets none.
  const pars = [2, 3, 3, 3];
  const aw = roundAwards([{ name: 'A', scores: [1, 3, 2, 3], splashes: 0 }, { name: 'B', scores: [2, 3, 6, 2], splashes: 2 }, { name: 'C', scores: [2, 3, 3, 3], splashes: 2 }], pars, 9);
  const get = (t: string) => aw.find((a) => a.title === t);
  check(get('Sharpshooter')?.who.join() === 'A' && get('Koi feeder')?.who.join() === 'B,C' && get('Rough hole')?.who.join() === 'B'
    && roundAwards([{ name: 'A', scores: [2, 3, 3, 3] }], pars).length === 0, `end-of-round awards go to the right players (${aw.map((a) => `${a.title}: ${a.who.join('&')}`).join(', ')})`);
}
{
  // A loose wall piece (one that isn't part of a closed loop) must not flip the inside test: it would hide floor and fool the planner.
  const box: Hole = { name: 'loose wall', jp: '', par: 2, tee: { x: 0, z: 0 }, cup: { x: 0, z: 3 }, posts: [], zones: [],
    walls: [{ a: { x: -1, z: -1 }, b: { x: 1, z: -1 } }, { a: { x: 1, z: -1 }, b: { x: 1, z: 4 } }, { a: { x: 1, z: 4 }, b: { x: -1, z: 4 } }, { a: { x: -1, z: 4 }, b: { x: -1, z: -1 } }, { a: { x: 0.3, z: 0.5 }, b: { x: 0.3, z: 2 } }] };
  check(insideWalls(box, { x: 0, z: 1 }) && insideWalls(box, { x: 0.6, z: 1 }) && !insideWalls(box, { x: 1.5, z: 1 }), 'a loose wall piece does not change what is inside the walls');
}
for (const h of [...COURSE, ...TEST_HOLES]) {
  const { escaped, stuck } = teeShotFaults(h);
  check(escaped === 0, `${h.name}: no shot leaves the course (${escaped} did)`);
  check(stuck === 0, `${h.name}: every shot comes to rest within 30 s`);
}
for (const h of COURSE) {
  const s = bestScore(h);
  check(s !== null, `${h.name} (par ${h.par}): makeable in par (best found: ${s ?? 'over par'})`);
}

for (const h of COURSE.filter((h) => h.par <= 3)) check(hasAce(h), `${h.name}: a hole-in-one is possible`);

// Ground types, on the test hole.
const t = TEST_HOLES[1]!;
const soft = simulateShot(t, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.3).ball;
check(soft.pos.z < 2.2, `a soft putt up the ramp rolls back down (ended at z ${soft.pos.z.toFixed(2)})`);
check(simulateShot(t, { x: 0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball.state === 'water', 'a putt into the pond is lost in the water');
{
  // Hills (terrain): heights blend between corners; the ball rolls down steep ground and sits still on gentle ground.
  const box: Hole = { name: 'hill', jp: '', par: 2, tee: { x: 0, z: 0 }, cup: { x: 0, z: 9 }, posts: [], zones: [],
    walls: [{ a: { x: -2, z: -1 }, b: { x: 2, z: -1 } }, { a: { x: 2, z: -1 }, b: { x: 2, z: 10 } }, { a: { x: 2, z: 10 }, b: { x: -2, z: 10 } }, { a: { x: -2, z: 10 }, b: { x: -2, z: -1 } }] };
  // A slope rising along z: 25% from z 0 to 2, then 10% from 2 to 4, then level.
  const rows = [0, 250, 500, 600, 700, 700].map((v) => [v, v, v, v, v]);
  box.terrain = { x0: -2, z0: 0, cell: 1, h: rows };
  const at = terrainAt(box.terrain, 0.5, 0.5);
  check(Math.abs(at.y - 0.125) < 1e-12 && Math.abs(at.gz - 0.25) < 1e-12 && at.gx === 0, `terrain heights blend between corners (y ${at.y.toFixed(3)} m, rise ${at.gz.toFixed(2)})`);
  const sit = (z: number) => { const b = newBall({ x: 0, z }); b.state = 'rolling'; for (let i = 0; i < 240 * 10 && b.state === 'rolling'; i++) stepBall(b, box); return b; };
  const steep = sit(1), gentle = sit(3);
  check(steep.pos.z < 0.2 && gentle.state === 'stopped' && Math.abs(gentle.pos.z - 3) < 0.01, `a ball rolls down 25% ground (to z ${steep.pos.z.toFixed(2)}) and sits still on 10% (z ${gentle.pos.z.toFixed(2)})`);
  const up = simulateShot(box, { x: 0, z: -0.5 }, { x: 0, z: 1 }, 0.35).ball, over = simulateShot(box, { x: 0, z: -0.5 }, { x: 0, z: 1 }, 1).ball;   // 70 cm up: about the hardest climb a full putt makes
  check(up.pos.z < 1 && over.pos.z > 4, `a soft putt up a hill rolls back (z ${up.pos.z.toFixed(2)}), a full one gets over the top (z ${over.pos.z.toFixed(2)})`);
}
{
  // Dropped beside where it went in (the pond's near edge is z 4.4), on dry ground, not back at the start.
  const wet = simulateShot(t, { x: 0.9, z: 3.8 }, { x: 0, z: 1 }, 0.4).ball;
  fromWater(wet);
  check(wet.state === 'stopped' && wet.pos.z > 4.05 && wet.pos.z < 4.4 && Math.abs(wet.pos.x - 0.9) < 1e-9, `a ball in the water is dropped just before where it went in (z ${wet.pos.z.toFixed(2)})`);
  // Every course water hole: wherever a ball goes in, the drop is dry ground inside the walls.
  let bad = 0, n = 0;
  for (const h of COURSE) if (h.zones.some((z) => z.water)) for (const d of ringDirs(48)) for (const p of [0.35, 0.6, 0.85]) {
    const b = simulateShot(h, h.tee, d, p).ball;
    if (b.state !== 'water') continue;
    n++; fromWater(b);
    const wetHere = wetAt(h, b.pos);   // the physics' own test: ovals, shapes, and dry bridge decks over the water
    const bb = holeBounds(h);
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
{
  // Bumpers, one-way flaps and tunnels, in a plain 4 x 11 m box.
  const box = (more: Partial<Hole>): Hole => ({ name: 'box', jp: '', par: 2, tee: { x: 0, z: 0 }, cup: { x: 1.5, z: 9.5 }, posts: [], zones: [],
    walls: [{ a: { x: -2, z: -1 }, b: { x: 2, z: -1 } }, { a: { x: 2, z: -1 }, b: { x: 2, z: 10 } }, { a: { x: 2, z: 10 }, b: { x: -2, z: 10 } }, { a: { x: -2, z: 10 }, b: { x: -2, z: -1 } }], ...more });
  // The water wheel: blocks the channel when a paddle is down, lets the ball through when it isn't.
  const g = { wall: { a: { x: -0.5, z: 4.5 }, b: { x: 0.5, z: 4.5 } }, period: 480, closed: 220, name: 'wheel' }, wh = box({ gates: [g] });
  const shut = Array.from({ length: g.period }, (_, k) => k).find((k) => gateClosed(g, k) && gateClosed(g, k + 120))!;
  const open = Array.from({ length: g.period }, (_, k) => k).find((k) => !gateClosed(g, k) && !gateClosed(g, k + 200))!;
  const blocked = simulateShot(wh, { x: 0, z: 3.6 }, { x: 0, z: 1 }, 0.5, 240 * 30, shut).ball, through = simulateShot(wh, { x: 0, z: 3.6 }, { x: 0, z: 1 }, 0.5, 240 * 30, open).ball;
  check(blocked.pos.z < 4.5 && through.pos.z > 4.5, `the wheel blocks a putt when a paddle is down and lets it through between (z ${blocked.pos.z.toFixed(2)} / ${through.pos.z.toFixed(2)})`);
  // A drum sends a ball back faster than it hit; a pillar the same size sends it back slower.
  const back = (kind: 'drum' | 'pillar') => { const b = newBall({ x: 0, z: 1 }); shoot(b, { x: 0, z: 1 }, 0.3); const h = box({ posts: [{ at: { x: 0, z: 2 }, r: 0.15, kind }] }); let ev = ''; for (let i = 0; i < 240 && b.vel.z > 0; i++) ev = stepBall(b, h) ?? ev; return { v: -b.vel.z, ev }; };
  const drum = back('drum'), pillar = back('pillar'), hit = 0.3 * BALL.maxSpeed;
  check(drum.v > hit && pillar.v < hit && drum.ev === 'drum', `a taiko drum kicks the ball back faster than it hit (${drum.v.toFixed(2)} m/s vs ${pillar.v.toFixed(2)} off a pillar, ${hit.toFixed(2)} in)`);
  // A flap across the lane at z 2 (drawn left to right: the way through is to its left, up the lane): a putt goes through, and can't come back.
  const fl = box({ gates: [{ wall: { a: { x: -2, z: 2 }, b: { x: 2, z: 2 } }, period: 1, closed: 1, name: 'flap' }] });
  const up = simulateShot(fl, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.4).ball, down = simulateShot(fl, { x: 0, z: 4 }, { x: 0, z: -1 }, 0.4).ball;
  check(up.pos.z > 2.5 && down.pos.z > 2, `a one-way flap lets a putt through (to z ${up.pos.z.toFixed(2)}) but stops one coming back (z ${down.pos.z.toFixed(2)})`);
  // A tunnel from (0, 2) to (1.5, 7), coming out heading up the lane: the ball vanishes for a moment and comes out there.
  const tn = box({ tunnels: [{ a: { x: 0, z: 2 }, b: { x: 1.5, z: 7 }, out: { x: 0, z: 1 } }] });
  const b = newBall({ x: 0, z: 0.5 }); shoot(b, { x: 0, z: 1 }, 0.5);
  let gone = 0, evs: string[] = [];
  for (let i = 0; i < 240 * 20 && b.state === 'rolling'; i++) { const e = stepBall(b, tn, i); if (e) evs.push(e); if (b.hidden) gone++; }
  check(evs.includes('tunnel') && evs.includes('out') && gone === tunnelTicks(tn.tunnels![0]!) && Math.abs(b.pos.x - 1.5) < 1e-9 && b.pos.z > 7.2, `a tunnel swallows the ball and it rolls out of the far end (hidden ${gone} ticks, ended at ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)})`);
  const slow = simulateShot(tn, { x: 0, z: 1.7 }, { x: 0, z: 1 }, 0.15).ball;
  check(slow.state === 'stopped' && slow.pos.z > 7.1, `even a ball that just dribbles in comes out and rolls clear of the exit (z ${slow.pos.z.toFixed(2)})`);
  // A tide across the whole box: the same putt drifts one way, and the other way half a tide later.
  const td = box({ zones: [{ x0: -2, z0: -1, x1: 2, z1: 10, slope: { x: 0.6, z: 0 }, tide: { period: 1920 } }] });
  const flood = simulateShot(td, { x: 0, z: 0 }, { x: 0, z: 1 }, 0.4, 240 * 30, 0).ball, ebb = simulateShot(td, { x: 0, z: 0 }, { x: 0, z: 1 }, 0.4, 240 * 30, 960).ball;
  check(flood.pos.x > 0.2 && ebb.pos.x < -0.2 && Math.abs(tideFactor({ period: 1920 }, 864)) < 0.1, `a tide carries a putt one way, then the other half a tide later (x ${flood.pos.x.toFixed(2)} / ${ebb.pos.x.toFixed(2)}), slack between`);
  // A tidal flat across the box (z 3..5): water while the tide is in; at low tide a putt crosses it, and one that stops on it waits there until the tide comes back over it.
  const tf = box({ zones: [{ x0: -2, z0: 3, x1: 2, z1: 5, water: true, tide: { period: 2400 } }] });
  const high = simulateShot(tf, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.6, 240 * 30, 0).ball, across = simulateShot(tf, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.6, 240 * 30, 1200).ball;
  const q0 = newBall({ x: 0, z: 1 }); shoot(q0, { x: 0, z: 1 }, 0.45); let t0 = 1200; while (q0.state === 'rolling' && t0 < 1200 + 240 * 30) stepBall(q0, tf, t0++);
  check(high.state === 'water' && across.state === 'stopped' && across.pos.z > 5 && q0.state === 'water' && t0 > 2280 && !wetAt(tf, q0.back), `a tidal flat drowns a putt at high tide, lets one across at low tide, and a ball that stops on it is lost when the tide returns (tick ${t0}), dropped back on dry ground`);
  // A bucket wheel at (0, 2): a putt arriving while a bucket is down rides up and out at (1.5, 7); one arriving between buckets rolls on.
  const bw = box({ tunnels: [{ a: { x: 0, z: 2 }, b: { x: 1.5, z: 7 }, out: { x: 0, z: 1 }, bucket: { period: 240, open: 80 } }] });
  let rode = 0, missed = 0, hid = 0;
  for (let t0 = 0; t0 < 240; t0 += 8) {
    const q = newBall({ x: 0, z: 0.5 }); shoot(q, { x: 0, z: 1 }, 0.35); let h0 = 0, ride = false;
    for (let i = 0; i < 240 * 20 && q.state === 'rolling'; i++) { if (stepBall(q, bw, t0 + i) === 'tunnel') ride = true; if (q.hidden) h0++; }
    if (ride) { rode++; hid = h0; } else missed++;
  }
  check(rode > 5 && missed > 5 && hid === (240 * BUCKETS) / 2, `a bucket wheel only catches a ball while a bucket is down (${rode} rode, ${missed} rolled past; the ride takes ${hid} ticks, half a turn)`);
  // A trough (a plank bridge fromAbove) can't be rolled onto at its high end: only a bucket gets a ball up there.
  const tr = box({ bridges: [{ a: { x: 0, z: 3 }, b: { x: 0, z: 6 }, width: 0.4, height: 0.4, style: 'plank', rails: true, fromAbove: true }] });
  const onto = simulateShot(tr, { x: 0, z: 1 }, { x: 0, z: 1 }, 0.5).ball;
  check(onto.pos.z < 3, `a trough's high end is a wall from below (the putt stopped at z ${onto.pos.z.toFixed(2)})`);
}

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

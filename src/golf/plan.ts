import { BALL, bridgeRails, newBall, shoot, simulateShot, stepBall, wetAt, type Hole, type Vec2 } from './physics';

/**
 * Shot planning, for the putting bot (online tests, solo practice partner) and tests/golf.ts:
 * a walking-distance map to the cup and a search over shots. Pure, like physics.ts.
 */

/**
 * The walls that are part of closed loops: loose pieces (a weir, a kerb, a wall that stops short) are dropped
 * by pruning every segment with an end no other segment shares, until none is left. Cached per walls array,
 * checked against a signature of its coordinates so the editor's in-place edits are seen.
 */
const loopCache = new WeakMap<Hole['walls'], { sig: number; loops: Hole['walls'] }>();
export function loopWalls(h: Hole): Hole['walls'] {
  let sig = h.walls.length;
  h.walls.forEach((w, i) => { sig += (i + 1) * (w.a.x * 3 + w.a.z * 5 + w.b.x * 7 + w.b.z * 11); });
  const c = loopCache.get(h.walls);
  if (c && c.sig === sig) return c.loops;
  const key = (p: Vec2) => `${Math.round(p.x * 1000)},${Math.round(p.z * 1000)}`;
  let ws = h.walls.slice();
  for (;;) {
    const deg = new Map<string, number>();
    for (const w of ws) for (const p of [w.a, w.b]) deg.set(key(p), (deg.get(key(p)) ?? 0) + 1);
    const kept = ws.filter((w) => deg.get(key(w.a))! > 1 && deg.get(key(w.b))! > 1);
    if (kept.length === ws.length) break;
    ws = kept;
  }
  loopCache.set(h.walls, { sig, loops: ws });
  return ws;
}

/** Even-odd inside test over the closed wall loops (inner loops such as towers and the boat count as outside; loose wall pieces don't count). */
export function insideWalls(h: Hole, p: Vec2): boolean {
  let n = false;
  for (const { a, b } of loopWalls(h)) if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) / (b.z - a.z)) * (b.x - a.x)) n = !n;
  return n;
}

export function holeBounds(h: Hole): { x0: number; x1: number; z0: number; z1: number } {
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

/** Walking distance to the cup on a 10 cm grid, around walls, posts and water: "how far is this from holing out". */
export function distanceField(h: Hole): (p: Vec2) => number {
  const bb = holeBounds(h), G = 0.1, nx = Math.ceil((bb.x1 - bb.x0) / G), nz = Math.ceil((bb.z1 - bb.z0) / G);
  const at = (i: number, j: number) => ({ x: bb.x0 + (i + 0.5) * G, z: bb.z0 + (j + 0.5) * G });
  const segD = (p: Vec2, a: Vec2, b: Vec2) => {
    const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
    const dx = p.x - a.x - ex * t, dz = p.z - a.z - ez * t;
    return Math.sqrt(dx * dx + dz * dz);
  };
  const open = (p: Vec2) => insideWalls(h, p)
    && !wetAt(h, p)
    && h.walls.every((w) => segD(p, w.a, w.b) > BALL.r * 0.8)
    && h.posts.every((q) => { const dx = p.x - q.at.x, dz = p.z - q.at.z; return Math.sqrt(dx * dx + dz * dz) > q.r + BALL.r * 0.8; });
  const d = new Float64Array(nx * nz).fill(Infinity), ok = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) ok[i * nz + j] = open(at(i, j)) ? 1 : 0;
  const cell = (p: Vec2) => { const i = Math.floor((p.x - bb.x0) / G), j = Math.floor((p.z - bb.z0) / G); return i < 0 || j < 0 || i >= nx || j >= nz ? -1 : i * nz + j; };
  // Bridge rails are thin walls the grid can step straight through: block any step that crosses one.
  const rails = (h.bridges ?? []).filter((br) => br.rails || br.fromAbove).flatMap(bridgeRails);
  const side = (p: Vec2, a: Vec2, b: Vec2) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
  const crosses = (p: Vec2, q: Vec2) => rails.some((w) => side(p, w.a, w.b) * side(q, w.a, w.b) < 0 && side(w.a, p, q) * side(w.b, p, q) < 0);
  const spread = (q: number[]) => {
    while (q.length) {
      const next: number[] = [];
      for (const c of q) {
        const i = Math.floor(c / nz), j = c % nz;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const a = i + di, b = j + dj, n = a * nz + b;
          if (a < 0 || b < 0 || a >= nx || b >= nz || !ok[n] || d[n]! <= d[c]! + G) continue;
          if (rails.length && crosses(at(i, j), at(a, b))) continue;
          d[n] = d[c]! + G; next.push(n);
        }
      }
      q = next;
    }
  };
  const c0 = cell(h.cup);
  if (c0 >= 0) { d[c0] = 0; spread([c0]); }
  // Tunnels: a mouth is as close as its exit (repeat, so tunnels leading to tunnels count too).
  for (let pass = 0; pass <= (h.tunnels?.length ?? 0); pass++) {
    const seeds: number[] = [];
    for (const t of h.tunnels ?? []) { const m = cell(t.a), e = cell(t.b); if (m >= 0 && e >= 0 && d[e]! + G < d[m]!) { d[m] = d[e]! + G; seeds.push(m); } }
    if (!seeds.length) break;
    spread(seeds);
  }
  return (p) => { const c = cell(p); return c < 0 ? Infinity : d[c]!; };
}

/** Directions all the way round (unit vectors from points on a square: no trig). */
export function ringDirs(n: number): Vec2[] {
  const out: Vec2[] = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * 8, s = (t % 2) - 1;
    const p = t < 2 ? { x: 1, z: s } : t < 4 ? { x: -s, z: 1 } : t < 6 ? { x: -1, z: -s } : { x: s, z: -1 };
    const l = Math.sqrt(p.x * p.x + p.z * p.z);
    out.push({ x: p.x / l, z: p.z / l });
  }
  return out;
}

/** The best single shot from `from` at hole time `tick`: holes it if it can, else ends closest (walking distance). */
export function bestShot(h: Hole, from: Vec2, tick: number, dist = distanceField(h), dirs = ringDirs(48), powers = 12): { dir: Vec2; power: number; sinks: boolean } {
  let best = { dir: { x: 0, z: 1 }, power: 0.3, sinks: false }, bestD = Infinity;
  // A short putt goes straight at the cup, softest first, like a person would (not a full-power bank shot
  // that only works with perfect aim); longer shots search all round.
  const cx = h.cup.x - from.x, cz = h.cup.z - from.z, cl = Math.sqrt(cx * cx + cz * cz);
  if (cl > 1e-6 && cl < 1.5) {
    const dir = { x: cx / cl, z: cz / cl };
    for (let i = 1; i <= powers * 2; i++) if (simulateShot(h, from, dir, i / (powers * 2), 240 * 30, tick).ball.state === 'sunk') return { dir, power: i / (powers * 2), sinks: true };
  }
  for (const dir of dirs) for (let i = 1; i <= powers; i++) {
    const power = i / powers, b = simulateShot(h, from, dir, power, 240 * 30, tick).ball;
    if (b.state === 'sunk') return { dir, power, sinks: true };
    const d = b.state === 'stopped' ? dist(b.pos) : Infinity;
    if (d < bestD) { bestD = d; best = { dir, power, sinks: false }; }
  }
  return best;
}

/** Can a good player make par? A small beam search: each stroke, try shots all round, keep the few that end
 *  closest. Returns the best stroke count found, or null if it couldn't make par. (tests/golf.ts, the editor.) */
export function bestScore(h: Hole): number | null { return bestRoute(h)?.shots.length ?? null; }

export interface PlannedShot { from: Vec2; dir: Vec2; power: number }
/** bestScore's search, keeping the shots it found (the editor draws them). */
export function bestRoute(h: Hole): { shots: PlannedShot[] } | null {
  const dist = distanceField(h), ring = ringDirs(48);
  const powers = Array.from({ length: 12 }, (_, i) => (i + 1) / 12);
  let beam: { p: Vec2; shots: PlannedShot[] }[] = [{ p: h.tee, shots: [] }];
  for (let stroke = 1; stroke <= h.par; stroke++) {
    const ends: { p: Vec2; d: number; shots: PlannedShot[] }[] = [];
    for (const from of beam) for (const dir of ring) for (const pw of powers) {
      const b = simulateShot(h, from.p, dir, pw).ball, shots = [...from.shots, { from: from.p, dir, power: pw }];
      if (b.state === 'sunk') return { shots };
      if (b.state === 'stopped') ends.push({ p: b.pos, d: dist(b.pos), shots });
    }
    ends.sort((a, b) => a.d - b.d);
    beam = [];
    for (const e of ends) { if (beam.length >= 5) break; if (beam.every((q) => Math.abs(q.p.x - e.p.x) + Math.abs(q.p.z - e.p.z) > 0.3)) beam.push(e); }
  }
  return null;
}

/** The path a shot rolls along (a point every `every` steps), for drawing. */
export function shotPath(h: Hole, s: PlannedShot, every = 12): Vec2[] {
  const b = newBall(s.from), out: Vec2[] = [{ ...s.from }];
  shoot(b, s.dir, s.power);
  for (let i = 0; b.state === 'rolling' && i < 240 * 30; i++) { stepBall(b, h, i); if (i % every === 0) out.push({ ...b.pos }); }
  out.push({ ...b.pos });
  return out;
}

/** A hole-in-one should always be possible, if hard (docs/golf.md checklist): any line from the tee, at a few moments of the hole clock. */
export function hasAce(h: Hole): boolean {
  const timed = !!h.gates?.length || h.zones.some((z) => z.tide) || !!h.tunnels?.some((t) => t.bucket);   // moving hazards: try a few moments
  for (const tick of timed ? [0, 120, 240, 360, 480, 600, 720, 840] : [0]) for (const dir of ringDirs(720)) for (let i = 1; i <= 40; i++) if (simulateShot(h, h.tee, dir, i / 40, 240 * 30, tick).ball.state === 'sunk') return true;
  return false;
}

/** Shots from the tee in a fan, every power: how many leave the course (a gap in the walls) or never stop. */
export function teeShotFaults(h: Hole, ends?: Vec2[]): { escaped: number; stuck: number } {
  const bb = holeBounds(h);
  let escaped = 0, stuck = 0;
  for (let k = -40; k <= 40; k++) {
    const x = k / 40, d = { x, z: Math.sqrt(Math.max(0, 1 - x * x)) || 0.001 };
    for (let i = 1; i <= 20; i++) {
      const b = simulateShot(h, h.tee, d, i / 20).ball;
      if (b.pos.x < bb.x0 - 0.01 || b.pos.x > bb.x1 + 0.01 || b.pos.z < bb.z0 - 0.01 || b.pos.z > bb.z1 + 0.01) escaped++;
      if (b.state === 'rolling') stuck++;
      ends?.push({ x: b.pos.x, z: b.pos.z });
    }
  }
  return { escaped, stuck };
}

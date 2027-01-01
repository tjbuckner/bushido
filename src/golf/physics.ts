/**
 * Samurai mini-golf: the ball. Pure and renderer-free like src/sim (no DOM, no Math.random, no trig),
 * so a shot can be replayed exactly later (ghost balls online: send the shot, every screen re-runs it).
 *
 * The course is ground seen from above: x across, z along the hole (metres). Walls are line
 * segments, posts are round bumpers, zones change the ground (a flat current, sand, ice, water), and
 * the terrain (optional) gives it real hills: heights on a grid, the ball rolls down them.
 */

export interface Vec2 { x: number; z: number }
/** A wall from a to b (the ball bounces off either side). */
export interface Wall { a: Vec2; b: Vec2 }
/** A round bumper (bamboo stalk, rock, lantern). */
export interface Post { at: Vec2; r: number; kind?: 'bamboo' | 'pillar' | 'lantern' | 'rock' | 'torii' | 'drum' }   // kind: how the page draws it; a drum is a bumper (DRUM)
/** A taiko drum bumper kicks the ball off faster than it hit: the bounce keeps all the speed into it, plus `kick` m/s. */
export const DRUM = { kick: 0.9 };
/** A solid block the page draws (a tower, a boat); its walls are listed in the hole's walls too. */
export interface Block { x0: number; z0: number; x1: number; z1: number; height: number; colour: string; kind?: 'wall' | 'mill' | 'snowbank' | 'boat' | 'stone' }   // kind: what the page draws (looks only)
/**
 * An area of special ground: the rectangle x0..x1, z0..z1, or the oval inside it (shape 'oval'), or the
 * polygon `pts` (the rectangle is then its bounding box). slope: a flat current's pull (m/s², x and z);
 * friction: multiplies rolling friction; water: ball is lost. water + tide: a tidal flat, sand the tide covers
 * and uncovers (`tideLevel`): water while the tide is in; a ball can cross it while it's out but never rest on it
 * (it waits there until the tide comes in over it).
 */
export interface Zone { x0: number; z0: number; x1: number; z1: number; shape?: 'oval'; pts?: Vec2[]; slope?: Vec2; friction?: number; water?: boolean; name?: string; colour?: string; tide?: Tide }   // colour: the page's, presentation only
/**
 * A tide: the zone's current (slope) turns round on the hole clock. It runs as written for about a third of `period` ticks,
 * eases off to slack water (about 13%, long enough for a drifting ball to stop), runs the other way, and slackens again. Whole ticks: same everywhere.
 */
export interface Tide { period: number; offset?: number }
/**
 * How high a tidal flat's water is at `tick`: 1 = in (it covers the sand) for 40% of `period`, falls over 10%,
 * 0 = out for 40%, rises over 10%. The flat is water while the level is over a half.
 */
export function tideLevel(t: Tide, tick: number): number {
  const p = ((tick + (t.offset ?? 0)) % t.period) / t.period;
  if (p < 0.4) return 1;
  if (p < 0.5) return (0.5 - p) * 10;
  if (p < 0.9) return 0;
  return (p - 0.9) * 10;
}
const tidalWet = (z: Zone, tick: number): boolean => !z.tide || tideLevel(z.tide, tick) > 0.5;
/** Is p on a tidal flat (water or not right now)? */
const onTidal = (h: Hole, p: Vec2): boolean => h.zones.some((z) => z.water && z.tide && inZone(z, p));
/** How much of a tidal current runs at `tick`: +1 as written, -1 turned round, between while it turns. */
export function tideFactor(t: Tide, tick: number): number {
  const p = ((tick + (t.offset ?? 0)) % t.period) / t.period;
  // Each half: ease in (5%), run (27%), ease out (5%), slack water (13%) so a drifting ball always gets to stop.
  const sign = p < 0.5 ? 1 : -1, q = p < 0.5 ? p : p - 0.5;
  if (q < 0.05) return sign * q * 20;
  if (q < 0.32) return sign;
  if (q < 0.37) return sign * (0.37 - q) * 20;
  return 0;
}

/**
 * A bridge: a raised deck along a..b (its centre line), `width` wide, `height` above the ground at the top.
 * A ball over the deck rolls on it, dry even over water (so ponds can run underneath). arch / stone rise and
 * fall in one curve; plank is flat with short ramps at the ends. rails: walls along both sides (no rails = you
 * can roll off the edge). style also picks the page's look (src/golf/bridges.ts). gap: a broken bridge, the deck
 * (and rails) missing between these fractions of the way from a to b: a ball rolling off the broken end falls.
 * fromAbove (planks): a trough a bucket wheel tips balls into: full height at a, sloping evenly down to the ground at b.
 */
export interface Bridge { a: Vec2; b: Vec2; width: number; height: number; style?: 'arch' | 'stone' | 'plank'; rails?: boolean; gap?: [number, number]; fromAbove?: boolean }
/** The deck's height at u (0 at a, 1 at b) above the ground, and its rate of change per unit u. */
export function bridgeProfile(br: Bridge, len: number, u: number): { y: number; dy: number } {
  const H = br.height;
  if (br.style === 'plank') {
    const r = Math.min(0.25, len * 0.3) / len;   // the ramps, as a fraction of the length
    if (br.fromAbove) return { y: H * (1 - u), dy: -H };
    if (u < r) return { y: (H * u) / r, dy: H / r };
    if (u > 1 - r) return { y: (H * (1 - u)) / r, dy: -H / r };
    return { y: H, dy: 0 };
  }
  return { y: 4 * H * u * (1 - u), dy: 4 * H * (1 - 2 * u) };
}
/** Where p is on a bridge's deck: its height above the ground and slope, or null if it's off the deck (margin: a wider deck). */
export function onBridge(br: Bridge, x: number, z: number, margin = 0): { y: number; gx: number; gz: number } | null {
  const ex = br.b.x - br.a.x, ez = br.b.z - br.a.z, L2 = ex * ex + ez * ez;
  if (L2 < 1e-6) return null;
  const rx = x - br.a.x, rz = z - br.a.z, u = (rx * ex + rz * ez) / L2;
  if (u < 0 || u > 1 || (br.gap && u > br.gap[0] && u < br.gap[1])) return null;
  const L = Math.sqrt(L2), across = (rx * ez - rz * ex) / L;
  if (across > br.width / 2 + margin || across < -br.width / 2 - margin) return null;
  const p = bridgeProfile(br, L, u);
  return { y: p.y, gx: (p.dy * ex) / L2, gz: (p.dy * ez) / L2 };
}
/** A bridge's walls: its rails along both edges of the deck, and a fromAbove deck's raised end (only a bucket gets a ball up there). */
export function bridgeRails(br: Bridge): Wall[] {
  const ex = br.b.x - br.a.x, ez = br.b.z - br.a.z, L = Math.sqrt(ex * ex + ez * ez) || 1, nx = (-ez / L) * br.width / 2, nz = (ex / L) * br.width / 2;
  const pt = (u: number, s: number) => ({ x: br.a.x + ex * u + nx * s, z: br.a.z + ez * u + nz * s });
  const spans: [number, number][] = br.gap ? [[0, br.gap[0]], [br.gap[1], 1]] : [[0, 1]];
  const out = br.rails ? spans.flatMap(([u0, u1]) => [1, -1].map((s) => ({ a: pt(u0, s), b: pt(u1, s) }))) : [];
  if (br.fromAbove) out.push({ a: pt(0, 1), b: pt(0, -1) });
  return out;
}

/**
 * A wall that is only there part of the time (a water wheel's paddle, a sliding door). Closed while
 * (tick + offset) mod period < closed, in ticks of the hole's 240 Hz clock: whole numbers, so every
 * screen agrees on exactly when it's shut.
 */
/**
 * A gate is a wall that is only there part of the time: shut for `closed` ticks of every `period`. Named "door" = a sliding
 * shoji door, "flap" = a one-way flap (always shut, but a ball heading to the left of a→b swings it open and passes), else a water wheel.
 */
export interface Gate { wall: Wall; period: number; closed: number; offset?: number; name?: string }
export const gateClosed = (g: Gate, tick: number): boolean => (tick + (g.offset ?? 0)) % g.period < g.closed;
/** A one-way flap stops a ball only once it's on the far side heading back (the way through is to the left of a→b). */
function flapStops(b: Ball, w: Wall): boolean {
  const nx = w.a.z - w.b.z, nz = w.b.x - w.a.x;   // the left normal of a→b: the way through
  return (b.pos.x - w.a.x) * nx + (b.pos.z - w.a.z) * nz > 0 && b.vel.x * nx + b.vel.z * nz < 0;
}

/**
 * A tunnel: a mouth in the felt at `a`. A ball rolling over it drops in and, a moment later (as if rolling underground),
 * comes out at `b` heading `out` (default: on from a toward b), at most as fast as it went in (TUNNEL).
 * bucket: a bucket water wheel instead (like Asakura's): a bucket dips at `a` once every `period` ticks and catches a
 * ball only while it's down (the first `open` ticks); the wheel (BUCKETS of them) lifts it half a turn and tips it out at `b`.
 */
export interface Tunnel { a: Vec2; b: Vec2; out?: Vec2; bucket?: { period: number; open: number; offset?: number } }
export const TUNNEL = { r: 0.11, speed: 1.5, keep: 0.85, min: 0.7, minTicks: 48, maxTicks: 480 };
/** A bucket wheel's buckets: one passes the bottom every `period` ticks, so a whole turn is BUCKETS x period. */
export const BUCKETS = 4;
/** How fast a bucket wheel tips a ball into its trough: a push from the water it pours, plus some of the speed it came in with. */
export const BUCKET = { out: 0.5, keep: 0.8 };
/** Is the tunnel's mouth taking balls at `tick`? (always, unless it's a bucket wheel between buckets) */
export const tunnelOpen = (t: Tunnel, tick: number): boolean => !t.bucket || (tick + (t.bucket.offset ?? 0)) % t.bucket.period < t.bucket.open;
/** How long a ball is underground (ticks): the distance at TUNNEL.speed, within limits; on a bucket wheel, half a turn. */
export function tunnelTicks(t: Tunnel): number {
  if (t.bucket) return (t.bucket.period * BUCKETS) / 2;
  const dx = t.b.x - t.a.x, dz = t.b.z - t.a.z;
  return Math.max(TUNNEL.minTicks, Math.min(TUNNEL.maxTicks, Math.floor(Math.sqrt(dx * dx + dz * dz) / TUNNEL.speed / BALL.dt)));
}
/** The way a ball leaves a tunnel (unit vector). */
export function tunnelOut(t: Tunnel): Vec2 {
  const d = t.out ?? { x: t.b.x - t.a.x, z: t.b.z - t.a.z }, l = Math.sqrt(d.x * d.x + d.z * d.z) || 1;
  return { x: d.x / l, z: d.z / l };
}

/**
 * Real hills: ground heights in whole millimetres at the corners of a grid `cell` metres square,
 * starting at (x0, z0); h[row][col], a row runs along x, rows go up z. Between corners the height is
 * blended (bilinear); outside the grid the ground is level with its edge. Whole mm in the file, so
 * every screen reads exactly the same numbers.
 */
export interface Terrain { x0: number; z0: number; cell: number; h: number[][] }
/** A rolling ball's pull down a slope, per metre of rise per metre (5/7 g: some of the fall goes into spinning it). */
export const HILL_G = 7;

/** The ground's height (m) at (x, z), and how steeply it rises along x and z (m per m). */
export function terrainAt(t: Terrain | undefined, x: number, z: number): { y: number; gx: number; gz: number } {
  if (!t || !t.h.length || !t.h[0]!.length) return { y: 0, gx: 0, gz: 0 };
  const rows = t.h.length, cols = t.h[0]!.length;
  if (cols < 2 || rows < 2) return { y: t.h[0]![0]! * 0.001, gx: 0, gz: 0 };
  let fx = (x - t.x0) / t.cell, fz = (z - t.z0) / t.cell, inX = true, inZ = true;
  if (fx < 0) { fx = 0; inX = false; } else if (fx > cols - 1) { fx = cols - 1; inX = false; }
  if (fz < 0) { fz = 0; inZ = false; } else if (fz > rows - 1) { fz = rows - 1; inZ = false; }
  const i = Math.min(cols - 2, Math.max(0, Math.floor(fx))), j = Math.min(rows - 2, Math.max(0, Math.floor(fz)));
  const u = fx - i, v = fz - j, r0 = t.h[j]!, r1 = t.h[j + 1]!;
  const a = r0[i]! * 0.001, b = r0[i + 1]! * 0.001, c = r1[i]! * 0.001, d = r1[i + 1]! * 0.001;
  const y = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  return { y, gx: inX ? ((b - a) * (1 - v) + (d - c) * v) / t.cell : 0, gz: inZ ? ((c - a) * (1 - u) + (d - b) * u) / t.cell : 0 };
}
/** The ground's height under p, bridges left out (the felt, rails and posts stand on it). */
export const groundY = (h: Pick<Hole, 'terrain'>, x: number, z: number): number => terrainAt(h.terrain, x, z).y;
/** What a ball at p rolls on: the ground, or a bridge's deck over it (margin: decks this much wider, for golfers standing beside the ball). */
export function surfaceAt(h: Pick<Hole, 'terrain' | 'bridges'>, x: number, z: number, margin = 0): { y: number; gx: number; gz: number; bridge: boolean } {
  const t = terrainAt(h.terrain, x, z);
  if (h.bridges) for (const br of h.bridges) {
    const d = onBridge(br, x, z, margin);
    if (d) return { y: t.y + d.y, gx: t.gx + d.gx, gz: t.gz + d.gz, bridge: true };
  }
  return { ...t, bridge: false };
}
export const surfaceY = (h: Pick<Hole, 'terrain' | 'bridges'>, x: number, z: number, margin = 0): number => surfaceAt(h, x, z, margin).y;

export interface Hole {
  name: string; jp: string; par: number;
  tee: Vec2; cup: Vec2;
  walls: Wall[]; posts: Post[]; zones: Zone[];
  gates?: Gate[];
  blocks?: Block[];
  roll?: number;            // the whole hole's rolling friction, x BALL.roll (polished wood < 1)
  terrain?: Terrain;        // real hills (none = flat)
  bridges?: Bridge[];
  tunnels?: Tunnel[];
  /** Page colours: the checkered ground, the rails, the plinth (presentation only). */
  /** Looks only. scenery: the props round the hole (src/golf/scenery.ts). */
  look?: { ground: [string, string]; rail?: string; base?: string; scenery?: 'dojo' | 'bamboo' | 'pond' | 'castle' | 'zen' | 'mill' | 'snow' | 'torii' | 'beach' };
}

export const BALL = {
  r: 0.06,              // radius (m): a bit big, so it reads on a PS1 screen
  roll: 0.9,            // rolling friction (m/s² of slowing on plain felt)
  bounce: 0.72,         // speed kept off a wall
  maxSpeed: 4.6,        // the hardest shot (m/s): rolls about 12 m on felt
  cupR: 0.13,           // the cup's radius
  stopSpeed: 0.04,      // slower than this (and no slope strong enough to move it) = stopped
  dt: 1 / 240,          // physics step (s): small, so fast balls don't pass through walls
};

/**
 * The cup is a real hole: while the ball's centre is over it, the ball falls (and tips toward the middle,
 * pushed by the edge it's dropping off). Dropped far enough = in. Reach the far side part-way down and it
 * hits the lip: fast enough to climb back out = a lip-out (slowed), otherwise it's knocked back in.
 * So a slow ball that clips the edge curls in, a firm one dead centre still drops, a fast one skims over.
 */
export const CUP = {
  g: 9.8,               // m/s², how fast it falls once over the hole
  catchDepth: 0.14,     // dropped this far (m) = in; dead centre that holds balls up to ~1.7 m/s
  pull: 1.5,              // m/s² toward the middle while over the hole (the edge tipping it in)
  lipBounce: 0.3,       // speed kept when knocked back into the cup off the far lip
  rideOut: 1,           // a glancing ball needs this x the climb energy to ride round the lip and out
};

/** drop/dropV: how far the ball has fallen into the cup (m) and how fast (m/s); 0 on the green. */
/** mark/back: breadcrumbs along the shot (a dry spot, and one at least WATER_BACK before it): where a ball that goes in the water is dropped. */
/** hidden: ticks left inside a tunnel (it's already at the exit, waiting to come out; still 'rolling'). */
export interface Ball { pos: Vec2; vel: Vec2; state: 'rolling' | 'stopped' | 'sunk' | 'water'; last: Vec2; drop: number; dropV: number; mark: Vec2; back: Vec2; hidden?: number }

export const newBall = (at: Vec2): Ball => ({ pos: { ...at }, vel: { x: 0, z: 0 }, state: 'stopped', last: { ...at }, drop: 0, dropV: 0, mark: { ...at }, back: { ...at } });
/** A ball in the water is dropped this far (or up to twice this) back along its path from where it went in. */
export const WATER_BACK = 0.15;

/** Hit the ball: dir is any vector (normalised here), power 0..1. */
export function shoot(b: Ball, dir: Vec2, power: number): void {
  const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z) || 1;
  const s = Math.max(0, Math.min(1, power)) * BALL.maxSpeed;
  b.last = { ...b.pos }; b.mark = { ...b.pos }; b.back = { ...b.pos };
  b.vel = { x: (dir.x / len) * s, z: (dir.z / len) * s };
  b.state = 'rolling'; b.drop = 0; b.dropV = 0; b.hidden = 0;
}

/** Is p in the zone? (its rectangle, the oval inside it, or its polygon: even-odd rule) */
export function inZone(z: Zone, p: Vec2): boolean {
  const x0 = Math.min(z.x0, z.x1), x1 = Math.max(z.x0, z.x1), z0 = Math.min(z.z0, z.z1), z1 = Math.max(z.z0, z.z1);
  if (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) return false;
  if (z.pts && z.pts.length >= 3) {
    let n = false;
    for (let i = 0, j = z.pts.length - 1; i < z.pts.length; j = i++) {
      const a = z.pts[i]!, b = z.pts[j]!;
      if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) / (b.z - a.z)) * (b.x - a.x)) n = !n;
    }
    return n;
  }
  if (z.shape === 'oval') {
    const rx = (x1 - x0) / 2, rz = (z1 - z0) / 2, dx = (p.x - x0 - rx) / (rx || 1), dz = (p.z - z0 - rz) / (rz || 1);
    return dx * dx + dz * dz <= 1;
  }
  return true;
}

/** The ground under a point: total pull (hills, bridges and currents) and friction multiplier. Later zones win for water. On a bridge's deck: no zones. */
function ground(h: Hole, p: Vec2, tick = 0): { sx: number; sz: number; f: number; water: boolean } {
  let sx = 0, sz = 0, f = 1, water = false;
  if (h.terrain || h.bridges) {
    const t = surfaceAt(h, p.x, p.z); sx = -HILL_G * t.gx; sz = -HILL_G * t.gz;
    if (t.bridge) return { sx, sz, f, water };
  }
  for (const z of h.zones) {
    if (!inZone(z, p)) continue;
    if (z.slope) { const k = z.tide && !z.water ? tideFactor(z.tide, tick) : 1; sx += z.slope.x * k; sz += z.slope.z * k; }
    if (z.friction !== undefined) f = z.friction;
    if (z.water && tidalWet(z, tick)) water = true;
  }
  return { sx, sz, f, water };
}

/** Push the ball out of a wall segment and bounce it. */
function collideWall(b: Ball, w: Wall): void {
  const ex = w.b.x - w.a.x, ez = w.b.z - w.a.z, len2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((b.pos.x - w.a.x) * ex + (b.pos.z - w.a.z) * ez) / len2));
  bounceOff(b, w.a.x + ex * t, w.a.z + ez * t, BALL.r);
}

/** A drum: bounce off the way bounceOff does, but leave with all the speed it came in with plus DRUM.kick. */
function drumOff(b: Ball, cx: number, cz: number, reach: number): boolean {
  const dx = b.pos.x - cx, dz = b.pos.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= reach * reach) return false;
  const d = Math.sqrt(d2) || 1e-6, nx = dx / d, nz = dz / d;
  b.pos.x = cx + nx * reach; b.pos.z = cz + nz * reach;
  const vn = b.vel.x * nx + b.vel.z * nz;
  if (vn >= 0) return false;
  const out = -vn + DRUM.kick;
  b.vel.x += (out - vn) * nx; b.vel.z += (out - vn) * nz;
  const sp = Math.sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z);
  if (sp > BALL.maxSpeed) { b.vel.x *= BALL.maxSpeed / sp; b.vel.z *= BALL.maxSpeed / sp; }
  return true;
}
/** Bounce off the nearest point (cx, cz) if the ball is within `reach` of it. */
function bounceOff(b: Ball, cx: number, cz: number, reach: number): void {
  const dx = b.pos.x - cx, dz = b.pos.z - cz, d2 = dx * dx + dz * dz;
  if (d2 >= reach * reach) return;
  const d = Math.sqrt(d2) || 1e-6, nx = dx / d, nz = dz / d;
  b.pos.x = cx + nx * reach; b.pos.z = cz + nz * reach;
  const vn = b.vel.x * nx + b.vel.z * nz;
  if (vn < 0) {   // moving into it: reflect the normal part, keep most of the rest
    b.vel.x -= (1 + BALL.bounce) * vn * nx; b.vel.z -= (1 + BALL.bounce) * vn * nz;
    b.vel.x *= 0.97; b.vel.z *= 0.97;
  }
}

/** One physics step. Returns events for sound and effects. */
export type BallEvent = 'wall' | 'lip' | 'sunk' | 'water' | 'drum' | 'tunnel' | 'out';
export function stepBall(b: Ball, h: Hole, tick = 0): BallEvent | null {
  if (b.state !== 'rolling') return null;
  if (b.hidden) { b.hidden--; return b.hidden ? null : 'out'; }   // underground
  const dt = BALL.dt, g = ground(h, b.pos, tick);
  g.f *= h.roll ?? 1;
  // Slope pulls; friction slows it along its direction of travel.
  b.vel.x += g.sx * dt; b.vel.z += g.sz * dt;
  const sp = Math.sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z);
  const fr = BALL.roll * g.f * dt;
  if (sp > fr) { b.vel.x -= (b.vel.x / sp) * fr; b.vel.z -= (b.vel.z / sp) * fr; } else { b.vel.x = 0; b.vel.z = 0; }
  b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt;
  let ev: BallEvent | null = null, drum = false;
  const before = b.vel.x * b.vel.x + b.vel.z * b.vel.z;
  for (const w of h.walls) collideWall(b, w);
  for (const p of h.posts) if (p.kind === 'drum') drum = drumOff(b, p.at.x, p.at.z, p.r + BALL.r) || drum; else bounceOff(b, p.at.x, p.at.z, p.r + BALL.r);
  if (h.gates) for (const gt of h.gates) if (gateClosed(gt, tick) && (gt.name !== 'flap' || flapStops(b, gt.wall))) collideWall(b, gt.wall);
  if (h.bridges) for (const br of h.bridges) if (br.rails || br.fromAbove) for (const w of bridgeRails(br)) collideWall(b, w);
  const after = b.vel.x * b.vel.x + b.vel.z * b.vel.z;
  if (drum) ev = 'drum'; else if (after < before * 0.9 && before > 0.2) ev = 'wall';
  // Tunnels: over a mouth = in; it waits underground (hidden) and comes out at the exit.
  if (h.tunnels) for (const t of h.tunnels) {
    const tx = b.pos.x - t.a.x, tz = b.pos.z - t.a.z;
    if (tx * tx + tz * tz >= TUNNEL.r * TUNNEL.r || !tunnelOpen(t, tick)) continue;
    const o = tunnelOut(t), sp = Math.sqrt(after), s = t.bucket ? Math.min(BALL.maxSpeed, BUCKET.out + sp * BUCKET.keep) : Math.max(TUNNEL.min, Math.min(BALL.maxSpeed, sp * TUNNEL.keep));
    b.pos = { x: t.b.x, z: t.b.z }; b.vel = { x: o.x * s, z: o.z * s }; b.drop = 0; b.dropV = 0;
    b.mark = { ...b.pos }; b.back = { ...b.pos }; b.hidden = tunnelTicks(t);
    return 'tunnel';
  }
  // The cup (see CUP).
  const cx = h.cup.x - b.pos.x, cz = h.cup.z - b.pos.z, d2 = cx * cx + cz * cz, R = BALL.cupR;
  const over = d2 < R * R;
  if (over) {
    b.dropV += CUP.g * dt; b.drop += b.dropV * dt;
    const d = Math.sqrt(d2);
    if (d > 1e-6) { b.vel.x += (cx / d) * CUP.pull * dt; b.vel.z += (cz / d) * CUP.pull * dt; }
    if (b.drop >= CUP.catchDepth) { b.state = 'sunk'; b.pos = { ...h.cup }; b.vel = { x: 0, z: 0 }; return 'sunk'; }
  } else if (b.drop > 0) {
    const d = Math.sqrt(d2), nx = -cx / d, nz = -cz / d;   // outward, at the far lip
    const vn = b.vel.x * nx + b.vel.z * nz, climb = 2 * CUP.g * b.drop;
    const tx = b.vel.x - vn * nx, tz = b.vel.z - vn * nz, v2 = b.vel.x * b.vel.x + b.vel.z * b.vel.z;
    if (vn * vn > climb) {   // climbs straight back out, losing the speed it took to get up again
      const out = Math.sqrt(vn * vn - climb);
      b.vel.x += (out - vn) * nx; b.vel.z += (out - vn) * nz;
      b.drop = 0; b.dropV = 0; ev = 'lip';
    } else if (v2 > climb * CUP.rideOut) {   // a glancing hit: rides round the lip and spins out sideways (a horseshoe)
      const t = Math.sqrt(tx * tx + tz * tz) || 1, out = Math.sqrt(v2 - climb * CUP.rideOut);
      b.vel.x = (tx / t) * out; b.vel.z = (tz / t) * out;
      b.drop = 0; b.dropV = 0; ev = 'lip';
    } else {                 // knocked back in
      b.pos.x = h.cup.x + nx * R * 0.999; b.pos.z = h.cup.z + nz * R * 0.999;
      if (vn > 0) { b.vel.x -= (1 + CUP.lipBounce) * vn * nx; b.vel.z -= (1 + CUP.lipBounce) * vn * nz; }
      ev = 'wall';
    }
  }
  const sp2 = Math.sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z);
  if (ground(h, b.pos, tick).water) { b.state = 'water'; b.vel = { x: 0, z: 0 }; return 'water'; }
  // Breadcrumbs: every WATER_BACK of travel, the last dry mark becomes `back` (always a spot the ball really rolled over;
  // never on a tidal flat, which is dry only for now).
  const tidal = h.zones.length > 0 && onTidal(h, b.pos);
  const mx = b.pos.x - b.mark.x, mz = b.pos.z - b.mark.z;
  if (!tidal && mx * mx + mz * mz >= WATER_BACK * WATER_BACK) { b.back = b.mark; b.mark = { x: b.pos.x, z: b.pos.z }; }
  // Stopped: slow, and the slope here can't beat friction at rest (never while it's dropping into the cup). On a tidal
  // flat it doesn't count as stopped: it sits there (still rolling, at no speed) until the tide comes in over it.
  const pull = Math.sqrt(g.sx * g.sx + g.sz * g.sz);
  if (!over && b.drop === 0 && sp2 < BALL.stopSpeed && pull < BALL.roll * g.f * 1.2) {
    b.vel = { x: 0, z: 0 };
    if (!tidal) b.state = 'stopped';
  }
  return ev;
}

/**
 * Water: dropped beside where it went in, like real mini golf (the stroke counts, plus one penalty stroke).
 * Reviews of other golf games single out "back to where you shot from" as the disheartening version.
 * The drop is a breadcrumb 0.15-0.3 m back along the ball's own path, so it is always dry ground it rolled over.
 */
export function fromWater(b: Ball): void { b.pos = { ...b.back }; b.vel = { x: 0, z: 0 }; b.state = 'stopped'; b.drop = 0; b.dropV = 0; }

/** Is p in the water (and not on a bridge over it)? */
export const wetAt = (h: Hole, p: Vec2, tick = 0): boolean => ground(h, p, tick).water;

/** Run a whole shot to the end (tests, ghost replays). Returns the end state and how many steps it took. */
export function simulateShot(h: Hole, from: Vec2, dir: Vec2, power: number, maxSteps = 240 * 30, startTick = 0): { ball: Ball; steps: number } {
  const b = newBall(from);
  shoot(b, dir, power);
  let steps = 0;
  while (b.state === 'rolling' && steps < maxSteps) { stepBall(b, h, startTick + steps); steps++; }
  return { ball: b, steps };
}

/** Walls round a list of corners (a closed loop). */
export function loop(...pts: [number, number][]): Wall[] {
  return pts.map((p, i) => { const q = pts[(i + 1) % pts.length]!; return { a: { x: p[0], z: p[1] }, b: { x: q[0], z: q[1] } }; });
}

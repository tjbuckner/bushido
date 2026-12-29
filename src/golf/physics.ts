/**
 * Samurai mini-golf: the ball. Pure and renderer-free like src/sim (no DOM, no Math.random, no trig),
 * so a shot can be replayed exactly later (ghost balls online: send the shot, every screen re-runs it).
 *
 * The course is flat ground seen from above: x across, z along the hole (metres). Walls are line
 * segments, posts are round bumpers, zones change the ground (slope, sand, ice, water).
 */

export interface Vec2 { x: number; z: number }
/** A wall from a to b (the ball bounces off either side). */
export interface Wall { a: Vec2; b: Vec2 }
/** A round bumper (bamboo stalk, rock, lantern). */
export interface Post { at: Vec2; r: number; kind?: 'bamboo' | 'pillar' | 'lantern' }   // kind: how the page draws it
/** A solid block the page draws (a tower, a boat); its walls are listed in the hole's walls too. */
export interface Block { x0: number; z0: number; x1: number; z1: number; height: number; colour: string }
/** A rectangle of special ground. slope: the downhill pull (m/s², x and z); friction: multiplies rolling friction; water: ball is lost. */
export interface Zone { x0: number; z0: number; x1: number; z1: number; slope?: Vec2; friction?: number; water?: boolean; name?: string; colour?: string }   // colour: the page's, presentation only

/**
 * A wall that is only there part of the time (a water wheel's paddle, a sliding door). Closed while
 * (tick + offset) mod period < closed, in ticks of the hole's 240 Hz clock: whole numbers, so every
 * screen agrees on exactly when it's shut.
 */
export interface Gate { wall: Wall; period: number; closed: number; offset?: number; name?: string }
export const gateClosed = (g: Gate, tick: number): boolean => (tick + (g.offset ?? 0)) % g.period < g.closed;

export interface Hole {
  name: string; jp: string; par: number;
  tee: Vec2; cup: Vec2;
  walls: Wall[]; posts: Post[]; zones: Zone[];
  gates?: Gate[];
  blocks?: Block[];
  roll?: number;            // the whole hole's rolling friction, x BALL.roll (polished wood < 1)
  /** Page colours: the checkered ground, the rails, the plinth (presentation only). */
  /** Looks only. scenery: the props round the hole (src/golf/scenery.ts). */
  look?: { ground: [string, string]; rail?: string; base?: string; scenery?: 'dojo' | 'bamboo' | 'pond' | 'castle' | 'mill' | 'beach' };
}

export const BALL = {
  r: 0.06,              // radius (m): a bit big, so it reads on a PS1 screen
  roll: 0.9,            // rolling friction (m/s² of slowing on plain felt)
  bounce: 0.72,         // speed kept off a wall
  maxSpeed: 4.6,        // the hardest shot (m/s): rolls about 12 m on felt
  cupR: 0.13,           // the cup's radius
  sinkSpeed: 1.5,       // faster than this over the cup and it lips out
  stopSpeed: 0.04,      // slower than this (and no slope strong enough to move it) = stopped
  dt: 1 / 240,          // physics step (s): small, so fast balls don't pass through walls
};

export interface Ball { pos: Vec2; vel: Vec2; state: 'rolling' | 'stopped' | 'sunk' | 'water'; last: Vec2 }

export const newBall = (at: Vec2): Ball => ({ pos: { ...at }, vel: { x: 0, z: 0 }, state: 'stopped', last: { ...at } });

/** Hit the ball: dir is any vector (normalised here), power 0..1. */
export function shoot(b: Ball, dir: Vec2, power: number): void {
  const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z) || 1;
  const s = Math.max(0, Math.min(1, power)) * BALL.maxSpeed;
  b.last = { ...b.pos };
  b.vel = { x: (dir.x / len) * s, z: (dir.z / len) * s };
  b.state = 'rolling';
}

const inZone = (z: Zone, p: Vec2) => p.x >= Math.min(z.x0, z.x1) && p.x <= Math.max(z.x0, z.x1) && p.z >= Math.min(z.z0, z.z1) && p.z <= Math.max(z.z0, z.z1);

/** The ground under a point: total slope pull and friction multiplier. Later zones win for water. */
function ground(h: Hole, p: Vec2): { sx: number; sz: number; f: number; water: boolean } {
  let sx = 0, sz = 0, f = 1, water = false;
  for (const z of h.zones) {
    if (!inZone(z, p)) continue;
    if (z.slope) { sx += z.slope.x; sz += z.slope.z; }
    if (z.friction !== undefined) f = z.friction;
    if (z.water) water = true;
  }
  return { sx, sz, f, water };
}

/** Push the ball out of a wall segment and bounce it. */
function collideWall(b: Ball, w: Wall): void {
  const ex = w.b.x - w.a.x, ez = w.b.z - w.a.z, len2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((b.pos.x - w.a.x) * ex + (b.pos.z - w.a.z) * ez) / len2));
  bounceOff(b, w.a.x + ex * t, w.a.z + ez * t, BALL.r);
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
export function stepBall(b: Ball, h: Hole, tick = 0): 'wall' | 'sunk' | 'water' | null {
  if (b.state !== 'rolling') return null;
  const dt = BALL.dt, g = ground(h, b.pos);
  g.f *= h.roll ?? 1;
  // Slope pulls; friction slows it along its direction of travel.
  b.vel.x += g.sx * dt; b.vel.z += g.sz * dt;
  const sp = Math.sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z);
  const fr = BALL.roll * g.f * dt;
  if (sp > fr) { b.vel.x -= (b.vel.x / sp) * fr; b.vel.z -= (b.vel.z / sp) * fr; } else { b.vel.x = 0; b.vel.z = 0; }
  b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt;
  let ev: 'wall' | null = null;
  const before = b.vel.x * b.vel.x + b.vel.z * b.vel.z;
  for (const w of h.walls) collideWall(b, w);
  for (const p of h.posts) bounceOff(b, p.at.x, p.at.z, p.r + BALL.r);
  if (h.gates) for (const gt of h.gates) if (gateClosed(gt, tick)) collideWall(b, gt.wall);
  const after = b.vel.x * b.vel.x + b.vel.z * b.vel.z;
  if (after < before * 0.9 && before > 0.2) ev = 'wall';
  // The cup: slow enough over it = in.
  const cx = b.pos.x - h.cup.x, cz = b.pos.z - h.cup.z;
  const sp2 = Math.sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z);
  if (cx * cx + cz * cz < BALL.cupR * BALL.cupR && sp2 < BALL.sinkSpeed) { b.state = 'sunk'; b.pos = { ...h.cup }; b.vel = { x: 0, z: 0 }; return 'sunk'; }
  if (ground(h, b.pos).water) { b.state = 'water'; b.vel = { x: 0, z: 0 }; return 'water'; }
  // Stopped: slow, and the slope here can't beat friction at rest.
  const pull = Math.sqrt(g.sx * g.sx + g.sz * g.sz);
  if (sp2 < BALL.stopSpeed && pull < BALL.roll * g.f * 1.2) { b.state = 'stopped'; b.vel = { x: 0, z: 0 }; }
  return ev;
}

/** Water: back to where the shot was taken (the stroke still counts, plus one penalty stroke). */
export function fromWater(b: Ball): void { b.pos = { ...b.last }; b.vel = { x: 0, z: 0 }; b.state = 'stopped'; }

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

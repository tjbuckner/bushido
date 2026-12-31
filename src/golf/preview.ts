import { newBall, shoot, stepBall, type Hole, type Vec2 } from './physics';

/**
 * The aim line: the ball's path from `from` along `dir`, off walls and posts, for `len` metres,
 * as `dots` evenly spaced points. Runs the real physics on flat felt (slopes, sand, ice, water and moving hazards
 * left out on purpose: the line shows the line, the player reads the green).
 */
export function previewPath(h: Hole, from: Vec2, dir: Vec2, len: number, dots: number): Vec2[] {
  const flat: Hole = { ...h, zones: [], gates: (h.gates ?? []).filter((g) => g.name === 'flap'), tunnels: [], terrain: undefined, bridges: h.bridges?.map((b) => ({ ...b, height: 0 })), cup: { x: 1e9, z: 1e9 } };   // bridges flat: their rails still bounce it   // no cup (the line runs over it), no moving hazards (timing is yours)
  const b = newBall(from);
  shoot(b, dir, 1);
  const out: Vec2[] = [];
  const gap = len / dots;
  let run = 0, next = gap * 0.7, prev = { ...b.pos };
  for (let i = 0; i < 240 * 4 && out.length < dots && b.state === 'rolling'; i++) {
    stepBall(b, flat);
    const dx = b.pos.x - prev.x, dz = b.pos.z - prev.z;
    run += Math.sqrt(dx * dx + dz * dz);
    prev = { ...b.pos };
    if (run >= next) { out.push({ ...b.pos }); next += gap; }
  }
  return out;
}

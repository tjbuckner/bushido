import { loop, type Block, type Gate, type Hole, type Post, type Wall } from './physics';

/** A solid block: its four walls for the physics, and the block for the page to draw. */
const block = (x0: number, z0: number, x1: number, z1: number, height: number, colour: string): { walls: Wall[]; block: Block } =>
  ({ walls: loop([x0, z0], [x1, z0], [x1, z1], [x0, z1]), block: { x0, z0, x1, z1, height, colour } });
const towerL = block(-1.5, 6.5, -0.38, 6.8, 0.7, '#8a8070'), towerR = block(0.38, 6.5, 1.5, 6.8, 0.7, '#8a8070');
const boat = block(0.6, 8, 1.4, 10.4, 0.35, '#5a3e26');
const stubA = block(-1.3, 4.6, -0.7, 5.2, 0.2, '#8a1e1e'), stubB = block(-1.3, 6.8, -0.7, 7.4, 0.2, '#8a1e1e');   // the broken bridge's ends
const snowbank = block(-1.6, 9.4, 0.95, 9.9, 0.3, '#dfe4e8');
/** A torii's two pillars (the page draws the beams across each pair). Across x if `alongZ`, else across z. */
const torii = (x: number, z: number, half: number, alongZ: boolean): Post[] => [-1, 1].map((s) => ({ at: alongZ ? { x: x + s * half, z } : { x, z: z + s * half }, r: 0.07, kind: 'torii' as const }));
const rock = (x: number, z: number, r: number): Post => ({ at: { x, z }, r, kind: 'rock' });

/**
 * The course: 9 holes (shapes, ground and hazards as data; the page and scenery.ts draw them).
 * Units are metres; the tee is at (0, 0) and the hole runs toward +z. tests/golf.ts checks every
 * ball stays inside, comes to rest, and that each hole can be made in par.
 */

/** The water wheel: 8 paddles; one dips into the channel across `wall` for `closed` of every `period` ticks (240 = 1 s). */
export const WHEEL = { paddles: 8, radius: 0.75, height: 0.6 };
const wheelGate = (wall: Wall): Gate => ({ wall, period: 480, closed: 190, name: 'wheel' });

export const COURSE: Hole[] = [
  {
    // 1. Learn the power: a polished floor runs fast and straight, two pillars to keep it honest.
    name: 'Dojo floor', jp: '道場', par: 2,
    tee: { x: 0, z: 0 }, cup: { x: 0, z: 8.4 },
    walls: loop([-0.6, -0.6], [0.6, -0.6], [0.6, 10.2], [-0.6, 10.2]),
    posts: [{ at: { x: -0.3, z: 3.8 }, r: 0.11, kind: 'pillar' }, { at: { x: 0.33, z: 5.8 }, r: 0.11, kind: 'pillar' }],
    zones: [], roll: 0.75,
    look: { ground: ['#9a6a3a', '#8e6036'], rail: '#3a2414', scenery: 'dojo' },
  },
  {
    // 2. An S-bend through the grove: go round the stalks, or thread the one straight gap through them.
    name: 'Bamboo grove', jp: '竹林', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: -2, z: 7.0 },
    walls: loop([-0.7, -0.6], [0.7, -0.6], [0.7, 4.6], [-1.0, 4.6], [-1.3, 5.6], [-1.3, 7.8], [-2.7, 7.8], [-2.7, 3.4], [-1.5, 3.4], [-0.7, 2.3]),
    posts: [[-0.1, 4.05], [-0.95, 4.25], [-1.75, 3.8], [-2.25, 5.2], [-1.65, 5.9], [-2.4, 6.45], [-1.6, 7.35]].map(([x, z]) => ({ at: { x: x!, z: z! }, r: 0.06 })),
    zones: [],
    look: { ground: ['#4d6b34', '#466230'], scenery: 'bamboo' },
  },
  {
    // 3. A narrow arched bridge over the koi pond, no rails: too soft and it rolls back, off the side and it's wet.
    name: 'Koi pond bridge', jp: '鯉', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: 0.25, z: 8.7 },
    walls: loop([-2, -0.6], [2, -0.6], [2, 10], [-2, 10]),
    posts: [],
    zones: [
      { name: 'pond', x0: -2, z0: 2.5, x1: -0.3, z1: 7, water: true },
      { name: 'pond', x0: 0.3, z0: 2.5, x1: 2, z1: 7, water: true },
      { name: 'bridge', x0: -0.3, z0: 2.5, x1: 0.3, z1: 4.75, slope: { x: 0, z: -1.3 }, colour: '#b0242a' },   // up the arch
      { name: 'bridge', x0: -0.3, z0: 4.75, x1: 0.3, z1: 7, slope: { x: 0, z: 1.3 }, colour: '#9c1f25' },     // and down
    ],
    look: { ground: ['#4f7a3e', '#48713a'], scenery: 'pond' },
  },
  {
    // 4. Up the castle ramp and through the gate; a stone lantern guards the cup. Stone courtyard: a bit faster.
    name: 'Castle gate', jp: '城門', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: -0.4, z: 8.9 },
    walls: [
      ...loop([-1.5, -0.6], [1.5, -0.6], [1.5, 10], [-1.5, 10]),
      ...towerL.walls, ...towerR.walls,   // the gate's towers
    ],
    blocks: [towerL.block, towerR.block],
    posts: [{ at: { x: 0.05, z: 7.75 }, r: 0.16, kind: 'lantern' }],
    zones: [{ name: 'ramp', x0: -1.5, z0: 3, x1: 1.5, z1: 5.5, slope: { x: 0, z: -0.8 }, colour: '#857f6e' }], roll: 0.8,
    look: { ground: ['#6f6a5c', '#666154'], rail: '#2c2a26', scenery: 'castle' },
  },
  {
    // 5. Kare-sansui: raked gravel is slow and full of rocks. Straight across it is the short way (full power,
    //    thread the rocks); the moss path round the edge is safe but long.
    name: 'Zen garden', jp: '枯山水', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: 1.2, z: 7.9 },
    walls: loop([-2, -0.6], [2, -0.6], [2, 9], [-2, 9]),
    posts: [rock(0.85, 3.0, 0.25), rock(0.2, 4.6, 0.28), rock(1.55, 4.5, 0.3), rock(-0.55, 6.2, 0.25), rock(1.75, 6.3, 0.2)],
    zones: [{ name: 'gravel', x0: -1.2, z0: 0.8, x1: 2, z1: 7, friction: 1.6, colour: '#948e7e' }],
    look: { ground: ['#4a6236', '#445a32'], rail: '#2a2620', scenery: 'zen' },
  },
  {
    // 6. The mill channel: a turning water wheel blocks it most of the time. Time your putt; a hard bank off the corner can drop in.
    name: 'Water wheel', jp: '水車', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: 1.3, z: 9.2 },
    walls: loop([-0.5, -0.6], [0.5, -0.6], [0.5, 6.5], [2.5, 6.5], [2.5, 10], [0.6, 10], [-0.5, 8.9]),
    posts: [],
    gates: [wheelGate({ a: { x: -0.5, z: 4.5 }, b: { x: 0.5, z: 4.5 } })],
    zones: [{ name: 'stream', x0: -0.5, z0: 6.5, x1: 0.5, z1: 10, slope: { x: 0.5, z: 0 }, colour: '#3f6f8a' }],   // the tail race nudges toward the cup
    look: { ground: ['#55753f', '#4e6c3a'], scenery: 'mill' },
  },
  {
    // 7. A frozen stream: the bridge's middle has fallen in, so cross on the ice, which drifts you toward the
    //    open water. Past the snowbank, back left to the cup.
    name: 'Snow bridge', jp: '雪橋', par: 4,
    tee: { x: 0, z: 0 }, cup: { x: -1.0, z: 10.7 },
    walls: [...loop([-1.6, -0.6], [1.6, -0.6], [1.6, 12.5], [-1.6, 12.5]), ...stubA.walls, ...stubB.walls, ...snowbank.walls],
    blocks: [stubA.block, stubB.block, snowbank.block],
    posts: [],
    zones: [
      { name: 'ice', x0: -0.3, z0: 4, x1: 1.6, z1: 8, friction: 0.25, slope: { x: -0.15, z: 0 }, colour: '#b8d0da' },
      { name: 'ice', x0: -1.6, z0: 4, x1: -0.3, z1: 8, friction: 0.25, colour: '#b8d0da' },
      { name: 'open water', x0: -1.6, z0: 5.2, x1: -0.3, z1: 6.8, water: true },
    ],
    look: { ground: ['#7c868e', '#76808a'], rail: '#3a3c40', base: '#1a1c20', scenery: 'snow' },
  },
  {
    // 8. A path of torii to a shrine: thread the gates and bank off the corner, through the second pair, into the cup.
    name: 'Torii path', jp: '鳥居', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: 3.3, z: 4.8 },
    walls: loop([-0.7, -0.6], [0.7, -0.6], [0.7, 4.0], [4.0, 4.0], [4.0, 5.6], [0.3, 5.6], [-0.7, 4.6]),
    posts: [...torii(0, 1.6, 0.42, true), ...torii(0, 3.0, 0.42, true), ...torii(1.7, 4.8, 0.42, false), ...torii(2.6, 4.8, 0.42, false)],
    zones: [], roll: 0.85,
    look: { ground: ['#5c6a48', '#566444'], rail: '#2a2220', scenery: 'torii' },
  },
  {
    // 9. Ganryū Island, the finale: a long beach hole. Sand along the shore, tide pools, a beached boat.
    name: 'Ganryū Island', jp: '巌流島', par: 4,
    tee: { x: 0, z: 0 }, cup: { x: 0.2, z: 12.8 },
    walls: [
      ...loop([-1.2, -0.6], [1.2, -0.6], [2.5, 2], [2.5, 11], [1.4, 14], [-1.4, 14], [-2.5, 11], [-2.5, 2]),
      ...boat.walls,   // the beached boat
    ],
    blocks: [boat.block],
    posts: [],
    zones: [
      { name: 'sand', x0: -2.5, z0: -0.6, x1: -1.5, z1: 14, friction: 2.5 },
      { name: 'sand', x0: 1.5, z0: -0.6, x1: 2.5, z1: 14, friction: 2.5 },
      { name: 'tide pool', x0: -0.45, z0: 5.2, x1: 0.6, z1: 6.2, water: true },
      { name: 'tide pool', x0: -1.9, z0: 9, x1: -0.9, z1: 10, water: true },
    ],
    look: { ground: ['#6d8a4a', '#658044'], scenery: 'beach' },
  },
];

/** Test holes (golf/?test=1): the putting feel and every ground type. */
export const TEST_HOLES: Hole[] = [
  {
    name: 'Practice green', jp: '稽古', par: 2,
    tee: { x: 0, z: 0 }, cup: { x: 3.3, z: 6.4 },
    walls: loop([-0.6, -0.6], [0.6, -0.6], [0.6, 5.8], [4, 5.8], [4, 7], [-0.6, 7]),
    posts: [], zones: [],
  },
  {
    name: 'Every ground', jp: '試し', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: 0.6, z: 8.6 },
    walls: loop([-1.5, -0.6], [1.5, -0.6], [1.5, 9.4], [-1.5, 9.4]),
    posts: [-1.1, -0.55, 0, 0.55, 1.1].map((x, k) => ({ at: { x: x + (k % 2 ? 0.1 : -0.1), z: 6.4 + (k % 2) * 0.35 }, r: 0.07 })),
    zones: [
      { name: 'ramp', x0: -1.5, z0: 2, x1: 1.5, z1: 3.6, slope: { x: 0, z: -1.6 } },
      { name: 'sand', x0: -1.5, z0: 4.2, x1: -0.3, z1: 5.6, friction: 5 },
      { name: 'water', x0: 0.4, z0: 4.4, x1: 1.5, z1: 5.4, water: true },
      { name: 'ice', x0: -1.5, z0: 7.4, x1: 1.5, z1: 8, friction: 0.25 },
    ],
  },
];

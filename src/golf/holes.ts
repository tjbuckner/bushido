import { loop, type Hole } from './physics';
import { fromFile, type HoleFile } from './holefile';
import h1 from './course/1.json';
import h2 from './course/2.json';
import h3 from './course/3.json';
import h4 from './course/4.json';
import h5 from './course/5.json';
import h6 from './course/6.json';
import h7 from './course/7.json';
import h8 from './course/8.json';
import h9 from './course/9.json';

/**
 * The course: 9 holes, one JSON file each in course/ (edit them with golf/edit.html; holefile.ts has the format).
 * Units are metres; the tee is at (0, 0) and the hole runs toward +z. tests/golf.ts checks every
 * ball stays inside, comes to rest, and that each hole can be made in par.
 */

/** The water wheel: 8 paddles; one dips into the channel across `wall` for `closed` of every `period` ticks (240 = 1 s). */
export const WHEEL = { paddles: 8, radius: 0.75, height: 0.6 };

export const COURSE: Hole[] = [h1, h2, h3, h4, h5, h6, h7, h8, h9].map((f) => fromFile(f as unknown as HoleFile));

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

import { loop, type Hole } from './physics';

/**
 * Grey-box holes: shapes and ground types to tune the putting feel on, before the real course
 * (docs/golf.md has the shortlist). Units are metres; the tee is near (0, 0), the hole runs toward +z.
 */
export const HOLES: Hole[] = [
  {
    name: 'Practice green', jp: '稽古', par: 2,
    tee: { x: 0, z: 0 }, cup: { x: 3.3, z: 6.4 },
    // A lane, then a dogleg right: bank it off the far wall or play it in two.
    walls: loop([-0.6, -0.6], [0.6, -0.6], [0.6, 5.8], [4, 5.8], [4, 7], [-0.6, 7]),
    posts: [], zones: [],
  },
  {
    name: 'Every ground', jp: '試し', par: 3,
    tee: { x: 0, z: 0 }, cup: { x: 0.6, z: 8.6 },
    walls: loop([-1.5, -0.6], [1.5, -0.6], [1.5, 9.4], [-1.5, 9.4]),
    // Bamboo stalks to thread, near the cup.
    posts: [-1.1, -0.55, 0, 0.55, 1.1].map((x, k) => ({ at: { x: x + (k % 2 ? 0.1 : -0.1), z: 6.4 + (k % 2) * 0.35 }, r: 0.07 })),
    zones: [
      { name: 'ramp', x0: -1.5, z0: 2, x1: 1.5, z1: 3.6, slope: { x: 0, z: -1.6 } },   // uphill: too soft rolls back
      { name: 'sand', x0: -1.5, z0: 4.2, x1: -0.3, z1: 5.6, friction: 5 },
      { name: 'water', x0: 0.4, z0: 4.4, x1: 1.5, z1: 5.4, water: true },
      { name: 'ice', x0: -1.5, z0: 7.4, x1: 1.5, z1: 8, friction: 0.25 },
    ],
  },
];

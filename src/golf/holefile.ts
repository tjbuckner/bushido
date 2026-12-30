import { loop, type Block, type Hole, type Terrain, type Vec2 } from './physics';

/**
 * A hole as saved in src/golf/course/<n>.json (and edited by golf/edit.html). The same as a Hole, except
 * that a block's four walls are not listed: fromFile adds them (after the hole's own walls), so moving a
 * block in the editor moves its walls too.
 */
export type HoleFile = Omit<Hole, 'walls'> & { walls: Hole['walls']; note?: string };

/** The walls round a block, in the order the course has always used. */
export const blockWalls = (b: Block) => loop([b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]);

/** Where the editor keeps the hole it's working on, for golf/?draft=1 to play. */
export const DRAFT_KEY = 'chanbara.golf.draft';

export function fromFile(f: HoleFile): Hole {
  return { ...f, walls: [...f.walls, ...(f.blocks ?? []).flatMap(blockWalls)] };
}

/** The themes (scenery round the hole, src/golf/scenery.ts), and colours that suit each as a starting point. */
export const THEMES = {
  dojo: { label: 'Dojo', ground: ['#9a6a3a', '#8e6036'], rail: '#3a2414' },
  bamboo: { label: 'Bamboo grove', ground: ['#4d6b34', '#466230'] },
  pond: { label: 'Koi pond', ground: ['#4f7a3e', '#48713a'] },
  castle: { label: 'Castle', ground: ['#6f6a5c', '#666154'], rail: '#2c2a26' },
  zen: { label: 'Zen garden', ground: ['#4a6236', '#445a32'], rail: '#2a2620' },
  mill: { label: 'Water mill', ground: ['#55753f', '#4e6c3a'] },
  snow: { label: 'Snow', ground: ['#7c868e', '#76808a'], rail: '#3a3c40', base: '#1a1c20' },
  torii: { label: 'Torii shrine', ground: ['#5c6a48', '#566444'], rail: '#2a2220' },
  beach: { label: 'Ganryū Island (beach)', ground: ['#6d8a4a', '#658044'] },
} as const satisfies Record<string, { label: string; ground: readonly [string, string]; rail?: string; base?: string }>;
export type ThemeId = keyof typeof THEMES;

/** Ground colours the page uses when a zone has no colour of its own. */
export const GROUND: Record<string, string> = { felt: '#2f6b3a', felt2: '#2a6234', sand: '#c9b27a', ice: '#bfe0ea', water: '#24486a', ramp: '#4f8a52' };
/** The colour of the felt at p (checkered: odd cells), the last zone covering it wins. */
export function groundColour(h: Pick<Hole, 'zones' | 'look'>, p: Vec2, odd: boolean): string {
  let c = h.look ? h.look.ground[odd ? 1 : 0] : odd ? GROUND.felt2! : GROUND.felt!;
  for (const z of h.zones) {
    if (p.x < Math.min(z.x0, z.x1) || p.x > Math.max(z.x0, z.x1) || p.z < Math.min(z.z0, z.z1) || p.z > Math.max(z.z0, z.z1)) continue;
    c = z.colour ?? (z.water ? GROUND.water! : z.friction !== undefined && z.friction > 1 ? GROUND.sand! : z.friction !== undefined ? GROUND.ice! : z.slope ? GROUND.ramp! : c);
  }
  return c;
}

/** A level terrain covering the box (plus a cell all round), corners on multiples of `cell`. */
export function flatTerrain(b: { x0: number; z0: number; x1: number; z1: number }, cell: number): Terrain {
  const x0 = Math.floor(b.x0 / cell + 1e-6) * cell - cell, z0 = Math.floor(b.z0 / cell + 1e-6) * cell - cell;
  const cols = Math.ceil((b.x1 - x0) / cell - 1e-6) + 2, rows = Math.ceil((b.z1 - z0) / cell - 1e-6) + 2;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { x0: r(x0), z0: r(z0), cell, h: Array.from({ length: rows }, () => new Array<number>(cols).fill(0)) };
}
/** The same ground on a new grid (a bigger box, finer or coarser cells): each new corner takes the old height there. */
export function resampleTerrain(to: Terrain, heightAt: (x: number, z: number) => number): Terrain {
  return { ...to, h: to.h.map((row, j) => row.map((_, i) => Math.round(heightAt(to.x0 + i * to.cell, to.z0 + j * to.cell) * 1000))) };
}
export const isLevel = (t: Terrain | undefined) => !t || t.h.every((r) => r.every((v) => v === 0));

/** Numbers to the millimetre, so files stay readable (and float noise from dragging never lands in them). */
const mm = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
/** JSON with one wall / post / zone per line, so a change to a hole is a small, readable diff. */
export function formatHole(f: HoleFile): string {
  const lines = Object.entries(f).filter(([, v]) => v !== undefined).map(([k, v]) => {
    if (k === 'terrain') {   // one row of heights per line
      const t = v as Terrain;
      return `  "terrain": {"x0":${JSON.stringify(t.x0, mm)},"z0":${JSON.stringify(t.z0, mm)},"cell":${JSON.stringify(t.cell, mm)},"h":[\n${t.h.map((r) => '    ' + JSON.stringify(r.map((n) => Math.round(n)))).join(',\n')}\n  ]}`;
    }
    if (Array.isArray(v) && k !== 'ground') {
      if (!v.length) return `  "${k}": []`;
      return `  "${k}": [\n${v.map((x) => '    ' + JSON.stringify(x, mm)).join(',\n')}\n  ]`;
    }
    return `  "${k}": ${JSON.stringify(v, mm)}`;
  });
  return `{\n${lines.join(',\n')}\n}\n`;
}

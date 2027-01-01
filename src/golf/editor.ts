/**
 * The mini-golf hole editor (golf/edit.html): a top-down view of one course hole to reshape and re-dress.
 * Edits the hole file (holefile.ts) directly; Save writes src/golf/course/<n>.json through the dev server
 * (vite.config.ts /__golfhole), so a commit and push puts it live. Play keeps the hole in localStorage and
 * opens it in the game beside the editor (golf/?draft=1). Run checks = tests/golf.ts's checks, in a worker.
 *
 * View: x to the right, z up the screen (the tee at the bottom, the hole running away from you, as in the game).
 */
import { BALL, HILL_G, TUNNEL, inZone, onBridge, terrainAt, tunnelOut, wetAt, type Block, type Bridge, type Gate, type Post, type Terrain, type Tunnel, type Vec2, type Wall, type Zone } from './physics';
import { DRAFT_KEY, THEMES, flatTerrain, formatHole, fromFile, groundColour, isLevel, resampleTerrain, type HoleFile, type ThemeId } from './holefile';
import { insideWalls } from './plan';

type Tool = 'select' | 'wall' | 'zone' | 'post' | 'block' | 'wheel' | 'tee' | 'cup' | 'hills' | 'bridge' | 'tunnel';
type BrushMode = 'raise' | 'lower' | 'smooth' | 'flatten' | 'ramp';
type Sel =
  | { t: 'tee' } | { t: 'cup' } | { t: 'vertex'; p: Vec2 } | { t: 'wall'; i: number } | { t: 'post'; i: number }
  | { t: 'zone'; i: number } | { t: 'block'; i: number } | { t: 'gate'; i: number } | { t: 'bridge'; i: number } | { t: 'bridgeEnd'; i: number; k: 0 | 1 }
  | { t: 'corner'; of: 'zone' | 'block'; i: number; k: number } | { t: 'gateEnd'; i: number; k: 0 | 1 }
  | { t: 'tunnel'; i: number } | { t: 'tunnelEnd'; i: number; k: 0 | 1 };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), g = cv.getContext('2d')!;
const CELL = 0.25;   // the page's felt grid (main.ts)

// ---- state ----
let slot = Number(new URLSearchParams(location.search).get('hole') ?? localStorage.getItem('chanbara.golf.editSlot') ?? 1) || 1;
let hole: HoleFile = blankHole();
let saved = '';           // the file as last loaded/saved: anything else is unsaved
let tool: Tool = 'select';
let sel: Sel | null = null;
let zoneKind: keyof typeof ZONE_KINDS = 'sand', postKind: NonNullable<Post['kind']> = 'bamboo', gateKind: 'wheel' | 'door' | 'flap' = 'wheel';
let snapStep = 0.05;
const undo: string[] = [], redo: string[] = [];
const view = { scale: 60, ox: 0, oy: 0 };
let mouse = { x: 0, y: 0, w: { x: 0, z: 0 }, alt: false };
let chain: Vec2[] | null = null;          // walls being drawn
let rect: { a: Vec2; b: Vec2 } | null = null;   // zone / block / wheel being dragged out
let drag: { sel: Sel; w0: Vec2; orig: HoleFile; moved: boolean; group: Sel[] | null } | null = null;
/** More things selected besides `sel` (Shift+click, or drag a box over empty ground): they move, copy and delete together. */
let group: Sel[] = [];
let box: { a: Vec2; b: Vec2 } | null = null;   // a selection box being dragged out
let zoneShape: 'rect' | 'oval' = 'rect';
/** The last Run checks: where tee shots stopped and the bot's route, for the hole exactly as it was checked. */
let checkView: { key: string; ends: number[][]; paths: number[][][] } | null = null;
let lastDD: Vec2 = { x: 0, z: 0 };   // how far the last group drag moved
let pan: { x: number; y: number; ox: number; oy: number } | null = null;
let space = false;
/** The hills brush (saved between visits). height: cm for Flatten / the top of a Ramp; null = the ground where you start / end. */
const brush: { mode: BrushMode; size: number; strength: number; height: number | null; detail: number } = {
  mode: 'raise', size: 0.5, strength: 2, height: null, detail: 0.2,
  ...(JSON.parse(localStorage.getItem('chanbara.golf.brush') ?? '{}') as object),
};
const saveBrush = () => localStorage.setItem('chanbara.golf.brush', JSON.stringify(brush));
let stroke: { last: Vec2; target: number; a: Vec2 } | null = null;   // a hills stroke in progress
const BRUSHES: [BrushMode, string, string][] = [
  ['raise', 'Raise', 'push the ground up (drag to paint)'], ['lower', 'Lower', 'dig it down (bowls stop at 10 cm deep)'],
  ['smooth', 'Smooth', 'even out bumps and sharp edges'], ['flatten', 'Flatten', 'level it to the height where you press (or the Height below): terraces'],
  ['ramp', 'Ramp', 'drag from the bottom to the top: a straight slope between the two heights'],
];

const ZONE_KINDS = {
  sand: { label: 'Sand (slow)', z: { name: 'sand', friction: 2.5 } },
  ice: { label: 'Ice (fast)', z: { name: 'ice', friction: 0.25 } },
  water: { label: 'Water', z: { name: 'water', water: true } },
  slope: { label: 'Current (flat, pushes)', z: { name: 'current', slope: { x: 0, z: -1 } } },
  gravel: { label: 'Gravel (slower)', z: { name: 'gravel', friction: 1.6 } },
} satisfies Record<string, { label: string; z: Partial<Zone> }>;
const POST_KINDS: Record<NonNullable<Post['kind']>, { label: string; r: number; col: string }> = {
  bamboo: { label: 'Bamboo stalk', r: 0.06, col: '#8fa85a' }, pillar: { label: 'Wooden pillar', r: 0.11, col: '#6a4428' },
  lantern: { label: 'Stone lantern', r: 0.16, col: '#9a9486' }, rock: { label: 'Rock', r: 0.25, col: '#6a675f' },
  torii: { label: 'Torii gate (a pair)', r: 0.07, col: '#c4201a' },
  drum: { label: 'Taiko drum (bumper: kicks the ball off)', r: 0.14, col: '#a8281c' },
};
const TOOLS: [Tool, string, string][] = [['select', 'Select', 'V'], ['wall', 'Walls', 'W'], ['zone', 'Ground', 'Z'], ['hills', 'Hills', 'R'], ['bridge', 'Bridge', 'K'], ['post', 'Post', 'P'], ['block', 'Block', 'B'], ['wheel', 'Gate', 'H'], ['tunnel', 'Tunnel', 'U'], ['tee', 'Tee', 'T'], ['cup', 'Cup', 'C']];
const lineGate = () => gateKind === 'door' || gateKind === 'flap';   // dragged as a line, any direction
const freeGate = (g: Gate) => g.name === 'door' || g.name === 'flap';
const BRIDGE_STYLES: [NonNullable<Bridge['style']>, string][] = [['arch', 'Red arch (taiko bridge)'], ['stone', 'Stone arch'], ['plank', 'Flat planks']];
const HINTS: Record<Tool, string> = {
  select: 'Click to select, drag to move. Corners of ground and blocks resize. Double-click a wall to add a corner.',
  wall: 'Click to add corners; click the first corner to close the loop. Right-click, Enter or Esc to stop.',
  zone: 'Drag out a rectangle of special ground (pick the kind on the left). For real slopes use Hills.',
  hills: 'Paint hills: drag to raise, lower, smooth or flatten; Ramp = drag from the low end to the high end. Lines are every 5 cm of height.',
  post: 'Click to place (pick the kind on the left). A taiko drum is a bumper: it kicks the ball off faster than it hit.',
  block: 'Drag out a solid block (a tower, a boat): the ball bounces off its sides.',
  wheel: 'Water wheel: drag across a channel (left to right). Sliding door: drag across a gap, any direction. Both block it part of the time. One-way flap: drag across a gap; balls pass the way the arrow points (Flip under Gate turns it round).',
  tunnel: 'Drag from the mouth (where the ball drops in) to the exit (where it rolls out). It comes out heading on the same way unless you pick another under Tunnel.',
  bridge: 'Drag from one end of the bridge to the other (over water, a ball on the deck stays dry). Then set its style, width, height and rails under Bridge.',
  tee: 'Click where the ball starts.', cup: 'Click where the cup goes.',
};

function blankHole(): HoleFile {
  const w = (a: [number, number], b: [number, number]) => ({ a: { x: a[0], z: a[1] }, b: { x: b[0], z: b[1] } });
  return {
    name: 'New hole', jp: '新', par: 2, note: '', tee: { x: 0, z: 0 }, cup: { x: 0, z: 6 },
    look: { ground: [...THEMES.bamboo.ground], scenery: 'bamboo' },
    walls: [w([-1, -0.6], [1, -0.6]), w([1, -0.6], [1, 7]), w([1, 7], [-1, 7]), w([-1, 7], [-1, -0.6])], posts: [], zones: [],
  };
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const json = () => formatHole(hole);
const dirty = () => json() !== saved;

// ---- view maths ----
const W = (p: Vec2) => ({ x: view.ox + p.x * view.scale, y: view.oy - p.z * view.scale });
const toWorld = (x: number, y: number): Vec2 => ({ x: (x - view.ox) / view.scale, z: (view.oy - y) / view.scale });
const sn = (v: number) => (mouse.alt || !snapStep ? Math.round(v * 1000) / 1000 : Math.round(v / snapStep) * snapStep);
const snapP = (p: Vec2): Vec2 => ({ x: sn(p.x), z: sn(p.z) });
const same = (a: Vec2, b: Vec2) => Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.z - b.z) < 1e-3;
const segDist = (p: Vec2, a: Vec2, b: Vec2) => {
  const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t);
};
const corners = (r: { x0: number; z0: number; x1: number; z1: number }): Vec2[] => [{ x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }];
const inRect = (r: { x0: number; z0: number; x1: number; z1: number }, p: Vec2) => p.x >= Math.min(r.x0, r.x1) && p.x <= Math.max(r.x0, r.x1) && p.z >= Math.min(r.z0, r.z1) && p.z <= Math.max(r.z0, r.z1);
const vertices = (): Vec2[] => { const out: Vec2[] = []; for (const w of hole.walls) for (const p of [w.a, w.b]) if (!out.some((q) => same(p, q))) out.push(p); return out; };
/** A point snapped to an existing corner if one is within 8 px (so walls join up), else to the grid. */
function snapVertex(w: Vec2, except?: Vec2): Vec2 {
  for (const v of vertices()) if ((!except || !same(v, except)) && Math.hypot(v.x - w.x, v.z - w.z) * view.scale < 8) return { ...v };
  return snapP(w);
}

function fit(): void {
  const xs = [...hole.walls.flatMap((w) => [w.a.x, w.b.x]), hole.tee.x, hole.cup.x], zs = [...hole.walls.flatMap((w) => [w.a.z, w.b.z]), hole.tee.z, hole.cup.z];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const r = cv.getBoundingClientRect();
  view.scale = Math.max(10, Math.min(200, Math.min(r.width / (x1 - x0 + 2), r.height / (z1 - z0 + 2))));
  view.ox = r.width / 2 - ((x0 + x1) / 2) * view.scale; view.oy = r.height / 2 + ((z0 + z1) / 2) * view.scale;
}

// ---- edits ----
function commit(): void { undo.push(JSON.stringify(hole)); if (undo.length > 200) undo.shift(); redo.length = 0; }
function changed(props = true): void {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(hole));
  localStorage.setItem('chanbara.golf.edit', JSON.stringify({ slot, hole }));
  if (props) renderProps();
  if (tool === 'hills') setTool('hills');   // Detail / Flatten-all follow the hole
  renderWarnings(); draw(); renderStatus();
}
function undoRedo(from: string[], to: string[]): void {
  const s = from.pop(); if (!s) return;
  to.push(JSON.stringify(hole)); hole = JSON.parse(s) as HoleFile; sel = null; group = []; changed();
}

// ---- several at once: selection, moving, copy and paste ----
const MOVABLE = new Set<Sel['t']>(['tee', 'cup', 'post', 'zone', 'block', 'gate', 'bridge', 'tunnel', 'vertex', 'wall']);
const sameSel = (a: Sel, b: Sel) => a.t === b.t && (a.t === 'vertex' ? same(a.p, (b as { p: Vec2 }).p) : !('i' in a) || a.i === (b as { i: number }).i);
const selected = (): Sel[] => (sel ? [sel, ...group] : []);
/** Shift+click: add s to the selection, or take it out. */
function toggle(s: Sel): void {
  if (!sel) { sel = s; return; }
  if (sameSel(s, sel)) { sel = group.shift() ?? null; return; }
  const k = group.findIndex((x) => sameSel(x, s));
  if (k >= 0) group.splice(k, 1); else group.push(s);
}
/** Where a thing is (what snapping and the selection box go by). */
function anchor(s: Sel, h: HoleFile = hole): Vec2 | null {
  switch (s.t) {
    case 'tee': case 'cup': return h[s.t];
    case 'post': return h.posts[s.i]?.at ?? null;
    case 'zone': case 'block': { const r = s.t === 'zone' ? h.zones[s.i] : h.blocks?.[s.i]; return r ? { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 } : null; }
    case 'gate': { const w = h.gates?.[s.i]?.wall; return w ? { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 } : null; }
    case 'bridge': { const b = h.bridges?.[s.i]; return b ? { x: (b.a.x + b.b.x) / 2, z: (b.a.z + b.b.z) / 2 } : null; }
    case 'tunnel': { const t = h.tunnels?.[s.i]; return t ? { x: (t.a.x + t.b.x) / 2, z: (t.a.z + t.b.z) / 2 } : null; }
    case 'vertex': return s.p;
    case 'wall': { const w = h.walls[s.i]; return w ? { x: (w.a.x + w.b.x) / 2, z: (w.a.z + w.b.z) / 2 } : null; }
    default: return null;
  }
}
const add = (p: Vec2, d: Vec2): Vec2 => ({ x: p.x + d.x, z: p.z + d.z });
/** Move every item by d, from the hole as it was (o). Corners shared by moved walls move once. */
function moveItems(items: Sel[], d: Vec2, o: HoleFile): void {
  const verts: Vec2[] = [];
  for (const s of items) switch (s.t) {
    case 'tee': case 'cup': hole[s.t] = add(o[s.t], d); break;
    case 'post': hole.posts[s.i]!.at = add(o.posts[s.i]!.at, d); break;
    case 'zone': case 'block': {
      const r = s.t === 'zone' ? hole.zones[s.i]! : hole.blocks![s.i]!, q = s.t === 'zone' ? o.zones[s.i]! : o.blocks![s.i]!;
      r.x0 = q.x0 + d.x; r.x1 = q.x1 + d.x; r.z0 = q.z0 + d.z; r.z1 = q.z1 + d.z;
      if (s.t === 'zone' && o.zones[s.i]!.pts) hole.zones[s.i]!.pts = o.zones[s.i]!.pts!.map((p) => add(p, d));
      break;
    }
    case 'gate': { const w = hole.gates![s.i]!.wall, q = o.gates![s.i]!.wall; w.a = add(q.a, d); w.b = add(q.b, d); break; }
    case 'bridge': { const b = hole.bridges![s.i]!, q = o.bridges![s.i]!; b.a = add(q.a, d); b.b = add(q.b, d); break; }
    case 'tunnel': { const t = hole.tunnels![s.i]!, q = o.tunnels![s.i]!; t.a = add(q.a, d); t.b = add(q.b, d); break; }
    case 'vertex': verts.push(s.p); break;
    case 'wall': verts.push(o.walls[s.i]!.a, o.walls[s.i]!.b); break;
  }
  for (const [i, wl] of hole.walls.entries()) for (const k of ['a', 'b'] as const) { const q = o.walls[i]![k]; if (verts.some((v) => same(v, q))) wl[k] = add(q, d); }
}
/** After moving a group, the selected corners are where they went. */
const shiftVerts = (d: Vec2) => { const f = (s: Sel): Sel => (s.t === 'vertex' ? { t: 'vertex', p: add(s.p, d) } : s); if (sel) sel = f(sel); group = group.map(f); };

interface Clip { at: Vec2; posts: Post[]; zones: Zone[]; blocks: Block[]; gates: Gate[]; bridges: Bridge[]; walls: Wall[]; tunnels?: Tunnel[] }
/** The selected things as a clipboard (torii pillars bring their partner; walls come with both their corners selected). */
function copyItems(): Clip | null {
  const items = selected().filter((s) => MOVABLE.has(s.t));
  if (!items.length) return null;
  const idx = (t: Sel['t']) => [...new Set(items.filter((s) => s.t === t).map((s) => (s as { i: number }).i))];
  const postIdx = new Set<number>();
  for (const i of idx('post')) { postIdx.add(i); if (hole.posts[i]!.kind === 'torii') postIdx.add(i % 2 ? i - 1 : i + 1); }
  const verts = items.filter((s) => s.t === 'vertex').map((s) => (s as { p: Vec2 }).p);
  const walls = hole.walls.filter((w, i) => idx('wall').includes(i) || (verts.some((v) => same(v, w.a)) && verts.some((v) => same(v, w.b))));
  const pts = items.map((s) => anchor(s)).filter((p): p is Vec2 => !!p);
  return clone({
    at: snapP({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length }),
    posts: [...postIdx].sort((a, b) => a - b).map((i) => hole.posts[i]!).filter(Boolean), zones: idx('zone').map((i) => hole.zones[i]!),
    blocks: idx('block').map((i) => hole.blocks![i]!), gates: idx('gate').map((i) => hole.gates![i]!), bridges: idx('bridge').map((i) => hole.bridges![i]!), walls,
    tunnels: idx('tunnel').map((i) => hole.tunnels![i]!),
  });
}
/** Add a clipboard's things, moved by d, and select them. */
function paste(c: Clip, d: Vec2): void {
  const n = c.posts.length + c.zones.length + c.blocks.length + c.gates.length + c.bridges.length + c.walls.length + (c.tunnels?.length ?? 0);
  if (!n) return;
  commit();
  const picked: Sel[] = [];
  for (const p of c.posts) { hole.posts.push({ ...clone(p), at: add(p.at, d) }); picked.push({ t: 'post', i: hole.posts.length - 1 }); }
  for (const z of c.zones) { const q = clone(z); q.x0 += d.x; q.x1 += d.x; q.z0 += d.z; q.z1 += d.z; if (q.pts) q.pts = q.pts.map((p) => add(p, d)); hole.zones.push(q); picked.push({ t: 'zone', i: hole.zones.length - 1 }); }
  for (const b of c.blocks) { (hole.blocks ??= []).push({ ...clone(b), x0: b.x0 + d.x, x1: b.x1 + d.x, z0: b.z0 + d.z, z1: b.z1 + d.z }); picked.push({ t: 'block', i: hole.blocks.length - 1 }); }
  for (const g0 of c.gates) { (hole.gates ??= []).push({ ...clone(g0), wall: { a: add(g0.wall.a, d), b: add(g0.wall.b, d) } }); picked.push({ t: 'gate', i: hole.gates.length - 1 }); }
  for (const b of c.bridges) { (hole.bridges ??= []).push({ ...clone(b), a: add(b.a, d), b: add(b.b, d) }); picked.push({ t: 'bridge', i: hole.bridges.length - 1 }); }
  for (const w of c.walls) { hole.walls.push({ a: add(w.a, d), b: add(w.b, d) }); picked.push({ t: 'wall', i: hole.walls.length - 1 }); }
  for (const t of c.tunnels ?? []) { (hole.tunnels ??= []).push({ ...clone(t), a: add(t.a, d), b: add(t.b, d) }); picked.push({ t: 'tunnel', i: hole.tunnels.length - 1 }); }
  sel = picked[0] ?? null; group = picked.slice(1); changed();
}
const CLIP_KEY = 'chanbara.golf.clip';
function copy(): void {
  const c = copyItems(); if (!c) return;
  localStorage.setItem(CLIP_KEY, JSON.stringify(c));
  renderStatus(`Copied ${selected().length} thing${selected().length > 1 ? 's' : ''}: Ctrl+V pastes at the mouse, on any hole.`);
}
function pasteHere(): void {
  try { const c = JSON.parse(localStorage.getItem(CLIP_KEY) ?? '') as Clip; const at = snapP(mouse.w); paste(c, { x: at.x - c.at.x, z: at.z - c.at.z }); } catch { /* nothing copied */ }
}
/** Delete everything selected. */
function removeGroup(): void {
  commit();
  const items = selected(), of = (t: Sel['t']) => new Set(items.filter((s) => s.t === t).map((s) => (s as { i: number }).i));
  const posts = of('post');
  for (const i of [...posts]) if (hole.posts[i]?.kind === 'torii') posts.add(i % 2 ? i - 1 : i + 1);
  hole.posts = hole.posts.filter((_, i) => !posts.has(i));
  hole.zones = hole.zones.filter((_, i) => !of('zone').has(i));
  hole.walls = hole.walls.filter((_, i) => !of('wall').has(i));
  if (hole.blocks) { hole.blocks = hole.blocks.filter((_, i) => !of('block').has(i)); if (!hole.blocks.length) delete hole.blocks; }
  if (hole.gates) { hole.gates = hole.gates.filter((_, i) => !of('gate').has(i)); if (!hole.gates.length) delete hole.gates; }
  if (hole.bridges) { hole.bridges = hole.bridges.filter((_, i) => !of('bridge').has(i)); if (!hole.bridges.length) delete hole.bridges; }
  if (hole.tunnels) { hole.tunnels = hole.tunnels.filter((_, i) => !of('tunnel').has(i)); if (!hole.tunnels.length) delete hole.tunnels; }
  for (const s of items) if (s.t === 'vertex') removeVertex(s.p);
  sel = null; group = []; changed();
}
/** Everything whose anchor is inside the box. */
function inBox(a: Vec2, b: Vec2): Sel[] {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z);
  const all: Sel[] = [{ t: 'tee' }, { t: 'cup' }, ...hole.posts.map((_, i) => ({ t: 'post' as const, i })), ...hole.zones.map((_, i) => ({ t: 'zone' as const, i })),
    ...(hole.blocks ?? []).map((_, i) => ({ t: 'block' as const, i })), ...(hole.gates ?? []).map((_, i) => ({ t: 'gate' as const, i })),
    ...(hole.bridges ?? []).map((_, i) => ({ t: 'bridge' as const, i })), ...(hole.tunnels ?? []).map((_, i) => ({ t: 'tunnel' as const, i })),
    ...vertices().map((p) => ({ t: 'vertex' as const, p: { ...p } }))];
  return all.filter((s) => { const p = anchor(s); return !!p && p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1; });
}

/** Remove a corner: the walls meeting there go; if exactly two met, one wall joins their far ends. */
function removeVertex(p: Vec2): void {
  const touching = hole.walls.filter((w) => same(w.a, p) || same(w.b, p));
  hole.walls = hole.walls.filter((w) => !touching.includes(w));
  if (touching.length === 2) {
    const far = touching.map((w) => (same(w.a, p) ? w.b : w.a));
    hole.walls.push({ a: { ...far[0]! }, b: { ...far[1]! } });
  }
}
function removeSel(): void {
  if (!sel) return;
  if (group.length) { removeGroup(); return; }
  commit();
  switch (sel.t) {
    case 'wall': hole.walls.splice(sel.i, 1); break;
    case 'vertex': removeVertex(sel.p); break;
    case 'post': {
      // A torii pillar takes its partner with it (the page pairs them).
      const p = hole.posts[sel.i]!;
      if (p.kind === 'torii') { const k = sel.i % 2 === 0 ? sel.i : sel.i - 1; hole.posts.splice(k, 2); } else hole.posts.splice(sel.i, 1);
      break;
    }
    case 'zone': hole.zones.splice(sel.i, 1); break;
    case 'block': hole.blocks?.splice(sel.i, 1); if (!hole.blocks?.length) delete hole.blocks; break;
    case 'gate': hole.gates?.splice(sel.i, 1); if (!hole.gates?.length) delete hole.gates; break;
    case 'bridge': hole.bridges?.splice(sel.i, 1); if (!hole.bridges?.length) delete hole.bridges; break;
    case 'tunnel': hole.tunnels?.splice(sel.i, 1); if (!hole.tunnels?.length) delete hole.tunnels; break;
    default: undo.pop(); return;   // the tee and cup stay
  }
  sel = null; changed();
}
/** Ctrl+D: a copy of the selection, half a metre to the right. */
function duplicate(): void { const c = copyItems(); if (c) paste(c, { x: 0.5, z: 0 }); }
/** Split a wall at p (a new corner to drag). */
function splitWall(i: number, p: Vec2): void {
  const w = hole.walls[i]!;
  commit();
  hole.walls.splice(i, 1, { a: { ...w.a }, b: { ...p } }, { a: { ...p }, b: { ...w.b } });
  sel = { t: 'vertex', p: { ...p } }; changed();
}

// ---- hills ----
const holeBox = () => {
  const xs = [...hole.walls.flatMap((w) => [w.a.x, w.b.x]), hole.tee.x, hole.cup.x], zs = [...hole.walls.flatMap((w) => [w.a.z, w.b.z]), hole.tee.z, hole.cup.z];
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
const hy = (x: number, z: number) => terrainAt(hole.terrain, x, z).y;
/** The hole's terrain, made (level) if it has none, grown to cover the walls, regridded only when asked (Detail). */
function ensureTerrain(cell = hole.terrain?.cell ?? brush.detail): Terrain {
  const b = holeBox(), t = hole.terrain;
  if (t) {
    const rows = t.h.length, cols = t.h[0]?.length ?? 0;
    const covers = t.x0 <= b.x0 - t.cell + 1e-6 && t.z0 <= b.z0 - t.cell + 1e-6 && t.x0 + (cols - 1) * t.cell >= b.x1 + t.cell - 1e-6 && t.z0 + (rows - 1) * t.cell >= b.z1 + t.cell - 1e-6;
    if (covers && Math.abs(t.cell - cell) < 1e-6) return t;
    const all = { x0: Math.min(b.x0, t.x0 + t.cell), z0: Math.min(b.z0, t.z0 + t.cell), x1: Math.max(b.x1, t.x0 + (cols - 2) * t.cell), z1: Math.max(b.z1, t.z0 + (rows - 2) * t.cell) };
    hole.terrain = resampleTerrain(flatTerrain(all, cell), hy);
  } else hole.terrain = flatTerrain(b, cell);
  return hole.terrain;
}
const MIN_H = -100, MAX_H = 1500;   // mm: bowls 10 cm deep at most (the plinth is underneath), hills up to 1.5 m
/** Every grid corner within `r` of p, with a soft falloff (1 in the middle, 0 at the edge). */
function underBrush(t: Terrain, p: Vec2, r: number, fn: (i: number, j: number, f: number) => void): void {
  const i0 = Math.max(0, Math.floor((p.x - r - t.x0) / t.cell)), i1 = Math.min(t.h[0]!.length - 1, Math.ceil((p.x + r - t.x0) / t.cell));
  const j0 = Math.max(0, Math.floor((p.z - r - t.z0) / t.cell)), j1 = Math.min(t.h.length - 1, Math.ceil((p.z + r - t.z0) / t.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = Math.hypot(t.x0 + i * t.cell - p.x, t.z0 + j * t.cell - p.z) / r;
    if (d < 1) fn(i, j, (1 - d * d) * (1 - d * d));
  }
}
function paint(p: Vec2): void {
  if (!stroke) return;
  const t = ensureTerrain(), set = (i: number, j: number, v: number) => { t.h[j]![i] = Math.round(Math.max(MIN_H, Math.min(MAX_H, v))); };
  const old = t.h.map((r) => [...r]);
  underBrush(t, p, brush.size, (i, j, f) => {
    const v = old[j]![i]!;
    if (brush.mode === 'raise') set(i, j, v + brush.strength * 10 * f);
    else if (brush.mode === 'lower') set(i, j, v - brush.strength * 10 * f);
    else if (brush.mode === 'flatten') set(i, j, v + (stroke!.target - v) * Math.min(1, f * 2));
    else if (brush.mode === 'smooth') {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = old[j + dj]?.[i + di]; if (q !== undefined) { s += q; n++; } }
      set(i, j, v + (s / n - v) * f * 0.7);
    }
  });
  stroke.last = { ...p };
}
/** A straight slope from a to b, as wide as the brush, between the ground's heights there (or up to the Height set). */
function ramp(a: Vec2, b: Vec2, from: number): void {
  const t = ensureTerrain(), to = brush.height !== null ? brush.height * 10 : hy(b.x, b.z) * 1000;
  const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez, L = Math.sqrt(L2), half = brush.size;
  if (L < 0.05) return;
  for (let j = 0; j < t.h.length; j++) for (let i = 0; i < t.h[0]!.length; i++) {
    const x = t.x0 + i * t.cell - a.x, z = t.z0 + j * t.cell - a.z, u = (x * ex + z * ez) / L2, across = Math.abs(x * ez - z * ex) / L;
    // Corners up to a square past either end take that end's height, so the ends really reach it.
    if (u < -t.cell / L || u > 1 + t.cell / L || across > half) continue;
    const edge = Math.min(1, (half - across) / Math.max(t.cell, half * 0.25)), v = t.h[j]![i]!;
    t.h[j]![i] = Math.round(Math.max(MIN_H, Math.min(MAX_H, v + (from + (to - from) * Math.max(0, Math.min(1, u)) - v) * edge)));
  }
}
function endStroke(): void {
  if (hole.terrain && isLevel(hole.terrain)) delete hole.terrain;
  stroke = null; changed();
}

// ---- picking ----
function pick(x: number, y: number): Sel | null {
  const w = toWorld(x, y), px = (d: number) => d * view.scale;
  // Handles of the selected thing first.
  if (sel && (sel.t === 'zone' || sel.t === 'block') && !group.length) {
    const r = sel.t === 'zone' ? hole.zones[sel.i] : hole.blocks?.[sel.i];
    if (r) for (const [k, c] of handles(r).entries()) if (px(Math.hypot(c.x - w.x, c.z - w.z)) < 8) return { t: 'corner', of: sel.t, i: sel.i, k };
  }
  if (sel && sel.t === 'gate') { const gw = hole.gates?.[sel.i]?.wall; if (gw) for (const k of [0, 1] as const) { const c = k ? gw.b : gw.a; if (px(Math.hypot(c.x - w.x, c.z - w.z)) < 8) return { t: 'gateEnd', i: sel.i, k }; } }
  if (sel && sel.t === 'bridge') { const br = hole.bridges?.[sel.i]; if (br) for (const k of [0, 1] as const) { const c = k ? br.b : br.a; if (px(Math.hypot(c.x - w.x, c.z - w.z)) < 8) return { t: 'bridgeEnd', i: sel.i, k }; } }
  if (sel && sel.t === 'tunnel') { const tn = hole.tunnels?.[sel.i]; if (tn) for (const k of [0, 1] as const) { const c = k ? tn.b : tn.a; if (px(Math.hypot(c.x - w.x, c.z - w.z)) < 8) return { t: 'tunnelEnd', i: sel.i, k }; } }
  if (px(Math.hypot(hole.cup.x - w.x, hole.cup.z - w.z)) < 10) return { t: 'cup' };
  if (px(Math.hypot(hole.tee.x - w.x, hole.tee.z - w.z)) < 10) return { t: 'tee' };
  for (let i = hole.posts.length - 1; i >= 0; i--) { const p = hole.posts[i]!; if (px(Math.hypot(p.at.x - w.x, p.at.z - w.z)) < px(p.r) + 4) return { t: 'post', i }; }
  for (const v of vertices()) if (px(Math.hypot(v.x - w.x, v.z - w.z)) < 7) return { t: 'vertex', p: { ...v } };
  for (let i = hole.walls.length - 1; i >= 0; i--) { const wl = hole.walls[i]!; if (px(segDist(w, wl.a, wl.b)) < 6) return { t: 'wall', i }; }
  for (let i = (hole.gates?.length ?? 0) - 1; i >= 0; i--) { const gw = hole.gates![i]!.wall; if (px(segDist(w, gw.a, gw.b)) < 6) return { t: 'gate', i }; }
  for (let i = (hole.tunnels?.length ?? 0) - 1; i >= 0; i--) {
    const tn = hole.tunnels![i]!;
    if (px(Math.hypot(tn.a.x - w.x, tn.a.z - w.z)) < px(TUNNEL.r) + 4 || px(Math.hypot(tn.b.x - w.x, tn.b.z - w.z)) < 9 || px(segDist(w, tn.a, tn.b)) < 4) return { t: 'tunnel', i };
  }
  for (let i = (hole.blocks?.length ?? 0) - 1; i >= 0; i--) if (inRect(hole.blocks![i]!, w)) return { t: 'block', i };
  for (let i = (hole.bridges?.length ?? 0) - 1; i >= 0; i--) if (onBridge(hole.bridges![i]!, w.x, w.z, 4 / view.scale)) return { t: 'bridge', i };
  for (let i = hole.zones.length - 1; i >= 0; i--) if (inZone(hole.zones[i]!, w)) return { t: 'zone', i };
  return null;
}
/** A zone's drag handles: its polygon's points, or its rectangle's corners. */
const handles = (r: { x0: number; z0: number; x1: number; z1: number; pts?: Vec2[] }): Vec2[] => r.pts ?? corners(r);
/** A polygon zone's rectangle is its bounding box. */
function fixBox(z: Zone): void {
  if (!z.pts) return;
  z.x0 = Math.min(...z.pts.map((p) => p.x)); z.x1 = Math.max(...z.pts.map((p) => p.x)); z.z0 = Math.min(...z.pts.map((p) => p.z)); z.z1 = Math.max(...z.pts.map((p) => p.z));
}

/** Apply a drag: everything is recomputed from the hole as it was when the drag began (no snapping drift). */
function applyDrag(w: Vec2): void {
  if (!drag) return;
  const o = drag.orig, d = { x: w.x - drag.w0.x, z: w.z - drag.w0.z }, s = drag.sel;
  hole = clone(o);
  const shift = (p: Vec2) => { const q = snapP({ x: p.x + d.x, z: p.z + d.z }); return { x: q.x - p.x, z: q.z - p.z }; };
  if (drag.group) { const at = anchor(s, o); lastDD = at ? shift(at) : d; moveItems(drag.group, lastDD, o); return; }
  const moveRect = (r: { x0: number; z0: number; x1: number; z1: number; pts?: Vec2[] }) => { const dd = shift({ x: r.x0, z: r.z0 }); r.x0 += dd.x; r.x1 += dd.x; r.z0 += dd.z; r.z1 += dd.z; if (r.pts) r.pts = r.pts.map((p) => add(p, dd)); };
  switch (s.t) {
    case 'tee': case 'cup': hole[s.t] = snapP({ x: o[s.t].x + d.x, z: o[s.t].z + d.z }); break;
    case 'post': { const p = hole.posts[s.i]!, dd = shift(o.posts[s.i]!.at); p.at = { x: p.at.x + dd.x, z: p.at.z + dd.z }; break; }
    case 'vertex': {
      const to = snapVertex({ x: s.p.x + d.x, z: s.p.z + d.z }, s.p);
      for (const wl of hole.walls) for (const k of ['a', 'b'] as const) if (same(wl[k], s.p)) wl[k] = { ...to };
      vertexTo = to;
      break;
    }
    case 'wall': {
      const ow = o.walls[s.i]!, dd = shift(ow.a);
      for (const wl of hole.walls) for (const k of ['a', 'b'] as const) if (same(wl[k], ow.a) || same(wl[k], ow.b)) wl[k] = { x: wl[k].x + dd.x, z: wl[k].z + dd.z };
      break;
    }
    case 'zone': moveRect(hole.zones[s.i]!); break;
    case 'block': moveRect(hole.blocks![s.i]!); break;
    case 'gate': { const gw = hole.gates![s.i]!.wall, dd = shift(gw.a); gw.a = { x: gw.a.x + dd.x, z: gw.a.z + dd.z }; gw.b = { x: gw.b.x + dd.x, z: gw.b.z + dd.z }; break; }
    case 'gateEnd': {
      const gw = hole.gates![s.i]!.wall, p = snapP(w);
      if (freeGate(hole.gates![s.i]!)) { if (s.k) gw.b = p; else gw.a = p; }   // doors and flaps go any way; wheels stay level
      else if (s.k) gw.b = { x: p.x, z: gw.a.z }; else gw.a = { x: p.x, z: gw.b.z };
      break;
    }
    case 'bridge': { const br = hole.bridges![s.i]!, dd = shift(br.a); br.a = { x: br.a.x + dd.x, z: br.a.z + dd.z }; br.b = { x: br.b.x + dd.x, z: br.b.z + dd.z }; break; }
    case 'bridgeEnd': { const br = hole.bridges![s.i]!; br[s.k ? 'b' : 'a'] = snapP(w); break; }
    case 'tunnel': { const tn = hole.tunnels![s.i]!, dd = shift(tn.a); tn.a = add(tn.a, dd); tn.b = add(tn.b, dd); break; }
    case 'tunnelEnd': { const tn = hole.tunnels![s.i]!; tn[s.k ? 'b' : 'a'] = snapP(w); break; }
    case 'corner': {
      const r = s.of === 'zone' ? hole.zones[s.i]! : hole.blocks![s.i]!, p = snapP(w);
      if ('pts' in r && r.pts) { r.pts[s.k] = p; fixBox(r); break; }
      if (s.k === 0 || s.k === 3) r.x0 = p.x; else r.x1 = p.x;
      if (s.k === 0 || s.k === 1) r.z0 = p.z; else r.z1 = p.z;
      break;
    }
  }
}
let vertexTo: Vec2 = { x: 0, z: 0 };   // where the last vertex drag put the corner
/** What a drag selects when it ends (a corner handle keeps its zone selected). */
const settle = (s: Sel): Sel => (s.t === 'corner' ? { t: s.of, i: s.i } : s.t === 'gateEnd' ? { t: 'gate', i: s.i } : s.t === 'bridgeEnd' ? { t: 'bridge', i: s.i } : s.t === 'tunnelEnd' ? { t: 'tunnel', i: s.i } : s.t === 'vertex' ? { t: 'vertex', p: { ...vertexTo } } : s);

// ---- mouse ----
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  const w = toWorld(e.offsetX, e.offsetY);
  mouse.alt = e.altKey;
  if (e.button === 1 || e.button === 2 || space) {
    if (e.button === 2 && chain) { chain = null; draw(); return; }
    pan = { x: e.offsetX, y: e.offsetY, ox: view.ox, oy: view.oy }; return;
  }
  switch (tool) {
    case 'select': {
      const s = pick(e.offsetX, e.offsetY);
      if (e.detail === 2 && s?.t === 'wall') { splitWall(s.i, snapP(w)); return; }
      if (e.shiftKey && s && MOVABLE.has(s.t)) { toggle(s); renderProps(); draw(); break; }
      if (!s) { if (!e.shiftKey) { sel = null; group = []; } box = { a: w, b: w }; renderProps(); draw(); break; }
      const inGroup = group.length > 0 && selected().some((x) => sameSel(x, s));
      if (!inGroup) { sel = s; group = []; }
      drag = { sel: s, w0: w, orig: clone(hole), moved: false, group: inGroup ? selected() : null };
      renderProps(); draw();
      break;
    }
    case 'wall': {
      const p = snapVertex(w);
      if (!chain) { chain = [p]; break; }
      const last = chain[chain.length - 1]!;
      if (same(last, p)) break;
      commit();
      hole.walls.push({ a: { ...last }, b: { ...p } });
      if (same(p, chain[0]!)) chain = null; else chain.push(p);
      changed(false);
      break;
    }
    case 'zone': case 'block': case 'wheel': case 'bridge': case 'tunnel': rect = { a: snapP(w), b: snapP(w) }; break;
    case 'post': {
      commit();
      const p = snapP(w), k = POST_KINDS[postKind];
      if (postKind === 'torii') hole.posts.push({ at: { x: p.x - 0.42, z: p.z }, r: k.r, kind: 'torii' }, { at: { x: p.x + 0.42, z: p.z }, r: k.r, kind: 'torii' });
      else hole.posts.push({ at: p, r: k.r, ...(postKind === 'bamboo' ? {} : { kind: postKind }) });
      sel = { t: 'post', i: hole.posts.length - 1 }; group = []; changed();
      break;
    }
    case 'tee': case 'cup': commit(); hole[tool] = snapP(w); changed(); break;
    case 'hills': {
      commit();
      const p = w;   // brushes don't snap
      stroke = { last: p, a: p, target: brush.height !== null ? brush.height * 10 : hy(p.x, p.z) * 1000 };
      if (brush.mode !== 'ramp') { paint(p); renderWarnings(); draw(); }
      break;
    }
  }
});
cv.addEventListener('pointermove', (e) => {
  mouse = { x: e.offsetX, y: e.offsetY, w: toWorld(e.offsetX, e.offsetY), alt: e.altKey };
  if (pan) { view.ox = pan.ox + e.offsetX - pan.x; view.oy = pan.oy + e.offsetY - pan.y; draw(); return; }
  if (drag) {
    if (!drag.moved && Math.hypot(mouse.w.x - drag.w0.x, mouse.w.z - drag.w0.z) * view.scale < 3) return;
    if (!drag.moved) { undo.push(JSON.stringify(drag.orig)); redo.length = 0; drag.moved = true; }
    applyDrag(mouse.w); renderWarnings(); draw(); return;
  }
  if (rect) rect.b = snapP(mouse.w);
  if (box) box.b = mouse.w;
  if (stroke && brush.mode !== 'ramp' && Math.hypot(mouse.w.x - stroke.last.x, mouse.w.z - stroke.last.z) > brush.size * 0.25) { paint(mouse.w); renderWarnings(); }
  draw();
});
cv.addEventListener('pointerup', () => {
  if (pan) { pan = null; return; }
  if (stroke) {
    if (brush.mode === 'ramp') ramp(stroke.a, mouse.w, hy(stroke.a.x, stroke.a.z) * 1000);
    endStroke(); return;
  }
  if (drag) {
    const d = drag; drag = null;
    if (d.moved && d.group) { shiftVerts(lastDD); changed(); } else if (d.moved) { sel = settle(d.sel); changed(); }
    return;
  }
  if (box) {
    const picked = Math.hypot(box.b.x - box.a.x, box.b.z - box.a.z) * view.scale > 4 ? inBox(box.a, box.b) : [];
    for (const s of picked) if (!selected().some((x) => sameSel(x, s))) { if (sel) group.push(s); else sel = s; }
    box = null; renderProps(); draw(); return;
  }
  if (rect) {
    const { a, b } = rect; rect = null;
    const line = tool === 'bridge' || tool === 'tunnel' || (tool === 'wheel' && lineGate());   // dragged as a line, any direction
    if (line ? Math.hypot(a.x - b.x, a.z - b.z) < 0.2 : Math.abs(a.x - b.x) < 0.04 || (tool !== 'wheel' && Math.abs(a.z - b.z) < 0.04)) { draw(); return; }
    commit();
    const r = { x0: Math.min(a.x, b.x), z0: Math.min(a.z, b.z), x1: Math.max(a.x, b.x), z1: Math.max(a.z, b.z) };
    group = [];
    if (tool === 'zone') { hole.zones.push({ ...clone(ZONE_KINDS[zoneKind].z), ...r, ...(zoneShape === 'oval' ? { shape: 'oval' as const } : {}) }); sel = { t: 'zone', i: hole.zones.length - 1 }; }
    else if (tool === 'block') { (hole.blocks ??= []).push({ ...r, height: 0.4, colour: '#8a8070' }); sel = { t: 'block', i: hole.blocks.length - 1 }; }
    else if (tool === 'bridge') { (hole.bridges ??= []).push({ a, b, width: 0.6, height: 0.3, style: 'arch' }); sel = { t: 'bridge', i: hole.bridges.length - 1 }; }
    else if (tool === 'tunnel') { (hole.tunnels ??= []).push({ a, b }); sel = { t: 'tunnel', i: hole.tunnels.length - 1 }; }
    else if (gateKind === 'door') { const gate: Gate = { wall: { a, b }, period: 600, closed: 300, name: 'door' }; (hole.gates ??= []).push(gate); sel = { t: 'gate', i: hole.gates.length - 1 }; }
    else if (gateKind === 'flap') { const gate: Gate = { wall: { a, b }, period: 1, closed: 1, name: 'flap' }; (hole.gates ??= []).push(gate); sel = { t: 'gate', i: hole.gates.length - 1 }; }
    else { const gate: Gate = { wall: { a: { x: r.x0, z: a.z }, b: { x: r.x1, z: a.z } }, period: 480, closed: 190, name: 'wheel' }; (hole.gates ??= []).push(gate); sel = { t: 'gate', i: hole.gates.length - 1 }; }
    changed();
  }
});
cv.addEventListener('dblclick', (e) => { if (tool === 'wall') { chain = null; draw(); } e.preventDefault(); });
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const w = toWorld(e.offsetX, e.offsetY), k = Math.exp(-e.deltaY * 0.0015);
  view.scale = Math.max(8, Math.min(400, view.scale * k));
  view.ox = e.offsetX - w.x * view.scale; view.oy = e.offsetY + w.z * view.scale;
  draw();
}, { passive: false });

// ---- keys ----
const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); return; }
  if (typing(e)) return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'z') { e.preventDefault(); e.shiftKey ? undoRedo(redo, undo) : undoRedo(undo, redo); return; }
  if (e.ctrlKey && k === 'y') { e.preventDefault(); undoRedo(redo, undo); return; }
  if (e.ctrlKey && k === 'd') { e.preventDefault(); duplicate(); return; }
  if (e.ctrlKey && k === 'c') { e.preventDefault(); copy(); return; }
  if (e.ctrlKey && k === 'v') { e.preventDefault(); pasteHere(); return; }
  if (e.ctrlKey && k === 'a') { e.preventDefault(); const all = inBox({ x: -1e3, z: -1e3 }, { x: 1e3, z: 1e3 }).filter((s) => s.t !== 'tee' && s.t !== 'cup'); sel = all[0] ?? null; group = all.slice(1); renderProps(); draw(); return; }
  if (e.key === ' ') { space = true; e.preventDefault(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { removeSel(); return; }
  if (e.key === 'Escape' || e.key === 'Enter') { chain = null; rect = null; box = null; if (e.key === 'Escape') { sel = null; group = []; } renderProps(); draw(); return; }
  if (k === 'f') { fit(); draw(); return; }
  const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
  if (arrow && sel && group.length) {
    e.preventDefault();
    const step = snapStep || 0.01, d = { x: arrow[0]! * step, z: arrow[1]! * step };
    commit(); moveItems(selected(), d, clone(hole)); shiftVerts(d); changed(); return;
  }
  if (arrow && sel) {
    e.preventDefault();
    const step = snapStep || 0.01, s = sel;
    drag = { sel: s, w0: { x: 0, z: 0 }, orig: clone(hole), moved: true, group: null };
    commit(); applyDrag({ x: arrow[0]! * step, z: arrow[1]! * step }); drag = null;
    sel = settle(s);
    changed(); return;
  }
  const t = TOOLS.find(([, , key]) => key.toLowerCase() === k);
  if (t && !e.ctrlKey) setTool(t[0]);
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') space = false; });

// ---- drawing ----
function arrow(from: { x: number; y: number }, dx: number, dy: number, col: string): void {
  const to = { x: from.x + dx, y: from.y + dy }, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
  g.strokeStyle = g.fillStyle = col; g.lineWidth = 2;
  g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(to.x, to.y); g.stroke();
  g.beginPath(); g.moveTo(to.x, to.y); g.lineTo(to.x - ux * 7 - uy * 4, to.y - uy * 7 + ux * 4); g.lineTo(to.x - ux * 7 + uy * 4, to.y - uy * 7 - ux * 4); g.fill();
}
function isSel(t: Sel['t'], i?: number): boolean { return selected().some((s) => s.t === t && (i === undefined || ('i' in s && s.i === i))); }

function draw(): void {
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#0c0c10'; g.fillRect(0, 0, r.width, r.height);
  const h = fromFile(hole);
  // Grid: the felt's 25 cm cells faintly, metres brighter.
  const tl = toWorld(0, 0), br = toWorld(r.width, r.height);
  g.lineWidth = 1;
  for (let x = Math.floor(tl.x / CELL) * CELL; x <= br.x; x += CELL) { const s = W({ x, z: 0 }).x; g.strokeStyle = Math.abs(x - Math.round(x)) < 1e-6 ? '#2a2a32' : '#18181e'; if (view.scale * CELL > 6 || Math.abs(x - Math.round(x)) < 1e-6) { g.beginPath(); g.moveTo(s, 0); g.lineTo(s, r.height); g.stroke(); } }
  for (let z = Math.floor(br.z / CELL) * CELL; z <= tl.z; z += CELL) { const s = W({ x: 0, z }).y; g.strokeStyle = Math.abs(z - Math.round(z)) < 1e-6 ? '#2a2a32' : '#18181e'; if (view.scale * CELL > 6 || Math.abs(z - Math.round(z)) < 1e-6) { g.beginPath(); g.moveTo(0, s); g.lineTo(r.width, s); g.stroke(); } }
  // Felt: the cells inside the walls, coloured as the game colours them.
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  if (xs.length) {
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), cs = CELL * view.scale;
    for (let x = x0; x < x1 - 1e-6; x += CELL) for (let z = z0; z < z1 - 1e-6; z += CELL) {
      const c = { x: x + CELL / 2, z: z + CELL / 2 };
      if (!insideWalls(h, c)) continue;
      const odd = (Math.round((x - x0) / CELL) + Math.round((z - z0) / CELL)) % 2 === 1;
      g.fillStyle = groundColour(h, c, odd);
      const s = W({ x, z: z + CELL }); g.fillRect(s.x, s.y, cs + 0.5, cs + 0.5);
    }
  }
  // Hills: shading (lit from the top left) and a line every 5 cm of height.
  if (hole.terrain) drawHills(hole.terrain, h);
  // The saved version, faintly underneath (only while there are changes).
  if ($<HTMLInputElement>('ghost').checked && saved && dirty()) drawGhost(JSON.parse(saved) as HoleFile);
  // Zones: outlines, names, and slope arrows (downhill).
  g.font = '11px ui-monospace, Consolas, monospace';
  for (const [i, z] of hole.zones.entries()) {
    const a = W({ x: Math.min(z.x0, z.x1), z: Math.max(z.z0, z.z1) }), b = W({ x: Math.max(z.x0, z.x1), z: Math.min(z.z0, z.z1) });
    g.setLineDash([5, 4]); g.lineWidth = isSel('zone', i) ? 2 : 1; g.strokeStyle = isSel('zone', i) ? '#ff4030' : z.water ? '#7ab8ff' : '#f0e8d880';
    zonePath(z); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#f0e8d8c0'; g.fillText(z.name ?? (z.water ? 'water' : 'ground'), a.x + 3, a.y + 12);
    if (z.slope) {
      const len = Math.hypot(z.slope.x, z.slope.z), n = Math.max(1, Math.min(4, Math.floor(Math.min(b.x - a.x, b.y - a.y) / 40)));
      for (let u = 0; u < n; u++) for (let v = 0; v < n; v++) {
        const c = { x: a.x + (b.x - a.x) * (u + 0.5) / n, y: a.y + (b.y - a.y) * (v + 0.5) / n }, L = Math.min(30, 8 + len * 10);
        arrow({ x: c.x - (z.slope.x / len) * L / 2, y: c.y + (z.slope.z / len) * L / 2 }, (z.slope.x / len) * L, -(z.slope.z / len) * L, '#f0f4e0');
      }
    }
  }
  // Blocks.
  for (const [i, k] of (hole.blocks ?? []).entries()) {
    const a = W({ x: k.x0, z: k.z1 }), b = W({ x: k.x1, z: k.z0 });
    g.fillStyle = k.colour; g.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    g.lineWidth = isSel('block', i) ? 3 : 2; g.strokeStyle = isSel('block', i) ? '#ff4030' : '#000'; g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  // Walls (and their corners when selecting).
  g.lineCap = 'round';
  for (const [i, w] of hole.walls.entries()) {
    const a = W(w.a), b = W(w.b);
    g.strokeStyle = isSel('wall', i) ? '#ff4030' : '#e8d8b8'; g.lineWidth = Math.max(3, 0.08 * view.scale);
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  }
  // Open ends: a corner with only one wall is a gap the ball escapes through.
  for (const v of openEnds()) { const s = W(v); g.strokeStyle = '#ff4030'; g.lineWidth = 2; g.beginPath(); g.arc(s.x, s.y, 9, 0, Math.PI * 2); g.stroke(); }
  if (tool === 'select' || tool === 'wall') for (const v of vertices()) {
    const s = W(v), on = selected().some((x) => x.t === 'vertex' && same(x.p, v));
    g.fillStyle = on ? '#ff4030' : '#17130f'; g.strokeStyle = '#e8d8b8'; g.lineWidth = 1.5; g.fillRect(s.x - 4, s.y - 4, 8, 8); g.strokeRect(s.x - 4, s.y - 4, 8, 8);
  }
  // Water wheels and sliding doors: a dashed bar across the gap. Flaps: a solid bar and arrows the way through (to the left of a→b).
  for (const [i, gt] of (hole.gates ?? []).entries()) {
    const a = W(gt.wall.a), b = W(gt.wall.b), door = gt.name === 'door', col = door ? '#f0d890' : '#7ab8ff';
    if (gt.name === 'flap') {
      g.strokeStyle = isSel('gate', i) ? '#ff4030' : '#c8b870'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = dy / l, ny = -dx / l;   // screen y is down: the left normal of a→b
      for (const u of l > 60 ? [0.25, 0.75] : [0.5]) arrow({ x: a.x + dx * u - nx * 10, y: a.y + dy * u - ny * 10 }, nx * 22, ny * 22, '#f0e8d8');
      g.fillStyle = '#c8b870'; g.fillText('one-way', Math.min(a.x, b.x), Math.min(a.y, b.y) - 6);
      continue;
    }
    g.setLineDash([8, 5]); g.strokeStyle = isSel('gate', i) ? '#ff4030' : col; g.lineWidth = 4;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
    g.fillStyle = col; g.fillText(`${door ? 'door' : 'wheel'} ${(gt.closed / gt.period * 100).toFixed(0)}% shut`, Math.min(a.x, b.x), Math.min(a.y, b.y) - 6);
  }
  // Bridges: the deck, planks across, the sides in the style's colour.
  for (const [i, br] of (hole.bridges ?? []).entries()) {
    const ex = br.b.x - br.a.x, ez = br.b.z - br.a.z, L = Math.hypot(ex, ez) || 1, nx = (-ez / L) * br.width / 2, nz = (ex / L) * br.width / 2;
    const side = br.style === 'stone' ? '#8c887e' : br.style === 'plank' ? '#4a3220' : '#c4201a';
    const P = (u: number, s: number) => W({ x: br.a.x + ex * u + nx * s, z: br.a.z + ez * u + nz * s });
    for (const [u0, u1] of (br.gap ? [[0, br.gap[0]], [br.gap[1], 1]] : [[0, 1]]) as [number, number][]) {   // a broken bridge: two pieces
      const c = [P(u0, 1), P(u1, 1), P(u1, -1), P(u0, -1)];
      g.fillStyle = br.style === 'stone' ? '#a8a498' : '#8a6644';
      g.beginPath(); c.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill();
      g.strokeStyle = '#00000050'; g.lineWidth = 1;
      for (let k = 1, n = Math.round(((u1 - u0) * L) / 0.11); k < n; k++) { const u = u0 + ((u1 - u0) * k) / n, p = P(u, 1), q = P(u, -1); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); }
      g.strokeStyle = isSel('bridge', i) ? '#ff4030' : side; g.lineWidth = br.rails ? 4 : 2;
      g.beginPath(); g.moveTo(c[0]!.x, c[0]!.y); g.lineTo(c[1]!.x, c[1]!.y); g.moveTo(c[2]!.x, c[2]!.y); g.lineTo(c[3]!.x, c[3]!.y); g.stroke();
    }
    const m = W({ x: (br.a.x + br.b.x) / 2, z: (br.a.z + br.b.z) / 2 });
    g.fillStyle = '#f0e8d8'; g.fillText(`bridge ${Math.round(br.height * 100)} cm${br.rails ? ', rails' : ''}`, m.x + br.width * view.scale / 2 + 4, m.y);
  }
  // Tunnels: the mouth (a dark hole in a stone ring), a faint line underground, the exit (a pipe end and the way the ball comes out).
  for (const [i, tn] of (hole.tunnels ?? []).entries()) {
    const a = W(tn.a), b = W(tn.b), o = tunnelOut(tn), on = isSel('tunnel', i);
    g.setLineDash([2, 5]); g.strokeStyle = on ? '#ff4030' : '#b8ae9c80'; g.lineWidth = 2; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#060505'; g.beginPath(); g.arc(a.x, a.y, Math.max(5, TUNNEL.r * view.scale), 0, Math.PI * 2); g.fill();
    g.strokeStyle = on ? '#ff4030' : '#8a8478'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#7d9a4a'; g.beginPath(); g.arc(b.x, b.y, 6, 0, Math.PI * 2); g.fill(); g.strokeStyle = on ? '#ff4030' : '#000'; g.lineWidth = 1.5; g.stroke();
    arrow(b, o.x * 26, -o.z * 26, '#9ac060');
    g.fillStyle = '#f0e8d8'; g.fillText('tunnel', a.x + 10, a.y - 8);
  }
  // Posts.
  for (const [i, p] of hole.posts.entries()) {
    const s = W(p.at), k = POST_KINDS[p.kind ?? 'bamboo'];
    g.fillStyle = k.col; g.beginPath(); g.arc(s.x, s.y, Math.max(3, p.r * view.scale), 0, Math.PI * 2); g.fill();
    g.strokeStyle = isSel('post', i) ? '#ff4030' : '#000'; g.lineWidth = isSel('post', i) ? 3 : 1; g.stroke();
    if (p.kind === 'drum') { g.fillStyle = '#e6dac0'; g.beginPath(); g.arc(s.x, s.y, Math.max(2, p.r * view.scale * 0.8), 0, Math.PI * 2); g.fill(); g.fillStyle = '#1a1410'; g.beginPath(); g.arc(s.x, s.y, Math.max(1, p.r * view.scale * 0.3), 0, Math.PI * 2); g.fill(); }
    const q = hole.posts[i - 1];
    if (p.kind === 'torii' && i % 2 === 1 && q?.kind === 'torii') { const t = W(q.at); g.strokeStyle = '#c4201a'; g.lineWidth = 4; g.beginPath(); g.moveTo(t.x, t.y); g.lineTo(s.x, s.y); g.stroke(); }
  }
  // Tee and cup.
  const t = W(hole.tee);
  g.fillStyle = '#f0e8d8'; g.fillRect(t.x - 7, t.y - 7, 14, 14); g.strokeStyle = isSel('tee') ? '#ff4030' : '#000'; g.lineWidth = 2; g.strokeRect(t.x - 7, t.y - 7, 14, 14);
  g.fillStyle = '#000'; g.fillText('T', t.x - 3, t.y + 4);
  const c = W(hole.cup);
  g.fillStyle = '#000'; g.beginPath(); g.arc(c.x, c.y, Math.max(5, BALL.cupR * view.scale), 0, Math.PI * 2); g.fill();
  g.strokeStyle = isSel('cup') ? '#ff4030' : '#f0e8d8'; g.lineWidth = 2; g.stroke();
  g.strokeStyle = '#f0e8d8'; g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x, c.y - 26); g.stroke();
  g.fillStyle = '#d0101a'; g.beginPath(); g.moveTo(c.x, c.y - 26); g.lineTo(c.x + 16, c.y - 21); g.lineTo(c.x, c.y - 16); g.fill();
  // Run checks: where tee shots stopped (dots) and the bot's route (orange, numbered), while the hole is as it was checked.
  if (checkView && checkView.key === json() && $<HTMLInputElement>('showchecks').checked) {
    g.fillStyle = 'rgba(255,255,255,0.45)';
    for (const [x, z] of checkView.ends) { const s = W({ x: x!, z: z! }); g.fillRect(s.x - 1.5, s.y - 1.5, 3, 3); }
    for (const [k, path] of checkView.paths.entries()) {
      g.strokeStyle = '#ff9a20'; g.lineWidth = 2.5; g.beginPath();
      path.forEach(([x, z], j) => { const s = W({ x: x!, z: z! }); if (j) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); }); g.stroke();
      const s0 = W({ x: path[0]![0]!, z: path[0]![1]! });
      g.fillStyle = '#ff9a20'; g.beginPath(); g.arc(s0.x, s0.y, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#000'; g.fillText(String(k + 1), s0.x - 3, s0.y + 4);
    }
  }
  // Selection handles.
  if (sel && (sel.t === 'zone' || sel.t === 'block') && !group.length) {
    const rr = sel.t === 'zone' ? hole.zones[sel.i] : hole.blocks?.[sel.i];
    if (rr) for (const p of handles(rr)) { const s = W(p); g.fillStyle = '#ff4030'; g.fillRect(s.x - 5, s.y - 5, 10, 10); }
  }
  if (box) { const a = W(box.a), b = W(box.b); g.strokeStyle = '#ffd060'; g.lineWidth = 1; g.setLineDash([4, 3]); g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); g.setLineDash([]); }
  if (sel?.t === 'gate') { const gw = hole.gates?.[sel.i]?.wall; if (gw) for (const p of [gw.a, gw.b]) { const s = W(p); g.fillStyle = '#ff4030'; g.fillRect(s.x - 5, s.y - 5, 10, 10); } }
  if (sel?.t === 'bridge') { const br = hole.bridges?.[sel.i]; if (br) for (const p of [br.a, br.b]) { const s = W(p); g.fillStyle = '#ff4030'; g.fillRect(s.x - 5, s.y - 5, 10, 10); } }
  if (sel?.t === 'tunnel' && !group.length) { const tn = hole.tunnels?.[sel.i]; if (tn) for (const p of [tn.a, tn.b]) { const s = W(p); g.strokeStyle = '#ff4030'; g.lineWidth = 2; g.strokeRect(s.x - 6, s.y - 6, 12, 12); } }
  // In progress: walls being drawn, a rectangle being dragged out.
  if (chain) {
    g.strokeStyle = '#ffd060'; g.lineWidth = 3; g.setLineDash([6, 4]);
    const a = W(chain[chain.length - 1]!), b = W(snapVertex(mouse.w));
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
  }
  if (rect) {
    const a = W(rect.a), b = W(rect.b);
    g.strokeStyle = '#ffd060'; g.lineWidth = 2; g.setLineDash([6, 4]);
    if (tool === 'bridge' || tool === 'tunnel' || (tool === 'wheel' && lineGate())) { g.lineWidth = tool === 'bridge' ? 0.6 * view.scale : 4; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    else if (tool === 'wheel') { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, a.y); g.stroke(); } else g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    g.setLineDash([]);
  }
  // The hills brush.
  if (tool === 'hills') {
    const c = W(mouse.w);
    g.strokeStyle = '#ffd060'; g.lineWidth = 1.5; g.setLineDash([4, 3]);
    if (stroke && brush.mode === 'ramp') {
      const a = W(stroke.a), dx = c.x - a.x, dy = c.y - a.y, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * brush.size * view.scale, ny = (dx / l) * brush.size * view.scale;
      g.beginPath(); g.moveTo(a.x + nx, a.y + ny); g.lineTo(c.x + nx, c.y + ny); g.lineTo(c.x - nx, c.y - ny); g.lineTo(a.x - nx, a.y - ny); g.closePath(); g.stroke();
      g.setLineDash([]); arrow(a, dx, dy, '#ffd060');
    } else { g.beginPath(); g.arc(c.x, c.y, brush.size * view.scale, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([]);
  }
  // 1 m scale bar.
  g.fillStyle = '#b8ae9c'; g.fillRect(r.width - 20 - view.scale, r.height - 14, view.scale, 3); g.fillText('1 m', r.width - 20 - view.scale / 2 - 10, r.height - 18);
  const tr = terrainAt(hole.terrain, mouse.w.x, mouse.w.z), hillTxt = hole.terrain ? `   ·   ground ${tr.y >= 0 ? '+' : ''}${(tr.y * 100).toFixed(1)} cm, slope ${Math.round(Math.hypot(tr.gx, tr.gz) * 100)}%` : '';
  $('readout').textContent = `x ${mouse.w.x.toFixed(2)}  z ${mouse.w.z.toFixed(2)} m${hillTxt}   ·   snap ${snapStep ? snapStep * 100 + ' cm' : 'off'}${mouse.alt ? ' (Alt: off)' : ''}`;
}

/** Hill shading and 5 cm contour lines over the felt (inside the walls). */
function drawHills(t: Terrain, h: ReturnType<typeof fromFile>): void {
  const rows = t.h.length, cols = t.h[0]!.length, cs = t.cell * view.scale;
  const L = { x: -0.55, y: 0.75, z: 0.55 };   // towards the light: up the screen and to the left
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const x = t.x0 + i * t.cell, z = t.z0 + j * t.cell, c = { x: x + t.cell / 2, z: z + t.cell / 2 };
    if (!insideWalls(h, c)) continue;
    const tr = terrainAt(t, c.x, c.z), n = Math.hypot(tr.gx, 1, tr.gz), lit = (-tr.gx * L.x + L.y - tr.gz * L.z) / n - L.y;
    const hgt = tr.y;
    const a = Math.min(0.55, Math.abs(lit) * 1.6) + 0;
    const s = W({ x, z: z + t.cell });
    if (a > 0.01) { g.fillStyle = lit > 0 ? `rgba(255,250,230,${a})` : `rgba(0,0,0,${a})`; g.fillRect(s.x, s.y, cs + 0.5, cs + 0.5); }
    if (hgt > 0.005) { g.fillStyle = `rgba(255,240,200,${Math.min(0.25, hgt * 0.4)})`; g.fillRect(s.x, s.y, cs + 0.5, cs + 0.5); }
    // Contours (marching squares on this cell's corners, mm).
    const q = [t.h[j]![i]!, t.h[j]![i + 1]!, t.h[j + 1]![i + 1]!, t.h[j + 1]![i]!];
    const lo = Math.min(...q), hi = Math.max(...q);
    const P = [{ x, z }, { x: x + t.cell, z }, { x: x + t.cell, z: z + t.cell }, { x, z: z + t.cell }];
    for (let lv = Math.ceil(lo / 50) * 50; lv < hi; lv += 50) {
      if (lv === lo) continue;
      const pts: { x: number; y: number }[] = [];
      for (let k = 0; k < 4; k++) {
        const v0 = q[k]!, v1 = q[(k + 1) % 4]!;
        if ((v0 < lv) !== (v1 < lv)) { const f = (lv - v0) / (v1 - v0), p0 = P[k]!, p1 = P[(k + 1) % 4]!; pts.push(W({ x: p0.x + (p1.x - p0.x) * f, z: p0.z + (p1.z - p0.z) * f })); }
      }
      g.strokeStyle = lv % 250 === 0 ? 'rgba(20,14,8,0.85)' : 'rgba(20,14,8,0.45)'; g.lineWidth = lv % 250 === 0 ? 1.5 : 1;
      for (let k = 0; k + 1 < pts.length; k += 2) { g.beginPath(); g.moveTo(pts[k]!.x, pts[k]!.y); g.lineTo(pts[k + 1]!.x, pts[k + 1]!.y); g.stroke(); }
    }
  }
}

/** A zone's outline as the current path (rectangle, oval or polygon). */
function zonePath(z: Zone): void {
  g.beginPath();
  if (z.pts && z.pts.length >= 3) { z.pts.forEach((p, k) => { const s = W(p); if (k) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); }); g.closePath(); return; }
  const a = W({ x: Math.min(z.x0, z.x1), z: Math.max(z.z0, z.z1) }), b = W({ x: Math.max(z.x0, z.x1), z: Math.min(z.z0, z.z1) });
  if (z.shape === 'oval') g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
  else g.rect(a.x, a.y, b.x - a.x, b.y - a.y);
}
/** The saved version of the hole, in faint cyan under the edits. */
function drawGhost(o: HoleFile): void {
  g.save(); g.globalAlpha = 0.55; g.strokeStyle = '#60e0ff'; g.setLineDash([3, 3]); g.lineWidth = 1.5;
  for (const z of o.zones) { zonePath(z); g.stroke(); }
  for (const b of o.blocks ?? []) { const a = W({ x: b.x0, z: b.z1 }), c = W({ x: b.x1, z: b.z0 }); g.strokeRect(a.x, a.y, c.x - a.x, c.y - a.y); }
  g.lineWidth = 3;
  for (const w of [...o.walls, ...(o.gates ?? []).map((gt) => gt.wall), ...(o.bridges ?? []).map((b) => ({ a: b.a, b: b.b })), ...(o.tunnels ?? []).map((t) => ({ a: t.a, b: t.b }))]) { const a = W(w.a), b = W(w.b); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
  g.lineWidth = 1.5;
  for (const p of o.posts) { const s = W(p.at); g.beginPath(); g.arc(s.x, s.y, Math.max(3, p.r * view.scale), 0, Math.PI * 2); g.stroke(); }
  for (const p of [o.tee, o.cup]) { const s = W(p); g.strokeRect(s.x - 7, s.y - 7, 14, 14); }
  g.restore();
}

// ---- problems ----
function openEnds(): Vec2[] {
  const n = new Map<string, { p: Vec2; c: number }>();
  for (const w of hole.walls) for (const p of [w.a, w.b]) { const k = `${Math.round(p.x * 1000)},${Math.round(p.z * 1000)}`; const e = n.get(k) ?? { p, c: 0 }; e.c++; n.set(k, e); }
  return [...n.values()].filter((e) => e.c % 2 === 1).map((e) => e.p);
}
function problems(): string[] {
  const h = fromFile(hole), out: string[] = [];
  const wet = (p: Vec2) => wetAt(h, p);
  const solid = (p: Vec2, r: number) => hole.posts.some((q) => Math.hypot(q.at.x - p.x, q.at.z - p.z) < q.r + r) || (hole.blocks ?? []).some((b) => inRect(b, p));
  const gaps = openEnds();
  if (gaps.length) out.push(`${gaps.length} open wall end${gaps.length > 1 ? 's' : ''} (red rings): the ball can roll out`);
  if (!insideWalls(h, hole.tee)) out.push('The tee is outside the walls');
  if (!insideWalls(h, hole.cup)) out.push('The cup is outside the walls');
  if (wet(hole.tee)) out.push('The tee is in water');
  if (wet(hole.cup)) out.push('The cup is in water');
  if (solid(hole.tee, BALL.r)) out.push('The tee is inside a post or block');
  if (solid(hole.cup, BALL.cupR)) out.push('The cup is under a post or block');
  if (Math.hypot(hole.cup.x - hole.tee.x, hole.cup.z - hole.tee.z) < 1) out.push('The cup is very close to the tee');
  for (const gt of hole.gates ?? []) if (!freeGate(gt) && Math.abs(gt.wall.a.z - gt.wall.b.z) > 1e-6) out.push('A water wheel must run straight across (left to right)');
  for (const tn of hole.tunnels ?? []) {
    const near = (p: Vec2, q: Vec2, r: number) => Math.hypot(p.x - q.x, p.z - q.z) < r;
    if (!insideWalls(h, tn.a) || !insideWalls(h, tn.b)) out.push('A tunnel end is outside the walls');
    else if (wet(tn.a) || wet(tn.b)) out.push('A tunnel end is in the water');
    if (solid(tn.b, BALL.r)) out.push('A tunnel comes out inside a post or block');
    if ((hole.tunnels ?? []).some((m) => near(tn.b, m.a, TUNNEL.r + BALL.r))) out.push('A tunnel comes out on top of a tunnel mouth (the ball would drop straight back in)');
    if (near(hole.tee, tn.a, TUNNEL.r + BALL.r)) out.push('The tee is on a tunnel mouth');
    if (near(hole.cup, tn.a, TUNNEL.r + BALL.cupR) || near(hole.cup, tn.b, BALL.cupR + 0.05)) out.push('The cup is on top of a tunnel end');
  }
  for (const br of hole.bridges ?? []) {
    const ex = br.b.x - br.a.x, ez = br.b.z - br.a.z, L = Math.hypot(ex, ez) || 1;
    for (const [p, s] of [[br.a, -1], [br.b, 1]] as const) if (wetAt(h, { x: p.x + (ex / L) * 0.1 * s, z: p.z + (ez / L) * 0.1 * s })) { out.push('A bridge end runs into the water: the ball can\'t get onto it'); break; }
  }
  for (const z of hole.zones) if (z.water && hole.terrain) {
    const hs = [[z.x0, z.z0], [z.x1, z.z0], [z.x0, z.z1], [z.x1, z.z1], [(z.x0 + z.x1) / 2, (z.z0 + z.z1) / 2]].map(([x, zz]) => terrainAt(hole.terrain, x!, zz!).y);
    if (Math.max(...hs) - Math.min(...hs) > 0.01) { out.push(`Water "${z.name ?? 'water'}" sits on a slope (water lies level): flatten the ground under it`); }
  }
  if (hole.terrain) {
    const grade = (p: Vec2) => { const t = terrainAt(hole.terrain, p.x, p.z); return Math.hypot(t.gx, t.gz); };
    // A ball stays put where the hill's pull is less than friction at rest (physics.ts: pull < roll x 1.2).
    const hold = BALL.roll * (hole.roll ?? 1) * 1.2 / HILL_G;
    if (grade(hole.tee) >= hold) out.push(`The tee is on a slope too steep for the ball to sit still (${Math.round(grade(hole.tee) * 100)}%)`);
    if (grade(hole.cup) > 0.06) out.push(`The cup is on a slope (${Math.round(grade(hole.cup) * 100)}%): real cups sit on level ground, so balls rarely stop near it`);
  }
  return out;
}
let lastWarn = '';
function renderWarnings(): void {
  const p = problems(), html = p.length ? p.map((s) => `<div class="bad">✗ ${s}</div>`).join('') : '<div class="ok">✓ No problems spotted (Run checks for the bot test)</div>';
  if (html !== lastWarn) { $('warn').innerHTML = html; lastWarn = html; }
}

// ---- checks (worker) ----
let worker: Worker | null = null;
$('check').onclick = () => {
  worker?.terminate();
  const out = $('checks'), started = performance.now();
  out.innerHTML = '<div class="info">Checking: shots from the tee…</div>';
  worker = new Worker(new URL('./editcheck.ts', import.meta.url), { type: 'module' });
  const lines: string[] = [];
  const show = (more = '') => { out.innerHTML = lines.join('') + more; };
  const key = json();
  checkView = { key, ends: [], paths: [] };
  worker.onmessage = (e: MessageEvent<{ check: string; escaped?: number; stuck?: number; best?: number | null; ace?: boolean; ends?: number[][]; paths?: number[][][] }>) => {
    const m = e.data;
    if (m.ends) { checkView!.ends = m.ends; draw(); }
    if (m.paths) { checkView!.paths = m.paths; draw(); }
    if (m.check === 'tee') {
      lines.push(m.escaped ? `<div class="bad">✗ ${m.escaped} tee shots leave the course (a gap in the walls?)</div>` : '<div class="ok">✓ No tee shot leaves the course</div>');
      if (m.stuck) lines.push(`<div class="bad">✗ ${m.stuck} tee shots never stop (a slope with no bottom?)</div>`);
      show('<div class="info">Checking: can a good player make par…</div>');
    } else if (m.check === 'par') {
      lines.push(m.best !== null ? `<div class="ok">✓ A good player can make par (the bot found ${m.best === 1 ? 'a hole in one' : m.best + ' strokes'})</div>` : `<div class="bad">✗ The bot couldn't make par ${hole.par}: raise the par or open it up</div>`);
      show('<div class="info">Checking: is a hole in one possible…</div>');
    } else {
      lines.push(m.ace ? '<div class="ok">✓ A hole in one is possible</div>' : `<div class="${hole.par <= 3 ? 'bad' : 'info'}">${hole.par <= 3 ? '✗' : '·'} No hole in one found${hole.par <= 3 ? ' (the course wants one possible on par 3s)' : ''}</div>`);
      show(`<div class="info">Done in ${((performance.now() - started) / 1000).toFixed(1)} s</div>`);
      worker?.terminate(); worker = null;
    }
  };
  worker.postMessage(JSON.parse(JSON.stringify(hole)));
};

// ---- properties panel ----
type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
function row(label: string, ...els: (HTMLElement | string)[]): HTMLDivElement {
  const d = document.createElement('div'); d.className = 'row';
  const l = document.createElement('label'); l.textContent = label; d.append(l, ...els);
  return d;
}
function input(type: string, value: string | number, onSet: (v: string, el: Field) => void, attrs: Record<string, string | number> = {}): HTMLInputElement {
  const el = document.createElement('input'); el.type = type; el.value = String(value);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.addEventListener('change', () => { commit(); onSet(el.value, el); changed(false); });
  return el;
}
function select(options: [string, string][], value: string, onSet: (v: string) => void): HTMLSelectElement {
  const el = document.createElement('select');
  for (const [v, l] of options) { const o = document.createElement('option'); o.value = v; o.textContent = l; el.append(o); }
  el.value = value;
  el.addEventListener('change', () => { commit(); onSet(el.value); changed(); });
  return el;
}
function button(label: string, onClick: () => void, title = ''): HTMLButtonElement {
  const b = document.createElement('button'); b.textContent = label; b.title = title; b.onclick = onClick; return b;
}
const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : fallback);
const hex = (c: string | undefined, fallback: string) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : fallback);

function renderProps(): void {
  const p = $('props'); p.innerHTML = '';
  const title = $('propsTitle');
  if (!sel || sel.t === 'corner' || sel.t === 'gateEnd' || sel.t === 'bridgeEnd' || sel.t === 'tunnelEnd') { title.textContent = 'Hole'; holeProps(p); return; }
  if (group.length) {
    title.textContent = `${group.length + 1} selected`;
    p.append(row('', button('Delete', removeGroup), button('Duplicate', duplicate, 'Ctrl+D'), button('Copy', copy, 'Ctrl+C')),
      Object.assign(document.createElement('div'), { className: 'note', textContent: 'Drag any of them to move them all; arrows nudge them. Shift+click adds or takes one out. Ctrl+V pastes a copy at the mouse, on this hole or another.' }));
    return;
  }
  switch (sel.t) {
    case 'tee': title.textContent = 'Tee'; p.append(row('Position', `${hole.tee.x.toFixed(2)}, ${hole.tee.z.toFixed(2)} m`)); break;
    case 'cup': title.textContent = 'Cup'; p.append(row('Position', `${hole.cup.x.toFixed(2)}, ${hole.cup.z.toFixed(2)} m`)); break;
    case 'vertex': title.textContent = 'Wall corner'; p.append(row('Position', `${sel.p.x.toFixed(2)}, ${sel.p.z.toFixed(2)} m`), Object.assign(document.createElement('div'), { className: 'note', textContent: 'Del removes the corner and joins its two walls.' })); break;
    case 'wall': {
      const w = hole.walls[sel.i]!, i = sel.i;
      title.textContent = 'Wall';
      p.append(row('Length', `${Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z).toFixed(2)} m`), row('', button('Add a corner in the middle', () => splitWall(i, { x: sn((w.a.x + w.b.x) / 2), z: sn((w.a.z + w.b.z) / 2) }))));
      break;
    }
    case 'post': {
      const q = hole.posts[sel.i]!;
      title.textContent = 'Post';
      p.append(
        row('Kind', select(Object.entries(POST_KINDS).map(([k, v]) => [k, v.label]), q.kind ?? 'bamboo', (v) => { if (v === 'bamboo') delete q.kind; else q.kind = v as Post['kind']; })),
        row('Radius (m)', input('number', q.r, (v) => { q.r = Math.max(0.02, num(v, q.r)); }, { step: 0.01, min: 0.02 })),
      );
      if (q.kind === 'torii') p.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'Torii pillars pair up in order (1st+2nd, 3rd+4th): the game draws the beams between each pair.' }));
      break;
    }
    case 'zone': zoneProps(p, hole.zones[sel.i]!); break;
    case 'block': {
      const b = hole.blocks![sel.i]!;
      title.textContent = 'Block';
      p.append(row('Looks like', select([['', 'Plain box'], ['wall', 'Castle wall'], ['mill', 'Mill house'], ['snowbank', 'Snowbank'], ['boat', 'Beached boat'], ['stone', 'Memorial stone']], b.kind ?? '', (v) => { if (v) b.kind = v as NonNullable<Block['kind']>; else delete b.kind; }), 'looks only: the ball still meets the same box'));
      p.append(row('Height (m)', input('number', b.height, (v) => { b.height = Math.max(0.05, num(v, b.height)); }, { step: 0.05 })),
        row('Colour', input('color', hex(b.colour, '#8a8070'), (v) => { b.colour = v; })));
      break;
    }
    case 'gate': {
      const gt = hole.gates![sel.i]!, door = gt.name === 'door';
      const kind = row('Kind', select([['wheel', 'Water wheel (left to right only)'], ['door', 'Sliding door (shoji)'], ['flap', 'One-way flap']], gt.name === 'flap' ? 'flap' : door ? 'door' : 'wheel', (v) => {
        const was = gt.name;
        gt.name = v;
        if (v === 'wheel') gt.wall.b = { x: gt.wall.b.x, z: gt.wall.a.z };   // wheels run straight across
        if (v === 'flap') { gt.period = 1; gt.closed = 1; delete gt.offset; }   // always there, one way
        else if (was === 'flap') { gt.period = v === 'door' ? 600 : 480; gt.closed = v === 'door' ? 300 : 190; }
      }));
      if (gt.name === 'flap') {
        title.textContent = 'One-way flap';
        p.append(kind, row('', button('Flip the way through', () => { commit(); const a = gt.wall.a; gt.wall.a = gt.wall.b; gt.wall.b = a; changed(); })),
          Object.assign(document.createElement('div'), { className: 'note', textContent: 'A bamboo flap: a ball going the way the arrows point swings it up and rolls through; from the other side it\'s a wall.' }));
        break;
      }
      title.textContent = door ? 'Sliding door' : 'Water wheel';
      p.append(
        kind,
        row('Turn (s)', input('number', gt.period / 240, (v) => { gt.period = Math.max(60, Math.round(num(v, gt.period / 240) * 240)); gt.closed = Math.min(gt.closed, gt.period - 24); }, { step: 0.25, min: 0.25 })),
        row('Shut (s)', input('number', gt.closed / 240, (v) => { gt.closed = Math.max(1, Math.min(gt.period - 24, Math.round(num(v, gt.closed / 240) * 240))); }, { step: 0.05, min: 0.05 })),
        row('Start (s)', input('number', (gt.offset ?? 0) / 240, (v) => { const o = Math.round(num(v, 0) * 240); if (o) gt.offset = o; else delete gt.offset; }, { step: 0.25 })),
        Object.assign(document.createElement('div'), { className: 'note', textContent: door ? 'The door slides across the gap and stays shut for the shut time, then slides back.' : 'Each turn, a paddle blocks the channel for the shut time. Timing is in whole 240ths of a second, so every player sees it the same.' }),
      );
      break;
    }
    case 'bridge': {
      const br = hole.bridges![sel.i]!;
      title.textContent = 'Bridge';
      const rails = input('checkbox', '', (_v, el) => { if ((el as HTMLInputElement).checked) br.rails = true; else delete br.rails; changed(); });
      rails.checked = !!br.rails;
      const broken = input('checkbox', '', (_v, el) => { if ((el as HTMLInputElement).checked) br.gap = [0.42, 0.58]; else delete br.gap; changed(); });
      broken.checked = !!br.gap;
      p.append(
        row('Style', select(BRIDGE_STYLES, br.style ?? 'arch', (v) => { br.style = v as Bridge['style']; })),
        row('Width (m)', input('number', br.width, (v) => { br.width = Math.max(0.2, Math.min(3, num(v, br.width))); }, { step: 0.05, min: 0.2 })),
        row('Height (cm)', input('number', Math.round(br.height * 100), (v) => { br.height = Math.max(0, Math.min(1.5, num(v, br.height * 100) / 100)); }, { step: 1, min: 0 }),
          Object.assign(document.createElement('span'), { className: 'note', textContent: 'at the top' })),
        row('Rails', rails, 'walls along both sides'),
        row('Broken', broken, 'the middle has fallen in: roll off the end and you fall'),
        ...(br.style === 'plank' ? [row('Trough', (() => { const t = input('checkbox', '', (_v, el) => { if ((el as HTMLInputElement).checked) br.fromAbove = true; else delete br.fromAbove; changed(); }); t.checked = !!br.fromAbove; return t; })(), 'starts high at the first end and runs downhill (a bucket wheel tips balls in; walled at the high end)')] : []),
        ...(br.gap ? [row('Gap (%)', input('number', Math.round(br.gap[0] * 100), (v) => { const a = Math.max(5, Math.min(80, num(v, 42))) / 100, w = br.gap![1] - br.gap![0]; br.gap = [a, Math.min(0.95, a + w)]; }, { step: 1, min: 5 }),
          input('number', Math.round(br.gap[1] * 100), (v) => { const b = Math.max(br.gap![0] * 100 + 5, Math.min(95, num(v, 58))) / 100; br.gap = [br.gap![0], b]; }, { step: 1, min: 10 }),
          Object.assign(document.createElement('span'), { className: 'note', textContent: 'from / to, of the way from end to end' }))] : []),
        row('Length', `${Math.hypot(br.b.x - br.a.x, br.b.z - br.a.z).toFixed(2)} m`),
        Object.assign(document.createElement('div'), { className: 'note', textContent: 'Arches climb and drop in one curve: too soft and the ball rolls back. Flat planks have short ramps at the ends. Without rails you can roll off the side. Drag the red squares to move the ends.' }),
      );
      break;
    }
    case 'tunnel': {
      const tn = hole.tunnels![sel.i]!, o = tunnelOut(tn);
      title.textContent = 'Tunnel';
      const dirs = document.createElement('div'); dirs.className = 'dirs';
      for (const [dx, dz, ch] of [[-1, 1, '↖'], [0, 1, '↑'], [1, 1, '↗'], [-1, 0, '←'], [0, 0, '·'], [1, 0, '→'], [-1, -1, '↙'], [0, -1, '↓'], [1, -1, '↘']] as const) {
        const l = Math.hypot(dx, dz);
        const b = button(ch, () => { commit(); if (l) tn.out = { x: dx, z: dz }; else delete tn.out; changed(); }, l ? 'it comes out heading this way' : 'on the same way as the tunnel runs (mouth to exit)');
        if (l ? !!tn.out && Math.abs(o.x - dx / l) < 0.05 && Math.abs(o.z - dz / l) < 0.05 : !tn.out) b.className = 'on';
        dirs.append(b);
      }
      p.append(row('Kind', select([['tunnel', 'Tunnel'], ['bucket', 'Bucket water wheel']], tn.bucket ? 'bucket' : 'tunnel', (v) => { if (v === 'bucket') tn.bucket = { period: 240, open: 80 }; else delete tn.bucket; })));
      if (tn.bucket) {
        const bk = tn.bucket;
        p.append(row('A bucket every', input('number', +(bk.period / 240).toFixed(2), (v) => { bk.period = Math.max(60, Math.round(Math.max(0.25, num(v, 1)) * 240)); bk.open = Math.min(bk.open, bk.period - 1); }, { step: 0.25, min: 0.25 }), 's'),
          row('Catches for', input('number', +(bk.open / 240).toFixed(2), (v) => { bk.open = Math.max(1, Math.min(bk.period - 1, Math.round(num(v, 0.33) * 240))); }, { step: 0.05, min: 0.05 }), 's of it'),
          Object.assign(document.createElement('div'), { className: 'note', textContent: 'A ball over the mouth while a bucket is down gets lifted half a turn and tipped out at the exit, the faster it came in the faster it goes. Put the exit on a plank bridge with "Trough" ticked: a deck that starts high and runs downhill.' }));
      }
      p.append(row('Comes out', dirs), row('Length', `${Math.hypot(tn.b.x - tn.a.x, tn.b.z - tn.a.z).toFixed(2)} m${tn.bucket ? '' : ' underground'}`),
        Object.assign(document.createElement('div'), { className: 'note', textContent: tn.bucket ? 'Drag the red squares to move the wheel (the mouth) and the exit.' : 'Any ball that rolls over the mouth drops in, and a moment later rolls out of the pipe at the exit, a bit slower. Drag the red squares to move the ends.' }));
      break;
    }
  }
}
function zoneProps(p: HTMLElement, z: Zone): void {
  $('propsTitle').textContent = 'Ground';
  const kind = z.water ? 'water' : z.slope ? 'slope' : z.friction !== undefined ? 'friction' : 'plain';
  if (z.slope) p.append(Object.assign(document.createElement('div'), { className: 'note', textContent: 'A current pushes the ball across flat ground (a stream, a tilted ice sheet). For real hills use the Hills tool (R).' }));
  p.append(row('Name', input('text', z.name ?? '', (v) => { if (v) z.name = v; else delete z.name; })));
  p.append(row('Shape', select([['rect', 'Rectangle'], ['oval', 'Oval'], ['poly', 'Free shape (drag its points)']], z.pts ? 'poly' : z.shape ?? 'rect', (v) => {
    if (v === 'poly') { z.pts ??= corners(z).map((c) => ({ ...c })); delete z.shape; }
    else { delete z.pts; if (v === 'oval') z.shape = 'oval'; else delete z.shape; }
  })));
  if (z.pts) p.append(row('', button('Add a point', () => {
    // In the middle of the longest side.
    commit(); const pts = z.pts!; let k = 0, best = -1;
    for (let i = 0; i < pts.length; i++) { const a = pts[i]!, b = pts[(i + 1) % pts.length]!, l = Math.hypot(b.x - a.x, b.z - a.z); if (l > best) { best = l; k = i; } }
    const a = pts[k]!, b = pts[(k + 1) % pts.length]!; pts.splice(k + 1, 0, snapP({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })); changed();
  }), button('Remove the last point', () => { if (z.pts!.length > 3) { commit(); z.pts!.pop(); fixBox(z); changed(); } })));
  p.append(row('Kind', select([['water', 'Water (ball lost)'], ['slope', 'Current (flat, pushes)'], ['friction', 'Fast / slow ground'], ['plain', 'Plain (colour only)']], kind, (v) => {
    delete z.water;
    if (v === 'water') { z.water = true; delete z.slope; delete z.friction; }
    if (v === 'slope') z.slope ??= { x: 0, z: -1 };
    if (v === 'friction') { z.friction ??= 2.5; delete z.slope; }
    if (v === 'plain') { delete z.slope; delete z.friction; }
  })));
  if (z.water) {
    const tide = input('checkbox', '', (_v, el) => { if ((el as HTMLInputElement).checked) z.tide = { period: 2400 }; else delete z.tide; changed(); });
    tide.checked = !!z.tide;
    p.append(row('Tidal', tide, 'sand the tide covers and uncovers: water while it is in, crossable while it is out (a ball can never stop on it)'));
    if (z.tide) p.append(row('Tide cycle (s)', input('number', +(z.tide.period / 240).toFixed(1), (v) => { z.tide!.period = Math.max(480, Math.round(Math.max(2, num(v, 10)) * 240)); }, { step: 1, min: 2 })));
  }
  if (!z.water) {
    p.append(row('Friction ×', input('number', z.friction ?? '', (v) => { if (v.trim() === '') delete z.friction; else z.friction = Math.max(0.05, num(v, 1)); }, { step: 0.05, min: 0.05, placeholder: '1' }),
      Object.assign(document.createElement('span'), { className: 'note', textContent: '<1 ice · >1 sand' })));
    if (z.slope) {
      const s = z.slope, len = Math.hypot(s.x, s.z);
      const dirs = document.createElement('div'); dirs.className = 'dirs';
      for (const [dx, dz, ch] of [[-1, 1, '↖'], [0, 1, '↑'], [1, 1, '↗'], [-1, 0, '←'], [0, 0, ''], [1, 0, '→'], [-1, -1, '↙'], [0, -1, '↓'], [1, -1, '↘']] as const) {
        if (!ch) { dirs.append(document.createElement('span')); continue; }
        const l = Math.hypot(dx, dz), b = button(ch, () => { commit(); const L = Math.hypot(s.x, s.z) || 1; s.x = Math.round(dx / l * L * 1000) / 1000; s.z = Math.round(dz / l * L * 1000) / 1000; changed(); }, 'the ball rolls this way');
        if (len && Math.abs(s.x / len - dx / l) < 0.05 && Math.abs(s.z / len - dz / l) < 0.05) b.className = 'on';
        dirs.append(b);
      }
      p.append(row('Rolls toward', dirs));
      p.append(row('Steepness', input('number', +len.toFixed(2), (v) => { const L = Math.max(0, num(v, len)); const k = len ? L / len : 0; s.x = Math.round((len ? s.x * k : 0) * 1000) / 1000; s.z = Math.round((len ? s.z * k : -L) * 1000) / 1000; }, { step: 0.1, min: 0 }),
        Object.assign(document.createElement('span'), { className: 'note', textContent: 'm/s² · 0.5 gentle, 1.3 steep' })));
      const tide = input('checkbox', '', (_v, el) => { if ((el as HTMLInputElement).checked) z.tide = { period: 1920 }; else delete z.tide; changed(); });
      tide.checked = !!z.tide;
      p.append(row('Tide', tide, 'it turns round and runs back, again and again'));
      if (z.tide) p.append(row('Turns every', input('number', +(z.tide.period / 480).toFixed(1), (v) => { z.tide!.period = Math.max(240, Math.round(Math.max(0.5, num(v, 4)) * 480)); }, { step: 0.5, min: 0.5 }),
        Object.assign(document.createElement('span'), { className: 'note', textContent: 's (each way, with a short slack between)' })));
    }
  }
  const auto = !z.colour;
  const col = input('color', hex(z.colour, '#4f8a52'), (v) => { z.colour = v; });
  col.disabled = auto;
  const cb = input('checkbox', '', (_v, el) => { if ((el as HTMLInputElement).checked) delete z.colour; else z.colour = col.value; changed(); });
  cb.checked = auto;
  p.append(row('Colour', col, cb, 'auto'));
}
function holeProps(p: HTMLElement): void {
  const look = (hole.look ??= { ground: [...THEMES.bamboo.ground], scenery: 'bamboo' });
  const theme = (look.scenery ?? 'bamboo') as ThemeId;
  p.append(
    row('Name', input('text', hole.name, (v) => { hole.name = v || 'Hole'; })),
    row('Kanji', input('text', hole.jp, (v) => { hole.jp = v; })),
    row('Par', input('number', hole.par, (v) => { hole.par = Math.max(1, Math.min(8, Math.round(num(v, hole.par)))); }, { min: 1, max: 8 })),
    row('Theme', select(Object.entries(THEMES).map(([k, v]) => [k, v.label]), theme, (v) => { look.scenery = v as ThemeId; })),
    row('', button('Use the theme\'s colours', () => {
      commit(); const t = THEMES[(look.scenery ?? 'bamboo') as ThemeId] as { ground: readonly [string, string]; rail?: string; base?: string };
      look.ground = [...t.ground]; if (t.rail) look.rail = t.rail; else delete look.rail; if (t.base) look.base = t.base; else delete look.base; changed();
    })),
    row('Felt', input('color', hex(look.ground[0], '#4d6b34'), (v) => { look.ground[0] = v; }), input('color', hex(look.ground[1], '#466230'), (v) => { look.ground[1] = v; })),
    row('Rails', input('color', hex(look.rail, '#5a3a24'), (v) => { look.rail = v; })),
    row('Plinth', input('color', hex(look.base, '#17120e'), (v) => { look.base = v; })),
    row('Floor speed', input('number', hole.roll ?? 1, (v) => { const r = num(v, 1); if (Math.abs(r - 1) < 1e-6) delete hole.roll; else hole.roll = Math.max(0.3, Math.min(3, r)); }, { step: 0.05, min: 0.3 }),
      Object.assign(document.createElement('span'), { className: 'note', textContent: '<1 polished, runs further' })),
    row('Notes', Object.assign(document.createElement('textarea'), { value: hole.note ?? '', onchange: (e: Event) => { commit(); hole.note = (e.target as HTMLTextAreaElement).value; changed(false); } })),
  );
}

function setTool(t: Tool): void {
  tool = t; chain = null; rect = null;
  for (const b of $('tools').querySelectorAll('button')) b.classList.toggle('on', b.dataset.tool === t);
  const o = $('toolopts'); o.innerHTML = '';
  if (t === 'wheel') o.append(row('Kind', Object.assign(select([['wheel', 'Water wheel'], ['door', 'Sliding door'], ['flap', 'One-way flap']], gateKind, () => {}), { onchange: (e: Event) => { gateKind = (e.target as HTMLSelectElement).value as typeof gateKind; } })));
  if (t === 'zone') o.append(row('Shape', Object.assign(select([['rect', 'Rectangle'], ['oval', 'Oval']], zoneShape, () => {}), { onchange: (e: Event) => { zoneShape = (e.target as HTMLSelectElement).value as typeof zoneShape; } })));
  if (t === 'zone') o.append(row('Kind', Object.assign(select(Object.entries(ZONE_KINDS).map(([k, v]) => [k, v.label]), zoneKind, () => {}), { onchange: (e: Event) => { zoneKind = (e.target as HTMLSelectElement).value as typeof zoneKind; } })));
  if (t === 'hills') {
    const modes = document.createElement('div'); modes.className = 'modes';
    for (const [m, label, tip] of BRUSHES) { const b = button(label, () => { brush.mode = m; saveBrush(); setTool('hills'); }, tip); if (brush.mode === m) b.className = 'on'; modes.append(b); }
    o.append(row('Brush', modes));
    o.append(Object.assign(document.createElement('div'), { className: 'note', textContent: BRUSHES.find(([m]) => m === brush.mode)![2] }));
    const field = (label: string, value: number | string, set: (v: string) => void, attrs: Record<string, string | number>, note = '') => {
      const el = document.createElement('input'); el.type = 'number'; el.value = String(value);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      el.onchange = () => { set(el.value); saveBrush(); draw(); };
      o.append(row(label, el, ...(note ? [Object.assign(document.createElement('span'), { className: 'note', textContent: note })] : [])));
    };
    field('Size (m)', brush.size, (v) => { brush.size = Math.max(0.1, Math.min(4, num(v, brush.size))); }, { step: 0.1, min: 0.1 }, brush.mode === 'ramp' ? 'half the width' : 'radius');
    if (brush.mode === 'raise' || brush.mode === 'lower') field('Strength (cm)', brush.strength, (v) => { brush.strength = Math.max(0.2, Math.min(20, num(v, brush.strength))); }, { step: 0.5, min: 0.2 }, 'per dab');
    if (brush.mode === 'flatten' || brush.mode === 'ramp') field('Height (cm)', brush.height ?? '', (v) => { brush.height = v.trim() === '' ? null : Math.max(MIN_H / 10, Math.min(MAX_H / 10, num(v, 0))); }, { step: 1, placeholder: brush.mode === 'ramp' ? 'far end' : 'where you press' });
    o.append(row('Detail', Object.assign(select([['0.2', '20 cm squares'], ['0.1', '10 cm (sharp edges, e.g. a bridge)']], String(hole.terrain?.cell ?? brush.detail), () => {}), {
      onchange: (e: Event) => { brush.detail = Number((e.target as HTMLSelectElement).value); saveBrush(); if (hole.terrain) { commit(); ensureTerrain(brush.detail); changed(); } },
    })));
    if (hole.terrain) o.append(row('', button('Flatten the whole hole', () => { if (confirm('Remove all the hills on this hole?')) { commit(); delete hole.terrain; changed(); } })));
  }
  if (t === 'post') o.append(row('Kind', Object.assign(select(Object.entries(POST_KINDS).map(([k, v]) => [k, v.label]), postKind, () => {}), { onchange: (e: Event) => { postKind = (e.target as HTMLSelectElement).value as typeof postKind; } })));
  o.append(row('Snap', Object.assign(select([['0.25', '25 cm (a felt square)'], ['0.1', '10 cm'], ['0.05', '5 cm'], ['0.01', '1 cm'], ['0', 'off']], String(snapStep), () => {}), { onchange: (e: Event) => { snapStep = Number((e.target as HTMLSelectElement).value); localStorage.setItem('chanbara.golf.snap', String(snapStep)); draw(); } })));
  $('hint').textContent = HINTS[t];
  draw();
}

// ---- load / save ----
function renderStatus(msg?: string): void {
  if (msg !== undefined) statusMsg = msg;
  $('status').innerHTML = (dirty() ? '<span class="bad">● unsaved changes</span> ' : '<span class="ok">saved</span> ') + statusMsg;
  document.title = `${dirty() ? '● ' : ''}Hole ${slot} · ${hole.name} · editor`;
}
let statusMsg = '';
async function load(n: number, keepDraft = true): Promise<void> {
  if (n > course.count) n = course.count;
  slot = n; remember();
  fillSlots();
  let text = '';
  try {
    const r = await fetch(`/__golfhole?n=${n}`);
    if (!r.ok) throw new Error();
    text = await r.text();
    JSON.parse(text);   // a static host answers unknown paths with a page, not a 404
    statusMsg = '';
  } catch {
    // No dev server (the deployed site): the course as built; Save becomes a download.
    const files = import.meta.glob('./course/*.json');
    const m = await files[`./course/${n}.json`]?.() as { default: HoleFile } | undefined;
    text = m ? formatHole(m.default) : formatHole(blankHole());
    statusMsg = 'No dev server: Save downloads the file instead.';
  }
  hole = JSON.parse(text) as HoleFile; saved = formatHole(hole);
  // Unsaved work on this hole from last time comes back.
  if (keepDraft) {
    try {
      const d = JSON.parse(localStorage.getItem('chanbara.golf.edit') ?? '') as { slot: number; hole: HoleFile };
      if (d.slot === n && formatHole(d.hole) !== saved) { hole = d.hole; statusMsg = 'Restored your unsaved changes (Revert drops them).'; }
    } catch { /* none */ }
  }
  undo.length = 0; redo.length = 0; sel = null; group = []; checkView = null;
  fit(); changed();
}
async function save(): Promise<void> {
  const text = json();
  try {
    const r = await fetch(`/__golfhole?n=${slot}`, { method: 'POST', body: text });
    if (!r.ok) throw new Error(await r.text());
    saved = text;
    const added = slot > course.count;
    if (added) { course.count = slot; fillSlots(); }
    renderStatus(`${added ? `Added hole ${slot} to the course: ` : ''}Wrote src/golf/course/${slot}.json. Commit and push to put it live.`);
  } catch {
    download();
    renderStatus('Couldn\'t reach the dev server, so it downloaded instead.');
  }
}
function download(): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' }));
  a.download = `${slot}.json`; a.click(); URL.revokeObjectURL(a.href);
}

/** The open hole, kept in the address and localStorage (a reload comes back to it). */
function remember(): void {
  localStorage.setItem('chanbara.golf.editSlot', String(slot));
  const u = new URL(location.href); u.searchParams.set('hole', String(slot)); history.replaceState(null, '', u);
}
// ---- the course: how many holes, adding, moving, removing (dev server only) ----
const course = { count: 9, max: 18, live: false };   // live: the dev server can write files
async function countHoles(): Promise<void> {
  try {
    const r = await fetch('/__golfhole?count'), j = await r.json() as { count: number; max: number };
    course.count = j.count; course.max = j.max; course.live = true;
  } catch { course.count = Object.keys(import.meta.glob('./course/*.json')).length; course.live = false; }
}
const slotSel = $<HTMLSelectElement>('slot');
function fillSlots(): void {
  slotSel.innerHTML = '';
  const add = (v: string, t: string) => { const o = document.createElement('option'); o.value = v; o.textContent = t; slotSel.append(o); };
  for (let i = 1; i <= Math.max(course.count, slot); i++) add(String(i), i > course.count ? `Hole ${i} (new, not saved yet)` : `Hole ${i}`);
  if (course.live && slot <= course.count && course.count < course.max) add('new', '+ New hole');
  slotSel.value = String(slot);
  for (const id of ['moveUp', 'moveDown', 'remove']) $<HTMLButtonElement>(id).disabled = !course.live || slot > course.count;
}
const leave = () => !dirty() || confirm(`Hole ${slot} has unsaved changes. Continue anyway? (They're dropped.)`);
slotSel.onchange = () => {
  if (!leave()) { slotSel.value = String(slot); return; }
  localStorage.removeItem('chanbara.golf.edit');
  if (slotSel.value === 'new') {
    // A new hole after the last: blank until Save writes it (and adds it to the course).
    slot = course.count + 1; remember();   // a new file makes Vite reload the page: come back here
    hole = blankHole(); hole.name = `Hole ${slot}`; saved = ''; undo.length = 0; redo.length = 0; sel = null;
    statusMsg = `New hole ${slot}: Save adds it to the course.`; fillSlots(); fit(); changed(); return;
  }
  void load(Number(slotSel.value), false);
};
/** Put the holes in a new order (a hole left out is removed), then open `then`. */
async function reorder(order: number[], then: number, msg: string): Promise<void> {
  const r = await fetch('/__golforder', { method: 'POST', body: JSON.stringify(order) });
  if (!r.ok) { renderStatus(`Couldn't: ${await r.text()}`); return; }
  localStorage.removeItem('chanbara.golf.edit');
  await countHoles(); await load(then, false); renderStatus(msg);
}
const range = () => Array.from({ length: course.count }, (_, i) => i + 1);
function move(by: -1 | 1): void {
  const to = slot + by;
  if (to < 1 || to > course.count) return;
  if (dirty()) { alert('Save (or Revert) this hole first, then move it.'); return; }
  const order = range(); order[slot - 1] = to; order[to - 1] = slot;
  void reorder(order, to, `Moved to hole ${to}. Commit and push to put the new order live.`);
}
$('moveUp').onclick = () => move(-1);
$('moveDown').onclick = () => move(1);
$('remove').onclick = () => {
  if (course.count <= 1) return;
  if (!confirm(`Remove hole ${slot} (${hole.name}) from the course? Later holes move up one. (git still has it until you commit.)`)) return;
  void reorder(range().filter((n) => n !== slot), Math.min(slot, course.count - 1), `Removed. The course has ${course.count - 1} holes now.`);
};
$('save').onclick = () => void save();
$('download').onclick = download;
$('revert').onclick = () => { if (!dirty() || confirm('Drop your changes to this hole?')) { localStorage.removeItem('chanbara.golf.edit'); void load(slot, false); } };
$('blank').onclick = () => { if (confirm(`Replace hole ${slot} with a blank hole? (Nothing is written until you Save.)`)) { commit(); hole = blankHole(); sel = null; fit(); changed(); } };
for (const [t, label, key] of TOOLS) {
  const b = document.createElement('button'); b.dataset.tool = t; b.innerHTML = `${label} <kbd>${key}</kbd>`; b.onclick = () => setTool(t);
  $('tools').append(b);
}
for (const id of ['ghost', 'showchecks']) {
  const el = $<HTMLInputElement>(id), key = `chanbara.golf.${id}`;
  el.checked = localStorage.getItem(key) !== '0'; el.onchange = () => { localStorage.setItem(key, el.checked ? '1' : '0'); draw(); };
}
const pv = $<HTMLIFrameElement>('pv');
$('play').onclick = () => { localStorage.setItem(DRAFT_KEY, JSON.stringify(hole)); pv.src = `./?draft=1&t=${Date.now()}`; pv.focus(); };
$('hidepv').onclick = () => { document.body.classList.toggle('nopreview'); $('hidepv').textContent = document.body.classList.contains('nopreview') ? '⇤' : '⇥'; requestAnimationFrame(draw); };
window.addEventListener('resize', () => draw());
window.addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });
snapStep = Number(localStorage.getItem('chanbara.golf.snap') ?? 0.05);
setTool('select');
void countHoles().then(() => load(slot));
/** Tests (scripts/golf-editor.ts): the hole, and world -> canvas pixels. */
(globalThis as unknown as { __edit: object }).__edit = { get hole() { return hole; }, get sel() { return sel; }, px: (x: number, z: number) => W({ x, z }), get dirty() { return dirty(); }, problems, height: hy, get selected() { return selected(); }, get checks() { return checkView; } };

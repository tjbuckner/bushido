/**
 * The mini-golf hole editor (golf/edit.html): a top-down view of one course hole to reshape and re-dress.
 * Edits the hole file (holefile.ts) directly; Save writes src/golf/course/<n>.json through the dev server
 * (vite.config.ts /__golfhole), so a commit and push puts it live. Play keeps the hole in localStorage and
 * opens it in the game beside the editor (golf/?draft=1). Run checks = tests/golf.ts's checks, in a worker.
 *
 * View: x to the right, z up the screen (the tee at the bottom, the hole running away from you, as in the game).
 */
import { BALL, type Gate, type Post, type Vec2, type Zone } from './physics';
import { DRAFT_KEY, THEMES, formatHole, fromFile, groundColour, type HoleFile, type ThemeId } from './holefile';
import { insideWalls } from './plan';

type Tool = 'select' | 'wall' | 'zone' | 'post' | 'block' | 'wheel' | 'tee' | 'cup';
type Sel =
  | { t: 'tee' } | { t: 'cup' } | { t: 'vertex'; p: Vec2 } | { t: 'wall'; i: number } | { t: 'post'; i: number }
  | { t: 'zone'; i: number } | { t: 'block'; i: number } | { t: 'gate'; i: number }
  | { t: 'corner'; of: 'zone' | 'block'; i: number; k: number } | { t: 'gateEnd'; i: number; k: 0 | 1 };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), g = cv.getContext('2d')!;
const CELL = 0.25;   // the page's felt grid (main.ts)

// ---- state ----
let slot = Number(new URLSearchParams(location.search).get('hole') ?? localStorage.getItem('chanbara.golf.editSlot') ?? 1) || 1;
let hole: HoleFile = blankHole();
let saved = '';           // the file as last loaded/saved: anything else is unsaved
let tool: Tool = 'select';
let sel: Sel | null = null;
let zoneKind: keyof typeof ZONE_KINDS = 'sand', postKind: NonNullable<Post['kind']> = 'bamboo';
let snapStep = 0.05;
const undo: string[] = [], redo: string[] = [];
const view = { scale: 60, ox: 0, oy: 0 };
let mouse = { x: 0, y: 0, w: { x: 0, z: 0 }, alt: false };
let chain: Vec2[] | null = null;          // walls being drawn
let rect: { a: Vec2; b: Vec2 } | null = null;   // zone / block / wheel being dragged out
let drag: { sel: Sel; w0: Vec2; orig: HoleFile; moved: boolean } | null = null;
let pan: { x: number; y: number; ox: number; oy: number } | null = null;
let space = false;

const ZONE_KINDS = {
  sand: { label: 'Sand (slow)', z: { name: 'sand', friction: 2.5 } },
  ice: { label: 'Ice (fast)', z: { name: 'ice', friction: 0.25 } },
  water: { label: 'Water', z: { name: 'water', water: true } },
  slope: { label: 'Slope', z: { name: 'slope', slope: { x: 0, z: -1 } } },
  gravel: { label: 'Gravel (slower)', z: { name: 'gravel', friction: 1.6 } },
} satisfies Record<string, { label: string; z: Partial<Zone> }>;
const POST_KINDS: Record<NonNullable<Post['kind']>, { label: string; r: number; col: string }> = {
  bamboo: { label: 'Bamboo stalk', r: 0.06, col: '#8fa85a' }, pillar: { label: 'Wooden pillar', r: 0.11, col: '#6a4428' },
  lantern: { label: 'Stone lantern', r: 0.16, col: '#9a9486' }, rock: { label: 'Rock', r: 0.25, col: '#6a675f' },
  torii: { label: 'Torii gate (a pair)', r: 0.07, col: '#c4201a' },
};
const TOOLS: [Tool, string, string][] = [['select', 'Select', 'V'], ['wall', 'Walls', 'W'], ['zone', 'Ground', 'Z'], ['post', 'Post', 'P'], ['block', 'Block', 'B'], ['wheel', 'Wheel', 'H'], ['tee', 'Tee', 'T'], ['cup', 'Cup', 'C']];
const HINTS: Record<Tool, string> = {
  select: 'Click to select, drag to move. Corners of ground and blocks resize. Double-click a wall to add a corner.',
  wall: 'Click to add corners; click the first corner to close the loop. Right-click, Enter or Esc to stop.',
  zone: 'Drag out a rectangle of special ground (pick the kind on the left).',
  post: 'Click to place (pick the kind on the left).',
  block: 'Drag out a solid block (a tower, a boat): the ball bounces off its sides.',
  wheel: 'Drag across a channel (left to right) for a turning water wheel that blocks it part of the time.',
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
  renderWarnings(); draw(); renderStatus();
}
function undoRedo(from: string[], to: string[]): void {
  const s = from.pop(); if (!s) return;
  to.push(JSON.stringify(hole)); hole = JSON.parse(s) as HoleFile; sel = null; changed();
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
    default: undo.pop(); return;   // the tee and cup stay
  }
  sel = null; changed();
}
function duplicate(): void {
  if (!sel) return;
  const off = 0.5;
  if (sel.t === 'post') { commit(); const p = clone(hole.posts[sel.i]!); p.at.x += off; hole.posts.push(p); sel = { t: 'post', i: hole.posts.length - 1 }; }
  else if (sel.t === 'zone') { commit(); const z = clone(hole.zones[sel.i]!); z.x0 += off; z.x1 += off; hole.zones.push(z); sel = { t: 'zone', i: hole.zones.length - 1 }; }
  else if (sel.t === 'block' && hole.blocks) { commit(); const b = clone(hole.blocks[sel.i]!); b.x0 += off; b.x1 += off; hole.blocks.push(b); sel = { t: 'block', i: hole.blocks.length - 1 }; }
  else return;
  changed();
}
/** Split a wall at p (a new corner to drag). */
function splitWall(i: number, p: Vec2): void {
  const w = hole.walls[i]!;
  commit();
  hole.walls.splice(i, 1, { a: { ...w.a }, b: { ...p } }, { a: { ...p }, b: { ...w.b } });
  sel = { t: 'vertex', p: { ...p } }; changed();
}

// ---- picking ----
function pick(x: number, y: number): Sel | null {
  const w = toWorld(x, y), px = (d: number) => d * view.scale;
  // Handles of the selected thing first.
  if (sel && (sel.t === 'zone' || sel.t === 'block')) {
    const r = sel.t === 'zone' ? hole.zones[sel.i] : hole.blocks?.[sel.i];
    if (r) for (const [k, c] of corners(r).entries()) if (px(Math.hypot(c.x - w.x, c.z - w.z)) < 8) return { t: 'corner', of: sel.t, i: sel.i, k };
  }
  if (sel && sel.t === 'gate') { const gw = hole.gates?.[sel.i]?.wall; if (gw) for (const k of [0, 1] as const) { const c = k ? gw.b : gw.a; if (px(Math.hypot(c.x - w.x, c.z - w.z)) < 8) return { t: 'gateEnd', i: sel.i, k }; } }
  if (px(Math.hypot(hole.cup.x - w.x, hole.cup.z - w.z)) < 10) return { t: 'cup' };
  if (px(Math.hypot(hole.tee.x - w.x, hole.tee.z - w.z)) < 10) return { t: 'tee' };
  for (let i = hole.posts.length - 1; i >= 0; i--) { const p = hole.posts[i]!; if (px(Math.hypot(p.at.x - w.x, p.at.z - w.z)) < px(p.r) + 4) return { t: 'post', i }; }
  for (const v of vertices()) if (px(Math.hypot(v.x - w.x, v.z - w.z)) < 7) return { t: 'vertex', p: { ...v } };
  for (let i = hole.walls.length - 1; i >= 0; i--) { const wl = hole.walls[i]!; if (px(segDist(w, wl.a, wl.b)) < 6) return { t: 'wall', i }; }
  for (let i = (hole.gates?.length ?? 0) - 1; i >= 0; i--) { const gw = hole.gates![i]!.wall; if (px(segDist(w, gw.a, gw.b)) < 6) return { t: 'gate', i }; }
  for (let i = (hole.blocks?.length ?? 0) - 1; i >= 0; i--) if (inRect(hole.blocks![i]!, w)) return { t: 'block', i };
  for (let i = hole.zones.length - 1; i >= 0; i--) if (inRect(hole.zones[i]!, w)) return { t: 'zone', i };
  return null;
}

/** Apply a drag: everything is recomputed from the hole as it was when the drag began (no snapping drift). */
function applyDrag(w: Vec2): void {
  if (!drag) return;
  const o = drag.orig, d = { x: w.x - drag.w0.x, z: w.z - drag.w0.z }, s = drag.sel;
  hole = clone(o);
  const shift = (p: Vec2) => { const q = snapP({ x: p.x + d.x, z: p.z + d.z }); return { x: q.x - p.x, z: q.z - p.z }; };
  const moveRect = (r: { x0: number; z0: number; x1: number; z1: number }) => { const dd = shift({ x: r.x0, z: r.z0 }); r.x0 += dd.x; r.x1 += dd.x; r.z0 += dd.z; r.z1 += dd.z; };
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
    case 'gateEnd': { const gw = hole.gates![s.i]!.wall, p = snapP(w); if (s.k) { gw.b = { x: p.x, z: gw.a.z }; } else { gw.a = { x: p.x, z: gw.b.z }; } break; }
    case 'corner': {
      const r = s.of === 'zone' ? hole.zones[s.i]! : hole.blocks![s.i]!, p = snapP(w);
      if (s.k === 0 || s.k === 3) r.x0 = p.x; else r.x1 = p.x;
      if (s.k === 0 || s.k === 1) r.z0 = p.z; else r.z1 = p.z;
      break;
    }
  }
}
let vertexTo: Vec2 = { x: 0, z: 0 };   // where the last vertex drag put the corner
/** What a drag selects when it ends (a corner handle keeps its zone selected). */
const settle = (s: Sel): Sel => (s.t === 'corner' ? { t: s.of, i: s.i } : s.t === 'gateEnd' ? { t: 'gate', i: s.i } : s.t === 'vertex' ? { t: 'vertex', p: { ...vertexTo } } : s);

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
      sel = s;
      if (s) drag = { sel: s, w0: w, orig: clone(hole), moved: false };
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
    case 'zone': case 'block': case 'wheel': rect = { a: snapP(w), b: snapP(w) }; break;
    case 'post': {
      commit();
      const p = snapP(w), k = POST_KINDS[postKind];
      if (postKind === 'torii') hole.posts.push({ at: { x: p.x - 0.42, z: p.z }, r: k.r, kind: 'torii' }, { at: { x: p.x + 0.42, z: p.z }, r: k.r, kind: 'torii' });
      else hole.posts.push({ at: p, r: k.r, ...(postKind === 'bamboo' ? {} : { kind: postKind }) });
      sel = { t: 'post', i: hole.posts.length - 1 }; changed();
      break;
    }
    case 'tee': case 'cup': commit(); hole[tool] = snapP(w); changed(); break;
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
  draw();
});
cv.addEventListener('pointerup', () => {
  if (pan) { pan = null; return; }
  if (drag) { const d = drag; drag = null; if (d.moved) { sel = settle(d.sel); changed(); } return; }
  if (rect) {
    const { a, b } = rect; rect = null;
    if (Math.abs(a.x - b.x) < 0.04 || (tool !== 'wheel' && Math.abs(a.z - b.z) < 0.04)) { draw(); return; }
    commit();
    const r = { x0: Math.min(a.x, b.x), z0: Math.min(a.z, b.z), x1: Math.max(a.x, b.x), z1: Math.max(a.z, b.z) };
    if (tool === 'zone') { hole.zones.push({ ...clone(ZONE_KINDS[zoneKind].z), ...r }); sel = { t: 'zone', i: hole.zones.length - 1 }; }
    else if (tool === 'block') { (hole.blocks ??= []).push({ ...r, height: 0.4, colour: '#8a8070' }); sel = { t: 'block', i: hole.blocks.length - 1 }; }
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
  if (e.key === ' ') { space = true; e.preventDefault(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { removeSel(); return; }
  if (e.key === 'Escape' || e.key === 'Enter') { chain = null; rect = null; if (e.key === 'Escape') sel = null; renderProps(); draw(); return; }
  if (k === 'f') { fit(); draw(); return; }
  const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
  if (arrow && sel) {
    e.preventDefault();
    const step = snapStep || 0.01, s = sel;
    drag = { sel: s, w0: { x: 0, z: 0 }, orig: clone(hole), moved: true };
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
function isSel(t: Sel['t'], i?: number): boolean { return !!sel && sel.t === t && (i === undefined || ('i' in sel && sel.i === i)); }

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
  // Zones: outlines, names, and slope arrows (downhill).
  g.font = '11px ui-monospace, Consolas, monospace';
  for (const [i, z] of hole.zones.entries()) {
    const a = W({ x: Math.min(z.x0, z.x1), z: Math.max(z.z0, z.z1) }), b = W({ x: Math.max(z.x0, z.x1), z: Math.min(z.z0, z.z1) });
    g.setLineDash([5, 4]); g.lineWidth = isSel('zone', i) ? 2 : 1; g.strokeStyle = isSel('zone', i) ? '#ff4030' : z.water ? '#7ab8ff' : '#f0e8d880';
    g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); g.setLineDash([]);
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
    const s = W(v), on = sel?.t === 'vertex' && same(sel.p, v);
    g.fillStyle = on ? '#ff4030' : '#17130f'; g.strokeStyle = '#e8d8b8'; g.lineWidth = 1.5; g.fillRect(s.x - 4, s.y - 4, 8, 8); g.strokeRect(s.x - 4, s.y - 4, 8, 8);
  }
  // Water wheels: a dashed bar across the channel.
  for (const [i, gt] of (hole.gates ?? []).entries()) {
    const a = W(gt.wall.a), b = W(gt.wall.b);
    g.setLineDash([8, 5]); g.strokeStyle = isSel('gate', i) ? '#ff4030' : '#7ab8ff'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#7ab8ff'; g.fillText(`wheel ${(gt.closed / gt.period * 100).toFixed(0)}% shut`, Math.min(a.x, b.x), a.y - 6);
  }
  // Posts.
  for (const [i, p] of hole.posts.entries()) {
    const s = W(p.at), k = POST_KINDS[p.kind ?? 'bamboo'];
    g.fillStyle = k.col; g.beginPath(); g.arc(s.x, s.y, Math.max(3, p.r * view.scale), 0, Math.PI * 2); g.fill();
    g.strokeStyle = isSel('post', i) ? '#ff4030' : '#000'; g.lineWidth = isSel('post', i) ? 3 : 1; g.stroke();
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
  // Selection handles.
  if (sel && (sel.t === 'zone' || sel.t === 'block')) {
    const rr = sel.t === 'zone' ? hole.zones[sel.i] : hole.blocks?.[sel.i];
    if (rr) for (const p of corners(rr)) { const s = W(p); g.fillStyle = '#ff4030'; g.fillRect(s.x - 5, s.y - 5, 10, 10); }
  }
  if (sel?.t === 'gate') { const gw = hole.gates?.[sel.i]?.wall; if (gw) for (const p of [gw.a, gw.b]) { const s = W(p); g.fillStyle = '#ff4030'; g.fillRect(s.x - 5, s.y - 5, 10, 10); } }
  // In progress: walls being drawn, a rectangle being dragged out.
  if (chain) {
    g.strokeStyle = '#ffd060'; g.lineWidth = 3; g.setLineDash([6, 4]);
    const a = W(chain[chain.length - 1]!), b = W(snapVertex(mouse.w));
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
  }
  if (rect) {
    const a = W(rect.a), b = W(rect.b);
    g.strokeStyle = '#ffd060'; g.lineWidth = 2; g.setLineDash([6, 4]);
    if (tool === 'wheel') { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, a.y); g.stroke(); } else g.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    g.setLineDash([]);
  }
  // 1 m scale bar.
  g.fillStyle = '#b8ae9c'; g.fillRect(r.width - 20 - view.scale, r.height - 14, view.scale, 3); g.fillText('1 m', r.width - 20 - view.scale / 2 - 10, r.height - 18);
  $('readout').textContent = `x ${mouse.w.x.toFixed(2)}  z ${mouse.w.z.toFixed(2)} m   ·   snap ${snapStep ? snapStep * 100 + ' cm' : 'off'}${mouse.alt ? ' (Alt: off)' : ''}`;
}

// ---- problems ----
function openEnds(): Vec2[] {
  const n = new Map<string, { p: Vec2; c: number }>();
  for (const w of hole.walls) for (const p of [w.a, w.b]) { const k = `${Math.round(p.x * 1000)},${Math.round(p.z * 1000)}`; const e = n.get(k) ?? { p, c: 0 }; e.c++; n.set(k, e); }
  return [...n.values()].filter((e) => e.c % 2 === 1).map((e) => e.p);
}
function problems(): string[] {
  const h = fromFile(hole), out: string[] = [];
  const wet = (p: Vec2) => hole.zones.some((z) => z.water && inRect(z, p));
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
  for (const gt of hole.gates ?? []) if (Math.abs(gt.wall.a.z - gt.wall.b.z) > 1e-6) out.push('A water wheel must run straight across (left to right)');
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
  worker.onmessage = (e: MessageEvent<{ check: string; escaped?: number; stuck?: number; best?: number | null; ace?: boolean }>) => {
    const m = e.data;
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
  if (!sel || sel.t === 'corner' || sel.t === 'gateEnd') { title.textContent = 'Hole'; holeProps(p); return; }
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
      p.append(row('Height (m)', input('number', b.height, (v) => { b.height = Math.max(0.05, num(v, b.height)); }, { step: 0.05 })),
        row('Colour', input('color', hex(b.colour, '#8a8070'), (v) => { b.colour = v; })));
      break;
    }
    case 'gate': {
      const gt = hole.gates![sel.i]!;
      title.textContent = 'Water wheel';
      p.append(
        row('Turn (s)', input('number', gt.period / 240, (v) => { gt.period = Math.max(60, Math.round(num(v, gt.period / 240) * 240)); gt.closed = Math.min(gt.closed, gt.period - 24); }, { step: 0.25, min: 0.25 })),
        row('Shut (s)', input('number', gt.closed / 240, (v) => { gt.closed = Math.max(1, Math.min(gt.period - 24, Math.round(num(v, gt.closed / 240) * 240))); }, { step: 0.05, min: 0.05 })),
        row('Start (s)', input('number', (gt.offset ?? 0) / 240, (v) => { const o = Math.round(num(v, 0) * 240); if (o) gt.offset = o; else delete gt.offset; }, { step: 0.25 })),
        Object.assign(document.createElement('div'), { className: 'note', textContent: 'Each turn, a paddle blocks the channel for the shut time. Timing is in whole 240ths of a second, so every player sees it the same.' }),
      );
      break;
    }
  }
}
function zoneProps(p: HTMLElement, z: Zone): void {
  $('propsTitle').textContent = 'Ground';
  const kind = z.water ? 'water' : z.slope ? 'slope' : z.friction !== undefined ? 'friction' : 'plain';
  p.append(row('Name', input('text', z.name ?? '', (v) => { if (v) z.name = v; else delete z.name; })));
  p.append(row('Kind', select([['water', 'Water (ball lost)'], ['slope', 'Slope'], ['friction', 'Fast / slow ground'], ['plain', 'Plain (colour only)']], kind, (v) => {
    delete z.water;
    if (v === 'water') { z.water = true; delete z.slope; delete z.friction; }
    if (v === 'slope') z.slope ??= { x: 0, z: -1 };
    if (v === 'friction') { z.friction ??= 2.5; delete z.slope; }
    if (v === 'plain') { delete z.slope; delete z.friction; }
  })));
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
  if (t === 'zone') o.append(row('Kind', Object.assign(select(Object.entries(ZONE_KINDS).map(([k, v]) => [k, v.label]), zoneKind, () => {}), { onchange: (e: Event) => { zoneKind = (e.target as HTMLSelectElement).value as typeof zoneKind; } })));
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
  slot = n; localStorage.setItem('chanbara.golf.editSlot', String(n));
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
  undo.length = 0; redo.length = 0; sel = null;
  fit(); changed();
}
async function save(): Promise<void> {
  const text = json();
  try {
    const r = await fetch(`/__golfhole?n=${slot}`, { method: 'POST', body: text });
    if (!r.ok) throw new Error(await r.text());
    saved = text;
    renderStatus(`Wrote src/golf/course/${slot}.json. Commit and push to put it live.`);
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

// ---- wire up ----
const slotSel = $<HTMLSelectElement>('slot');
for (let i = 1; i <= 9; i++) { const o = document.createElement('option'); o.value = String(i); o.textContent = `Hole ${i}`; slotSel.append(o); }
slotSel.onchange = () => {
  if (dirty() && !confirm(`Hole ${slot} has unsaved changes. Switch anyway? (They're dropped.)`)) { slotSel.value = String(slot); return; }
  localStorage.removeItem('chanbara.golf.edit');
  void load(Number(slotSel.value), false);
};
$('save').onclick = () => void save();
$('download').onclick = download;
$('revert').onclick = () => { if (!dirty() || confirm('Drop your changes to this hole?')) { localStorage.removeItem('chanbara.golf.edit'); void load(slot, false); } };
$('blank').onclick = () => { if (confirm(`Replace hole ${slot} with a blank hole? (Nothing is written until you Save.)`)) { commit(); hole = blankHole(); sel = null; fit(); changed(); } };
for (const [t, label, key] of TOOLS) {
  const b = document.createElement('button'); b.dataset.tool = t; b.innerHTML = `${label} <kbd>${key}</kbd>`; b.onclick = () => setTool(t);
  $('tools').append(b);
}
const pv = $<HTMLIFrameElement>('pv');
$('play').onclick = () => { localStorage.setItem(DRAFT_KEY, JSON.stringify(hole)); pv.src = `./?draft=1&t=${Date.now()}`; pv.focus(); };
$('hidepv').onclick = () => { document.body.classList.toggle('nopreview'); $('hidepv').textContent = document.body.classList.contains('nopreview') ? '⇤' : '⇥'; requestAnimationFrame(draw); };
window.addEventListener('resize', () => draw());
window.addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });
snapStep = Number(localStorage.getItem('chanbara.golf.snap') ?? 0.05);
slotSel.value = String(slot);
setTool('select');
void load(slot);
/** Tests (scripts/golf-editor.ts): the hole, and world -> canvas pixels. */
(globalThis as unknown as { __edit: object }).__edit = { get hole() { return hole; }, get sel() { return sel; }, px: (x: number, z: number) => W({ x, z }), get dirty() { return dirty(); }, problems };

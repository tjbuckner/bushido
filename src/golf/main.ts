import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { createScene } from '../render/setup';
import { LOOK, LOOKS, flat, keepColourMaterial, ps1Material, type LookId } from '../render/ps1';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { BALL, BUCKETS, TUNNEL, fromWater, groundY, HILL_G, inZone, newBall, shoot, stepBall, surfaceAt, surfaceY, terrainAt, tideFactor, tideLevel, tunnelOut, type Ball, type Hole, type Post, type Tide, type Tunnel, type Vec2 } from './physics';
import { previewPath } from './preview';
import { GolfOnline, PLAYER_COLOURS, type ShotMsg } from './online';
import type { Material } from '@babylonjs/core/Materials/material';
import { MAX_STROKES } from './round';
import { bestShot, distanceField, insideWalls } from './plan';
import { flatOwn } from '../render/ps1';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Golfer, golferLook, preloadGolfers } from './golfer';
import { buildScenery, type Scenery } from './scenery';
import { sfx } from './sfx';
import { makeSplashes, type Critter } from './splash';
import { roll, setTemariColour, temariMaterial } from './temari';
import { roundAwards, scrollHtml } from './scroll';
import { makeInk } from './ink';
import { buildBridge } from './bridges';
import { buildBlock } from './blocks';
import { COURSE, TEST_HOLES, WHEEL } from './holes';
import { DRAFT_KEY, fromFile, groundColour, type HoleFile } from './holefile';
import { TransformNode as TNode } from '@babylonjs/core/Meshes/transformNode';

/** ?draft=1: play the hole open in the editor (golf/edit.html keeps it in localStorage). */
const DRAFT = new URLSearchParams(location.search).has('draft') ? (() => { try { return fromFile(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '') as HoleFile); } catch { return null; } })() : null;
const HOLES = DRAFT ? [DRAFT] : new URLSearchParams(location.search).get('test') === '1' ? TEST_HOLES : COURSE;   // ?test=1: the feel-test holes

/**
 * Samurai mini-golf, grey-box prototype (golf/index.html). One player, the test holes, to tune the
 * putting feel before the real course is designed (docs/golf.md). Presentation only: the ball lives
 * in physics.ts. Aim is an angle here (cos/sin are fine in the page); the physics only gets the vector.
 */

const canvas = document.getElementById('c') as HTMLCanvasElement;
const { engine, scene, attach, togglePs1, toggleCrt } = createScene(canvas, '#101014');
scene.fogStart = 14; scene.fogEnd = 40;
const lookIds = Object.keys(LOOKS) as LookId[];
let lookK = 0;   // film first, like the duel game
const setLook = (k: number) => { lookK = (k + lookIds.length) % lookIds.length; Object.assign(LOOK, LOOKS[lookIds[lookK]!]); };
setLook(Math.max(0, lookIds.indexOf((new URLSearchParams(location.search).get('look') ?? 'film') as LookId)));   // &look=game for colour

const camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.12, 2.6, Vector3.Zero(), scene)   // behind the ball, low;
camera.minZ = 0.05;
attach(camera);

// ---- the hole on screen ----
const CELL = 0.2;
let wheels: { node: TNode; g: NonNullable<Hole['gates']>[number] }[] = [];
/** Sliding doors: `panel` slides along the gap by `len` (in when the gate is shut). */
let doors: { panel: TNode; g: NonNullable<Hole['gates']>[number]; len: number }[] = [];
/** Taiko drum bumpers (they jump when hit) and one-way flaps (they swing up as a ball goes through). */
let drums: { node: TNode; at: Vec2; hit: number }[] = [];
let flaps: { pivot: TNode; g: NonNullable<Hole['gates']>[number]; ang: number }[] = [];
/** Bucket wheels (tunnels with a bucket): the turning part, the frame it hangs in, and a point that rides a bucket. */
/** Tidal flats: a sheet of sea over the sand that rises with the tide and sinks under it as it goes out. */
let tides: { mesh: Mesh; tide: Tide; cx: number; cz: number }[] = [];
let buckets: { t: Tunnel; spin: TNode; rider: TNode; R: number }[] = [];
const BUCKET_R = 0.34;   // the wheel's radius (m)
/** A bucket wheel's turn at `tick` (radians): a bucket is at the bottom halfway through each catching window. */
const bucketAngle = (t: Tunnel, tick: number): number => { const k = t.bucket!; return ((tick + (k.offset ?? 0) - k.open / 2) / (k.period * BUCKETS)) * Math.PI * 2; };
/** A ball riding a bucket wheel: which wheel, the tick it was caught and the bucket's angle then. */
const rides = new Map<Ball, { w: (typeof buckets)[number]; t0: number; a0: number }>();
let tick = 0;   // the hole's clock (240 Hz physics steps since the hole began): moving hazards follow it
const CUP_DEPTH = 0.15;   // deeper than the ball, so it disappears into the cup
const PREVIEW_LEN = 3.6, PREVIEW_DOTS = 14;   // the aim line: at most this many metres (full meter), in this many dots
let built: TransformNode[] = [];
let holeMats: Material[] = [];   // materials made for this hole only (shared ones from flat() stay cached)
let ballMesh: Mesh, aimDots: Mesh[] = [];

const cellColour = groundColour;
/** The current hole's ground height at (x, z): everything on the course stands on it (0 on a flat hole). */
let gy = (_x: number, _z: number) => 0;
/** The ground alone (bridges left out): the felt, rails, posts and the cup stand on it. */
let ty = (_x: number, _z: number) => 0;
/** Where a golfer stands: beside a ball on a bridge they stand on the bridge too (decks 45 cm wider). */
let feetY = (_x: number, _z: number) => 0;
/** Lay a ring flat on the ground at (x, z), tilted to the slope. */
function onGround(m: Mesh, x: number, z: number, lift: number, h: Hole): void {
  const t = surfaceAt(h, x, z);
  m.position.set(x, t.y + lift, z);
  if (!h.terrain && !h.bridges) { m.rotationQuaternion = null; return; }
  const n = new Vector3(-t.gx, 1, -t.gz).normalize();
  m.rotationQuaternion ??= new Quaternion();
  Quaternion.FromUnitVectorsToRef(Vector3.UpReadOnly, n, m.rotationQuaternion);
}
/** Is p inside the wall loop? (plan.ts: even-odd over the closed loops, so loose wall pieces never hide floor) */
const inside = insideWalls;

let scenery: Scenery | null = null;
/**
 * Slope markings: chevrons (arrows) or a grid of dots (like Everybody's Golf's green grid) drifting downhill, or both;
 * G cycles, saved. Each marker's position in its zone is u (0..1 downhill) and v (0..1 across).
 */
type SlopeStyle = 'arrows' | 'grid' | 'both';
let slopeStyle: SlopeStyle = (['arrows', 'grid', 'both'] as const).find((s) => s === localStorage.getItem('chanbara.golf.slopes')) ?? 'arrows';
let flows: { mesh: Mesh; kind: 'arrows' | 'grid'; x0: number; x1: number; z0: number; z1: number; dx: number; dz: number; u: number; v: number; speed: number; tide?: Tide; rot?: number; hill?: { x: number; z: number } }[] = [];
let gridLines: Mesh[] = [];
function showSlopes(): void {
  for (const f of flows) f.mesh.setEnabled(slopeStyle === 'both' || slopeStyle === f.kind);
  for (const l of gridLines) l.setEnabled(slopeStyle !== 'arrows');
}
function updateTides(): void {
  for (const t of tides) {
    const l = tideLevel(t.tide, tick);
    t.mesh.position.y = ty(t.cx, t.cz) - 0.03 + 0.036 * l;   // from under the sand to just over it
    t.mesh.setEnabled(l > 0.01);
    t.mesh.visibility = 0.55 + 0.35 * l;
  }
}
/** After a splash: a red ring pulsing where the ball will be dropped, until it's back (everyone sees everyone's, so nobody argues about it). */
let dropMarks: { m: Mesh; t: number }[] = [];
function dropMark(p: Vec2): void {
  const m = MeshBuilder.CreateTorus('dropmark', { diameter: 0.28, thickness: 0.022, tessellation: 20 }, scene);
  m.material = flat(scene, '#d0101a'); m.isPickable = false; m.position.set(p.x, gy(p.x, p.z) + 0.012, p.z);
  dropMarks.push({ m, t: 0 });
}
function updateDropMarks(dt: number): void {
  dropMarks = dropMarks.filter((d) => {
    d.t += dt;
    const s = 1 + 0.22 * Math.sin(d.t * 11); d.m.scaling.set(s, 1, s);
    d.m.visibility = d.t < 1.2 ? 1 : Math.max(0, 1 - (d.t - 1.2) / 0.4);
    if (d.t < 1.6) return true;
    d.m.dispose(); return false;
  });
}
function updateFlows(dt: number): void {
  for (const f of flows) {
    if (!f.mesh.isEnabled()) continue;
    const k = f.tide ? tideFactor(f.tide, tick) : 1;   // a tide: the marks slow, turn round and run back
    f.u = (((f.u + f.speed * dt * k) % 1) + 1) % 1;
    if (f.rot !== undefined) f.mesh.rotation.y = f.rot + (k < 0 ? Math.PI : 0);
    if (f.hill) {   // a hill's chevron: a short drift downhill through its spot, fading in and out
      const x = f.hill.x + f.dx * (f.u - 0.5) * HILL_RUN, z = f.hill.z + f.dz * (f.u - 0.5) * HILL_RUN;
      f.mesh.position.set(x, 0.004 + ty(x, z), z);
      f.mesh.visibility = Math.min(1, f.u * 4, (1 - f.u) * 4);
      continue;
    }
    const ax = Math.abs(f.dx) > Math.abs(f.dz);
    // u runs downhill: from the uphill edge to the downhill edge of the zone.
    const along = ax ? (f.dx > 0 ? f.x0 + (f.x1 - f.x0) * f.u : f.x1 - (f.x1 - f.x0) * f.u) : (f.dz > 0 ? f.z0 + (f.z1 - f.z0) * f.u : f.z1 - (f.z1 - f.z0) * f.u);
    const across = ax ? f.z0 + (f.z1 - f.z0) * f.v : f.x0 + (f.x1 - f.x0) * f.v;
    f.mesh.position.set(ax ? along : across, 0.004 + ty(ax ? along : across, ax ? across : along), ax ? across : along);
    f.mesh.visibility = Math.min(1, f.u * (f.kind === 'grid' ? 12 : 5), (1 - f.u) * (f.kind === 'grid' ? 12 : 5)) * Math.min(1, Math.abs(k) * 1.5);   // fade in and out at the ends (and at slack water)
  }
}
const HILL_RUN = 0.35;   // how far a hill chevron drifts (m)
const splashes = makeSplashes(scene);
const ink = makeInk(scene);
/** Into the water: a line that fits the place (picked at random; looks only), and who answers from the water. */
const SPLASH_LINES: Record<string, [string, string][]> = {
  pond: [['鯉', 'THE KOI SAY THANKS'], ['蛙', 'A FROG MOVES OUT']],
  mill: [['水', 'DOWN THE MILL RACE'], ['蛙', 'A FROG MOVES OUT']],
  beach: [['海', 'LOST AT SEA'], ['蟹', 'THE CRAB OBJECTS']],
  snow: [['冷', 'BRRR'], ['氷', 'THROUGH THE ICE']],
};
/** Lip-out callouts (one at random). */
/** Balls that lipped out this shot: their golfer walks up and clutches their head when it stops (in view of the camera). */
const lipped = new WeakSet<Ball>();
const LIP_LINES: [string, string][] = [['惜しい', 'SO CLOSE'], ['無念', 'THE CUP SAYS NO'], ['嗚呼', 'HORSESHOE'], ['くっ', 'RIMMED OUT']];
const CRITTER: Record<string, Critter> = { pond: 'frog', mill: 'frog', beach: 'crab' };
function splashLine(h: Hole): [string, string] {
  const lines: [string, string][] = [['池', 'PLOP'], ...(SPLASH_LINES[h.look?.scenery ?? ''] ?? [])];
  return lines[Math.floor(Math.random() * lines.length)]!;
}
function buildHole(h: Hole): void {
  splashes.clear(); ink.clear();
  for (const n of built) n.dispose();
  for (const d of dropMarks) d.m.dispose(); dropMarks = [];
  for (const m of holeMats) m.dispose();
  built = []; holeMats = [];
  scenery?.dispose();
  scenery = buildScenery(scene, h);
  gy = (x, z) => surfaceY(h, x, z); ty = (x, z) => groundY(h, x, z); feetY = (x, z) => surfaceY(h, x, z, 0.45);
  ink.ground = gy;
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  // Felt: one quad per grid cell inside the walls, coloured by its ground (a checker, like mown grass).
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const quad = (x: number, z: number, s: number, rgb: Color3) => {
    const k = pos.length / 3;
    pos.push(x, ty(x, z), z, x + s, ty(x + s, z), z, x + s, ty(x + s, z + s), z + s, x, ty(x, z + s), z + s);
    for (let i = 0; i < 4; i++) col.push(rgb.r, rgb.g, rgb.b, 1);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const SUB = 8, cr = BALL.cupR;
  for (let x = x0; x < x1 - 1e-6; x += CELL) for (let z = z0; z < z1 - 1e-6; z += CELL) {
    const c = { x: x + CELL / 2, z: z + CELL / 2 };
    if (!inside(h, c)) continue;
    const odd = (Math.round((x - x0) / CELL) + Math.round((z - z0) / CELL)) % 2 === 1;
    const rgb = Color3.FromHexString(cellColour(h, c, odd));
    // The cup: cells it touches are cut into small squares, leaving out those over the hole (a chunky PS1 circle).
    if (h.cup.x + cr > x && h.cup.x - cr < x + CELL && h.cup.z + cr > z && h.cup.z - cr < z + CELL) {
      const s = CELL / SUB;
      for (let i = 0; i < SUB; i++) for (let j = 0; j < SUB; j++) {
        const sx = x + i * s, sz = z + j * s, dx = sx + s / 2 - h.cup.x, dz = sz + s / 2 - h.cup.z;
        if (dx * dx + dz * dz > cr * cr) quad(sx - 0.002, sz - 0.002, s + 0.004, rgb);   // overlap a hair: PS1 vertex snapping opens cracks
      }
    } else quad(x, z, CELL, rgb);
  }
  const felt = new Mesh('felt', scene);
  const vd = new VertexData();
  vd.positions = pos; vd.colors = col; vd.indices = idx;
  const normals: number[] = []; VertexData.ComputeNormals(pos, idx, normals); vd.normals = normals;
  vd.applyToMesh(felt);
  felt.hasVertexAlpha = false;
  felt.material = ps1Material(scene, 'felt');
  holeMats.push(felt.material);
  built.push(felt);
  // A dark plinth under it all, so the course floats in the night.
  const base = MeshBuilder.CreateBox('base', { width: x1 - x0 + 1.2, depth: z1 - z0 + 1.2, height: 0.3 }, scene);
  base.position.set((x0 + x1) / 2, -0.31, (z0 + z1) / 2);   // top 16 cm below the felt: room for the cup underneath
  base.material = flat(scene, h.look?.base ?? '#17120e');
  built.push(base);
  // Slopes: rows of chevrons that drift downhill, faster where it's steeper (like the moving dots golf
  // games draw on greens). Placed in a grid over the zone; each slides along the slope and wraps round.
  flows = []; gridLines = [];
  const chevMat = flatOwn(scene, '#f0f4e0', 'chev');
  holeMats.push(chevMat);
  chevMat.alpha = 0.8; chevMat.disableLighting = true; chevMat.emissiveColor = Color3.FromHexString('#c8d0b8');
  for (const z of h.zones) if (z.slope) {
    const len = Math.sqrt(z.slope.x * z.slope.x + z.slope.z * z.slope.z) || 1, dx = z.slope.x / len, dz = z.slope.z / len;
    const x0 = Math.min(z.x0, z.x1), x1 = Math.max(z.x0, z.x1), z0 = Math.min(z.z0, z.z1), z1 = Math.max(z.z0, z.z1);
    const GAP = 0.5;
    // Lay chevrons in a grid in slope space: u along the slope, v across it.
    const along = Math.abs(dx) > Math.abs(dz) ? x1 - x0 : z1 - z0, across = Math.abs(dx) > Math.abs(dz) ? z1 - z0 : x1 - x0;
    const nv = Math.max(1, Math.floor(across / GAP)), nu = Math.max(1, Math.floor(along / GAP));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const tri = MeshBuilder.CreateDisc('chev', { radius: 0.15, tessellation: 3 }, scene);
      tri.rotation.x = Math.PI / 2;
      tri.rotation.y = Math.atan2(dx, dz) - Math.PI / 2;
      tri.scaling.y = 0.6;   // flatter: reads as an arrowhead
      tri.material = chevMat;
      built.push(tri);
      flows.push({ mesh: tri, kind: 'arrows', x0, x1, z0, z1, dx, dz, u: (i + (j % 2) * 0.5) / nu, v: (j + 0.5) / nv, speed: (0.12 + len * 0.12) / Math.max(0.5, along), ...(z.tide ? { tide: z.tide, rot: tri.rotation.y } : {}) });
    }
    // The grid: faint lines along and across the slope, dots sliding down the along-lines (all at one
    // speed, so the lattice moves as one and wraps without a seam).
    const G = 0.3, gu = Math.max(1, Math.round(along / G)), gv = Math.max(1, Math.round(across / G));
    const ax = Math.abs(dx) > Math.abs(dz), V = (x: number, z: number) => new Vector3(x, 0.003 + ty(x, z), z), P = (u: number, v: number) => (ax ? V(x0 + (x1 - x0) * u, z0 + (z1 - z0) * v) : V(x0 + (x1 - x0) * v, z0 + (z1 - z0) * u));
    const lines: Vector3[][] = [];
    for (let j = 0; j <= gv; j++) lines.push([P(0, j / gv), P(1, j / gv)]);
    for (let i = 0; i <= gu; i++) lines.push([P(i / gu, 0), P(i / gu, 1)]);
    const ls = MeshBuilder.CreateLineSystem('slopegrid', { lines }, scene);
    ls.color = Color3.FromHexString('#8c9680'); ls.alpha = 0.5;
    built.push(ls); gridLines.push(ls);
    for (let i = 0; i < gu; i++) for (let j = 1; j < gv; j++) {
      const dot = MeshBuilder.CreateDisc('slopedot', { radius: 0.022, tessellation: 5 }, scene);
      dot.rotation.x = Math.PI / 2; dot.material = chevMat;
      built.push(dot);
      flows.push({ mesh: dot, kind: 'grid', x0, x1, z0, z1, dx, dz, u: i / gu, v: j / gv, speed: (0.12 + len * 0.12) / Math.max(0.5, along), ...(z.tide ? { tide: z.tide } : {}) });
    }
  }
  // Hills: the same chevrons, each drifting a short way downhill through a spot on a 0.5 m grid wherever the
  // ground tilts more than 1.5% (the ball curves that way), faster where it's steeper.
  if (h.terrain) {
    const HG = 0.5, t = h.terrain, nx = Math.floor((x1 - x0) / HG), nz = Math.floor((z1 - z0) / HG);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const px = x0 + (i + 0.5 + (j % 2) * 0.5) * HG, pz = z0 + (j + 0.5) * HG;
      if (px > x1 - 0.2) continue;
      const a = terrainAt(t, px, pz), g = Math.sqrt(a.gx * a.gx + a.gz * a.gz);
      if (g < 0.015 || surfaceAt(h, px, pz).bridge || h.zones.some((zn) => zn.water && inZone(zn, { x: px, z: pz }))) continue;
      const dx = -a.gx / g, dz = -a.gz / g;
      // Bigger where it's steeper, so a player behind the ball can tell a real slope from a gentle one.
      const k = 1 + Math.min(0.9, g * 7);
      const tri = MeshBuilder.CreateDisc('chev', { radius: 0.13, tessellation: 3 }, scene);
      tri.rotation.x = Math.PI / 2; tri.rotation.y = Math.atan2(dx, dz) - Math.PI / 2; tri.scaling.set(k, 0.6 * k, 1);
      tri.material = chevMat; built.push(tri);
      flows.push({ mesh: tri, kind: 'arrows', x0: px, x1: px, z0: pz, z1: pz, dx, dz, u: ((i * 7 + j * 3) % 10) / 10, v: 0, speed: (0.15 + g * HILL_G * 0.15) / HILL_RUN, hill: { x: px, z: pz } });
    }
  }
  tides = [];
  for (const z of h.zones) if (z.water && z.tide) {
    const w = Math.abs(z.x1 - z.x0), d = Math.abs(z.z1 - z.z0), cx = (z.x0 + z.x1) / 2, cz = (z.z0 + z.z1) / 2;
    const m = z.shape === 'oval' ? MeshBuilder.CreateDisc('tide', { radius: 0.5, tessellation: 24 }, scene) : MeshBuilder.CreatePlane('tide', { size: 1 }, scene);
    m.rotation.x = Math.PI / 2; m.scaling.set(w, d, 1); m.position.set(cx, 0, cz);
    const mat = flatOwn(scene, '#2a5478', 'tide'); mat.disableLighting = true; mat.emissiveColor = Color3.FromHexString('#2a5478');
    holeMats.push(mat); m.material = mat; m.isPickable = false; built.push(m);
    tides.push({ mesh: m, tide: z.tide, cx, cz });
  }
  showSlopes();
  // Walls: dark wooden rails (not a block's own walls: the block is drawn over them).
  const onEdge = (k: NonNullable<Hole['blocks']>[number], p: Vec2) => (Math.abs(p.x - k.x0) < 1e-6 || Math.abs(p.x - k.x1) < 1e-6 || Math.abs(p.z - k.z0) < 1e-6 || Math.abs(p.z - k.z1) < 1e-6) && p.x > k.x0 - 1e-6 && p.x < k.x1 + 1e-6 && p.z > k.z0 - 1e-6 && p.z < k.z1 + 1e-6;
  const blockWall = (w: { a: Vec2; b: Vec2 }) => (h.blocks ?? []).some((k) => onEdge(k, w.a) && onEdge(k, w.b) && (Math.abs(w.a.x - w.b.x) < 1e-6 || Math.abs(w.a.z - w.b.z) < 1e-6));
  for (const w of h.walls) {
    if (blockWall(w)) continue;
    const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, len = Math.sqrt(dx * dx + dz * dz);
    if (h.terrain) { const rail = hillRail(w, h); rail.material = flat(scene, h.look?.rail ?? '#5a3a24'); built.push(rail); continue; }
    // 6 cm above the felt, down to the plinth (so the felt's edge never shows).
    const rail = MeshBuilder.CreateBox('rail', { width: 0.08, height: 0.22, depth: len + 0.08 }, scene);
    rail.position.set((w.a.x + w.b.x) / 2, -0.05, (w.a.z + w.b.z) / 2);
    rail.rotation.y = Math.atan2(dx, dz);
    rail.material = flat(scene, h.look?.rail ?? '#5a3a24');
    built.push(rail);
  }
  // Posts: bamboo stalks (tall, thin, green), dojo pillars (tall, dark wood), stone lanterns (short, with a cap).
  drums = [];
  for (const [i, p] of h.posts.entries()) {
    const kind = p.kind ?? 'bamboo';
    if (kind === 'drum') { drums.push(buildDrum(p, ty(p.at.x, p.at.z))); continue; }
    if (kind === 'rock') {
      // Garden rocks: low, lumpy, each turned its own way (by index, so every screen sees the same rock).
      const m = MeshBuilder.CreatePolyhedron('rock', { type: 2, size: p.r }, scene);
      m.position.set(p.at.x, p.r * 0.3 + ty(p.at.x, p.at.z), p.at.z); m.rotation.set(i * 1.3, i * 2.1, i * 0.7); m.scaling.y = 0.6;
      m.material = flat(scene, '#6a675f');
      built.push(m);
      continue;
    }
    if (kind === 'torii') {
      // Torii pillars come in pairs (holes.ts torii()); the second of each pair draws the beams across.
      const s = MeshBuilder.CreateCylinder('torii', { diameterTop: p.r * 1.7, diameterBottom: p.r * 2, height: 0.75, tessellation: 8 }, scene);
      s.position.set(p.at.x, 0.375 + ty(p.at.x, p.at.z), p.at.z); s.material = flat(scene, '#c4201a');
      built.push(s);
      const q = h.posts[i - 1];
      if (i % 2 === 1 && q?.kind === 'torii') {
        const mx = (p.at.x + q.at.x) / 2, mz = (p.at.z + q.at.z) / 2, my = Math.max(ty(p.at.x, p.at.z), ty(q.at.x, q.at.z)), span = Math.hypot(p.at.x - q.at.x, p.at.z - q.at.z), turn = Math.atan2(p.at.z - q.at.z, p.at.x - q.at.x);
        const beam = (w: number, hh: number, d: number, y: number, col: string) => {
          const m = MeshBuilder.CreateBox('torii-beam', { width: w, height: hh, depth: d }, scene);
          m.position.set(mx, y + my, mz); m.rotation.y = -turn; m.material = flat(scene, col); built.push(m);
        };
        beam(span + 0.06, 0.05, 0.06, 0.6, '#c4201a');          // nuki
        beam(span + 0.3, 0.07, 0.1, 0.77, '#c4201a');           // kasagi
        beam(span + 0.36, 0.04, 0.12, 0.83, '#141010');         // its black cap
      }
      continue;
    }
    const tall = kind === 'lantern' ? 0.45 : kind === 'pillar' ? 1.4 : 1.6;
    const s = MeshBuilder.CreateCylinder('post', { diameter: p.r * 2, height: tall, tessellation: kind === 'lantern' ? 4 : 6 }, scene);
    const py = ty(p.at.x, p.at.z);
    s.position.set(p.at.x, tall / 2 + py, p.at.z);
    s.material = flat(scene, kind === 'lantern' ? '#9a9486' : kind === 'pillar' ? '#4a2c18' : '#8fa85a');
    built.push(s);
    if (kind === 'lantern') {
      const cap = MeshBuilder.CreateCylinder('cap', { diameterTop: 0.04, diameterBottom: p.r * 3.2, height: 0.16, tessellation: 4 }, scene);
      cap.position.set(p.at.x, tall + 0.08 + py, p.at.z); cap.material = flat(scene, '#7a7468');
      built.push(cap);
    }
  }
  // Blocks: gate towers, the boat.
  for (const k of h.blocks ?? []) built.push(...buildBlock(scene, k, ty, BASE_TOP));   // blocks.ts: castle walls, the mill, the boat...
  for (const br of h.bridges ?? []) built.push(...buildBridge(scene, br, ty, holeMats));
  // The water wheel(s): 8 paddles on a wheel whose axle runs across the channel; a paddle is at the
  // bottom in the middle of each closed window (the physics only knows the gate is shut).
  wheels = []; doors = []; flaps = []; buckets = []; rides.clear();
  for (const t of h.tunnels ?? []) buildTunnel(t);
  for (const g of h.gates ?? []) {
    if (g.name === 'door') { doors.push(buildDoor(g, h)); continue; }
    if (g.name === 'flap') { flaps.push(buildFlap(g, h)); continue; }
    const node = new TNode('wheel', scene);
    const cx = (g.wall.a.x + g.wall.b.x) / 2, cz = (g.wall.a.z + g.wall.b.z) / 2, w = Math.abs(g.wall.b.x - g.wall.a.x) || 1;
    node.position.set(cx, WHEEL.height + ty(cx, cz), cz);
    for (let k = 0; k < WHEEL.paddles; k++) {
      const a = (k / WHEEL.paddles) * Math.PI * 2;
      const p = MeshBuilder.CreateBox('paddle', { width: w - 0.04, height: 0.34, depth: 0.04 }, scene);
      p.parent = node; p.position.set(0, -Math.cos(a) * (WHEEL.radius - 0.17), Math.sin(a) * (WHEEL.radius - 0.17)); p.rotation.x = a;
      p.material = flat(scene, '#6a4a2c');
      const spoke = MeshBuilder.CreateBox('spoke', { width: 0.05, height: WHEEL.radius, depth: 0.05 }, scene);
      spoke.parent = node; spoke.position.set(0, -Math.cos(a) * WHEEL.radius / 2, Math.sin(a) * WHEEL.radius / 2); spoke.rotation.x = a;
      spoke.material = flat(scene, '#4a3220');
    }
    const axle = MeshBuilder.CreateCylinder('axle', { diameter: 0.1, height: w + 0.5, tessellation: 6 }, scene);
    axle.parent = node; axle.rotation.z = Math.PI / 2; axle.material = flat(scene, '#2e2016');
    built.push(node);
    wheels.push({ node, g });
  }
  // The cup and its flag (red: the one colour the film look keeps).
  // A real cup: an open tube seen from inside, and a floor, 15 cm down (the flag stands at its back edge).
  const cup = MeshBuilder.CreateCylinder('cup', { diameter: BALL.cupR * 2, height: CUP_DEPTH, tessellation: 12, cap: Mesh.NO_CAP, sideOrientation: Mesh.BACKSIDE }, scene);
  const cy = ty(h.cup.x, h.cup.z);
  cup.position.set(h.cup.x, cy - CUP_DEPTH / 2, h.cup.z);
  cup.material = flat(scene, '#2a2622');
  const floor = MeshBuilder.CreateDisc('cupfloor', { radius: BALL.cupR, tessellation: 12 }, scene);
  floor.rotation.x = Math.PI / 2; floor.position.set(h.cup.x, cy - CUP_DEPTH + 0.001, h.cup.z);
  floor.material = flat(scene, '#080706');
  built.push(floor);
  const pole = MeshBuilder.CreateCylinder('pole', { diameter: 0.02, height: 0.9, tessellation: 4 }, scene);
  pole.position.set(h.cup.x, cy + 0.45, h.cup.z + BALL.cupR * 0.75); pole.material = flat(scene, '#e8e2d0');
  const flag = MeshBuilder.CreatePlane('flag', { width: 0.28, height: 0.18, sideOrientation: Mesh.DOUBLESIDE }, scene);
  flag.position.set(h.cup.x + 0.14, cy + 0.8, h.cup.z + BALL.cupR * 0.75); flag.material = flat(scene, '#d0101a');
  built.push(cup, pole, flag);
}

/**
 * A sliding shoji door across a gate's gap: paper panel in a dark frame with a lattice. Parked beside the gap
 * (along the wall, past its far end) while open; it slides in over the last moments before the gate shuts, so
 * you can see it coming, and is fully across the gap exactly while the physics has it shut.
 */
function buildDoor(g: NonNullable<Hole['gates']>[number], h: Hole): { panel: TNode; g: typeof g; len: number } {
  const dx = g.wall.b.x - g.wall.a.x, dz = g.wall.b.z - g.wall.a.z, len = Math.sqrt(dx * dx + dz * dz) || 0.1;
  const cx = (g.wall.a.x + g.wall.b.x) / 2, cz = (g.wall.a.z + g.wall.b.z) / 2;
  const node = new TNode('door', scene), panel = new TNode('door-panel', scene);
  node.position.set(cx, groundY(h, cx, cz), cz); node.rotation.y = Math.atan2(-dz / len, dx / len);
  panel.parent = node;
  const H = 0.34, part = (w: number, hh: number, d: number, x: number, y: number, hex: string, parent: TNode) => {
    const m = MeshBuilder.CreateBox('door-part', { width: w, height: hh, depth: d }, scene);
    m.parent = parent; m.position.set(x, y, 0); m.material = flat(scene, hex); return m;
  };
  part(len, H, 0.025, 0, H / 2, '#e8e0c8', panel);                       // paper
  for (const y of [0.015, H - 0.015, H * 0.55]) part(len + 0.02, 0.03, 0.045, 0, y, '#2e2016', panel);   // frame top, bottom, a middle bar
  for (const x of [-len / 2, len / 2]) part(0.03, H, 0.045, x, H / 2, '#2e2016', panel);   // frame sides
  for (let k = 1, n = Math.max(2, Math.round(len / 0.15)); k < n; k++) part(0.012, H, 0.035, -len / 2 + (len * k) / n, H / 2, '#3a2a1c', panel);   // kumiko lattice
  part(len * 2 + 0.06, 0.02, 0.07, len / 2, 0.01, '#1e1610', node);   // the track it runs in
  built.push(node);
  return { panel, g, len };
}
/** A taiko drum standing on end: a red lacquered barrel, a hide head with a ring of tacks. */
function buildDrum(p: Post, y: number): { node: TNode; at: Vec2; hit: number } {
  const node = new TNode('drum', scene), r = p.r, H = 0.2;
  node.position.set(p.at.x, y, p.at.z);
  const part = (m: Mesh, py: number, hex: string) => { m.parent = node; m.position.y = py; m.material = flat(scene, hex); };
  part(MeshBuilder.CreateCylinder('drum-body', { diameterBottom: r * 1.84, diameterTop: r * 2.08, height: H / 2, tessellation: 10 }, scene), H / 4, '#a8281c');
  part(MeshBuilder.CreateCylinder('drum-body', { diameterBottom: r * 2.08, diameterTop: r * 1.84, height: H / 2, tessellation: 10 }, scene), H * 0.75, '#a8281c');
  part(MeshBuilder.CreateCylinder('drum-head', { diameter: r * 1.9, height: 0.012, tessellation: 10 }, scene), H + 0.006, '#e6dac0');
  part(MeshBuilder.CreateTorus('drum-tacks', { diameter: r * 1.84, thickness: 0.016, tessellation: 10 }, scene), H - 0.008, '#2a1c10');
  built.push(node);
  return { node, at: p.at, hit: -1e9 };
}
/**
 * A one-way flap: a bamboo panel hanging from a bar between two posts. It swings up as a ball goes through
 * the way it lets them (to the left of a→b; local +z here), and an arrow on the felt points that way.
 */
function buildFlap(g: NonNullable<Hole['gates']>[number], h: Hole): { pivot: TNode; g: typeof g; ang: number } {
  const dx = g.wall.b.x - g.wall.a.x, dz = g.wall.b.z - g.wall.a.z, len = Math.sqrt(dx * dx + dz * dz) || 0.1;
  const cx = (g.wall.a.x + g.wall.b.x) / 2, cz = (g.wall.a.z + g.wall.b.z) / 2;
  const node = new TNode('flap', scene), pivot = new TNode('flap-pivot', scene);
  node.position.set(cx, groundY(h, cx, cz), cz); node.rotation.y = Math.atan2(-dz / len, dx / len);
  pivot.parent = node; pivot.position.y = 0.19;
  const box = (w: number, hh: number, d: number, x: number, y: number, hex: string, parent: TNode) => {
    const m = MeshBuilder.CreateBox('flap-part', { width: w, height: hh, depth: d }, scene);
    m.parent = parent; m.position.set(x, y, 0); m.material = flat(scene, hex); return m;
  };
  for (const x of [-len / 2 - 0.02, len / 2 + 0.02]) box(0.035, 0.21, 0.035, x, 0.105, '#2e2016', node);   // posts
  box(len + 0.08, 0.03, 0.035, 0, 0.205, '#2e2016', node);                                                   // the bar
  box(len - 0.02, 0.15, 0.018, 0, -0.08, '#b0a060', pivot);                                                  // bamboo panel
  for (let k = 1, n = Math.max(3, Math.round(len / 0.05)); k < n; k++) box(0.006, 0.15, 0.024, -len / 2 + (len * k) / n, -0.08, '#7e7038', pivot);   // slats
  for (const y of [-0.03, -0.13]) box(len - 0.02, 0.018, 0.03, 0, y, '#4a3a20', pivot);                    // battens
  for (const x of len > 0.5 ? [-len / 4, len / 4] : [0]) {   // the arrow: through this way
    const a = MeshBuilder.CreateDisc('flap-arrow', { radius: 0.1, tessellation: 3 }, scene);
    a.parent = node; a.position.set(x, 0.006, -0.2); a.rotation.set(Math.PI / 2, -Math.PI / 2, 0); a.scaling.y = 0.6;
    a.material = flat(scene, '#e8e0c8');
  }
  built.push(node);
  return { pivot, g, ang: 0 };
}
/**
 * A bucket water wheel (like Asakura's): a wooden wheel standing at the mouth, across the way to the exit, with
 * BUCKETS buckets on the rim. It turns with the hole clock, so a bucket is at the bottom exactly while it catches.
 */
function buildBucketWheel(t: Tunnel): void {
  const y = ty(t.a.x, t.a.z), R = BUCKET_R, dx = t.b.x - t.a.x, dz = t.b.z - t.a.z;
  const root = new TNode('bucketwheel', scene);
  root.position.set(t.a.x, y + R + 0.02, t.a.z); root.rotation.y = Math.atan2(dx, dz);   // local z = toward the exit: the axle
  const spin = new TNode('bucketwheel-spin', scene); spin.parent = root;
  const wood = '#6b4a2e', dark = '#4a3220';
  for (const zz of [-0.07, 0.07]) {
    const rim = MeshBuilder.CreateTorus('bucketwheel-rim', { diameter: R * 2, thickness: 0.03, tessellation: 18 }, scene);
    rim.parent = spin; rim.rotation.x = Math.PI / 2; rim.position.z = zz; rim.material = flat(scene, wood);
  }
  for (let k = 0; k < 8; k++) {   // spokes
    const s = MeshBuilder.CreateBox('bucketwheel-spoke', { width: 0.022, height: R * 2 - 0.02, depth: 0.022 }, scene);
    s.parent = spin; s.rotation.z = (k * Math.PI) / 8; s.position.z = k % 2 ? 0.07 : -0.07; s.material = flat(scene, wood);
  }
  for (let k = 0; k < BUCKETS; k++) {   // buckets: open boxes on the rim (a bucket at angle 0 is at the bottom)
    const a = (k * Math.PI * 2) / BUCKETS, b = MeshBuilder.CreateBox('bucketwheel-bucket', { width: 0.13, height: 0.09, depth: 0.16 }, scene);
    b.parent = spin; b.position.set(Math.sin(a) * (R - 0.02), -Math.cos(a) * (R - 0.02), 0); b.rotation.z = a; b.material = flat(scene, dark);
  }
  const axle = MeshBuilder.CreateCylinder('bucketwheel-axle', { diameter: 0.05, height: 0.36, tessellation: 8 }, scene);
  axle.parent = root; axle.rotation.x = Math.PI / 2; axle.material = flat(scene, dark);
  for (const zz of [-0.17, 0.17]) {   // the two posts it hangs between
    const p = MeshBuilder.CreateBox('bucketwheel-post', { width: 0.06, height: R + 0.1, depth: 0.06 }, scene);
    p.parent = root; p.position.set(0, -(R + 0.1) / 2 + 0.03, zz); p.material = flat(scene, '#7d7468');
  }
  const rider = new TNode('bucketwheel-rider', scene); rider.parent = root;
  built.push(root);
  buckets.push({ t, spin, rider, R });
}
/** Where a riding ball is now (looks only): in its bucket up the wheel, then tipped along into the trough at the exit. */
function ridePos(b: Ball): Vector3 | null {
  const r = rides.get(b);
  if (!r || !b.hidden) { if (r) rides.delete(b); return null; }
  const total = (r.w.t.bucket!.period * BUCKETS) / 2, q = Math.min(1, (tick - r.t0) / total);
  r.w.rider.rotation.z = r.a0 + q * Math.PI;
  r.w.rider.computeWorldMatrix(true);
  const onWheel = Vector3.TransformCoordinates(new Vector3(0, -(r.w.R - 0.07), 0), r.w.rider.getWorldMatrix());
  if (q < 0.8) return onWheel;
  const e = (q - 0.8) / 0.2, ex = r.w.t.b.x, ez = r.w.t.b.z, ey = gy(ex, ez) + BALL.r;
  return new Vector3(onWheel.x + (ex - onWheel.x) * e, onWheel.y + (ey - onWheel.y) * e, onWheel.z + (ez - onWheel.z) * e);
}
/** A ball just went into tunnel `t` at `tick`: if it's a bucket wheel, start the ride (looks only). */
function startRide(b: Ball): void {
  const w = buckets.find((x) => Math.abs(x.t.b.x - b.pos.x) < 1e-9 && Math.abs(x.t.b.z - b.pos.z) < 1e-9);
  if (!w) return;
  const a = bucketAngle(w.t, tick), step = (Math.PI * 2) / BUCKETS, near = Math.round(a / step) * step;
  rides.set(b, { w, t0: tick, a0: a - near });   // the bucket nearest the bottom: a little before or after it
}
/** A tunnel: a dark mouth ringed with stone where the ball drops in; a bamboo pipe at the exit, facing the way it comes out. */
function buildTunnel(t: Tunnel): void {
  if (t.bucket) { buildBucketWheel(t); return; }
  const y = ty(t.a.x, t.a.z);
  const hole = MeshBuilder.CreateDisc('tunnel-mouth', { radius: TUNNEL.r, tessellation: 10 }, scene);
  hole.rotation.x = Math.PI / 2; hole.position.set(t.a.x, y + 0.009, t.a.z); hole.material = flat(scene, '#060505');   // well clear of the felt (PS1 snapping)
  const ring = MeshBuilder.CreateTorus('tunnel-ring', { diameter: TUNNEL.r * 2 + 0.05, thickness: 0.05, tessellation: 10 }, scene);
  ring.position.set(t.a.x, y + 0.012, t.a.z); ring.scaling.y = 0.45; ring.material = flat(scene, '#8a8478');
  const o = tunnelOut(t), ey = ty(t.b.x, t.b.z), turn = Math.atan2(o.x, o.z), D = 0.17;
  const pipe = MeshBuilder.CreateCylinder('tunnel-pipe', { diameter: D, height: 0.22, tessellation: 10, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene);
  pipe.rotation.set(Math.PI / 2, turn, 0); pipe.position.set(t.b.x - o.x * 0.18, ey + D / 2, t.b.z - o.z * 0.18); pipe.material = flat(scene, '#7d9a4a');
  const knot = MeshBuilder.CreateTorus('tunnel-knot', { diameter: D, thickness: 0.02, tessellation: 10 }, scene);
  knot.rotation.set(Math.PI / 2, turn, 0); knot.position.set(t.b.x - o.x * 0.12, ey + D / 2, t.b.z - o.z * 0.12); knot.material = flat(scene, '#5e7634');
  const dark = MeshBuilder.CreateDisc('tunnel-dark', { radius: D / 2 - 0.005, tessellation: 10, sideOrientation: Mesh.DOUBLESIDE }, scene);
  dark.rotation.y = turn; dark.position.set(t.b.x - o.x * 0.2, ey + D / 2, t.b.z - o.z * 0.2); dark.material = flat(scene, '#060505');
  built.push(hole, ring, pipe, knot, dark);
}
/** A ball hit a drum near p: the nearest one jumps. */
function hitDrum(p: Vec2, now: number): void {
  let best: (typeof drums)[number] | null = null, bd = Infinity;
  for (const d of drums) { const e = Math.hypot(d.at.x - p.x, d.at.z - p.z); if (e < bd) { bd = e; best = d; } }
  if (best) best.hit = now;
}
/** How far a door is across its gap, 0..1 (see buildDoor). */
function doorShut(g: NonNullable<Hole['gates']>[number], tick: number): number {
  const ph = (tick + (g.offset ?? 0)) % g.period, S = Math.min(48, (g.period - g.closed) / 2);
  if (ph < g.closed) return 1;
  if (ph < g.closed + S) return 1 - (ph - g.closed) / S;
  if (ph > g.period - S) return (ph - (g.period - S)) / S;
  return 0;
}

/**
 * A rail along a wall on hilly ground: a box section whose top follows the ground (6 cm above it) and
 * whose bottom sits on the plinth, sampled every 10 cm, flat-shaded like the box rails.
 */
function hillRail(w: Hole['walls'][number], h: Hole): Mesh {
  const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, len = Math.sqrt(dx * dx + dz * dz) || 1, ux = dx / len, uz = dz / len;
  const nx = -uz * 0.04, nz = ux * 0.04, n = Math.max(1, Math.ceil((len + 0.08) / 0.1));
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = -0.04 + ((len + 0.08) * i) / n, x = w.a.x + ux * s, z = w.a.z + uz * s;
    const top = Math.max(groundY(h, x + nx, z + nz), groundY(h, x - nx, z - nz)) + 0.06;
    pos.push(x + nx, BASE_TOP, z + nz, x + nx, top, z + nz, x - nx, top, z - nz, x - nx, BASE_TOP, z - nz);
    if (i) {
      const a = (i - 1) * 4, b = i * 4;
      for (let k = 0; k < 3; k++) idx.push(a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1);   // two sides and the top
    }
  }
  const last = n * 4;
  idx.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);   // the ends
  const m = new Mesh('rail', scene), vd = new VertexData();
  vd.positions = pos; vd.indices = idx;
  const normals: number[] = []; VertexData.ComputeNormals(pos, idx, normals); vd.normals = normals;
  vd.applyToMesh(m);
  m.convertToFlatShadedMesh();
  return m;
}

ballMesh = MeshBuilder.CreateSphere('ball', { diameter: BALL.r * 2, segments: 8 }, scene);
ballMesh.material = temariMaterial(scene, 'ball', PLAYER_COLOURS[0]!);
/** A ring on the ground under a ball, in its player's colour (Golf With Your Friends does this): whose ball is whose at a glance. */
// The colour stays in the black-and-white looks too (it matches the standings), and other players' rings are
// dithered (every other pixel) so yours stands out.
const makeRing = (name: string, hex: string, dither = false) => {
  const r = MeshBuilder.CreateTorus(name, { diameter: BALL.r * 3.4, thickness: 0.018, tessellation: 12 }, scene);
  r.material = keepColourMaterial(scene, name, hex, dither);
  return r;
};
const setRingColour = (r: Mesh, hex: string) => { (r.material as ShaderMaterial).setColor3('colour', Color3.FromHexString(hex)); };
const myRing = makeRing('ring-me', PLAYER_COLOURS[0]!);
/** My colour: ring, ball, banner and my line in the standings. */
const myColour = () => (online.party ? online.colourOf(online.me) : PLAYER_COLOURS[0]!);
for (let i = 0; i < PREVIEW_DOTS; i++) {
  const d = MeshBuilder.CreateSphere('aim', { diameter: 0.035, segments: 3 }, scene);
  d.material = flat(scene, '#f4f0e6');
  aimDots.push(d);
}

// ---- the player's samurai (models load before anything else runs) ----
await preloadGolfers(scene);
let me = new Golfer(scene, golferLook(localStorage.getItem('chanbara.look')));
me.ground = (x, z) => feetY(x, z);
let readyAt = 0;

// ---- play ----
let holeK = 0, ball: Ball = newBall(HOLES[0]!.tee), strokes = 0, aim = 0;   // aim: radians from +z toward +x
const card: (number | null)[] = HOLES.map(() => null);
let charging = false, chargeT = 0, message = '', messageUntil = 0;
const METER_PERIOD = 1.6;   // seconds for the meter to go up and back down

/** Splashes this round per player id (yours and everyone's ghosts: every screen replays every shot, so they agree). For the awards. */
const splashCount = new Map<string, number>();
const countSplash = (id: string) => splashCount.set(id, (splashCount.get(id) ?? 0) + 1);
function startHole(k: number): void {
  holeK = (k + HOLES.length) % HOLES.length;
  if (holeK === 0) splashCount.clear();
  const h = HOLES[holeK]!;
  ball = newBall(h.tee);
  strokes = 0; holeDone = false; messageUntil = 0;   // a "Waiting for…" from the last hole goes
  if (!online.party) { cardEl.style.display = 'none'; cardEl.className = ''; }
  clockEnd = 0; watching = ''; botNext = performance.now() + 3200 + (BOT_MISS ? Math.random() * 3000 : 0); plan = null; pendingShot = false;
  me.ready();
  sfx.clappers(0.8);
  resetGhosts(h);
  aim = aimAtCup(h, ball.pos) ?? aimDownCourse(h, ball.pos);   // at the cup if there's a clear line, else down the course
  camera.alpha = -Math.PI / 2 - aim;
  // The flyover starts over the cup and glides back to the tee (any key or tap skips it).
  camera.target.set(h.cup.x, 0, h.cup.z);
  camera.radius = 3.6; camera.beta = 0.95;
  fly = FLY; sink = null; tick = 0;
  buildHole(h);
  spots = watchSpots(h);
  buildTicks(h);
  callout(h.jp, `HOLE ${holeK + 1} · ${h.name.toUpperCase()} · PAR ${h.par}`, 2.6);
}
/** Spots beside the green, near the cup and off the course, where finished players stand and watch. */
let spots: (Vec2 & { y: number })[] = [];
function watchSpots(h: Hole): (Vec2 & { y: number })[] {
  const segD = (p: Vec2, a: Vec2, b: Vec2) => { const ex = b.x - a.x, ez = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(p.x - a.x - ex * t, p.z - a.z - ez * t); };
  // Stay on the dark plinth round the course (it reaches 0.6 m past the walls), never out over the void.
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  const onBase = (p: Vec2) => p.x > Math.min(...xs) - 0.45 && p.x < Math.max(...xs) + 0.45 && p.z > Math.min(...zs) - 0.45 && p.z < Math.max(...zs) + 0.45;
  const cand: Vec2[] = [];
  for (const r of [0.9, 1.2, 1.5, 1.9, 2.4]) for (let k = 0; k < 32; k++) {
    const a = (k / 32) * Math.PI * 2, p = { x: h.cup.x + Math.sin(a) * r, z: h.cup.z + Math.cos(a) * r };
    if (!inside(h, p) && onBase(p) && h.walls.every((w) => segD(p, w.a, w.b) > 0.25)) cand.push(p);
  }
  const out: Vec2[] = [];
  // The camera looks at the cup from the putting side, so fill spots beside and behind the cup first:
  // a watcher in front of it walks straight into the lens.
  const fx = h.cup.x - h.tee.x, fz = h.cup.z - h.tee.z, fl = Math.hypot(fx, fz) || 1;
  const behind = (p: Vec2) => ((p.x - h.cup.x) * fx + (p.z - h.cup.z) * fz) / fl / Math.hypot(p.x - h.cup.x, p.z - h.cup.z);
  const ok = cand.filter((p) => behind(p) > -0.3);
  for (const p of (ok.length ? ok : cand).sort((a, b) => behind(b) - behind(a))) if (out.every((q) => Math.hypot(p.x - q.x, p.z - q.z) > 0.5)) out.push(p);
  return (out.length ? out : [{ x: h.cup.x, z: Math.max(...zs) + 0.35 }]).map((p) => ({ ...p, y: BASE_TOP }));
}
/** The plinth's top, below the felt (see buildHole). */
const BASE_TOP = -0.16;
const spotFor = (id: string) => spots[Math.max(0, online.party ? online.ids().indexOf(id) : 0) % spots.length]!;
/** The meter's distance marks: how far a putt rolls on this hole's flat ground at each height (power is speed, so distance grows as its square). */
const FT = 3.28084;
const flatFeet = (h: Hole, p: number) => ((p * BALL.maxSpeed) ** 2 / (2 * BALL.roll * (h.roll ?? 1))) * FT;
function buildTicks(h: Hole): void {
  const el = document.getElementById('ticks')!;
  el.innerHTML = '';
  for (const ft of [5, 10, 20, 30, 40, 50]) {
    const p = Math.sqrt((ft / FT) * 2 * BALL.roll * (h.roll ?? 1)) / BALL.maxSpeed;
    if (p > 1) break;
    const t = document.createElement('div');
    t.className = 'tick'; t.style.bottom = `${(p * 100).toFixed(1)}%`; t.textContent = `${ft}`;
    el.appendChild(t);
  }
}
/** A big brush-lettered callout (kanji, and a line of English under it). */
const calloutEl = document.getElementById('callout')!;
let calloutUntil = 0;
function callout(jp: string, en: string, secs = 2.2, red = false): void {
  calloutEl.innerHTML = `<div class="jp${red ? ' red' : ''}">${jp}</div><div class="en">${en}</div>`;
  calloutEl.classList.remove('on'); void calloutEl.offsetWidth; calloutEl.classList.add('on');
  calloutUntil = performance.now() + secs * 1000;
}
/** The aim straight at the cup, if no wall is in the way (a helpful start; the player still adjusts). */
/** Does the straight line from `from` to `to` cross a wall? */
function lineBlocked(h: Hole, from: Vec2, to: Vec2): boolean {
  const dx = to.x - from.x, dz = to.z - from.z;
  const cross = (ax: number, az: number, bx: number, bz: number) => ax * bz - az * bx;
  for (const w of h.walls) {
    const ex = w.b.x - w.a.x, ez = w.b.z - w.a.z, den = cross(dx, dz, ex, ez);
    if (Math.abs(den) < 1e-9) continue;
    const t = cross(w.a.x - from.x, w.a.z - from.z, ex, ez) / den, u = cross(w.a.x - from.x, w.a.z - from.z, dx, dz) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}
function aimAtCup(h: Hole, from: Vec2): number | null {
  return lineBlocked(h, from, h.cup) ? null : Math.atan2(h.cup.x - from.x, h.cup.z - from.z);
}
/**
 * No clear line to the cup: aim down the course instead, at the spot within 3 m (in a clear straight line) that is the
 * shortest walk to the cup, so at a corner the camera looks round it toward the next stretch.
 */
function aimDownCourse(h: Hole, from: Vec2): number {
  plan ??= distanceField(h);
  let best = 0, bestD = Infinity;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * 2 * Math.PI, dx = Math.sin(a), dz = Math.cos(a);
    for (const r of [0.8, 1.6, 2.4, 3.2]) {
      const p = { x: from.x + dx * r, z: from.z + dz * r };
      if (lineBlocked(h, from, p)) break;
      const d = plan(p);
      if (d < bestD - 1e-6) { bestD = d; best = a; }
    }
  }
  return best;
}
const say = (text: string, secs: number) => { message = text; messageUntil = performance.now() + secs * 1000; };
const meter = () => { const t = (chargeT % METER_PERIOD) / METER_PERIOD; return t < 0.5 ? t * 2 : 2 - t * 2; };
/** `to`, plus or minus whole turns, so it's the shortest way round from `from` (the camera doesn't spin). */
const nearestTurn = (from: number, to: number) => to + Math.round((from - to) / (2 * Math.PI)) * 2 * Math.PI;
let sink: { from: Vec2; at: number } | null = null;
// Camera controls: the start-of-hole flyover (seconds left), overhead map, zoom and tilt.
const FLY = 2.4;
let fly = 0, overhead = false, overheadToggle = false, zoom = 1, camTilt = 1.12;
const holeBox = (h: Hole) => {
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};
const scoreName = (d: number) => (d <= -3 ? 'ALBATROSS' : d === -2 ? 'EAGLE' : d === -1 ? 'BIRDIE' : d === 0 ? 'PAR' : d === 1 ? 'BOGEY' : d === 2 ? 'DOUBLE BOGEY' : `+${d}`);

function release(): void {
  if (!charging) return;
  charging = false;
  const p = meter();
  if (p < 0.03) { me.ready(); return; }   // a tap: cancelled
  swingThen({ x: Math.sin(aim), z: Math.cos(aim) }, p);
}
/** The samurai swings; the ball goes when the blade reaches it (a few frames later). */
function swingThen(dir: Vec2, power: number): void {
  if (ball.state !== 'stopped' || holeDone || pendingShot) return;
  pendingShot = true;
  me.backswing(power); me.stroke();
  const k = holeK;
  window.setTimeout(() => { pendingShot = false; if (holeK === k) doShot(dir, power); }, 80);
}
let pendingShot = false;
/** Putt (the player or the bot). Online, everyone else replays the same shot from the same hole tick. */
function doShot(dir: Vec2, power: number): void {
  if (ball.state !== 'stopped' || holeDone || !playing() || document.getElementById('lobby')!.style.display !== 'none') return;
  const from = { ...ball.pos };
  shoot(ball, dir, power);
  sfx.putt(power);
  strokes++;
  online.shot({ t: 'shot', hole: holeK, n: strokes, from, dir, power, tick });
}
/** Every hole finished this session (bots excluded): localStorage, and logs/golf/ on the dev server (scripts/golf-stats.ts). */
const sessionId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;
const holeLog: { hole: number; name: string; par: number; strokes: number; sunk: boolean; online: boolean; when: string }[] = [];
function logHole(h: Hole, strokes: number, sunk: boolean): void {
  if (BOT) return;
  holeLog.push({ hole: holeK + 1, name: h.name, par: h.par, strokes, sunk, online: !!online.party, when: new Date().toISOString() });
  try {
    const all = JSON.parse(localStorage.getItem('chanbara.golf.log') ?? '[]') as unknown[];
    all.push(holeLog[holeLog.length - 1]);
    localStorage.setItem('chanbara.golf.log', JSON.stringify(all.slice(-500)));
  } catch { /* private mode */ }
  if (import.meta.env.DEV) void fetch('/__golflog', { method: 'POST', body: JSON.stringify({ id: sessionId, holes: holeLog }) }).catch(() => {});
}
/** Holed out, or picked up after MAX_STROKES. Solo: on to the next hole. Online: wait for everyone. */
function finishHole(n: number, sunk: boolean): void {
  if (holeDone) return;
  holeDone = true; finishedWith = n; finishedAt = performance.now(); clockEnd = 0;
  const h = HOLES[holeK]!;
  logHole(h, n, sunk);
  if (!sunk) { say(`PICKED UP · ${n}`, 2.5); me.retire(spotFor(online.me), 1.4); }
  if (online.party) {
    online.done(holeK, n);
    window.setTimeout(() => { const w = online.waitingFor(); if (holeDone && w.length && online.round.hole === holeK) say(`Waiting for ${w.join(', ')}…`, 30); }, 2400);
    return;
  }
  card[holeK] = n; const k = holeK;
  void h;
  // Solo: take your time (watch the walk, look back at the putt), then Space / click / tap moves on; it moves on by itself after a while.
  window.setTimeout(() => { if (holeDone && holeK === k) showSoloCard(k); }, NEXT_READY * 1000);
  window.setTimeout(() => { if (holeDone && holeK === k) startHole(holeK + 1); }, (NEXT_READY + SOLO_WAIT) * 1000);
}
/** Solo: your scroll at the bottom of the screen (the course stays in view), the hole just played stamped in. */
const cardEl = document.getElementById('card')!;
function showSoloCard(k: number): void {
  const total = card.reduce<number>((s, v) => s + (v ?? 0), 0);
  cardEl.innerHTML = scrollHtml({
    title: `HOLE ${k + 1} · ${HOLES[k]!.name}`, jp: HOLES[k]!.jp, pars: HOLES.map((h) => h.par), justPlayed: k,
    rows: [{ name: localStorage.getItem('chanbara.name') ?? 'You', colour: myColour(), me: true, scores: card, total }],
    note: `${document.body.classList.contains('touch') ? 'TAP' : 'SPACE'} · NEXT HOLE`,
  });
  cardEl.className = 'solo'; cardEl.style.display = 'block';
}
// Dev: ?card=demo (after hole 5, four players) or ?card=final shows a made-up scorecard, to work on its look.
const CARD_DEMO = new URLSearchParams(location.search).get('card');
if (CARD_DEMO) window.setTimeout(() => {
  const fin = CARD_DEMO === 'final', upto = fin ? 9 : 5;
  const raw = [[2, 3, 1, 3, 2, 3, 4, 3, 3], [3, 2, 3, 4, 3, 2, 3, 4, 4], [2, 3, 3, 2, 5, 3, 3, 2, 4], [4, 4, 3, 3, 3, 6, 5, 3, 3]];
  const names = ['Teej', 'Sam', 'Kojiro', 'Bot'], cols = ['#e0483a', '#3a8ee0', '#e0c23a', '#5ac05a'];
  const rows = raw.map((r, i) => { const scores = r.map((v, k) => (k < upto ? v : null)); return { name: names[i]!, colour: cols[i]!, me: i === 0, scores, total: scores.reduce<number>((s, v) => s + (v ?? 0), 0) }; })
    .sort((a, b) => a.total - b.total).map((r, i) => ({ ...r, place: fin ? i + 1 : undefined }));
  const awards = fin ? roundAwards(rows.map((r, i) => ({ ...r, splashes: [1, 0, 3, 2][i] })), HOLES.map((h) => h.par)) : undefined;
  cardEl.innerHTML = scrollHtml({ awards, jp: fin ? '決着' : HOLES[upto - 1]!.jp, title: fin ? `${rows[0]!.name} WINS` : `HOLE ${upto} · ${HOLES[upto - 1]!.name}`, pars: HOLES.map((h) => h.par), justPlayed: upto - 1, winner: fin, rows, note: fin ? 'Back to the room to play again.' : 'Next hole in a moment…' });
  cardEl.className = ''; cardEl.style.display = 'block';
}, 800);
/** Solo, after the last putt of a hole: seconds before Space/tap may move on (so a held Space doesn't skip the cheer), and then how long it waits for you. */
const NEXT_READY = 1.5, SOLO_WAIT = 12;
const soloNext = (): boolean => {
  if (online.party || !holeDone || performance.now() - finishedAt < NEXT_READY * 1000) return false;
  startHole(holeK + 1); return true;
};
/** Is there a hole to play? (Online: only during a round. Solo: always.) */
const playing = () => !online.party || online.round.playing;
const FIND_CAT = new URLSearchParams(location.search).has('cat');
/** Dev/tests (__golf.hold): pin the camera exactly, e.g. to look for surfaces that flicker as it moves. */
let camHold: { x: number; y: number; z: number; alpha: number; beta: number; radius: number } | null = null;
const ORBIT = new URLSearchParams(location.search).has('orbit') ? Number(new URLSearchParams(location.search).get('orbit') || 0) : null;
let finishedWith = 0, finishedAt = 0;
/**
 * Shot clock (online): once half the room has finished the hole, each putt of the rest has SHOT_CLOCK
 * seconds; running out picks the ball up: 2 penalty strokes, at least par + 2, at most MAX_STROKES. One slow player
 * can't hold everyone up.
 */
const SHOT_CLOCK = 20;
let clockEnd = 0;
/** Finished, the others still playing: whose ball the camera follows (←/→ switch). */
let watching = '';
function stillPlaying(): string[] { return online.ids().filter((id) => id !== online.me && online.round.row(id)[online.round.hole] === null && ghosts.has(id)); }
let holeDone = false, botNext = 0, plan: ReturnType<typeof distanceField> | null = null;
const BOT = new URLSearchParams(location.search).get('bot') === '1';   // dev/tests: a bot putts for you
const BOT_MISS = new URLSearchParams(location.search).has('miss');   // &miss=1: and misses like a person

// ---- other players: ghost balls (each replays its owner's shots exactly) with name tags ----
interface Ghost { ball: Ball; tick: number; mesh: Mesh; tag: HTMLElement; sinkAt: number; n: number; golfer: Golfer; ring: Mesh }
/** Where every shot ended, mine and the ghosts' (tests compare them across browsers: they must match exactly). */
type ShotEnd = { id: string; hole: number; n: number; x: number; z: number; state: string };
const shotLog: ShotEnd[] = [];
const ghosts = new Map<string, Ghost>();

const tags = document.getElementById('tags')!;
function ghostOf(id: string): Ghost {
  let g = ghosts.get(id);
  if (!g) {
    const mesh = MeshBuilder.CreateSphere(`ghost-${id}`, { diameter: BALL.r * 2, segments: 8 }, scene);
    mesh.material = temariMaterial(scene, `ghost-${id}`, online.colourOf(id), true);   // dithered: yours is the solid one
    const tag = document.createElement('div');
    tag.className = 'tag';
    tags.appendChild(tag);
    const golfer = new Golfer(scene, golferLook(online.party?.member(id)?.look), true);
    golfer.ground = (x, z) => feetY(x, z);
    golfer.colour(online.colourOf(id));
    g = { ball: newBall(HOLES[holeK]!.tee), tick: 0, mesh, tag, sinkAt: 0, n: 0, golfer, ring: makeRing(`ring-${id}`, online.colourOf(id), true) };
    ghosts.set(id, g);
  }
  return g;
}
function resetGhosts(h: Hole): void {
  for (const id of online.ids()) if (id !== online.me) { const g = ghostOf(id); g.ball = newBall(h.tee); g.sinkAt = 0; g.golfer.ready(); standAt(g.golfer, h, h.tee); setRingColour(g.ring, online.colourOf(id)); setTemariColour(g.mesh.material as ShaderMaterial, online.colourOf(id)); g.golfer.colour(online.colourOf(id)); }
  setRingColour(myRing, myColour());
  me.colour(myColour());
  setTemariColour(ballMesh.material as ShaderMaterial, myColour());
}
function ghostShot(id: string, m: ShotMsg): void {
  if (m.hole !== holeK) return;
  const g = ghostOf(id);
  g.ball = newBall(m.from);
  shoot(g.ball, m.dir, m.power);
  sfx.putt(m.power, 0.35);
  g.tick = m.tick; g.n = m.n;
  g.golfer.ready(); g.golfer.place(m.from.x, m.from.z, Math.atan2(m.dir.x, m.dir.z)); g.golfer.backswing(m.power); g.golfer.stroke();
}
function dropGhost(id: string): void { const g = ghosts.get(id); if (g) { g.mesh.dispose(false, true); g.ring.dispose(false, true); g.tag.remove(); g.golfer.dispose(); ghosts.delete(id); } }
/** Put a golfer at a ball, facing the cup if there's a clear line. */
function standAt(gf: Golfer, h: Hole, at: Vec2): void { gf.place(at.x, at.z, aimAtCup(h, at) ?? Math.atan2(h.cup.x - at.x, h.cup.z - at.z)); }

const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  fly = 0;
  if (e.code === 'Tab' || e.code === 'KeyV') overhead = true;
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoom = Math.min(2.2, zoom * 1.15);
  if (e.code === 'Equal' || e.code === 'NumpadAdd') zoom = Math.max(0.55, zoom / 1.15);
  if ((e.code === 'Space' || e.code === 'Enter') && soloNext()) return;
  if (e.code === 'Space' && ball.state === 'stopped') { charging = true; chargeT = 0; }
  if (holeDone && online.party && (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD')) {
    const ids = stillPlaying(), i = ids.indexOf(watching);
    if (ids.length) watching = ids[(i + (e.code === 'ArrowLeft' || e.code === 'KeyA' ? ids.length - 1 : 1)) % ids.length]!;
  }
  if (e.code === 'KeyR' && !online.party) startHole(holeK);
  if (e.code === 'KeyN' && !online.party) startHole(holeK + 1);
  if (e.code === 'KeyL') setLook(lookK + 1);
  if (e.code === 'KeyG') {
    slopeStyle = slopeStyle === 'arrows' ? 'grid' : slopeStyle === 'grid' ? 'both' : 'arrows';
    localStorage.setItem('chanbara.golf.slopes', slopeStyle); showSlopes();
    say(`SLOPES: ${slopeStyle.toUpperCase()}`, 1.2);
  }
  if (e.code === 'KeyP') togglePs1();
  if (e.code === 'KeyC') toggleCrt();
});
window.addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Space') release(); if ((e.code === 'Tab' || e.code === 'KeyV') && !overheadToggle) overhead = false; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); fly = 0; zoom = Math.max(0.55, Math.min(2.2, zoom * (e.deltaY > 0 ? 1.1 : 1 / 1.1))); }, { passive: false });
// Mouse: press and hold the button to charge. Touch: drag across the screen to aim; the PUTT button charges.
const startCharge = () => { if (ball.state === 'stopped' && !charging) { charging = true; chargeT = 0; } };
let touchAim: { id: number; x: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (fly > 0) { fly = 0; return; }
  if (soloNext()) return;
  if (holeDone && online.party) { const ids = stillPlaying(); if (ids.length) watching = ids[(ids.indexOf(watching) + 1) % ids.length]!; return; }   // tap: watch the next player
  if (e.pointerType === 'touch') { showTouch(true); touchAim = { id: e.pointerId, x: e.clientX }; return; }
  startCharge();
});
canvas.addEventListener('pointermove', (e) => {
  if (touchAim?.id !== e.pointerId || charging || ball.state !== 'stopped') return;
  aim += (e.clientX - touchAim.x) * (2.2 / innerWidth);   // a full swipe across the screen turns about 125°
  touchAim.x = e.clientX;
});
window.addEventListener('pointerup', (e) => { if (touchAim?.id === e.pointerId) { touchAim = null; return; } if (e.pointerType !== 'touch') release(); });
window.addEventListener('pointercancel', (e) => { if (touchAim?.id === e.pointerId) touchAim = null; });
// On-screen buttons for phones and tablets (shown when the device's main pointer is a finger, or on the first touch).
const putt = document.getElementById('putt')!, touchUi = document.getElementById('touch')!;
putt.addEventListener('pointerdown', (e) => { e.preventDefault(); if (soloNext()) return; putt.setPointerCapture(e.pointerId); startCharge(); });
putt.addEventListener('pointerup', () => release());
putt.addEventListener('pointercancel', () => { charging = false; });
document.getElementById('t-restart')!.addEventListener('click', () => { if (!online.party) startHole(holeK); });
document.getElementById('t-next')!.addEventListener('click', () => { if (!online.party) startHole(holeK + 1); });
document.getElementById('t-view')!.addEventListener('click', () => { fly = 0; overheadToggle = overhead = !overhead; });
function showTouch(on: boolean): void {
  touchUi.style.display = on ? 'block' : 'none';
  document.body.classList.toggle('touch', on);
  document.getElementById('help')!.textContent = on ? 'Drag across the screen to aim · hold PUTT, let go to putt · 👁 overhead view'
    : document.getElementById('help')!.dataset.keys ?? '';
}
document.getElementById('help')!.dataset.keys = document.getElementById('help')!.textContent ?? '';
showTouch(matchMedia('(pointer: coarse)').matches);
// Mouse: move left/right while not charging to aim.
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !charging && e.buttons === 0 && ball.state === 'stopped') aim += e.movementX * 0.004; });

const hud = document.getElementById('hud')!, msg = document.getElementById('msg')!, bar = document.getElementById('bar')!, fill = document.getElementById('fill')!, ftEl = document.getElementById('ft')!;
let acc = 0, last = performance.now();
engine.runRenderLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const h = HOLES[holeK]!;
  // Aim with the arrow keys / A, D (slower with Shift for fine putts).
  const turn = (keys.has('ArrowLeft') || keys.has('KeyA') ? -1 : 0) + (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0);
  if (ball.state === 'stopped' && !charging) aim += turn * dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 0.25 : 1.4);
  if (charging) chargeT += dt;
  acc += dt;
  const wasRolling = ball.state === 'rolling';
  while (acc >= BALL.dt) {
    acc -= BALL.dt;
    const pre = { ...ball.pos }, wasRollingNow = ball.state === 'rolling';
    const ev = stepBall(ball, h, tick);
    tick++;
    if (ev === 'wall' || ev === 'lip') sfx.wall(Math.hypot(ball.vel.x, ball.vel.z));
    if (ev === 'drum') { sfx.drum(); hitDrum(ball.pos, now); }
    if (ev === 'tunnel') { sfx.tunnel(); ink.track(pre.x, pre.z, false); startRide(ball); }
    if (ev === 'out') sfx.pop();
    if (ev === 'lip' && !lipped.has(ball)) { const [jp, en] = LIP_LINES[Math.floor(Math.random() * LIP_LINES.length)]!; callout(jp, en, 1.6); sfx.aww(); lipped.add(ball); }
    if (wasRollingNow && ball.state !== 'rolling') shotLog.push({ id: online.me || 'me', hole: holeK, n: strokes, x: ball.pos.x, z: ball.pos.z, state: ball.state });
    if (ev === 'sunk') {
      sink = { from: pre, at: now };
      const d = strokes - h.par;
      if (strokes === 1) { callout('一発', 'HOLE IN ONE!', 3.2, true); ink.ace(); }
      else callout(d <= -2 ? '鷲' : d === -1 ? '見事' : d === 0 ? '良し' : d === 1 ? '惜' : '無念', `${scoreName(d)} · ${strokes} strokes`, 3, d < 0);
      if (strokes <= h.par) { me.cheer(); sfx.chime(); } else me.slump();
      me.retire(spotFor(online.me), 1.3);
      sfx.cup();
      finishHole(strokes, true);
    }
    if (ev === 'water') {
      const [jp, en] = splashLine(h);
      callout(jp, `${en} · +1 stroke`, 1.8); strokes++;
      sfx.splash();
      splashes.burst(ball.pos.x, ball.pos.z, CRITTER[h.look?.scenery ?? ''] ?? null, ball.back); dropMark(ball.back); countSplash(online.me);
      me.slump();
      const b = ball;
      window.setTimeout(() => { if (ball === b) { fromWater(b); me.ready(); if (strokes >= MAX_STROKES) finishHole(MAX_STROKES, false); } }, 700);
    }
    // Ghosts step on their owner's clock, so they end exactly where the owner's ball did.
    for (const [id, g] of ghosts) {
      if (g.ball.state !== 'rolling') continue;
      const gev = stepBall(g.ball, h, g.tick++);
      if (g.ball.state !== 'rolling') shotLog.push({ id: [...ghosts].find(([, x]) => x === g)![0], hole: holeK, n: g.n, x: g.ball.pos.x, z: g.ball.pos.z, state: g.ball.state });
      if (gev === 'wall' || gev === 'lip') sfx.wall(Math.hypot(g.ball.vel.x, g.ball.vel.z), 0.3);
      if (gev === 'drum') { sfx.drum(0.4); hitDrum(g.ball.pos, now); }
      if (gev === 'tunnel') sfx.tunnel(0.35);
      if (gev === 'out') sfx.pop(0.35);
      if (gev === 'lip' && !lipped.has(g.ball)) { sfx.aww(0.35); lipped.add(g.ball); }
      if (gev === 'sunk') { g.sinkAt = now; g.golfer.cheer(); sfx.cup(0.5); }
      if (gev === 'water') { const gb = g.ball; g.golfer.slump(); sfx.splash(0.4); splashes.burst(gb.pos.x, gb.pos.z, null, undefined, false); dropMark(gb.back); countSplash(id); window.setTimeout(() => { if (g.ball === gb) { fromWater(gb); g.golfer.ready(); standAt(g.golfer, h, gb.pos); } }, 700); }
      if ((g.ball.state as Ball['state']) === 'stopped') { const gf = g.golfer, gb = g.ball; window.setTimeout(() => { if (g.ball === gb && gb.state === 'stopped') { gf.ready(); standAt(gf, h, gb.pos); if (lipped.delete(gb)) gf.agony(); } }, 600); }
    }
  }
  if (wasRolling && ball.state === 'stopped') { if (strokes >= MAX_STROKES) { finishHole(MAX_STROKES, false); me.slump(); } else readyAt = now + 450; if (lipped.delete(ball) && !holeDone) { standAt(me, h, ball.pos); me.agony(); } }
  // The samurai: walks up to the ball once it stops (a short beat to watch it), aims with the player.
  if (readyAt && now > readyAt && ball.state === 'stopped' && !me.busy) { readyAt = 0; me.ready(); }
  if (ball.state === 'stopped' && !readyAt && !pendingShot && !holeDone) me.place(ball.pos.x, ball.pos.z, aim);
  if (charging) me.backswing(meter());
  me.update(dt);
  if (splashes.update(dt).croak) sfx.croak();
  scenery?.update(now / 1000);
  updateFlows(dt); updateTides(); updateDropMarks(dt);
  scenery?.occlude(camera.position, { x: camera.target.x, y: Math.max(0.1, camera.target.y), z: camera.target.z });
  // Finished samurai sheathe their putters and walk off to stand by the green, watching whoever is still putting.
  const focus = !holeDone ? ball.pos : ghosts.get(watching)?.ball.pos ?? h.cup;
  for (const [id, g] of ghosts) {
    if (online.round.row(id)[holeK] != null && !g.golfer.retired && g.ball.state !== 'rolling')
      g.golfer.retire(spotFor(id), g.ball.state === 'sunk' ? Math.max(0.05, 1.3 - (now - g.sinkAt) / 1000) : 0.6);
    g.golfer.watchAt = focus;
    g.golfer.update(dt);
  }
  me.watchAt = focus;
  // Shot clock: runs while I'm at rest and it's my turn to be quick.
  if (online.active && !holeDone && online.ids().length >= 2) {
    const ids = online.ids(), done = ids.filter((id) => online.round.row(id)[online.round.hole] !== null).length;
    if (done * 2 >= ids.length && ball.state === 'stopped' && !pendingShot) {
      if (!clockEnd) clockEnd = now + SHOT_CLOCK * 1000;
      const left = Math.ceil((clockEnd - now) / 1000);
      if (left <= 10 && left > 0) say(`HURRY · ${left}`, 0.3);
      // Out of time: 2 penalty strokes, and never better than a double bogey (idling must not pay).
      if (now > clockEnd && !charging) { say('OUT OF TIME · picked up', 2.5); me.slump(); finishHole(Math.min(MAX_STROKES, Math.max(strokes + 2, h.par + 2)), false); }
    } else if (ball.state === 'rolling') clockEnd = 0;
  }
  // Bot (dev/tests): a short think, then the best shot it can find from here at this moment of the hole clock.
  if (BOT && ball.state === 'stopped' && !holeDone && playing() && fly <= 0 && now > botNext) {
    plan ??= distanceField(h);
    const s = bestShot(h, ball.pos, tick + 19, plan, undefined, 10);   // planned for the moment the blade hits (80 ms)
    if (BOT_MISS) {
      // Miss like a person (golf-stats' bot: aim ±2.5°, power ±6%, 1 sigma). The shot itself is what's sent, so replays still match.
      const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
      const a = Math.atan2(s.dir.x, s.dir.z) + gauss() * 2.5 * Math.PI / 180;
      s.dir = { x: Math.sin(a), z: Math.cos(a) }; s.power = Math.max(0.05, Math.min(1, s.power * (1 + gauss() * 0.06)));
    }
    aim = Math.atan2(s.dir.x, s.dir.z);
    me.place(ball.pos.x, ball.pos.z, aim);
    swingThen(s.dir, s.power);
    botNext = now + 1800 + (BOT_MISS ? Math.random() * 2500 : 0);   // people don't all putt on the same beat
  }
  // Came to rest: aim at the cup when there's a clear line (the camera swings round behind it).
  if (wasRolling && ball.state === 'stopped') aim = nearestTurn(aim, aimAtCup(h, ball.pos) ?? aimDownCourse(h, ball.pos));
  // Ball, aim dots, camera behind the aim.
  // Sunk: the ball slides to the middle and drops to the bottom of the cup (looks only; the physics has it in already).
  if (ball.state === 'sunk' && sink) {
    const t = Math.min(1, (now - sink.at) / 220), e = t * t;
    const d0 = Math.min(ball.drop, CUP_DEPTH - 0.002);   // already part-way down
    ballMesh.position.set(sink.from.x + (h.cup.x - sink.from.x) * Math.min(1, t * 2), gy(h.cup.x, h.cup.z) + BALL.r - d0 - e * (CUP_DEPTH - 0.002 - d0), sink.from.z + (h.cup.z - sink.from.z) * Math.min(1, t * 2));
  } else ballMesh.position.set(ball.pos.x, gy(ball.pos.x, ball.pos.z) + BALL.r - ball.drop, ball.pos.z);   // dips while it drops into the cup
  const riding = ridePos(ball);
  if (riding) ballMesh.position.copyFrom(riding);
  roll(ballMesh, BALL.r);
  ballMesh.isVisible = ball.state !== 'water' && (!ball.hidden || !!riding);   // hidden: in a tunnel (riding a bucket wheel: seen)
  if (!ball.hidden) ink.track(ball.pos.x, ball.pos.z, ball.state === 'rolling');
  ink.update(dt);
  myRing.isVisible = ball.state !== 'water' && ball.state !== 'sunk' && ball.drop === 0 && !ball.hidden;
  onGround(myRing, ball.pos.x, ball.pos.z, 0.008, h);
  const showAim = ball.state === 'stopped';
  // The preview: where the ball heads, straight and off the walls, for a short way only (slopes and sand
  // aren't shown: reading the green is the player's job). It grows with the meter while charging.
  for (const d of doors) d.panel.position.x = (1 - doorShut(d.g, tick)) * d.len;
  for (const d of drums) { const t = (now - d.hit) / 260, s = t < 1 ? Math.sin(t * Math.PI) * (1 - t) * 0.35 : 0; d.node.scaling.set(1 + s * 0.6, 1 - s * 0.5, 1 + s * 0.6); }
  for (const w of buckets) w.spin.rotation.z = bucketAngle(w.t, tick);
  // Flaps swing up while a ball is under them heading through, and fall back after.
  const balls = [ball, ...[...ghosts.values()].map((g) => g.ball)].filter((b) => !b.hidden && b.state !== 'sunk');
  for (const f of flaps) {
    const w = f.g.wall, ex = w.b.x - w.a.x, ez = w.b.z - w.a.z, L = Math.hypot(ex, ez) || 1, ux = ex / L, uz = ez / L;
    let want = 0;
    for (const b of balls) {
      const rx = b.pos.x - w.a.x, rz = b.pos.z - w.a.z, along = rx * ux + rz * uz, s = -rx * uz + rz * ux;
      if (along > -0.05 && along < L + 0.05 && s > -0.13 && s < 0.14) want = Math.max(want, Math.min(1, (s + 0.13) / 0.19));
    }
    want *= 1.25;
    f.ang += (want - f.ang) * Math.min(1, dt * (want > f.ang ? 30 : 5));
    f.pivot.rotation.x = -f.ang;
  }
  for (const { node, g } of wheels) node.rotation.x = ((Math.PI * 2) / WHEEL.paddles) * ((tick + (g.offset ?? 0)) / g.period - g.closed / g.period / 2);
  const path = showAim ? previewPath(h, ball.pos, { x: Math.sin(aim), z: Math.cos(aim) }, PREVIEW_LEN * (charging ? 0.5 + meter() * 0.5 : 0.6), PREVIEW_DOTS) : [];
  aimDots.forEach((d, i) => {
    const p = path[i];
    d.isVisible = !!p;
    if (p) d.position.set(p.x, 0.03 + gy(p.x, p.z), p.z);
  });
  // Camera. Three views: the flyover at the start of a hole (cup to tee), the overhead map (hold Tab / the
  // eye button), and the normal one behind the ball (zoom with the wheel or -/+, tilt with Up/Down or W/S).
  const tilt = (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0);
  camTilt = Math.max(0.6, Math.min(1.4, camTilt - tilt * dt * 0.8));
  if (fly > 0) fly = Math.max(0, fly - dt);
  const bb = holeBox(h);
  let want: { x: number; z: number; y?: number; radius: number; beta: number; alpha: number | null; rate: number };
  if (FIND_CAT && scenery) {
    // Dev (&cat=1): look at this hole's hidden cat, close up.
    want = { x: scenery.cat.x, z: scenery.cat.z, y: -0.3, radius: 0.9, beta: 1.2, alpha: null, rate: 20 };
  } else if (ORBIT !== null) {
    // Dev (&orbit=A): circle the hole from wide, starting at angle A (radians), to look at the scenery.
    want = { x: (bb.x0 + bb.x1) / 2, z: (bb.z0 + bb.z1) / 2, y: 0.4, radius: Math.max(bb.x1 - bb.x0, bb.z1 - bb.z0) * 0.8 + 4, beta: 1.05, alpha: ORBIT + now / 1000 * 0.12, rate: 20 };
  } else if (fly > 0) {
    const t = 1 - fly / FLY, e = t * t * (3 - 2 * t);
    want = { x: h.cup.x + (ball.pos.x - h.cup.x) * e, z: h.cup.z + (ball.pos.z - h.cup.z) * e, radius: 3.6, beta: 0.95, alpha: -Math.PI / 2 - aim, rate: 8 };
  } else if (overhead) {
    want = { x: (bb.x0 + bb.x1) / 2, z: (bb.z0 + bb.z1) / 2, radius: Math.max(bb.x1 - bb.x0, bb.z1 - bb.z0) * 1.25 + 1.5, beta: 0.12, alpha: -Math.PI / 2, rate: 5 };
  } else if (holeDone && online.party && now - finishedAt > 3000 && (ghosts.get(watching) && stillPlaying().includes(watching) || (watching = stillPlaying()[0] ?? '')) && ghosts.get(watching)) {
    // Done, others still playing: follow one of their balls (←/→ switch).
    const g = ghosts.get(watching)!;
    want = { x: g.ball.pos.x, z: g.ball.pos.z, radius: 3.2 * zoom, beta: camTilt, alpha: null, rate: 3 };
  } else if (ball.state === 'sunk' && sink && now - sink.at > 900) {
    // Holed: back to the samurai for their reaction.
    const r = me.puppet.root.position;
    // Their front, three-quarter (the camera's alpha for "in front of them" is -aim; +0.5 turns it a bit).
    want = { x: r.x, z: r.z, y: 0.5, radius: 2.1 * zoom, beta: 1.2, alpha: -aim + 0.5, rate: 2.5 };
  } else {
    // Pull back a little while it rolls, to see where it's going; close in again for the putt.
    // Putting: look a little ahead of the ball and from just right of the line, so the samurai (standing
    // on its left) doesn't hide the green.
    const ax = Math.sin(aim), az = Math.cos(aim), side = showAim ? 0.22 : 0, ahead = showAim ? 0.45 : 0;
    want = { x: ball.pos.x + ax * ahead + az * side, z: ball.pos.z + az * ahead - ax * side, radius: (ball.state === 'rolling' ? 3.4 : 2.6) * zoom, beta: camTilt, alpha: showAim ? -Math.PI / 2 - aim + 0.18 : null, rate: ball.state === 'rolling' ? 3 : 4 };
  }
  // Moved in place: assigning camera.target would keep the camera where it is and only turn it.
  const k = camHold ? 0 : Math.min(1, dt * want.rate);
  if (camHold) { camera.target.set(camHold.x, camHold.y, camHold.z); camera.alpha = camHold.alpha; camera.beta = camHold.beta; camera.radius = camHold.radius; want = { ...want, ...camHold, alpha: null }; }
  camera.target.x += (want.x - camera.target.x) * k;
  camera.target.z += (want.z - camera.target.z) * k;
  camera.target.y += ((want.y ?? gy(want.x, want.z)) - camera.target.y) * k;
  camera.radius += (want.radius - camera.radius) * Math.min(1, dt * (overhead || ORBIT !== null ? 5 : 2.5));
  camera.beta += (want.beta - camera.beta) * Math.min(1, dt * 5);
  if (want.alpha !== null) camera.alpha += (nearestTurn(camera.alpha, want.alpha) - camera.alpha) * Math.min(1, dt * 6);
  // Ghosts and their name tags (projected to the screen).
  const vp = camera.viewport.toGlobal(canvas.clientWidth, canvas.clientHeight), tm = scene.getTransformMatrix();
  for (const [id, g] of ghosts) {
    const sunkFor = g.ball.state === 'sunk' ? now - g.sinkAt : -1;
    g.mesh.isVisible = g.ball.state !== 'water' && sunkFor < 300 && !g.ball.hidden;
    g.mesh.position.set(g.ball.pos.x, gy(g.ball.pos.x, g.ball.pos.z) + (sunkFor >= 0 ? BALL.r - Math.max(Math.min(1, sunkFor / 220) * CUP_DEPTH, Math.min(g.ball.drop, CUP_DEPTH)) : BALL.r - g.ball.drop), g.ball.pos.z);
    roll(g.mesh, BALL.r);
    g.ring.isVisible = g.mesh.isVisible && sunkFor < 0 && g.ball.drop === 0;
    onGround(g.ring, g.ball.pos.x, g.ball.pos.z, 0.008, h);
    const sp = Vector3.Project(new Vector3(g.ball.pos.x, 0.22 + gy(g.ball.pos.x, g.ball.pos.z), g.ball.pos.z), Matrix.Identity(), tm, vp);
    const show = g.mesh.isVisible && sp.z > 0 && sp.z < 1;
    g.tag.style.display = show ? 'block' : 'none';
    if (show) { g.tag.textContent = online.nameOf(id); g.tag.style.borderLeftColor = online.colourOf(id); g.tag.style.transform = `translate(${Math.round(sp.x)}px, ${Math.round(sp.y)}px) translate(-50%, -100%)`; }
  }
  // HUD: the hole badge (number, name, par), strokes and the distance to the cup in feet.
  const total = card.reduce<number>((s, v) => s + (v ?? 0), 0), parSum = HOLES.reduce((s, x, i) => s + (card[i] !== null ? x.par : 0), 0);
  const toCup = Math.round(Math.hypot(h.cup.x - ball.pos.x, h.cup.z - ball.pos.z) * FT);
  const badge = `<div class="num">${holeK + 1}</div><div class="info"><div class="nm"><span class="jp">${h.jp}</span> ${h.name.toUpperCase()}</div>`
    + `<div class="ln">PAR ${h.par} · STROKE ${strokes}${ball.state !== 'sunk' ? ` · CUP ${toCup} ft` : ''}</div>`
    + `<div class="sub">${holeDone && online.party && watching && now - finishedAt > 3000 ? `WATCHING ${online.nameOf(watching)} · ←/→ switch`
      : online.party ? `HOLE ${holeK + 1} OF ${HOLES.length}` : `HOLE ${holeK + 1} OF ${HOLES.length} · CARD ${total}${parSum ? ` (${total - parSum >= 0 ? '+' : ''}${total - parSum})` : ''}`}</div></div>`;
  if (hud.innerHTML !== badge) hud.innerHTML = badge;
  msg.textContent = now < messageUntil ? message : '';
  if (now > calloutUntil) calloutEl.classList.remove('on');
  bar.style.visibility = charging ? 'visible' : 'hidden';
  if (charging) {
    // Beside the ball, on the open side (the samurai stands to its left on screen), clamped to the screen.
    const sp = Vector3.Project(new Vector3(ball.pos.x, 0.12 + gy(ball.pos.x, ball.pos.z), ball.pos.z), Matrix.Identity(), tm, vp);
    const x = Math.min(innerWidth - 60, Math.max(40, sp.x + 72)), y = Math.min(innerHeight - 170, Math.max(30, sp.y - 130));
    bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    ftEl.textContent = `${Math.round(flatFeet(h, meter()))} ft`;
  }
  fill.style.height = `${Math.round(meter() * 100)}%`;
  scene.render();
});

// ---- start: the lobby (solo or a room), or straight into a hole for dev links (?hole=N, ?test=1) ----
const q = new URLSearchParams(location.search);
const online = new GolfOnline({
  myDone: () => (holeDone ? Math.min(MAX_STROKES, finishedWith) : null),
  say: (text, secs) => say(text, secs),
  lookChanged: () => { me.dispose(); me = new Golfer(scene, golferLook(localStorage.getItem('chanbara.look'))); me.ground = (x, z) => feetY(x, z); me.colour(myColour()); },
  holes: HOLES,
  startHole: (k) => startHole(k),
  ghostShot, gone: dropGhost,
  name: () => localStorage.getItem('chanbara.name') ?? 'Player',
  look: () => localStorage.getItem('chanbara.look') ?? 'musashi',
  solo: () => startHole(0),
  splashes: (id) => splashCount.get(id) ?? 0,
});
startHole(Number(q.get('hole') ?? 1) - 1);
if (q.get('hole') || q.get('test') === '1' || DRAFT) document.getElementById('lobby')!.style.display = 'none';
else if (q.get('host')) { online.autoStart = Math.max(1, Number(q.get('players') ?? 2)); void online.host(q.get('host')!.toUpperCase()); }   // dev: fixed room, starts once N are in
else if (q.get('room')) void online.join(q.get('room')!);
(globalThis as unknown as { __golf: object }).__golf = { get meshes() { return scene.meshes.filter((m) => m.name === 'scenery' || m.name === 'keep').map((m) => { const b = m.getBoundingInfo().boundingBox; return { n: m.name, v: m.visibility, lo: b.minimumWorld.asArray().map((x) => +x.toFixed(2)), hi: b.maximumWorld.asArray().map((x) => +x.toFixed(2)) }; }); }, get campos() { return camera.position.asArray(); }, get ghosts() { return [...ghosts].map(([id, g]) => ({ id, ball: { ...g.ball.pos }, state: g.ball.state, at: { x: g.golfer.puppet.root.position.x, z: g.golfer.puppet.root.position.z }, on: g.golfer.puppet.root.isEnabled(), vis: g.golfer.puppet.meshes.filter((m) => m.isVisible).length })); }, get shots() { return shotLog; }, get online() { return { me: online.me, playing: online.round.playing, hole: online.round.hole, card: online.round.card, members: online.ids() }; }, get cam() { return { x: camera.target.x, z: camera.target.z, alpha: camera.alpha }; }, get aim() { return aim; }, get ball() { return ball; }, get hole() { return holeK; }, get tick() { return tick; }, get mats() { const c: Record<string, number> = {}; for (const m of scene.materials) c[m.name] = (c[m.name] ?? 0) + 1; return c; }, get counts() { return { meshes: scene.meshes.length, materials: scene.materials.length, textures: scene.textures.length, geometries: scene.geometries.length, nodes: scene.transformNodes.length, particles: scene.particleSystems.length, observers: scene.onBeforeRenderObservable.observers.length, dom: document.body.getElementsByTagName('*').length }; }, next: () => startHole(holeK + 1), hold: (c: typeof camHold) => { camHold = c; }, get view() { return { x: camera.target.x, y: camera.target.y, z: camera.target.z, alpha: camera.alpha, beta: camera.beta, radius: camera.radius }; }, shoot: (x: number, z: number, p: number) => { shoot(ball, { x, z }, p); strokes++; }, project: (x: number, z: number) => { const v = Vector3.Project(new Vector3(x, gy(x, z), z), Matrix.Identity(), scene.getTransformMatrix(), camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight())); const k = canvas.clientWidth / engine.getRenderWidth(); return { x: v.x * k, y: v.y * k }; } };

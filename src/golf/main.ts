import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { createScene } from '../render/setup';
import { LOOK, LOOKS, flat, ps1Material, type LookId } from '../render/ps1';
import { BALL, fromWater, newBall, shoot, stepBall, type Ball, type Hole, type Vec2 } from './physics';
import { previewPath } from './preview';
import { HOLES } from './holes';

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
const PREVIEW_LEN = 1.6, PREVIEW_DOTS = 14;   // the aim line: at most this many metres (full meter), in this many dots
let built: TransformNode[] = [];
let ballMesh: Mesh, aimDots: Mesh[] = [];

const GROUND: Record<string, string> = { felt: '#2f6b3a', felt2: '#2a6234', sand: '#c9b27a', ice: '#bfe0ea', water: '#24486a', ramp: '#4f8a52' };
function cellColour(h: Hole, p: Vec2, odd: boolean): string {
  let c = odd ? GROUND.felt2! : GROUND.felt!;
  for (const z of h.zones) {
    if (p.x < Math.min(z.x0, z.x1) || p.x > Math.max(z.x0, z.x1) || p.z < Math.min(z.z0, z.z1) || p.z > Math.max(z.z0, z.z1)) continue;
    c = z.water ? GROUND.water! : z.friction !== undefined && z.friction > 1 ? GROUND.sand! : z.friction !== undefined ? GROUND.ice! : z.slope ? GROUND.ramp! : c;
  }
  return c;
}
/** Is p inside the wall loop? (even-odd rule over the wall segments) */
function inside(h: Hole, p: Vec2): boolean {
  let n = false;
  for (const w of h.walls) {
    const { a, b } = w;
    if ((a.z > p.z) !== (b.z > p.z) && p.x < a.x + ((p.z - a.z) / (b.z - a.z)) * (b.x - a.x)) n = !n;
  }
  return n;
}

function buildHole(h: Hole): void {
  for (const n of built) n.dispose();
  built = [];
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  // Felt: one quad per grid cell inside the walls, coloured by its ground (a checker, like mown grass).
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let x = x0; x < x1 - 1e-6; x += CELL) for (let z = z0; z < z1 - 1e-6; z += CELL) {
    const c = { x: x + CELL / 2, z: z + CELL / 2 };
    if (!inside(h, c)) continue;
    const odd = (Math.round((x - x0) / CELL) + Math.round((z - z0) / CELL)) % 2 === 1;
    const rgb = Color3.FromHexString(cellColour(h, c, odd));
    const k = pos.length / 3;
    pos.push(x, 0, z, x + CELL, 0, z, x + CELL, 0, z + CELL, x, 0, z + CELL);
    for (let i = 0; i < 4; i++) col.push(rgb.r, rgb.g, rgb.b, 1);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const felt = new Mesh('felt', scene);
  const vd = new VertexData();
  vd.positions = pos; vd.colors = col; vd.indices = idx;
  const normals: number[] = []; VertexData.ComputeNormals(pos, idx, normals); vd.normals = normals;
  vd.applyToMesh(felt);
  felt.hasVertexAlpha = false;
  felt.material = ps1Material(scene, 'felt');
  built.push(felt);
  // A dark plinth under it all, so the course floats in the night.
  const base = MeshBuilder.CreateBox('base', { width: x1 - x0 + 1.2, depth: z1 - z0 + 1.2, height: 0.3 }, scene);
  base.position.set((x0 + x1) / 2, -0.2, (z0 + z1) / 2);   // top 5 cm below the felt (closer z-fights at a distance)
  base.material = flat(scene, '#17120e');
  built.push(base);
  // Downhill chevrons on ramps.
  for (const z of h.zones) if (z.slope) {
    const len = Math.sqrt(z.slope.x * z.slope.x + z.slope.z * z.slope.z) || 1, dx = z.slope.x / len, dz = z.slope.z / len;
    for (let cx = Math.min(z.x0, z.x1) + 0.4; cx < Math.max(z.x0, z.x1); cx += 0.8) {
      const cz = (z.z0 + z.z1) / 2;
      const tri = MeshBuilder.CreateDisc('chev', { radius: 0.13, tessellation: 3 }, scene);
      tri.rotation.x = Math.PI / 2;
      tri.rotation.y = Math.atan2(dx, dz) - Math.PI / 2;
      tri.position.set(cx, 0.004, cz);
      tri.material = flat(scene, '#7fb87f');
      built.push(tri);
    }
  }
  // Walls: dark wooden rails.
  for (const w of h.walls) {
    const dx = w.b.x - w.a.x, dz = w.b.z - w.a.z, len = Math.sqrt(dx * dx + dz * dz);
    const rail = MeshBuilder.CreateBox('rail', { width: 0.08, height: 0.12, depth: len + 0.08 }, scene);
    rail.position.set((w.a.x + w.b.x) / 2, 0.06, (w.a.z + w.b.z) / 2);
    rail.rotation.y = Math.atan2(dx, dz);
    rail.material = flat(scene, '#5a3a24');
    built.push(rail);
  }
  // Posts: bamboo stalks.
  for (const p of h.posts) {
    const s = MeshBuilder.CreateCylinder('post', { diameter: p.r * 2, height: 1.6, tessellation: 6 }, scene);
    s.position.set(p.at.x, 0.8, p.at.z);
    s.material = flat(scene, '#8fa85a');
    built.push(s);
  }
  // The cup and its flag (red: the one colour the film look keeps).
  const cup = MeshBuilder.CreateDisc('cup', { radius: BALL.cupR, tessellation: 10 }, scene);
  cup.rotation.x = Math.PI / 2; cup.position.set(h.cup.x, 0.003, h.cup.z);
  cup.material = flat(scene, '#050505');
  const pole = MeshBuilder.CreateCylinder('pole', { diameter: 0.02, height: 0.9, tessellation: 4 }, scene);
  pole.position.set(h.cup.x, 0.45, h.cup.z); pole.material = flat(scene, '#e8e2d0');
  const flag = MeshBuilder.CreatePlane('flag', { width: 0.28, height: 0.18, sideOrientation: Mesh.DOUBLESIDE }, scene);
  flag.position.set(h.cup.x + 0.14, 0.8, h.cup.z); flag.material = flat(scene, '#d0101a');
  built.push(cup, pole, flag);
}

ballMesh = MeshBuilder.CreateSphere('ball', { diameter: BALL.r * 2, segments: 6 }, scene);
ballMesh.material = flat(scene, '#f4f0e6');
for (let i = 0; i < PREVIEW_DOTS; i++) {
  const d = MeshBuilder.CreateSphere('aim', { diameter: 0.035, segments: 3 }, scene);
  d.material = flat(scene, '#f4f0e6');
  aimDots.push(d);
}

// ---- play ----
let holeK = 0, ball: Ball = newBall(HOLES[0]!.tee), strokes = 0, aim = 0;   // aim: radians from +z toward +x
const card: (number | null)[] = HOLES.map(() => null);
let charging = false, chargeT = 0, message = '', messageUntil = 0;
const METER_PERIOD = 1.6;   // seconds for the meter to go up and back down

function startHole(k: number): void {
  holeK = (k + HOLES.length) % HOLES.length;
  const h = HOLES[holeK]!;
  ball = newBall(h.tee);
  strokes = 0;
  aim = aimAtCup(h, ball.pos) ?? 0;   // at the cup if there's a clear line, else straight down the first stretch
  camera.alpha = -Math.PI / 2 - aim;
  camera.target.set(h.tee.x, 0, h.tee.z);
  buildHole(h);
  say(`${h.jp}  ${h.name.toUpperCase()} · PAR ${h.par}`, 2.5);
}
/** The aim straight at the cup, if no wall is in the way (a helpful start; the player still adjusts). */
function aimAtCup(h: Hole, from: Vec2): number | null {
  const dx = h.cup.x - from.x, dz = h.cup.z - from.z;
  const cross = (ax: number, az: number, bx: number, bz: number) => ax * bz - az * bx;
  for (const w of h.walls) {
    const ex = w.b.x - w.a.x, ez = w.b.z - w.a.z, den = cross(dx, dz, ex, ez);
    if (Math.abs(den) < 1e-9) continue;
    const t = cross(w.a.x - from.x, w.a.z - from.z, ex, ez) / den, u = cross(w.a.x - from.x, w.a.z - from.z, dx, dz) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) return null;
  }
  return Math.atan2(dx, dz);
}
const say = (text: string, secs: number) => { message = text; messageUntil = performance.now() + secs * 1000; };
const meter = () => { const t = (chargeT % METER_PERIOD) / METER_PERIOD; return t < 0.5 ? t * 2 : 2 - t * 2; };
/** `to`, plus or minus whole turns, so it's the shortest way round from `from` (the camera doesn't spin). */
const nearestTurn = (from: number, to: number) => to + Math.round((from - to) / (2 * Math.PI)) * 2 * Math.PI;
const scoreName = (d: number) => (d <= -3 ? 'ALBATROSS' : d === -2 ? 'EAGLE' : d === -1 ? 'BIRDIE' : d === 0 ? 'PAR' : d === 1 ? 'BOGEY' : d === 2 ? 'DOUBLE BOGEY' : `+${d}`);

function release(): void {
  if (!charging) return;
  charging = false;
  if (ball.state !== 'stopped') return;
  const p = meter();
  if (p < 0.03) return;   // a tap: cancelled
  shoot(ball, { x: Math.sin(aim), z: Math.cos(aim) }, p);
  strokes++;
}

const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space' && ball.state === 'stopped') { charging = true; chargeT = 0; }
  if (e.code === 'KeyR') startHole(holeK);
  if (e.code === 'KeyN') startHole(holeK + 1);
  if (e.code === 'KeyL') setLook(lookK + 1);
  if (e.code === 'KeyP') togglePs1();
  if (e.code === 'KeyC') toggleCrt();
});
window.addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'Space') release(); });
// Mouse: press and hold the button to charge. Touch: drag across the screen to aim; the PUTT button charges.
const startCharge = () => { if (ball.state === 'stopped' && !charging) { charging = true; chargeT = 0; } };
let touchAim: { id: number; x: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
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
putt.addEventListener('pointerdown', (e) => { e.preventDefault(); putt.setPointerCapture(e.pointerId); startCharge(); });
putt.addEventListener('pointerup', () => release());
putt.addEventListener('pointercancel', () => { charging = false; });
document.getElementById('t-restart')!.addEventListener('click', () => startHole(holeK));
document.getElementById('t-next')!.addEventListener('click', () => startHole(holeK + 1));
function showTouch(on: boolean): void {
  touchUi.style.display = on ? 'block' : 'none';
  document.body.classList.toggle('touch', on);
  document.getElementById('help')!.textContent = on ? 'Drag across the screen to aim · hold PUTT, let go to putt'
    : document.getElementById('help')!.dataset.keys ?? '';
}
document.getElementById('help')!.dataset.keys = document.getElementById('help')!.textContent ?? '';
showTouch(matchMedia('(pointer: coarse)').matches);
// Mouse: move left/right while not charging to aim.
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !charging && e.buttons === 0 && ball.state === 'stopped') aim += e.movementX * 0.004; });

const hud = document.getElementById('hud')!, msg = document.getElementById('msg')!, bar = document.getElementById('bar')!, fill = document.getElementById('fill')!;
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
    const ev = stepBall(ball, h);
    if (ev === 'sunk') {
      card[holeK] = strokes;
      say(strokes === 1 ? 'HOLE IN ONE!  一発' : `IN!  ${scoreName(strokes - h.par)} · ${strokes} strokes`, 3);
      window.setTimeout(() => { if (ball.state === 'sunk') startHole(holeK + 1); }, 2600);
    }
    if (ev === 'water') { say('INTO THE POND · +1 stroke', 1.6); strokes++; window.setTimeout(() => fromWater(ball), 700); }
  }
  // Came to rest: aim at the cup when there's a clear line (the camera swings round behind it).
  if (wasRolling && ball.state === 'stopped') { const a = aimAtCup(h, ball.pos); if (a !== null) aim = nearestTurn(aim, a); }
  // Ball, aim dots, camera behind the aim.
  ballMesh.position.set(ball.pos.x, BALL.r, ball.pos.z);
  ballMesh.isVisible = ball.state !== 'sunk' && ball.state !== 'water';
  const showAim = ball.state === 'stopped';
  // The preview: where the ball heads, straight and off the walls, for a short way only (slopes and sand
  // aren't shown: reading the green is the player's job). It grows with the meter while charging.
  const path = showAim ? previewPath(h, ball.pos, { x: Math.sin(aim), z: Math.cos(aim) }, PREVIEW_LEN * (charging ? 0.5 + meter() * 0.5 : 0.6), PREVIEW_DOTS) : [];
  aimDots.forEach((d, i) => {
    const p = path[i];
    d.isVisible = !!p;
    if (p) d.position.set(p.x, 0.03, p.z);
  });
  const wantAlpha = -Math.PI / 2 - aim;
  if (showAim) camera.alpha += (wantAlpha - camera.alpha) * Math.min(1, dt * 6);
  // Follow the ball (in place: assigning camera.target would keep the camera where it is and only turn it).
  const k = Math.min(1, dt * (ball.state === 'rolling' ? 3 : 4));
  camera.target.x += (ball.pos.x - camera.target.x) * k;
  camera.target.z += (ball.pos.z - camera.target.z) * k;
  // Pull back a little while it rolls, to see where it's going; close in again for the putt.
  camera.radius += ((ball.state === 'rolling' ? 3.4 : 2.6) - camera.radius) * Math.min(1, dt * 2);
  // HUD.
  const total = card.reduce<number>((s, v) => s + (v ?? 0), 0), parSum = HOLES.reduce((s, x, i) => s + (card[i] !== null ? x.par : 0), 0);
  hud.textContent = `HOLE ${holeK + 1}/${HOLES.length} · ${h.name} · PAR ${h.par} · STROKES ${strokes}   ·   CARD ${total}${parSum ? ` (${total - parSum >= 0 ? '+' : ''}${total - parSum})` : ''}`;
  msg.textContent = now < messageUntil ? message : '';
  bar.style.visibility = charging ? 'visible' : 'hidden';
  fill.style.height = `${Math.round(meter() * 100)}%`;
  scene.render();
});

startHole(Number(new URLSearchParams(location.search).get('hole') ?? 1) - 1);
(globalThis as unknown as { __golf: object }).__golf = { get cam() { return { x: camera.target.x, z: camera.target.z, alpha: camera.alpha }; }, get aim() { return aim; }, get ball() { return ball; }, get hole() { return holeK; }, shoot: (x: number, z: number, p: number) => { shoot(ball, { x, z }, p); strokes++; } };

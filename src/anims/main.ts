/**
 * Animation gallery (anims.html): every animation the game has, each looping in its own cell, so
 * they can be audited side by side. Drag in a cell to orbit it, wheel to zoom; double-click resets.
 * Sim states are posed straight from the sim (jointsOf), presentation poses from src/render/anim.ts.
 *   ?c=musashi  character · ?speed=0.5 · ?ps1=0  no vertex snapping · ?only=dodge  filter by name
 */
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { bowPose, idlePose, runPose, victoryPose, walkPose, RUN_STRIDE, STRIDE } from '../render/anim';
import { ROSTER, MUSASHI } from '../render/characters';
import { Puppet, preloadLooks } from '../render/puppet';
import { PS1, flat } from '../render/ps1';
import { createScene } from '../render/setup';
import { jointsOf } from '../sim/combat';
import { KATANA } from '../sim/data/katana';
import { createFighter, type Fighter } from '../sim/fighter';
import { CATCH, DEFAULT_RULES, DODGE_DEPTH, DODGE_FRAMES, PICKUP, SHOVE, BACKSTEP } from '../sim/rules';
import { poseOf, solvePose, type Joints } from '../sim/skeleton';
import type { Stance } from '../sim/types';

const q = new URLSearchParams(location.search);
const look = ROSTER.find((l) => l.id === q.get('c')) ?? MUSASHI;
const speed = Number(q.get('speed') ?? 1);
if (q.get('ps1') === '0') PS1.enabled = false;

/** One looping clip: `len` frames at 60 fps (plus a short idle hold), posed per frame. */
interface Clip { name: string; sub: string; len: number; pose: (f: Fighter, frame: number) => { j: Joints; x?: number; y?: number; z?: number } }

const HOLD = 24;                                   // idle frames between loops, so the start reads
const sim = (f: Fighter) => ({ j: jointsOf(f) });
const idleJ = (f: Fighter, stance: Stance, frame: number) => solvePose(idlePose(look.weapon, stance, frame / 60), look.weapon.offHand);
const after = (f: Fighter, frame: number, end: number, stance: Stance) => {
  if (frame < end) return null;
  f.state = { t: 'idle' }; f.stance = stance;
  return { j: idleJ(f, stance, frame) };
};

const clips: Clip[] = [];
for (const m of KATANA.moves) {
  const end = m.startup + m.active + m.recovery;
  clips.push({
    name: `${m.stance} ${m.kind}`, sub: `${m.name ?? m.id} ${m.kanji ?? ''} · ${m.startup}/${m.active}/${m.recovery}f`, len: end + HOLD,
    pose: (f, fr) => after(f, fr, end, m.stance) ?? (f.stance = m.stance, f.state = { t: 'attack', move: m, frame: fr, startTick: 0, hasHit: false }, sim(f)),
  });
}
const dodgeEnd = DODGE_FRAMES + DEFAULT_RULES.dodgeRecovery;
const dodgeZ = (fr: number) => DODGE_DEPTH * Math.max(0, Math.sin(Math.PI * Math.min(1, fr / DODGE_FRAMES)));
const bsEnd = BACKSTEP.move + BACKSTEP.recovery;
// Distance hopped back by frame fr (the sim's per-frame steps, summed).
const bsX = (fr: number) => { let d = 0; for (let k = 0; k < Math.min(fr, BACKSTEP.move); k++) d += BACKSTEP.dist * (BACKSTEP.move - k) * 2 / (BACKSTEP.move * (BACKSTEP.move + 1)); return d; };
clips.push(
  { name: 'back-step', sub: `double-tap back · ${BACKSTEP.move}f + ${BACKSTEP.recovery}f recovery · ${BACKSTEP.dist} m`, len: bsEnd + HOLD,
    pose: (f, fr) => { const a = after(f, fr, bsEnd, 'mid'); if (a) return { ...a, x: bsX(BACKSTEP.move) }; f.stance = 'mid'; f.state = { t: 'backstep', frame: fr }; return { ...sim(f), x: bsX(fr) }; } },
  { name: 'dodge (sidestep)', sub: `${DODGE_FRAMES}f + ${DEFAULT_RULES.dodgeRecovery}f recovery`, len: dodgeEnd + HOLD,
    pose: (f, fr) => after(f, fr, dodgeEnd, 'mid') ?? (f.state = { t: 'dodge', frame: fr }, { ...sim(f), z: dodgeZ(fr) }) },
  { name: 'perfect dodge', sub: 'evaded: no recovery (attacker freezes in game)', len: DODGE_FRAMES + HOLD,
    pose: (f, fr) => after(f, fr, DODGE_FRAMES, 'mid') ?? (f.state = { t: 'dodge', frame: fr, evaded: true }, { ...sim(f), z: dodgeZ(fr) }) },
);
for (const st of ['high', 'mid', 'low'] as const) {
  const end = CATCH.startup + CATCH.active + CATCH.recovery;
  clips.push({ name: `catch ${st}`, sub: `parry / perfect defense window · ${CATCH.startup}/${CATCH.active}/${CATCH.recovery}f`, len: end + HOLD,
    pose: (f, fr) => after(f, fr, end, st) ?? (f.stance = st, f.state = { t: 'catch', frame: fr, stance: st }, sim(f)) });
}
const shoveEnd = SHOVE.startup + SHOVE.active + SHOVE.recovery;
clips.push(
  { name: 'shove', sub: `${SHOVE.startup}/${SHOVE.active}/${SHOVE.recovery}f`, len: shoveEnd + HOLD,
    pose: (f, fr) => after(f, fr, shoveEnd, 'mid') ?? (f.state = { t: 'shove', frame: fr }, sim(f)) },
  { name: 'stagger (clash recoil)', sub: 'loser of a clash / blocked', len: 30 + HOLD,
    pose: (f, fr) => after(f, fr, 30, 'mid') ?? (f.state = { t: 'stagger', frame: fr, duration: 30 }, sim(f)) },
  { name: 'knockdown', sub: `shoved over · ${SHOVE.knockdown}f`, len: SHOVE.knockdown + HOLD,
    pose: (f, fr) => after(f, fr, SHOVE.knockdown, 'mid') ?? (f.state = { t: 'stagger', frame: fr, duration: SHOVE.knockdown, down: true }, sim(f)) },
  { name: 'pick up', sub: `grab at ${PICKUP.grab}f of ${PICKUP.total}f`, len: PICKUP.total + HOLD,
    pose: (f, fr) => after(f, fr, PICKUP.total, 'mid') ?? (f.state = { t: 'pickup', frame: fr }, sim(f)) },
  { name: 'stance change', sub: 'high → mid → low → mid, 8f each (rules.stanceFrames)', len: 4 * 40,
    pose: (f, fr) => {
      const seq: Stance[] = ['mid', 'high', 'mid', 'low', 'mid'];
      const k = Math.floor(fr / 40), u = fr % 40;
      f.state = { t: 'idle' }; f.stanceFrom = seq[k]!; f.stance = seq[k + 1]!;
      f.stanceDur = 8; f.stanceT = Math.max(0, 8 - u);
      return sim(f);
    } },
  { name: 'jump', sub: 'airborne guard (jump cut: not built yet)', len: 50 + HOLD,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; const u = Math.min(1, fr / 50); return { j: idleJ(f, 'mid', fr), y: 4 * 0.75 * u * (1 - u) }; } },
  { name: 'idle', sub: 'breathing in guard (presentation)', len: 240,
    pose: (f, fr) => ({ j: idleJ(f, 'mid', fr) }) },
  { name: 'walk (suriashi)', sub: `stride ${STRIDE} m (presentation)`, len: 120,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; return { j: solvePose(walkPose(poseOf(f), fr / 60 * 1.6 / STRIDE, 1), look.weapon.offHand) }; } },
  { name: 'run (charge)', sub: `double-tap forward · stride ${RUN_STRIDE} m`, len: 90,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; return { j: solvePose(runPose(poseOf(f), fr / 60 * 4.5 / RUN_STRIDE, 1), look.weapon.offHand) }; } },
  { name: 'bow (rei)', sub: 'round intro', len: 100,
    pose: (f, fr) => ({ j: solvePose(bowPose(look.weapon, 'mid', Math.min(1, fr / 80)), look.weapon.offHand) }) },
  { name: 'victory (chiburi + sheathe)', sub: 'presentation · 4 s', len: 300,
    pose: (f, fr) => ({ j: solvePose(victoryPose(look.weapon, fr / 60), look.weapon.offHand) }) },
);
const only = q.get('only');
const shown = only ? clips.filter((c) => c.name.includes(only)) : clips;

// ------------------------------------------------------------------------------------------

const canvas = document.getElementById('c') as HTMLCanvasElement;
const S = createScene(canvas, '#101012');
const { engine, scene } = S;
S.toggleCrt(false);
scene.fogMode = 0;
await preloadLooks(scene, [look]);

const SPACING = 8;
interface Cell { clip: Clip; f: Fighter; p: Puppet; cam: ArcRotateCamera; frame: number; label: HTMLDivElement; box: HTMLDivElement }
const cells: Cell[] = shown.map((clip, i) => {
  const x = (i % 6) * SPACING, z = Math.floor(i / 6) * SPACING;
  const p = new Puppet(scene, look, look.costumes[0]);
  p.root.position.set(x, 0, z);
  p.root.rotation.y = Math.PI / 2;                // facing +x, like P1 in the game
  const floor = MeshBuilder.CreateGround(`floor${i}`, { width: 3, height: 3 }, scene);
  floor.position.set(x, 0, z); floor.material = flat(scene, '#2a2622');
  // Each cell's camera only sees its own fighter and floor.
  const bit = 1 << (i % 28);
  for (const m of [...p.root.getChildMeshes(), floor]) m.layerMask = bit;
  const cam = new ArcRotateCamera(`cam${i}`, -Math.PI / 2 - 0.35, 1.45, 3.2, new Vector3(x, 0.8, z), scene);
  cam.layerMask = bit; cam.minZ = 0.05; cam.fov = 0.7;
  const label = document.createElement('div'); label.className = 'label';
  label.innerHTML = `<b>${clip.name}</b><br><span>${clip.sub}</span>`;
  const box = document.createElement('div'); box.className = 'cell';
  document.body.append(box, label);
  return { clip, f: createFighter(0, 0, KATANA, 0, 1), p, cam, frame: (i * 7) % clip.len, label, box };
});
scene.activeCameras = cells.map((c) => c.cam);

// Grid layout: as square as the window allows.
let cols = 1, rows = 1;
function layout(): void {
  const n = cells.length, W = window.innerWidth, H = window.innerHeight;
  let best = 0;
  for (let c = 1; c <= n; c++) {
    const r = Math.ceil(n / c), size = Math.min(W / c, H / r);
    if (size > best) { best = size; cols = c; rows = r; }
  }
  cells.forEach((c, i) => {
    const cx = i % cols, cy = Math.floor(i / cols);
    c.cam.viewport = new Viewport(cx / cols, 1 - (cy + 1) / rows, 1 / cols, 1 / rows);
    Object.assign(c.box.style, { left: `${(cx / cols) * W}px`, top: `${(cy / rows) * H}px`, width: `${W / cols}px`, height: `${H / rows}px` });
    Object.assign(c.label.style, { left: `${(cx / cols) * W + 4}px`, top: `${((cy + 1) / rows) * H - 36}px` });
  });
  engine.resize();
}
window.addEventListener('resize', layout);
layout();

// Orbit the cell under the pointer.
let drag: { cell: Cell; x: number; y: number } | null = null;
const cellAt = (x: number, y: number) => cells[Math.floor((y / window.innerHeight) * rows) * cols + Math.floor((x / window.innerWidth) * cols)];
canvas.addEventListener('pointerdown', (e) => { const c = cellAt(e.clientX, e.clientY); if (c) { drag = { cell: c, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.cell.cam.alpha -= (e.clientX - drag.x) * 0.01;
  drag.cell.cam.beta = Math.max(0.2, Math.min(2.9, drag.cell.cam.beta - (e.clientY - drag.y) * 0.01));
  drag.x = e.clientX; drag.y = e.clientY;
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { const c = cellAt(e.clientX, e.clientY); if (c) c.cam.radius = Math.max(0.8, Math.min(8, c.cam.radius * (1 + e.deltaY * 0.001))); e.preventDefault(); }, { passive: false });
canvas.addEventListener('dblclick', (e) => { const c = cellAt(e.clientX, e.clientY); if (c) { c.cam.alpha = -Math.PI / 2 - 0.35; c.cam.beta = 1.45; c.cam.radius = 3.2; } });

// Controls: pause and step, so a single frame can be inspected.
let paused = false, step = 0;
const bar = document.getElementById('bar')!;
const btn = (label: string, fn: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => fn(b); bar.appendChild(b); return b; };
btn('pause', (b) => { paused = !paused; b.classList.toggle('on', paused); });
btn('step ▸', () => { paused = true; step++; });
btn('0.25×', () => { slow = slow === 0.25 ? 1 : 0.25; });
let slow = 1;

engine.runRenderLoop(() => {
  const dt = engine.getDeltaTime() / 1000;
  const adv = paused ? step : dt * 60 * speed * slow;
  step = 0;
  for (const c of cells) {
    c.frame = (c.frame + adv) % c.clip.len;
    const { j, x = 0, y = 0, z = 0 } = c.clip.pose(c.f, c.frame);
    c.p.setJoints(j);
    const base = c.cam.target;
    c.p.root.position.set(base.x - x, y, base.z + z);   // x: distance moved backwards
  }
  scene.render();
});

import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Engine } from '@babylonjs/core/Engines/engine';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { LinesMesh, Mesh } from '@babylonjs/core';
import { ROSTER } from '../render/characters';
import type { CharacterLook } from '../render/puppet';
import { Puppet, guardPose } from '../render/puppet';
import { PS1, crtOverlay, flat, setupPs1 } from '../render/ps1';
import { BODY_CAPSULES } from '../sim/combat';
import { KATANA } from '../sim/data/katana';
import type { MoveDef, Stance, Vec3 } from '../sim/types';
import { ZONES } from '../sim/types';

// Character viewer: look at the candidate models, their stances, and (for the katana) the real
// sim attack data played back on the model, with the sim's hit capsules and blade drawn on top.

const canvas = document.getElementById('c') as HTMLCanvasElement;
const engine = new Engine(canvas, false, { stencil: false, preserveDrawingBuffer: false }, false);
const scene = new Scene(engine);
const BG = Color3.FromHexString('#17151a');
scene.clearColor = Color4.FromColor3(BG);
scene.fogMode = Scene.FOGMODE_LINEAR;
scene.fogColor = BG;
scene.fogStart = 6;
scene.fogEnd = 16;

const camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.35, 3.6, new Vector3(0, 1.0, 0), scene);
camera.lowerRadiusLimit = 1.5;
camera.upperRadiusLimit = 12;
camera.wheelDeltaPercentage = 0.02;
camera.minZ = 0.05;
camera.attachControl(canvas, true);

const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
hemi.diffuse = Color3.FromHexString('#c8c0b0');
hemi.groundColor = Color3.FromHexString('#2a2430');
hemi.intensity = 0.75;
const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, 0.6), scene);
sun.intensity = 0.8;

// A little dojo floor: dark boards with tatami-ish stripes.
const floor = MeshBuilder.CreateGround('floor', { width: 14, height: 8 }, scene);
floor.material = flat(scene, '#3a2c22');
for (let i = -6; i <= 6; i += 2) {
  const strip = MeshBuilder.CreateBox('strip', { width: 1.9, height: 0.01, depth: 7.8 }, scene);
  strip.position.set(i, 0.005, 0);
  strip.material = flat(scene, i % 4 === 0 ? '#6f6a46' : '#646040');
}

const reapplyPs1 = setupPs1(engine, camera);
const crt = crtOverlay(document.body);

// ------------------------------------------------------------------------------------------
// Fighters

interface Slot { look: CharacterLook; puppet: Puppet; debug: TransformNode; blade: LinesMesh | null }
const slots: Slot[] = ROSTER.map((look) => {
  const puppet = new Puppet(scene, look);
  const debug = new TransformNode('debug', scene);
  debug.parent = puppet.root;
  return { look, puppet, debug, blade: null };
});

// Sim hit capsules (unscaled: they are the truth the model should line up with).
const capMat = new StandardMaterial('capsule', scene);
capMat.diffuseColor = Color3.FromHexString('#3cff8a');
capMat.emissiveColor = Color3.FromHexString('#1b7a40');
capMat.wireframe = true;
const toV = (p: Vec3) => new Vector3(p.x, p.y, p.z);
for (const s of slots) {
  for (const z of ZONES) {
    const c = BODY_CAPSULES[z];
    const a = toV(c.a), b = toV(c.b);
    const len = Vector3.Distance(a, b);
    const cap: Mesh = MeshBuilder.CreateCapsule(`cap-${z}`, { radius: c.r, height: len + 2 * c.r, tessellation: 8, subdivisions: 1 }, scene);
    cap.material = capMat;
    cap.parent = s.debug;
    cap.position = a.add(b).scale(0.5);
    if (len > 1e-4) {
      const y = b.subtract(a).normalize();
      const x = Vector3.Cross(y, new Vector3(0, 0, 1)).normalize();
      cap.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(x, y, Vector3.Cross(x, y));
    }
  }
}

// ------------------------------------------------------------------------------------------
// State + UI

const state = {
  index: 0, stance: 'mid' as Stance, lineup: false, turntable: false, hitboxes: false,
  swing: null as { move: MoveDef; frame: number } | null, slowmo: false, moveIdx: 0,
};

function layout(): void {
  slots.forEach((s, i) => {
    const visible = state.lineup || i === state.index;
    s.puppet.root.setEnabled(visible);
    s.debug.setEnabled(visible && state.hitboxes);
    s.puppet.root.position.set(state.lineup ? (i - (slots.length - 1) / 2) * 1.3 : 0, 0, 0);
    s.puppet.root.rotation.y = state.lineup ? Math.PI : Math.PI / 2;   // lineup faces camera; solo faces right
  });
  camera.target.set(0, state.lineup ? 1.0 : 1.05, 0);
  camera.radius = state.lineup ? 7.5 : 3.6;
  if (!state.lineup) { camera.alpha = -Math.PI / 2; camera.beta = 1.35; }
  const look = slots[state.index]!.look;
  const el = (id: string) => document.getElementById(id)!;
  el('name').textContent = state.lineup ? 'Candidate roster' : look.name;
  el('title').textContent = state.lineup ? 'first-pass placeholder models' : look.title;
  el('weapon').textContent = state.lineup ? ROSTER.map((r) => r.weapon.name).join(' · ') : `Weapon: ${look.weapon.name}`;
  el('blurb').textContent = state.lineup ? 'Left to right: ' + ROSTER.map((r) => r.name).join(', ') + '.' : look.blurb;
  renderButtons();
}

const rosterEl = document.getElementById('roster')!;
const controlsEl = document.getElementById('controls')!;
function button(parent: HTMLElement, label: string, on: boolean, fn: () => void, title = ''): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = title;
  if (on) b.classList.add('on');
  b.onclick = () => { fn(); layout(); };
  parent.appendChild(b);
}
function sep(): void { const d = document.createElement('div'); d.className = 'sep'; controlsEl.appendChild(d); }

function renderButtons(): void {
  rosterEl.replaceChildren();
  ROSTER.forEach((r, i) => button(rosterEl, r.name.split(' ').pop()!, !state.lineup && i === state.index, () => { state.index = i; state.lineup = false; state.swing = null; }));
  button(rosterEl, 'All', state.lineup, () => { state.lineup = !state.lineup; });

  controlsEl.replaceChildren();
  for (const s of ['high', 'mid', 'low'] as const) button(controlsEl, s, state.stance === s, () => { state.stance = s; state.swing = null; }, 'W/S');
  sep();
  if (!state.lineup && slots[state.index]!.look.weapon.id === 'katana') {
    button(controlsEl, 'swing', false, startSwing, 'Space: play the next katana move from the sim data');
    button(controlsEl, 'slow-mo', state.slowmo, () => { state.slowmo = !state.slowmo; }, 'Q');
    sep();
  }
  button(controlsEl, 'PS1', PS1.enabled, () => { PS1.enabled = !PS1.enabled; reapplyPs1(); }, 'P');
  button(controlsEl, 'CRT', crt.style.display !== 'none', () => { crt.style.display = crt.style.display === 'none' ? '' : 'none'; }, 'C');
  button(controlsEl, 'hitboxes', state.hitboxes, () => { state.hitboxes = !state.hitboxes; }, 'H');
  button(controlsEl, 'turntable', state.turntable, () => { state.turntable = !state.turntable; }, 'T');
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = state.swing ? `${state.swing.move.id}` : 'drag to orbit · ←/→ character · W/S stance · Space swing';
  controlsEl.appendChild(hint);
}

function startSwing(): void {
  const moves = KATANA.moves.filter((m) => m.stance === state.stance);
  const move = moves[state.moveIdx++ % moves.length]!;
  state.swing = { move, frame: 0 };
}

window.addEventListener('keydown', (e) => {
  const k = e.code;
  if (k === 'ArrowRight' || k === 'KeyD') { state.index = (state.index + 1) % slots.length; state.lineup = false; state.swing = null; }
  else if (k === 'ArrowLeft' || k === 'KeyA') { state.index = (state.index + slots.length - 1) % slots.length; state.lineup = false; state.swing = null; }
  else if (k === 'ArrowUp' || k === 'KeyW') state.stance = state.stance === 'low' ? 'mid' : 'high';
  else if (k === 'ArrowDown' || k === 'KeyS') state.stance = state.stance === 'high' ? 'mid' : 'low';
  else if (k === 'Space') { e.preventDefault(); if (slots[state.index]!.look.weapon.id === 'katana') startSwing(); }
  else if (k === 'KeyQ') state.slowmo = !state.slowmo;
  else if (k === 'KeyP') { PS1.enabled = !PS1.enabled; reapplyPs1(); }
  else if (k === 'KeyC') crt.style.display = crt.style.display === 'none' ? '' : 'none';
  else if (k === 'KeyH') state.hitboxes = !state.hitboxes;
  else if (k === 'KeyT') state.turntable = !state.turntable;
  else if (k === 'KeyL') state.lineup = !state.lineup;
  else return;
  layout();
});

// ------------------------------------------------------------------------------------------
// Animation

const lerpV = (a: Vector3, b: Vector3, t: number) => Vector3.Lerp(a, b, t);
const ease = (t: number) => t * t * (3 - 2 * t);

/** Play a sim move on the model: wind up to `from`, sweep to `to` over the active frames, recover. */
function swingPose(slot: Slot, move: MoveDef, frame: number, t: number) {
  const guard = guardPose(slot.look, move.stance, t);
  const from = { hand: toV(move.from.base), dir: toV(move.from.tip).subtract(toV(move.from.base)) };
  const to = { hand: toV(move.to.base), dir: toV(move.to.tip).subtract(toV(move.to.base)) };
  const g = { hand: guard.handR, dir: guard.weaponDir };
  const end = move.startup + move.active + move.recovery;
  let hand: Vector3, dir: Vector3, active = false;
  if (frame < move.startup) {
    const u = ease(frame / move.startup);
    hand = lerpV(g.hand, from.hand, u); dir = lerpV(g.dir.normalizeToNew(), from.dir.normalizeToNew(), u);
  } else if (frame < move.startup + move.active) {
    const u = move.active <= 1 ? 0 : (frame - move.startup) / (move.active - 1);
    hand = lerpV(from.hand, to.hand, Math.min(1, u)); dir = lerpV(from.dir, to.dir, Math.min(1, u));
    active = true;
  } else {
    const u = ease((frame - move.startup - move.active) / move.recovery);
    hand = lerpV(to.hand, g.hand, u); dir = lerpV(to.dir.normalizeToNew(), g.dir.normalizeToNew(), u);
  }
  const lungeT = Math.min(1, frame / (move.startup + move.active));
  const back = frame > move.startup + move.active ? ease((frame - move.startup - move.active) / move.recovery) : 0;
  const lunge = move.lunge * lungeT * (1 - back);
  return { pose: { ...guard, handR: hand, weaponDir: dir }, active, lunge, done: frame >= end, hand, dir };
}

let time = 0;
scene.onBeforeRenderObservable.add(() => {
  const dt = engine.getDeltaTime() / 1000;
  time += dt;
  slots.forEach((s, i) => {
    if (!s.puppet.root.isEnabled()) return;
    s.blade?.dispose(); s.blade = null;
    if (state.swing && i === state.index && !state.lineup) {
      const sw = state.swing;
      sw.frame += dt * 60 * (state.slowmo ? 0.2 : 1);
      const r = swingPose(s, sw.move, sw.frame, time);
      s.puppet.setPose(r.pose);
      s.puppet.root.position.x = r.lunge;  // facing +x
      if (r.active && state.hitboxes) {
        // The sim's blade segment for this frame, drawn in red. The mesh blade should sit on it.
        const tip = r.hand.add(r.dir.normalizeToNew().scale(0.75));
        s.blade = MeshBuilder.CreateLines('simBlade', { points: [r.hand, tip] }, scene);
        s.blade.color = new Color3(1, 0.2, 0.2);
        s.blade.parent = s.puppet.root;
      }
      if (r.done) { state.swing = null; s.puppet.root.position.x = 0; renderButtons(); }
    } else {
      s.puppet.setPose(guardPose(s.look, state.stance, time + i));
    }
    if (state.turntable) s.puppet.root.rotation.y += dt * 0.6;
  });
});

// Shareable views, e.g. characters.html?c=benkei&stance=high&hitboxes=1 or ?lineup=1
const q = new URLSearchParams(location.search);
const qi = ROSTER.findIndex((r) => r.id === q.get('c'));
if (qi >= 0) state.index = qi;
if (['high', 'mid', 'low'].includes(q.get('stance') ?? '')) state.stance = q.get('stance') as Stance;
state.lineup = q.get('lineup') === '1';
state.hitboxes = q.get('hitboxes') === '1';
if (q.get('ps1') === '0') { PS1.enabled = false; reapplyPs1(); }
if (q.get('crt') === '0') crt.style.display = 'none';
if (q.get('ui') === '0') for (const id of ['info', 'controls']) document.getElementById(id)!.style.display = 'none';

layout();
engine.runRenderLoop(() => scene.render());

import { EXPRESSIONS, type Expression } from '../render/faces';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ROSTER } from '../render/characters';
import type { CharacterLook } from '../render/puppet';
import { HitboxOverlay, MODELS, Puppet, preloadLooks } from '../render/puppet';
import { PS1, flat } from '../render/ps1';
import { createScene } from '../render/setup';
import { loadModel } from '../render/models';
import { bladeSegment, jointsOf } from '../sim/combat';
import { WEAPONS } from '../sim/data/weapons';
import type { Fighter } from '../sim/fighter';
import { createFighter } from '../sim/fighter';
import { guardPose, partsOf, solvePose } from '../sim/skeleton';
import type { MoveDef, Stance, Seg, Vec3 } from '../sim/types';
import { v3 } from '../sim/types';

// Character viewer: look at the candidate models, costumes and stances. Katana characters are
// posed by a real sim fighter, so "swing" plays the actual sim move with its real hitboxes.

const canvas = document.getElementById('c') as HTMLCanvasElement;
const S = createScene(canvas);
const { engine, scene } = S;

const camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.35, 3.6, new Vector3(0, 1.0, 0), scene);
camera.lowerRadiusLimit = 0.25;   // close enough for face work
camera.upperRadiusLimit = 12;
camera.wheelDeltaPercentage = 0.02;
camera.minZ = 0.05;
camera.attachControl(canvas, true);
S.attach(camera);

const floor = MeshBuilder.CreateGround('floor', { width: 14, height: 8 }, scene);
floor.material = flat(scene, '#3a2c22');
floor.position.y = -0.04;   // well below the tatami strips: 5 mm apart they z-fought (dark patches) at the PS1 depth precision
for (let i = -6; i <= 6; i += 2) {
  const strip = MeshBuilder.CreateBox('strip', { width: 1.9, height: 0.01, depth: 7.8 }, scene);
  strip.position.set(i, 0.005, 0);
  strip.material = flat(scene, i % 4 === 0 ? '#6f6a46' : '#646040');
}

// ------------------------------------------------------------------------------------------

interface Slot { look: CharacterLook; costume: number; puppet: Puppet; hitboxes: HitboxOverlay; sim: Fighter | null }
function makeSlot(look: CharacterLook, costume: number): Slot {
  const puppet = new Puppet(scene, look, look.costumes[costume]);
  const hitboxes = new HitboxOverlay(scene, puppet.root);
  const wd = WEAPONS[look.weapon.id];
  const sim = wd ? createFighter(0, 0, wd, 0, 1) : null;
  // ?face=yell shows one expression (faces.ts); ?face=cycle steps through them all.
  const fq = new URLSearchParams(location.search).get('face');
  if (fq === 'cycle') { let k = 0; setInterval(() => puppet.setFace(EXPRESSIONS[k++ % EXPRESSIONS.length]!), 700); }
  else if (fq) setInterval(() => puppet.setFace(fq as Expression), 200);
  return { look, costume, puppet, hitboxes, sim };
}
if (new URLSearchParams(location.search).get('models') === 'v1') MODELS.enabled = false;
await preloadLooks(scene, ROSTER);
const slots: Slot[] = ROSTER.map((look) => makeSlot(look, 0));

const state = {
  index: 0, stance: 'mid' as Stance, lineup: false, turntable: false, hitboxes: false,
  swing: null as MoveDef | null, swingFrame: 0, slowmo: false, moveIdx: 0,
};

function setCostume(i: number, c: number): void {
  const old = slots[i]!;
  old.puppet.dispose();
  slots[i] = makeSlot(old.look, c);
}

function layout(): void {
  slots.forEach((s, i) => {
    const visible = state.lineup || i === state.index;
    s.puppet.root.setEnabled(visible);
    s.hitboxes.enabled = visible && state.hitboxes;
    s.puppet.root.position.set(state.lineup ? (i - (slots.length - 1) / 2) * 1.2 : 0, 0, 0);
    s.puppet.root.rotation.y = state.lineup ? Math.PI : Math.PI / 2;   // lineup faces camera; solo faces right
  });
  camera.target.set(0, state.lineup ? 1.0 : 1.05, 0);
  camera.radius = state.lineup ? 2.5 + slots.length * 0.95 : 3.6;
  if (!state.lineup) { camera.alpha = -Math.PI / 2; camera.beta = 1.35; }
  const s = slots[state.index]!;
  const el = (id: string) => document.getElementById(id)!;
  el('name').textContent = state.lineup ? 'Candidate roster' : s.look.name;
  el('title').textContent = state.lineup ? 'first-pass placeholder models' : `${s.look.title} · costume: ${s.look.costumes[s.costume]!.name}`;
  el('weapon').textContent = state.lineup ? ROSTER.map((r) => r.weapon.name).join(' · ') : `Weapon: ${s.look.weapon.name}`;
  el('blurb').textContent = state.lineup ? 'Left to right: ' + ROSTER.map((r) => r.name).join(', ') + '.' : s.look.blurb;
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
  const cur = slots[state.index]!;
  if (!state.lineup) {
    button(controlsEl, `costume ${cur.costume + 1}/${cur.look.costumes.length}`, false, () => setCostume(state.index, (cur.costume + 1) % cur.look.costumes.length), 'X: next costume');
    sep();
  }
  if (!state.lineup && cur.sim) {
    button(controlsEl, 'swing', false, startSwing, 'Space: play the next katana move from the sim data');
    button(controlsEl, 'slow-mo', state.slowmo, () => { state.slowmo = !state.slowmo; }, 'Q');
    sep();
  }
  button(controlsEl, 'PS1', PS1.enabled, () => S.togglePs1(), 'P');
  button(controlsEl, 'CRT', S.crt.enabled, () => S.toggleCrt(), 'C');
  button(controlsEl, 'hitboxes', state.hitboxes, () => { state.hitboxes = !state.hitboxes; }, 'H');
  button(controlsEl, 'turntable', state.turntable, () => { state.turntable = !state.turntable; }, 'T');
  button(controlsEl, 'copy view link', false, copyViewLink, 'V: copies a link to exactly this view (camera, pose, swing frame) to paste to Claude');
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.textContent = state.swing ? state.swing.id : 'drag to orbit · ←/→ character · W/S stance · X costume · Space swing';
  controlsEl.appendChild(hint);
}

/** A link that reopens exactly this view: character, costume, stance, camera, turntable angle, swing frame. */
function copyViewLink(): void {
  const cur = slots[state.index]!;
  const p = new URLSearchParams();
  p.set('c', ROSTER[state.index]!.id);
  if (cur.costume) p.set('costume', String(cur.costume + 1));
  p.set('stance', state.stance);
  p.set('alpha', camera.alpha.toFixed(3)); p.set('beta', camera.beta.toFixed(3));
  p.set('radius', camera.radius.toFixed(3)); p.set('ty', camera.target.y.toFixed(3));
  const rot = cur.puppet.root.rotation.y;
  if (Math.abs(rot) > 1e-3) p.set('rot', (rot % (Math.PI * 2)).toFixed(3));
  if (state.swing) { p.set('move', state.swing.id.split('.').slice(-2).join('.')); p.set('frame', String(Math.floor(state.swingFrame))); }
  if (state.hitboxes) p.set('hitboxes', '1');
  const url = `${location.origin}${location.pathname}?${p}`;
  void navigator.clipboard?.writeText(url).catch(() => {});
  history.replaceState(null, '', `?${p}`);
  const hint = controlsEl.querySelector('.hint');
  if (hint) hint.textContent = 'link copied (also in the address bar)';
}

function startSwing(): void {
  const moves = (slots[state.index]!.sim?.weapon.moves ?? []).filter((m) => m.stance === state.stance);
  if (!moves.length) return;
  state.swing = moves[state.moveIdx++ % moves.length]!;
  state.swingFrame = 0;
}

window.addEventListener('keydown', (e) => {
  const k = e.code;
  const cur = slots[state.index]!;
  if (k === 'ArrowRight' || k === 'KeyD') { state.index = (state.index + 1) % slots.length; state.lineup = false; state.swing = null; }
  else if (k === 'ArrowLeft' || k === 'KeyA') { state.index = (state.index + slots.length - 1) % slots.length; state.lineup = false; state.swing = null; }
  else if (k === 'ArrowUp' || k === 'KeyW') state.stance = state.stance === 'low' ? 'mid' : 'high';
  else if (k === 'ArrowDown' || k === 'KeyS') state.stance = state.stance === 'high' ? 'mid' : 'low';
  else if (k === 'KeyX') setCostume(state.index, (cur.costume + 1) % cur.look.costumes.length);
  else if (k === 'Space') { e.preventDefault(); if (cur.sim) startSwing(); }
  else if (k === 'KeyQ') state.slowmo = !state.slowmo;
  else if (k === 'KeyP') S.togglePs1();
  else if (k === 'KeyC') S.toggleCrt();
  else if (k === 'KeyH') state.hitboxes = !state.hitboxes;
  else if (k === 'KeyT') state.turntable = !state.turntable;
  else if (k === 'KeyL') state.lineup = !state.lineup;
  else if (k === 'KeyV') copyViewLink();
  else return;
  layout();
});

// ------------------------------------------------------------------------------------------

const toLocal = (f: Fighter, p: Vec3): Vec3 => v3(-(p.z - f.pos.z) * f.facing, p.y - f.pos.y, (p.x - f.pos.x) * f.facing);

// Dev: &move=mid.normal&frame=14 holds one frame of an attack (find clipping from any camera angle).
const fq = new URLSearchParams(location.search);
const freezeMove = slotsWeaponMove(fq.get('move'));
const freeze = freezeMove ? { move: freezeMove, frame: Number(fq.get('frame') ?? 0) } : null;
// Dev: &slide=N holds frame N of the slide (or &slide=play loops it).
const slideQ = fq.get('slide');
function slotsWeaponMove(id: string | null) {
  return id ? WEAPONS.katana!.moves.find((m) => m.id.endsWith(id)) ?? null : null;
}

let time = 0;
scene.onBeforeRenderObservable.add(() => {
  const dt = engine.getDeltaTime() / 1000;
  time += dt;
  slots.forEach((s, i) => {
    if (!s.puppet.root.isEnabled()) return;
    let joints, blade: Seg | null = null;
    if (s.sim) {
      const f = s.sim;
      f.stance = state.stance;
      if (slideQ !== null && i === state.index) {
        const n = slideQ === 'play' ? Math.floor(time * 60) % 50 : Number(slideQ);
        f.state = { t: 'slide', frame: n };
      } else if (freeze && i === state.index) {
        f.stance = freeze.move.stance;
        f.state = { t: 'attack', move: freeze.move, frame: freeze.frame, startTick: 0, hasHit: false };
      } else if (state.swing && i === state.index && !state.lineup) {
        state.swingFrame += dt * 60 * (state.slowmo ? 0.2 : 1);
        const m = state.swing;
        f.state = { t: 'attack', move: m, frame: Math.min(state.swingFrame, m.startup + m.active + m.recovery - 0.01), startTick: 0, hasHit: false };
        const sb = bladeSegment(f);
        blade = sb ? { a: toLocal(f, sb.a), b: toLocal(f, sb.b) } : null;
        if (state.swingFrame >= m.startup + m.active + m.recovery) { state.swing = null; renderButtons(); }
      } else f.state = { t: 'idle' };
      joints = jointsOf(f);
    } else {
      joints = solvePose(guardPose(s.look.weapon, state.stance), s.look.weapon.offHand);
    }
    s.puppet.setJoints(joints);
    s.puppet.model.position.y = Math.sin(time * 2.2 + i) * 0.006;           // breathing (visual only)
    s.hitboxes.update(partsOf(joints), blade);
    if (state.turntable) s.puppet.root.rotation.y += dt * 0.6;
  });
});

// Shareable views, e.g. characters.html?c=benkei&stance=high&hitboxes=1&costume=2 or ?lineup=1
const q = new URLSearchParams(location.search);
const qi = ROSTER.findIndex((r) => r.id === q.get('c'));
if (qi >= 0) state.index = qi;
const qc = Number(q.get('costume') ?? 1) - 1;
if (qc > 0 && qc < slots[state.index]!.look.costumes.length) setCostume(state.index, qc);
if (['high', 'mid', 'low'].includes(q.get('stance') ?? '')) state.stance = q.get('stance') as Stance;
if (q.get('rot')) { const r = Number(q.get('rot')); queueMicrotask(() => { slots[state.index]!.puppet.root.rotation.y = r; }); }
state.lineup = q.get('lineup') === '1';
state.hitboxes = q.get('hitboxes') === '1';
if (q.get('ps1') === '0') S.togglePs1(false);
if (q.get('crt') === '0') S.toggleCrt(false);
if (q.get('ui') === '0') for (const id of ['info', 'controls']) document.getElementById(id)!.style.display = 'none';

// Dev: ?axestest=1 checks that Blender exports land on the right game axes (see art/blender).
if (q.get('axestest')) {
  void loadModel(scene, `${import.meta.env.BASE_URL}models/axes-test.glb`).then((t) => {
    const m = t.parts.get('torso')!;
    console.log('KINDS ' + m.getVerticesDataKinds().join(','));
    const pos = m.getVerticesData('position')!, col = m.getVerticesData('color') ?? new Float32Array(pos.length / 3 * 4);
    const at = (axis: 0 | 1 | 2) => {
      let best = 0;
      for (let i = 0; i < pos.length / 3; i++) if (pos[i * 3 + axis]! > pos[best * 3 + axis]!) best = i;
      return { pos: [pos[best * 3]!, pos[best * 3 + 1]!, pos[best * 3 + 2]!].map((v) => +v.toFixed(2)), rgb: [col[best * 4]!, col[best * 4 + 1]!, col[best * 4 + 2]!].map((v) => +v.toFixed(2)) };
    };
    let lo = 0;
    for (let i = 0; i < pos.length / 3; i++) if (pos[i * 3 + 1]! < pos[lo * 3 + 1]!) lo = i;
    console.log('AXES ' + JSON.stringify({ maxX: at(0), maxY: at(1), maxZ: at(2), grey: col[lo * 4]!.toFixed(3) }));
  });
}

layout();
// Dev camera: &alpha=&beta=&radius=&ty= (radians, metres), e.g. a front close-up: alpha=0&beta=1.45&radius=0.9&ty=1.6
// ?face=... starts on a close-up of the face (the URL's own camera params still win).
if (q.get('affine') !== null) PS1.affine = Number(q.get('affine'));
if (q.get('face')) { camera.alpha = 0.2; camera.beta = 1.5; camera.radius = 0.7; camera.target.y = 1.6; }
for (const [k, set] of [['alpha', (v: number) => { camera.alpha = v; }], ['beta', (v: number) => { camera.beta = v; }], ['radius', (v: number) => { camera.radius = v; }], ['ty', (v: number) => { camera.target.y = v; }]] as const) {
  const v = q.get(k);
  if (v !== null) set(Number(v));
}
engine.runRenderLoop(() => scene.render());

// Dev: &hide=torso,pelvis hides model parts by name (see what is behind them).
const hide = (q.get('hide') ?? '').split(',').filter(Boolean);
if (hide.length) scene.onBeforeRenderObservable.add(() => {
  for (const m of scene.meshes) if (hide.some((h) => m.name.includes(h))) m.isVisible = false;
});

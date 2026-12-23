import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import '@babylonjs/core/Culling/ray';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { ROSTER } from '../render/characters';
import type { CharacterLook } from '../render/puppet';
import { Puppet, preloadLooks } from '../render/puppet';
import { createScene } from '../render/setup';
import type { Joints } from '../sim/skeleton';
import { LIMB, guardPose, solvePose } from '../sim/skeleton';

// Texture painter (paint.html): paint a character's atlas directly on the in-game model, or on the
// flat texture beside it. Save writes art/textures/<model>.png (finish.py then uses it as-is on every
// `npm run models`) and public/models/<model>.png (what the game loads), through the dev server.
// The model is the real Blender export, posed by the same IK as the game, so what you paint is what
// shows in a fight. Nothing here touches the sim.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (s: string) => { $('status').textContent = s; };

// ---- models on offer: every roster look with built models -----------------------------------
interface Entry { look: CharacterLook; costume: number; model: string }
const entries: Entry[] = [];
for (const look of ROSTER) for (const [ci, url] of Object.entries(look.models ?? {})) {
  entries.push({ look, costume: Number(ci), model: url.replace(/^models\//, '').replace(/\.glb$/, '') });
}
const q = new URLSearchParams(location.search);
const sel = $<HTMLSelectElement>('model');
for (const e of entries) sel.add(new Option(`${e.look.name} · ${e.look.costumes[e.costume]?.name ?? e.costume} (${e.model})`, e.model));
const entry = entries.find((e) => e.model === q.get('m')) ?? entries[0]!;
sel.value = entry.model;
sel.onchange = () => { if (!dirty || confirm('Discard unsaved paint?')) location.search = `?m=${sel.value}`; else sel.value = entry.model; };

// ---- scene ----------------------------------------------------------------------------------
const canvas = $<HTMLCanvasElement>('c');
const S = createScene(canvas);
const { engine, scene } = S;
S.toggleCrt(false);
const camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.45, 3.2, new Vector3(0, 0.95, 0), scene);
camera.lowerRadiusLimit = 0.2;
camera.upperRadiusLimit = 6;
camera.wheelDeltaPercentage = 0.03;
camera.minZ = 0.02;
camera.attachControl(canvas, true);
// Left button paints; right orbits, middle pans (Babylon: 0 left, 1 middle, 2 right).
const pointers = camera.inputs.attached.pointers as unknown as { buttons: number[]; useCtrlForPanning: boolean; _useCtrlForPanning?: boolean } | undefined;
if (pointers) pointers.buttons = [1, 2];
camera.panningSensibility = 2500;
let ps1Attached = false;

await preloadLooks(scene, [entry.look]);
const puppet = new Puppet(scene, entry.look, entry.look.costumes[entry.costume]);
puppet.root.rotation.y = Math.PI;   // facing the camera
puppet.setJoints(solvePose(guardPose(entry.look.weapon, 'mid'), entry.look.weapon.offHand));   // guard (see views below)

// ---- the atlas: a canvas, shown on the model through a DynamicTexture -----------------------
const img = new Image();
const atlasUrl = () => `${import.meta.env.BASE_URL}models/${entry.model}.png?t=${Date.now()}`;
img.src = atlasUrl();
await img.decode();
const W = img.naturalWidth, H = img.naturalHeight;
const tex = new DynamicTexture('paint', { width: W, height: H }, scene, false, Texture.NEAREST_SAMPLINGMODE);
tex.hasAlpha = false;
const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
// (The status line must never change the layout: the 3D view moving between hover and click put paint
// in the wrong place. paint.html draws it over the 3D view.)
ctx.imageSmoothingEnabled = false;
ctx.drawImage(img, 0, 0);
tex.update(false);   // the game loads the PNG with invertY = false; match it

// Every textured part gets a copy of its material with our texture (body and the brighter head).
const meshes = puppet.root.getChildMeshes(false).filter((m) => (m.material as StandardMaterial | null)?.diffuseTexture);
const mats = new Map<StandardMaterial, StandardMaterial>();
for (const m of meshes) {
  const src = m.material as StandardMaterial;
  let mine = mats.get(src);
  if (!mine) {
    mine = src.clone(`${src.name}-paint`);
    mine.diffuseTexture = tex;
    tex.level = src.diffuseTexture?.level ?? 1;
    mats.set(src, mine);
  }
  m.material = mine;
  m.isPickable = true;
}
const litEmissive = new Map([...mats.values()].map((m) => [m, m.emissiveColor.clone()]));
const partOf = (m: AbstractMesh) => m.name.replace(`${entry.look.id}-`, '');

// ---- the flat view ----------------------------------------------------------------------------
const flat = $<HTMLCanvasElement>('flat'), wire = $<HTMLCanvasElement>('wire'), cursor = $<HTMLCanvasElement>('cursor');
flat.width = W; flat.height = H;
const fctx = flat.getContext('2d')!;
const showFlat = () => fctx.drawImage(ctx.canvas, 0, 0);
showFlat();
// UV lines at a higher resolution than the texture so they stay thin.
const WS = 1088;
wire.width = wire.height = WS; cursor.width = cursor.height = WS;
{
  const w = wire.getContext('2d')!;
  w.strokeStyle = 'rgba(255, 0, 255, 0.55)';
  w.lineWidth = 1;
  const seen = new Set<unknown>();
  for (const m of meshes) {
    const g = m.getVerticesData(VertexBuffer.UVKind), ix = m.getIndices();
    if (!g || !ix || seen.has(g)) continue;
    seen.add(g);
    w.beginPath();
    for (let i = 0; i < ix.length; i += 3) {
      const p = [ix[i]!, ix[i + 1]!, ix[i + 2]!].map((k) => [g[k * 2]! * WS, g[k * 2 + 1]! * WS] as const);
      const area = (p[1]![0] - p[0]![0]) * (p[2]![1] - p[0]![1]) - (p[2]![0] - p[0]![0]) * (p[1]![1] - p[0]![1]);
      if (Math.abs(area) < 0.5) continue;   // plain-colour faces sharing one texel
      w.moveTo(p[0]![0], p[0]![1]); w.lineTo(p[1]![0], p[1]![1]); w.lineTo(p[2]![0], p[2]![1]); w.closePath();
    }
    w.stroke();
  }
}

// ---- painting ---------------------------------------------------------------------------------
let size = 1, color = '#a87b56', picking = false, dirty = false;
const undo: ImageData[] = [], redo: ImageData[] = [];
const snapshot = () => ctx.getImageData(0, 0, W, H);
const commit = () => { tex.update(false); showFlat(); };
function beginStroke(): void { undo.push(snapshot()); if (undo.length > 60) undo.shift(); redo.length = 0; }
function dab(x: number, y: number): void {
  ctx.fillStyle = color;
  const r = Math.floor((size - 1) / 2);
  ctx.fillRect(Math.floor(x) - r, Math.floor(y) - r, size, size);
  dirty = true;
}
let last: [number, number] | null = null;
function strokeTo(x: number, y: number): void {
  // Fill the gap between pointer events so fast strokes stay continuous (only within one island:
  // a jump of more than a few texels is a seam or another part, not a stroke).
  if (last && Math.hypot(x - last[0], y - last[1]) < 12) {
    const n = Math.ceil(Math.hypot(x - last[0], y - last[1]));
    for (let i = 1; i <= n; i++) dab(last[0] + (x - last[0]) * i / n, last[1] + (y - last[1]) * i / n);
  } else dab(x, y);
  last = [x, y];
  commit();
}
function pickColor(x: number, y: number): void {
  const d = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
  setColor('#' + [d[0]!, d[1]!, d[2]!].map((v) => v.toString(16).padStart(2, '0')).join(''));
  setPicking(false);
}

/** Texel under a screen point on the model, or null. plain: the face there has no texture of its own
 * (flat vertex colour; all such faces share one texel, so painting it would tint every plain part). */
function texelAt(px: number, py: number): { x: number; y: number; part: string; plain: boolean } | null {
  const hit = scene.pick(px, py, (m) => meshes.includes(m));
  const uv = hit?.hit ? hit.getTextureCoordinates() : null;
  const mesh = hit?.pickedMesh;
  if (!uv || !mesh) return null;
  const g = mesh.getVerticesData(VertexBuffer.UVKind), ix = mesh.getIndices();
  let plain = false;
  if (g && ix && hit.faceId >= 0) {
    const t = [ix[hit.faceId * 3]!, ix[hit.faceId * 3 + 1]!, ix[hit.faceId * 3 + 2]!].map((k) => [g[k * 2]! * W, g[k * 2 + 1]! * H]);
    const area = (t[1]![0]! - t[0]![0]!) * (t[2]![1]! - t[0]![1]!) - (t[2]![0]! - t[0]![0]!) * (t[1]![1]! - t[0]![1]!);
    plain = Math.abs(area) < 0.5;
  }
  return { x: uv.x * W, y: uv.y * H, part: partOf(mesh), plain };
}
function showCursor(x: number | null, y = 0): void {
  const c = cursor.getContext('2d')!;
  c.clearRect(0, 0, WS, WS);
  if (x === null) return;
  const k = WS / W, r = Math.floor((size - 1) / 2);
  c.strokeStyle = '#fff'; c.lineWidth = 2;
  c.strokeRect((Math.floor(x) - r) * k - 1, (Math.floor(y) - r) * k - 1, size * k + 2, size * k + 2);
}

let painting = false;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.shiftKey) return;
  const t = texelAt(e.offsetX, e.offsetY);
  if (!t) return;
  if (picking || e.altKey) { pickColor(t.x, t.y); return; }
  if (t.plain) { status(`${t.part}: flat colour here, no texture to paint (set in art/blender/characters.py)`); return; }
  painting = true; last = null; beginStroke(); strokeTo(t.x, t.y);
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const t = texelAt(e.offsetX, e.offsetY);
  showCursor(t && !t.plain ? t.x : null, t?.y);
  canvas.style.cursor = t?.plain ? 'not-allowed' : 'crosshair';
  if (t) status(t.plain ? `${t.part}: flat colour (not painted in the texture)` : `${entry.model} · ${t.part} · texel ${Math.floor(t.x)}, ${Math.floor(t.y)}${dirty ? ' · unsaved' : ''}`);
  if (painting) { if (t && !t.plain) strokeTo(t.x, t.y); else last = null; }
});
const endStroke = () => { painting = false; last = null; };
canvas.addEventListener('pointerup', endStroke);
canvas.addEventListener('pointerleave', () => showCursor(null));

const flatXY = (e: PointerEvent) => { const r = flat.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H] as const; };
flat.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const [x, y] = flatXY(e);
  if (picking || e.altKey) { pickColor(x, y); return; }
  painting = true; last = null; beginStroke(); strokeTo(x, y);
  flat.setPointerCapture(e.pointerId);
});
flat.addEventListener('pointermove', (e) => { const [x, y] = flatXY(e); showCursor(x, y); if (painting) strokeTo(x, y); });
flat.addEventListener('pointerup', endStroke);
flat.addEventListener('pointerleave', () => showCursor(null));

function doUndo(from: ImageData[], to: ImageData[]): void {
  const d = from.pop();
  if (!d) return;
  to.push(snapshot());
  ctx.putImageData(d, 0, 0);
  dirty = true;
  commit();
}

// ---- toolbar ----------------------------------------------------------------------------------
const sizeBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-size]')];
for (const b of sizeBtns) b.onclick = () => { size = Number(b.dataset.size); sizeBtns.forEach((x) => x.classList.toggle('on', x === b)); };
const currentInput = $<HTMLInputElement>('current');
function setColor(c: string): void {
  color = c; currentInput.value = c;
  for (const d of document.querySelectorAll<HTMLElement>('#palette div')) d.classList.toggle('on', d.dataset.c === c);
}
currentInput.oninput = () => setColor(currentInput.value);
function setPicking(on: boolean): void { picking = on; $('pick').classList.toggle('on', on); }
$('pick').onclick = () => setPicking(!picking);
$('undo').onclick = () => doUndo(undo, redo);
$('redo').onclick = () => doUndo(redo, undo);
const toggle = (id: string, fn: (on: boolean) => void, start = false) => {
  let on = start;
  const b = $(id);
  b.onclick = () => { on = !on; b.classList.toggle('on', on); fn(on); };
};
const show = (match: (part: string) => boolean, visible: boolean) => { for (const m of meshes) if (match(partOf(m))) m.isVisible = visible; };
toggle('arms', (on) => show((p) => /^(upperArm|foreArm)/.test(p), !on));
toggle('weapon', (on) => show((p) => p === 'weapon', !on));
toggle('lit', (on) => {
  for (const [m, e] of litEmissive) {
    m.disableLighting = !on;
    m.emissiveColor = on ? e : Color3.White();
    if (m.emissiveFresnelParameters) m.emissiveFresnelParameters.isEnabled = on;   // the rim light
  }
}, true);
toggle('ps1', (on) => {
  if (!ps1Attached) { S.attach(camera); ps1Attached = true; }
  S.togglePs1(on);
});
toggle('wireBtn', (on) => { wire.style.display = on ? '' : 'none'; }, true);

function pngData(): string { return ctx.canvas instanceof HTMLCanvasElement ? ctx.canvas.toDataURL('image/png') : ''; }
// Candidates (dev server): Save adds one; picking one loads it; Use in game makes it live.
const cands = $<HTMLSelectElement>('cands');
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
async function api(path: string, body?: string): Promise<Response> {
  const r = await fetch(`/__paint/${path}`, { method: body === undefined ? 'GET' : 'POST', body });
  if (!r.ok) throw new Error(await r.text());
  return r;
}
async function refreshCands(select?: string): Promise<void> {
  try {
    const { candidates } = (await (await api(`list?model=${entry.model}`)).json()) as { candidates: { name: string; live: boolean }[] };
    cands.length = 0;
    cands.add(new Option(candidates.length ? '— candidates —' : '(no candidates yet)', ''));
    for (const c of candidates) cands.add(new Option(`${c.live ? '● ' : ''}${c.name}`, c.name));
    cands.value = select ?? '';
  } catch { cands.length = 0; cands.add(new Option('(dev server only)', '')); }
}
async function save(): Promise<void> {
  const name = prompt('Name this candidate (letters, digits, - and _):', stamp())?.trim();
  if (!name) return;
  if (!/^[\w-]{1,60}$/.test(name) || name === 'generated') { status('names: letters, digits, - and _ only (not "generated")'); return; }
  try {
    await api(`save?model=${entry.model}&name=${name}`, pngData());
    dirty = false;
    status(`saved candidate ${name} (the game is unchanged until Use in game)`);
    await refreshCands(name);
  } catch (err) { status(`save needs the dev server (npm run dev); Download works anywhere. ${String(err).slice(0, 60)}`); }
}
async function loadInto(url: string): Promise<void> {
  const im = new Image(); im.src = url; await im.decode();
  beginStroke(); ctx.clearRect(0, 0, W, H); ctx.drawImage(im, 0, 0); commit();
}
cands.onchange = async () => {
  const name = cands.value;
  if (!name) return;
  if (dirty && !confirm('Load this candidate over your unsaved paint? (Undo brings it back.)')) return;
  await loadInto(`/art/textures/candidates/${entry.model}/${name}.png?t=${Date.now()}`);
  dirty = false;
  status(`loaded candidate ${name}`);
};
$('save').onclick = () => void save();
$('use').onclick = async () => {
  const name = cands.value;
  if (!name) { status('pick a saved candidate first (Save makes one)'); return; }
  try { await api(`use?model=${entry.model}&name=${name}`, ''); status(`${name} is now the game's texture (refresh the game to see it)`); await refreshCands(name); }
  catch (err) { status(String(err).slice(0, 100)); }
};
$('default').onclick = async () => {
  if (!confirm('Go back to the generated texture in the game? Your candidates are kept.')) return;
  try {
    await api(`default?model=${entry.model}`, '');
    await loadInto(atlasUrl()); dirty = false;
    status('the game uses the generated texture again (npm run models regenerates it too)');
    await refreshCands();
  } catch (err) { status(String(err).slice(0, 100)); }
};
$('download').onclick = () => { const a = document.createElement('a'); a.href = pngData(); a.download = `${entry.model}-${stamp()}.png`; a.click(); };
void refreshCands();
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); doUndo(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doUndo(redo, undo); }
  else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); void save(); }
  else if (k === 'i') setPicking(!picking);
  else if (k === '[' || k === ']') { const i = sizeBtns.findIndex((b) => b.classList.contains('on')); sizeBtns[Math.max(0, Math.min(sizeBtns.length - 1, i + (k === ']' ? 1 : -1)))]!.click(); }
});

// ---- views, A-pose and onion skin ---------------------------------------------------------------
// Flat views use an orthographic camera, so the reference drawing (an orthographic turnaround) can be
// laid over the model exactly. The guard pose only lines up at the head; A-pose lines up the body.
const guard = solvePose(guardPose(entry.look.weapon, 'mid'), entry.look.weapon.offHand);
function aPose(): Joints {
  const v = (x: number, y: number, z: number) => ({ x, y, z });
  const hips = v(0, 0.92, 0), neck = v(0, 0.92 + LIMB.torso, 0), head = v(0, neck.y + 0.17, 0);
  const arm = (s: number) => {
    const sh = v(s * LIMB.shoulder, neck.y - 0.07, 0), d = [s * 0.3, -0.95], n = Math.sqrt(d[0]! * d[0]! + d[1]! * d[1]!);
    const el = v(sh.x + d[0]! / n * LIMB.upperArm, sh.y + d[1]! / n * LIMB.upperArm, 0);
    return [sh, el, v(el.x + d[0]! / n * LIMB.foreArm, el.y + d[1]! / n * LIMB.foreArm, 0)] as const;
  };
  const leg = (s: number) => {
    const hp = v(s * LIMB.hip, hips.y - 0.04, 0);
    return [hp, v(hp.x + s * 0.013, hp.y - LIMB.thigh, 0), v(hp.x + s * 0.026, hp.y - LIMB.thigh - LIMB.shin, 0)] as const;
  };
  const [shoulderR, elbowR, handR] = arm(1), [shoulderL, elbowL, handL] = arm(-1);
  const [hipR, kneeR, footR] = leg(1), [hipL, kneeL, footL] = leg(-1);
  return { hips, neck, head, shoulderL, elbowL, handL, shoulderR, elbowR, handR, hipL, kneeL, footL, hipR, kneeR, footR,
    dir: v(0.3, -0.95, 0.1), grip: handR, chest: v(0, 0, 1), pelvisFwd: v(0, 0, 1) };
}
let posed: 'guard' | 'apose' = 'guard';
toggle('apose', (on) => { posed = on ? 'apose' : 'guard'; puppet.setJoints(on ? aPose() : guard); });

type View = 'front' | 'side' | 'back' | 'free';
let view: View = 'free';
// Camera angles: the model faces the camera at alpha -PI/2; the side view shows his left side, as the
// turnaround does (worked out by laying the side drawing over the model).
const ALPHA: Record<Exclude<View, 'free'>, number> = { front: -Math.PI / 2, side: 0, back: Math.PI / 2 };
const viewBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
function setView(v: View): void {
  view = v;
  viewBtns.forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  if (v === 'free') { camera.mode = ArcRotateCamera.PERSPECTIVE_CAMERA; return; }
  camera.mode = ArcRotateCamera.ORTHOGRAPHIC_CAMERA;
  camera.alpha = ALPHA[v]; camera.beta = Math.PI / 2;
  void loadOnion();
}
for (const b of viewBtns) b.onclick = () => setView(b.dataset.view as View);

const onionImg = $<HTMLImageElement>('onionImg');
let onionOn = false, onionFlip = false;
const nudge = { x: 0, y: 0, k: 1 };
/** The reference figure's crown, chin and feet rows and its head's centre column, found by scanning for non-white pixels. */
let refFit: { crown: number; chin: number; feet: number; cx: number; w: number; h: number } | null = null;
let onionSrc = '';
async function loadOnion(): Promise<void> {
  if (view === 'free') return;
  const names = [...$<HTMLSelectElement>('refs').options].map((o) => o.value);
  const name = names.find((n) => new RegExp(`^ps1-.*-${view}\\.png$`).test(n));
  const src = name ? `/reference/${entry.look.id}/${name}` : refImg.src;
  if (!src || src === onionSrc) return;
  onionSrc = src;
  const im = new Image(); im.src = src; await im.decode();
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const ink = (x: number, y: number) => { const i = (y * c.width + x) * 4; return d[i]! + d[i + 1]! + d[i + 2]! < 690; };
  let crown = -1, feet = -1;
  for (let y = 0; y < c.height && crown < 0; y++) for (let x = 0; x < c.width; x++) if (ink(x, y)) { crown = y; break; }
  for (let y = c.height - 1; y >= 0 && feet < 0; y--) for (let x = 0; x < c.width; x++) if (ink(x, y)) { feet = y; break; }
  const chin = crown + (feet - crown) * 0.135;   // PS1 heroic proportions: about 7.4 heads tall
  let sx = 0, n = 0;
  for (let y = Math.round(crown + (chin - crown) * 0.4); y < chin; y++) for (let x = 0; x < c.width; x++) if (ink(x, y)) { sx += x; n++; }
  refFit = { crown, chin, feet, cx: n ? sx / n : c.width / 2, w: c.width, h: c.height };
  onionImg.src = src;
}
const headMesh = meshes.find((m) => partOf(m) === 'head');
function worldToScreen(p: Vector3): Vector3 {
  const vp = camera.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight());
  const r = Vector3.Project(p, Matrix.IdentityReadOnly, scene.getTransformMatrix(), vp);
  const k = canvas.clientWidth / engine.getRenderWidth();
  return new Vector3(r.x * k, r.y * k, r.z);
}
function placeOnion(): void {
  const on = onionOn && view !== 'free' && !!refFit && !!headMesh;
  onionImg.style.display = on ? 'block' : 'none';
  if (!on || !refFit || !headMesh) return;
  // Fit: A-pose matches crown and feet; the guard pose (knees bent) matches the head only.
  const hb = headMesh.getBoundingInfo().boundingBox;
  let top: Vector3, bottom: Vector3, refTop: number, refBottom: number;
  if (posed === 'apose') {
    let lo = Infinity;
    for (const m of meshes) if (m.isVisible) lo = Math.min(lo, m.getBoundingInfo().boundingBox.minimumWorld.y);
    top = worldToScreen(new Vector3(hb.centerWorld.x, hb.maximumWorld.y, hb.centerWorld.z));
    bottom = worldToScreen(new Vector3(hb.centerWorld.x, lo, hb.centerWorld.z));
    refTop = refFit.crown; refBottom = refFit.feet;
  } else {
    top = worldToScreen(new Vector3(hb.centerWorld.x, hb.maximumWorld.y, hb.centerWorld.z));
    bottom = worldToScreen(new Vector3(hb.centerWorld.x, hb.minimumWorld.y, hb.centerWorld.z));
    refTop = refFit.crown; refBottom = refFit.chin;
  }
  const k = (bottom.y - top.y) / (refBottom - refTop) * nudge.k;
  const cx = view === 'side' ? (onionFlip ? refFit.w - refFit.cx : refFit.cx) : (onionFlip ? refFit.w - refFit.cx : refFit.cx);
  const x = top.x - cx * k + nudge.x, y = top.y - refTop * k + nudge.y;
  onionImg.style.width = `${refFit.w}px`; onionImg.style.height = `${refFit.h}px`;
  onionImg.style.opacity = $<HTMLInputElement>('onionAlpha').value;
  onionImg.style.transform = onionFlip ? `translate(${x + refFit.w * k}px, ${y}px) scale(${-k}, ${k})` : `translate(${x}px, ${y}px) scale(${k})`;
}
toggle('onion', (on) => { onionOn = on; if (on && view === 'free') setView('front'); void loadOnion(); });
toggle('onionFlip', (on) => { onionFlip = on; });
scene.onBeforeRenderObservable.add(() => {
  if (camera.mode === ArcRotateCamera.ORTHOGRAPHIC_CAMERA) {
    const half = camera.radius * 0.42, a = engine.getRenderWidth() / engine.getRenderHeight();
    camera.orthoTop = half; camera.orthoBottom = -half; camera.orthoLeft = -half * a; camera.orthoRight = half * a;
  }
});
scene.onAfterRenderObservable.add(placeOnion);
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  const k = e.key;
  if (k === 'o' || k === 'O') { $('onion').click(); return; }
  if (k === 'f' || k === 'F') { setView('front'); return; }
  if (!onionOn) return;
  const step = e.shiftKey ? 10 : 1;
  if (k === 'ArrowLeft') nudge.x -= step; else if (k === 'ArrowRight') nudge.x += step;
  else if (k === 'ArrowUp') nudge.y -= step; else if (k === 'ArrowDown') nudge.y += step;
  else if (k === '+' || k === '=') nudge.k *= 1.01; else if (k === '-') nudge.k /= 1.01;
  else if (k === '0') { nudge.x = nudge.y = 0; nudge.k = 1; }
  else return;
  e.preventDefault();
});

// ---- palette: the texture's own colours, most used first --------------------------------------
{
  const d = ctx.getImageData(0, 0, W, H).data, count = new Map<string, number>();
  for (let i = 0; i < d.length; i += 4) {
    const c = '#' + [d[i]!, d[i + 1]!, d[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('');
    count.set(c, (count.get(c) ?? 0) + 1);
  }
  const pal = $('palette');
  for (const [c] of [...count].sort((a, b) => b[1] - a[1]).slice(0, 64)) {
    const el = document.createElement('div');
    el.style.background = c; el.dataset.c = c; el.title = c;
    el.onclick = () => setColor(c);
    pal.append(el);
  }
}

// ---- reference images: reference/<id>/ (dev server only; never in the build) ------------------
const refImg = $<HTMLImageElement>('refImg');
$<HTMLInputElement>('refFile').onchange = (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) refImg.src = URL.createObjectURL(f);
};
try {
  const r = await fetch(`/__paint/refs?id=${entry.look.id}`);
  if (r.ok) {
    const names = (await r.json()) as string[];
    const box = $<HTMLSelectElement>('refs');
    for (const n of names) box.add(new Option(n, n));
    box.onchange = () => { refImg.src = `/reference/${entry.look.id}/${box.value}`; };   // the onion takes ps1-*-<view>.png
    box.value = names.find((n) => /^ps1-.*-front/.test(n)) ?? names[0] ?? '';
    if (box.value) box.onchange(new Event('change'));
  }
} catch { /* static build: pick a file instead */ }

status(`${entry.model}: ${W}×${H} texture. Paint away.`);
(window as unknown as { __paint: unknown }).__paint = { ctx, tex, texelAt, commit };
engine.runRenderLoop(() => scene.render());
addEventListener('resize', () => engine.resize());

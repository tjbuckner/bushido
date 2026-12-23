import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import '@babylonjs/core/Culling/ray';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { ROSTER } from '../render/characters';
import type { CharacterLook } from '../render/puppet';
import { Puppet, preloadLooks } from '../render/puppet';
import { createScene } from '../render/setup';
import { guardPose, solvePose } from '../sim/skeleton';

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
puppet.setJoints(solvePose(guardPose(entry.look.weapon, 'mid'), entry.look.weapon.offHand));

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
// in the wrong place. paint.html keeps the toolbar on one line.)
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
async function save(): Promise<void> {
  status('saving…');
  try {
    const r = await fetch(`/__paint/save?model=${encodeURIComponent(entry.model)}`, { method: 'POST', body: pngData() });
    if (!r.ok) throw new Error(await r.text());
    dirty = false;
    status(`saved art/textures/${entry.model}.png + public/models/${entry.model}.png`);
  } catch (err) {
    status(`save needs the dev server (npm run dev); use Download instead. ${String(err).slice(0, 80)}`);
  }
}
$('save').onclick = () => void save();
$('download').onclick = () => { const a = document.createElement('a'); a.href = pngData(); a.download = `${entry.model}.png`; a.click(); };
$('revert').onclick = async () => {
  if (dirty && !confirm('Throw away unsaved paint?')) return;
  const fresh = new Image(); fresh.src = atlasUrl(); await fresh.decode();
  beginStroke(); ctx.clearRect(0, 0, W, H); ctx.drawImage(fresh, 0, 0); commit(); dirty = false; status('reverted to the saved texture');
};
window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); doUndo(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doUndo(redo, undo); }
  else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); void save(); }
  else if (k === 'i') setPicking(!picking);
  else if (k === '[' || k === ']') { const i = sizeBtns.findIndex((b) => b.classList.contains('on')); sizeBtns[Math.max(0, Math.min(sizeBtns.length - 1, i + (k === ']' ? 1 : -1)))]!.click(); }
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
    box.onchange = () => { refImg.src = `/reference/${entry.look.id}/${box.value}`; };
    box.value = names.find((n) => /^ps1-.*-front/.test(n)) ?? names[0] ?? '';
    if (box.value) box.onchange(new Event('change'));
  }
} catch { /* static build: pick a file instead */ }

status(`${entry.model}: ${W}×${H} texture. Paint away.`);
(window as unknown as { __paint: unknown }).__paint = { ctx, tex, texelAt, commit };
engine.runRenderLoop(() => scene.render());
addEventListener('resize', () => engine.resize());

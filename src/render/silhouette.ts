import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { AbstractMesh, Mesh, Scene, TransformNode } from '@babylonjs/core';
import { Ps1VertexSnap } from './ps1';
import type { Env } from './stages';

/**
 * Silhouette variant of any stage (owner, 2026-12-23; after Donkey Kong Country: Tropical Freeze's
 * silhouette levels and samurai-at-sunset poster art). The stage's own scenery is kept, but every mesh is
 * repainted in ONE colour family by how far back it stands: black-ish at the fighting line, then flat
 * layers getting paler toward the glow on the horizon (aerial perspective). A new sky goes behind it: a
 * banded gradient and a big sun or moon. The fighters become the nearest tone (main.ts / Puppet.setSilhouette).
 *
 * Depth is per vertex (world z), stepped into a few flat tones, so a long object (the ground, a merged row
 * of stalks) fades with distance while small props each read as one flat shape.
 * In the B&W film look the post filter turns all this to greys; it still reads because the tones are
 * ordered by brightness.
 */
export interface SilPalette {
  /** Sky gradient, top to horizon. */
  sky: [string, string, string];
  /** Big disc behind the fight: colour, radius (m), centre x / y (m above the horizon line). */
  glow?: { color: string; r: number; x: number; y: number; halo?: string };
  /** Tone at the fighting line (the fighters, the ground under them) and the farthest layer. */
  near: string;
  far: string;
  /** The tone ramp runs from z0 (still `near`) to z1 (`far`), in `steps` flat layers. */
  z0: number;
  z1: number;
  steps: number;
  /** Lit things that glow in the dark (lanterns, backlit shoji). */
  light?: string;
  /** Backlit shoji paper: uneven panes and the shadows of bamboo and a pine outside (mid-tones), not one flat colour. */
  paper?: { shade: string; deep: string };
  /** Indoors: no glowing horizon under the sky (it showed below the dojo floor's front edge). */
  indoor?: boolean;
}

/** The sky's own meshes, replaced by the silhouette sky. */
const SKY = new Set(['sun', 'dusk-sky', 'dusk-sun', 'dusk-cloud', 'beach-sky']);
/** Light sources: painted `light`. The dojo's shoji wall is backlit paper. */
const LIGHTS = new Set(['toro-light', 'lantern', 'wall', 'chochin', 'rain-window']);
/** Things that keep their own look (blood in the puddles, decal shadows). */
const KEEP = new Set(['rain-bloom', 'faller-shadow']);
/** Reflect the sky: puddles, the river. */
const MIRRORS = new Set(['rain-puddle', 'river', 'beach-sea', 'beach-swash']);
/** Falling weather reads as light specks against the dark (snow) rather than dark ones. */
const PALE = new Set(['flake', 'beach-foam', 'petal', 'petal-half']);   // petals: near-black specks read as flies in the sky

export const SIL_PALETTES: Record<string, SilPalette> = {
  // Busted Bayou teal: mint haze, deep green-black near.
  bamboo: { sky: ['#5f9f8c', '#a9d6c2', '#e2f3e6'], glow: { color: '#f4fbef', r: 5, x: 4, y: 6, halo: '#cdeadb' },
    near: '#071712', far: '#8cc4ad', z0: 1.0, z1: 18, steps: 5 },
  // Orange-gold sunset, a huge pale sun, plum-brown silhouettes.
  dusk: { sky: ['#c24a14', '#ee7a2e', '#ffd77a'], glow: { color: '#fff0b8', r: 9, x: -3, y: 3.2, halo: '#ffc86a' },
    near: '#1c0706', far: '#d0612e', z0: 1.2, z1: 40, steps: 5 },
  // Night snow: blue-violet, a white moon; the snow falls pale.
  snow: { sky: ['#1c2547', '#4c5d92', '#a9b8e0'], glow: { color: '#f3f6ff', r: 3.4, x: 5, y: 9, halo: '#c9d4f2' },
    near: '#060914', far: '#6b7cae', z0: 1.0, z1: 22, steps: 5 },

  // Ganryū Island: dawn teal and pink, a pale sun on the sea.
  beach: { sky: ['#2f6a78', '#d89ab8', '#fff0d6'], glow: { color: '#fff6dc', r: 4.5, x: -8, y: 2.6, halo: '#f8d8c0' },
    near: '#08141a', far: '#7aa0a4', z0: 1.0, z1: 30, steps: 5 },
  // Rain: grey-violet, no sun; the lanterns are the only warm light.
  rain: { sky: ['#3d3a54', '#706b8c', '#aba6c2'], near: '#0a0911', far: '#77718f', z0: 1.0, z1: 30, steps: 5, light: '#ffb45a' },
  // Dojo: dark hall against the backlit shoji, warm amber paper.
  // Dojo: a dark hall against backlit shoji; the floor catches the light near the wall (far tone), so the
  // pillars and props there read a step lighter than the fighters.
  dojo: { sky: ['#2a1608', '#6a3a12', '#c27a2e'], near: '#120904', far: '#5a3216', z0: 0.6, z1: 2.7, steps: 4, light: '#f2c272', indoor: true,
    paper: { shade: '#cf9346', deep: '#9c5e28' } },
};

const hex = (c: string) => Color3.FromHexString(c);

export function silhouetteEnv(p: SilPalette): Env {
  // Unlit materials ignore the lights; fog off (the tones already are the aerial perspective).
  // The clear colour shows only past the scenery's edges (below the dojo floor's front edge): the darkest tone.
  return { clear: p.near, fogStart: 900, fogEnd: 1000, hemi: 0.4, sun: 0.3, ground: p.near };
}

/** Repaint a built stage; returns a per-frame hook that catches meshes the stage adds later (cut bamboo). */
export function applySilhouette(scene: Scene, root: TransformNode, p: SilPalette): () => void {
  const near = hex(p.near), far = hex(p.far);
  const done = new WeakSet<AbstractMesh>();
  const mats = new Map<string, StandardMaterial>();
  const mat = (key: string, make: (m: StandardMaterial) => void) => {
    let m = mats.get(key);
    if (!m) {
      m = new StandardMaterial(`sil-${key}`, scene);
      m.disableLighting = true; m.fogEnabled = false; m.specularColor = Color3.Black();
      // Unlit: the colour lives in emissive (vertex / instance colours multiply it); diffuse is ignored.
      m.diffuseColor = Color3.Black(); m.emissiveColor = Color3.White();
      new Ps1VertexSnap(m);
      make(m);
      mats.set(key, m);
    }
    return m;
  };
  const tone = (z: number, out: Color3) => {
    let t = (z - p.z0) / (p.z1 - p.z0);
    t = t <= 0 ? 0 : t >= 1 ? 1 : Math.round(t * p.steps) / p.steps;
    return Color3.LerpToRef(near, far, t, out);
  };
  const c = new Color3(), v = new Vector3();

  const paintFlat = (m: AbstractMesh, color: string) => {
    m.material = mat(`flat-${color}`, (s) => { s.emissiveColor = hex(color); });
  };

  const repaint = (m: AbstractMesh) => {
    if (done.has(m)) return;
    done.add(m);
    const name = m.name;
    if (KEEP.has(name)) return;
    if (SKY.has(name)) { m.setEnabled(false); return; }
    if (name === 'wall' && p.paper) { m.material = paperMat(scene, m, p); return; }
    if (LIGHTS.has(name)) { paintFlat(m, p.light ?? p.sky[2]); return; }
    if (MIRRORS.has(name)) { paintFlat(m, p.sky[1]); return; }
    if (PALE.has(name)) { paintFlat(m, p.sky[2]); return; }
    const src = m.material as StandardMaterial | null;
    // Cut-out textures (leaves, signs with holes) keep their alpha as an opacity mask.
    const cut = src?.diffuseTexture?.hasAlpha ? src.diffuseTexture : src?.opacityTexture ?? null;
    if (m instanceof InstancedMesh) {
      // Instances share their source's geometry: tint each through a per-instance colour.
      const s = m.sourceMesh;
      if (!s.instancedBuffers?.color) { s.registerInstancedBuffer(VertexBuffer.ColorKind, 4); s.instancedBuffers.color = new Color4(0, 0, 0, 1); }
      repaint(s);
      m.computeWorldMatrix(true);
      tone(m.getBoundingInfo().boundingBox.centerWorld.z, c);
      m.instancedBuffers.color = new Color4(c.r, c.g, c.b, 1);
      return;
    }
    const mesh = m as Mesh;
    if (mesh.instances?.length) {
      // A source of instances: tinted per instance (above), so no vertex colours of its own.
      if (!mesh.instancedBuffers?.color) mesh.registerInstancedBuffer(VertexBuffer.ColorKind, 4);
      mesh.computeWorldMatrix(true);
      tone(mesh.getBoundingInfo().boundingBox.centerWorld.z, c);
      mesh.instancedBuffers.color = new Color4(c.r, c.g, c.b, 1);
      mesh.material = cut ? mat(`cut-${cut.uniqueId}`, (s) => { s.opacityTexture = cut; }) : mat('tone', () => {});
      return;
    }
    const material = cut ? mat(`cut-${cut.uniqueId}`, (s) => { s.opacityTexture = cut; s.backFaceCulling = src?.backFaceCulling ?? true; }) : mat('tone', () => {});
    const thin = (mesh.thinInstanceCount ?? 0) > 0;
    const pos = mesh.getVerticesData?.(VertexBuffer.PositionKind);
    if (thin || !pos) {
      // Thin-instance swarms (grass, rain) and odd meshes: one tone for the whole thing.
      mesh.computeWorldMatrix(true);
      tone(thin ? mesh.position.z : mesh.getBoundingInfo().boundingBox.centerWorld.z, c);
      mesh.material = mat(`flat-${c.toHexString()}${cut ? `-${cut.uniqueId}` : ''}`, (s) => { s.emissiveColor = c.clone(); if (cut) s.opacityTexture = cut; });
      return;
    }
    if (mesh.geometry && mesh.geometry.meshes.length > 1) mesh.makeGeometryUnique();
    const wm = mesh.computeWorldMatrix(true);
    const n = pos.length / 3, cols = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!, wm, v);
      tone(v.z, c);
      cols[i * 4] = c.r; cols[i * 4 + 1] = c.g; cols[i * 4 + 2] = c.b; cols[i * 4 + 3] = 1;
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, cols, false, 4);
    mesh.useVertexColors = true; mesh.hasVertexAlpha = false;
    mesh.material = material;
  };

  const pass = () => { for (const m of root.getChildMeshes(false)) repaint(m); };
  pass();
  for (const m of sky(scene, root, p)) done.add(m);
  let frame = 0;
  return () => { if (++frame % 20 === 0) pass(); };
}

/** The silhouette sky: a banded gradient card far behind everything, and the sun or moon with a halo. */
function sky(scene: Scene, root: TransformNode, p: SilPalette): AbstractMesh[] {
  const unlit = (name: string) => {
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true; m.fogEnabled = false; m.specularColor = Color3.Black(); m.diffuseColor = Color3.Black();
    return m;
  };
  const tex = new DynamicTexture('sil-sky', { width: 4, height: 64 }, scene, false, Texture.NEAREST_SAMPLINGMODE);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, p.sky[0]); grad.addColorStop(0.55, p.sky[1]); grad.addColorStop(0.85, p.sky[2]); grad.addColorStop(1, p.sky[2]);
  g.fillStyle = grad; g.fillRect(0, 0, 4, 64);
  // PS1 banding: snap to a few levels per channel.
  const img = g.getImageData(0, 0, 4, 64);
  for (let i = 0; i < img.data.length; i++) if (i % 4 !== 3) img.data[i] = Math.round(img.data[i]! / 12) * 12;
  g.putImageData(img, 0, 0); tex.update(false);
  // Far enough to sit behind every stage's scenery, wide and tall enough for the roaming demo camera.
  const Z = 60;
  const card = MeshBuilder.CreatePlane('sil-skycard', { width: 420, height: 90 }, scene);
  card.position.set(0, 33, Z); card.parent = root;
  const cm = unlit('sil-sky'); cm.emissiveTexture = tex; card.material = cm;
  const below = MeshBuilder.CreatePlane('sil-skyfoot', { width: 420, height: 40 }, scene);   // under the horizon, in case the camera looks low
  below.position.set(0, -19, Z); below.parent = root;
  const bm = unlit('sil-skyfoot'); bm.emissiveColor = hex(p.indoor ? p.near : p.sky[2]); below.material = bm;
  const out: AbstractMesh[] = [card, below];
  if (!p.glow) return out;
  // Scaled out to the card's distance so it keeps its size on screen whatever the stage's own sun did.
  const k = Z / 43;
  if (p.glow.halo) {
    const halo = MeshBuilder.CreateDisc('sil-halo', { radius: p.glow.r * k * 1.35, tessellation: 40 }, scene);
    halo.position.set(p.glow.x * k, p.glow.y * k, Z - 0.5); halo.parent = root;
    const hm = unlit('sil-halo'); hm.emissiveColor = hex(p.glow.halo); halo.material = hm; out.push(halo);
  }
  const disc = MeshBuilder.CreateDisc('sil-glow', { radius: p.glow.r * k, tessellation: 40 }, scene);
  disc.position.set(p.glow.x * k, p.glow.y * k, Z - 1); disc.parent = root;
  const dm = unlit('sil-glow'); dm.emissiveColor = hex(p.glow.color); disc.material = dm; out.push(disc);
  return out;
}

/**
 * Backlit shoji: warm paper, each pane a touch brighter or dimmer, a glow toward the middle, and outside
 * shadows thrown on it: bamboo stalks with their leaves and a pine bough. Painted once into a small texture.
 */
function paperMat(scene: Scene, wall: AbstractMesh, p: SilPalette): StandardMaterial {
  const ext = wall.getBoundingInfo().boundingBox.extendSize;
  const Wm = ext.x * 2, Hm = ext.y * 2, PX = 24;   // px per metre: chunky, PS1-sized
  const w = Math.round(Wm * PX), h = Math.round(Hm * PX);
  const tex = new DynamicTexture('sil-paper', { width: w, height: h }, scene, false, Texture.NEAREST_SAMPLINGMODE);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  const light = p.light ?? p.sky[2], shade = p.paper!.shade, deep = p.paper!.deep;
  g.fillStyle = light; g.fillRect(0, 0, w, h);
  // Panes between the lattice posts (0.9 m) and rails (0.9 m): a few a shade dimmer, as if the light behind varies.
  const pane = 0.9 * PX;
  for (let x = 0; x < w; x += pane) for (let y = 0; y < h; y += pane) {
    const r = Math.random();
    if (r < 0.22) { g.globalAlpha = 0.18; g.fillStyle = shade; g.fillRect(x, y, pane, pane); }
    else if (r > 0.9) { g.globalAlpha = 0.25; g.fillStyle = '#fff2cc'; g.fillRect(x, y, pane, pane); }
  }
  g.globalAlpha = 1;
  // Bamboo outside: a few leaning stalks with nodes, leaves in short slanted strokes. Two depths: deep (close to
  // the paper, sharp and dark) and shade (further out, paler).
  const stalk = (x0: number, lean: number, col: string, wpx: number) => {
    g.fillStyle = col; g.strokeStyle = col;
    for (let y = 0; y < h; y += 2) g.fillRect(Math.round(x0 + lean * (h - y)), y, wpx, 2);
    for (let y = h - 30; y > 0; y -= 26 + Math.random() * 14) g.fillRect(Math.round(x0 + lean * (h - y)) - 1, y, wpx + 2, 2);   // nodes
    for (let k = 0; k < 7; k++) {   // leaf sprays near the top
      const y = Math.random() * h * 0.55, x = x0 + lean * (h - y), dir = Math.random() < 0.5 ? -1 : 1;
      for (let j = 0; j < 4; j++) {
        const lx = x + dir * (6 + j * 7), ly = y + j * 3 + Math.random() * 4;
        g.beginPath(); g.moveTo(x + dir * 2, y); g.lineTo(lx, ly); g.lineTo(lx + dir * 10, ly + 5); g.lineTo(x + dir * 2, y + 3); g.fill();
      }
    }
  };
  for (let i = 0; i < 5; i++) stalk(Math.random() * w, (Math.random() - 0.5) * 0.08, shade, 4);
  for (let i = 0; i < 3; i++) stalk(Math.random() * w, (Math.random() - 0.5) * 0.05, deep, 5);
  // A pine bough reaching in from the top: a crooked branch with flat needle clouds.
  const bx = w * (0.15 + Math.random() * 0.6);
  g.fillStyle = deep; g.strokeStyle = deep; g.lineCap = 'round';
  // The bough: a crooked line in a few kinks, thinning out, with twigs; needles as spiky fans on the twig ends.
  const pts: [number, number][] = [[bx, -4]];
  for (let k = 0; k < 6; k++) { const [px, py] = pts[pts.length - 1]!; pts.push([px + 22 + Math.random() * 14, py + 4 + Math.random() * 9]); }
  pts.forEach(([px, py], k) => {
    if (!k) return;
    const [qx, qy] = pts[k - 1]!;
    g.lineWidth = Math.max(2, 6 - k); g.beginPath(); g.moveTo(qx, qy); g.lineTo(px, py); g.stroke();
  });
  const fan = (cx: number, cy: number, r: number) => {
    g.lineWidth = 1.5;
    for (let a = -Math.PI * 0.95; a <= -Math.PI * 0.05; a += 0.16) {   // upward-spread needles
      const len = r * (0.7 + Math.random() * 0.3);
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len * 0.55); g.stroke();
    }
    g.beginPath(); g.ellipse(cx, cy, r * 0.75, r * 0.16, 0, 0, Math.PI * 2); g.fill();   // the dense pad under them
  };
  pts.slice(1).forEach(([px, py], k) => {
    const tx = px + (Math.random() - 0.2) * 18, ty = py + 10 + Math.random() * 8;
    g.lineWidth = 2; g.beginPath(); g.moveTo(px, py); g.lineTo(tx, ty); g.stroke();
    fan(tx, ty + 4, 16 + Math.random() * 8 - k);
  });
  // Brighter toward the middle of the hall (where the light outside is strongest), dimmer at the ends.
  const fall = g.createLinearGradient(0, 0, w, 0);
  fall.addColorStop(0, 'rgba(60,30,10,0.35)'); fall.addColorStop(0.35, 'rgba(60,30,10,0)'); fall.addColorStop(0.65, 'rgba(60,30,10,0)'); fall.addColorStop(1, 'rgba(60,30,10,0.35)');
  g.fillStyle = fall; g.fillRect(0, 0, w, h);
  tex.update(false);
  const m = new StandardMaterial('sil-paper', scene);
  m.disableLighting = true; m.fogEnabled = false; m.specularColor = Color3.Black(); m.diffuseColor = Color3.Black();
  m.emissiveTexture = tex;
  new Ps1VertexSnap(m);
  return m;
}
// Sunset Field is built for two ids: 'grass' (the playable one, with gusts) and 'dusk' (the draw's alias).
SIL_PALETTES.grass = SIL_PALETTES.dusk!;

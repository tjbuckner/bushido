import '@babylonjs/core/Meshes/instancedMesh';   // side-effect import: enables createInstance()
import type { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { flat, flatOwn, isSharedFlat, Ps1VertexSnap } from '../render/ps1';
import type { Hole } from './physics';

/**
 * Scenery round each hole (presentation only): the ground the course stands on, a ring of props in
 * the hole's theme, sky and fog. The camera circles the hole, so props surround it on every side
 * (the duel stages are built for a side-on camera and only dress the back).
 *
 * Scale: the course is drawn about 2.5x life size and the samurai at 0.55, so props use S = 0.6
 * (a 3.2 m torii stands about 1.9 m here). One red thing per hole, as in the duel stages: in the film
 * look only red keeps its colour.
 */

export type SceneryId = 'dojo' | 'bamboo' | 'pond' | 'castle' | 'zen' | 'mill' | 'snow' | 'torii' | 'beach' | 'night';
export interface Scenery {
  root: TransformNode;
  update(t: number): void;
  /** Fade scenery standing between the camera and what it looks at (so a bamboo stalk never hides the ball). */
  occlude(cam: { x: number; y: number; z: number }, at: { x: number; y: number; z: number }): void;
  dispose(): void;
  /** Where the hole's hidden cat sits (world x, z). */
  cat: { x: number; z: number };
}

const S = 0.6;
const FLOOR = -0.46;   // the bottom of the course's plinth
const SHU = '#c4201a';
/** Seeded random (the same scenery every time a hole loads; looks only). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return s / 4294967296; };
}

export function buildScenery(scene: Scene, h: Hole): Scenery {
  const id: SceneryId = h.look?.scenery ?? 'night';
  const root = new TransformNode(`scenery-${id}`, scene);
  root.position.y = FLOOR;
  const xs = h.walls.flatMap((w) => [w.a.x, w.b.x]), zs = h.walls.flatMap((w) => [w.a.z, w.b.z]);
  const b = { x0: Math.min(...xs) - 0.6, x1: Math.max(...xs) + 0.6, z0: Math.min(...zs) - 0.6, z1: Math.max(...zs) + 0.6 };
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const r = rng(h.name.length * 7919 + h.par);
  const own: Mesh[] = [];
  const add = <M extends Mesh>(m: M): M => { m.parent = root; m.isPickable = false; own.push(m); return m; };
  const box = (w: number, hh: number, d: number, x: number, y: number, z: number, col: string, name = 'prop') => {
    const m = add(MeshBuilder.CreateBox(name, { width: w, height: hh, depth: d }, scene));
    m.position.set(x, y + hh / 2, z); m.material = flat(scene, col); return m;
  };
  const cyl = (hh: number, dt: number, db: number, x: number, y: number, z: number, col: string, tess = 6) => {
    const m = add(MeshBuilder.CreateCylinder('prop', { height: hh, diameterTop: dt, diameterBottom: db, tessellation: tess }, scene));
    m.position.set(x, y + hh / 2, z); m.material = flat(scene, col); return m;
  };
  /** A point in the band `inner`..`outer` metres outside the course's edge. */
  const around = (inner: number, outer: number): { x: number; z: number } => {
    for (;;) {
      const x = b.x0 - outer + r() * (b.x1 - b.x0 + outer * 2), z = b.z0 - outer + r() * (b.z1 - b.z0 + outer * 2);
      const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d >= inner && d <= outer) return { x, z };
    }
  };
  const ground = (col: string, size = 70) => {
    // ~2 m tiles, not one huge quad: the PS1 vertex snap makes giant triangles wobble (see stages.ts ground()).
    const g = add(MeshBuilder.CreateGround('scenery-ground', { width: size, height: size, subdivisions: Math.ceil(size / 2) }, scene));
    g.position.set(cx, 0, cz); g.material = flat(scene, col); return g;
  };
  /** Ground with lines painted on (plank seams, rake lines), every `period` m along x ('x') or z ('z').
   *  A texture, not thin boxes: lines a few cm wide are under a pixel far off and blink as the camera moves;
   *  a mipmapped texture blends them into the ground with distance instead. */
  const lined = (col: string, lineCol: string, size: number, period: number, width: number, dir: 'x' | 'z') => {
    const g = ground(col, size), N = 32, a = Color3.FromHexString(col), l = Color3.FromHexString(lineCol);
    const px = new Uint8Array(N * N * 4), w = Math.max(1, Math.round(width / period * N));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const c = (dir === 'x' ? x : y) < w ? l : a, i = (y * N + x) * 4;
      px[i] = c.r * 255; px[i + 1] = c.g * 255; px[i + 2] = c.b * 255; px[i + 3] = 255;
    }
    const tex = RawTexture.CreateRGBATexture(px, N, N, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    tex.anisotropicFilteringLevel = 8;   // stays crisp at a low angle, still no shimmer
    tex.uScale = tex.vScale = size / period;
    const m = new StandardMaterial(`lined-${col}`, scene);
    m.diffuseTexture = tex; m.specularColor = Color3.Black(); new Ps1VertexSnap(m);
    g.material = m; return g;
  };
  const water = (col: string, x0: number, z0: number, x1: number, z1: number, y = 0.02) => {
    const g = add(MeshBuilder.CreateGround('water', { width: x1 - x0, height: z1 - z0, subdivisions: Math.max(2, Math.ceil(Math.max(x1 - x0, z1 - z0) / 2)) }, scene));
    g.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); g.material = flat(scene, col); return g;
  };
  const torii = (x: number, z: number, s: number, turn = 0) => {
    const red = flatOwn(scene, SHU, 'torii'); red.fogEnabled = false;   // out of the fog, so it stays red in the film look
    const node = new TransformNode('torii', scene); node.parent = root; node.position.set(x, 0, z); node.rotation.y = turn;
    const part = (m: Mesh, px: number, py: number, mat: StandardMaterial) => { m.parent = node; m.position.set(px, py, 0); m.material = mat; m.isPickable = false; own.push(m); };
    for (const dx of [-1, 1]) part(MeshBuilder.CreateCylinder('torii', { height: 2.9 * s, diameterTop: 0.2 * s, diameterBottom: 0.26 * s, tessellation: 8 }, scene), dx * 0.95 * s, 1.45 * s, red);
    part(MeshBuilder.CreateBox('torii', { width: 2.5 * s, height: 0.14 * s, depth: 0.16 * s }, scene), 0, 2.35 * s, red);
    part(MeshBuilder.CreateBox('torii', { width: 2.9 * s, height: 0.18 * s, depth: 0.24 * s }, scene), 0, 2.86 * s, red);
    part(MeshBuilder.CreateBox('torii-top', { width: 3.1 * s, height: 0.12 * s, depth: 0.28 * s }, scene), 0, 3.0 * s, flat(scene, '#141010'));
  };
  const toro = (x: number, z: number, s: number) => {
    const stone = '#7d7f80';
    box(0.5 * s, 0.14 * s, 0.5 * s, x, 0, z, stone); box(0.18 * s, 0.6 * s, 0.18 * s, x, 0.14 * s, z, stone);
    box(0.4 * s, 0.08 * s, 0.4 * s, x, 0.74 * s, z, stone);
    const lit = box(0.3 * s, 0.28 * s, 0.3 * s, x, 0.82 * s, z, '#ffc070');
    const lm = new StandardMaterial('toro-light', scene); lm.emissiveColor = Color3.FromHexString('#ffc070'); lm.disableLighting = true; lit.material = lm;
    const roof = cyl(0.2 * s, 0.08 * s, 0.62 * s, x, 1.1 * s, z, '#6d6f72', 4); roof.rotation.y = Math.PI / 4;
  };
  const pine = (x: number, z: number, s: number) => {
    cyl(0.9 * s, 0.12 * s, 0.18 * s, x, 0, z, '#3a2a1e', 5);
    for (let i = 0; i < 3; i++) { const c = cyl(0.9 * s, 0, (1.5 - i * 0.35) * s, x, (0.7 + i * 0.55) * s, z, ['#2c3e2a', '#334a30', '#2a3a26'][i]!, 6); c.rotation.y = r() * 3; }
  };
  const rock = (x: number, z: number, s: number, col = '#5a5852', type = 1) => {
    const m = add(MeshBuilder.CreatePolyhedron('rock', { type, size: type === 1 ? s : s * 0.6 }, scene));
    m.position.set(x, s * 0.4, z); m.rotation.set(r() * 3, r() * 3, r() * 3); m.scaling.y = 0.6; m.material = flat(scene, col);
  };
  let update: (t: number) => void = () => {};
  let env = { clear: '#101014', fog: [14, 40] as [number, number] };

  switch (id) {
    case 'dojo': {
      // Inside the dojo: a plank floor, shoji walls on four sides with dark posts, a red kamidana (shrine shelf).
      lined('#3a2a1e', '#2e2118', 40, 0.5, 0.025, 'x');   // planks
      const wx0 = b.x0 - 2.4, wx1 = b.x1 + 2.4, wz0 = b.z0 - 2.4, wz1 = b.z1 + 2.4, H = 2.2;
      const wall = (ax: number, az: number, bx: number, bz: number) => {
        const len = Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2), n = Math.max(1, Math.round(len / 1.1));
        for (let i = 0; i <= n; i++) { const t = i / n; box(0.12, H + 0.3, 0.12, ax + (bx - ax) * t, 0, az + (bz - az) * t, '#2e2018', 'post'); }
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
          const p = box(ax === bx ? 0.04 : len / n - 0.12, H * 0.8, ax === bx ? len / n - 0.12 : 0.04, px, 0.25, pz, '#e8e0c8', 'shoji');
          void p;
          box(ax === bx ? 0.05 : len / n - 0.12, 0.05, ax === bx ? len / n - 0.12 : 0.05, px, 0.25 + H * 0.4, pz, '#2e2018', 'kumiko');
        }
        box(ax === bx ? 0.14 : len, 0.14, ax === bx ? len : 0.14, (ax + bx) / 2, H + 0.3, (az + bz) / 2, '#2e2018', 'beam');
      };
      wall(wx0, wz0, wx1, wz0); wall(wx0, wz1, wx1, wz1); wall(wx0, wz0, wx0, wz1); wall(wx1, wz0, wx1, wz1);
      const shrine = box(0.9, 0.35, 0.3, cx, 1.6, wz1 - 0.2, SHU, 'kamidana');
      shrine.material = flatOwn(scene, SHU, 'kamidana');
      box(1.1, 0.06, 0.4, cx, 1.95, wz1 - 0.2, '#141010');
      for (const dx of [-1.6, 1.6]) box(0.5, 0.9, 0.04, cx + dx, 1.0, wz1 - 0.08, '#d8d0b8', 'scroll');   // hanging scrolls
      env = { clear: '#141216', fog: [10, 30] };
      break;
    }
    case 'bamboo': {
      ground('#3a3a26', 50);
      for (let i = 0; i < 170; i++) {
        const p = around(0.35, 6), hh = (5 + r() * 4) * S, rr = (0.05 + r() * 0.04);
        cyl(hh, rr * 2, rr * 2, p.x, 0, p.z, ['#6f8f46', '#7b9a4c', '#5f7f3c', '#2f4a2a'][Math.floor(r() * 4)]!, 6);
      }
      torii(cx, b.z1 + 2.2, S * 0.9);
      env = { clear: '#1c2420', fog: [6, 20] };
      break;
    }
    case 'pond': {
      // A garden pond all round, stone lanterns, pines, and koi (red: they stay in colour) under the bridge.
      ground('#33402c', 50);
      water('#0e1a22', b.x0 - 3, b.z0 + 1.5, b.x1 + 3, b.z1 - 1.5, 0.04);
      for (const [x, z] of [[b.x0 - 0.6, b.z0 + 0.5], [b.x1 + 0.6, b.z0 + 0.5], [b.x0 - 0.6, b.z1 - 0.5], [b.x1 + 0.6, b.z1 - 0.5]] as const) toro(x, z, S * 0.9);
      for (let i = 0; i < 14; i++) { const p = around(3.4, 8); pine(p.x, p.z, S * (0.9 + r() * 0.5)); }
      const koiMat = flatOwn(scene, '#c81e16', 'koi');
      const pond = h.zones.filter((z) => z.water);
      const koi = Array.from({ length: 6 }, (_, i) => {
        const zn = pond[i % Math.max(1, pond.length)];
        const m = add(MeshBuilder.CreateSphere('koi', { diameterX: 0.08, diameterY: 0.02, diameterZ: 0.2, segments: 3 }, scene));
        m.material = koiMat;
        const zx = zn ? (zn.x0 + zn.x1) / 2 : cx, zz = zn ? (zn.z0 + zn.z1) / 2 : cz;
        return { m, x: zx - FLOOR * 0, z: zz, rx: zn ? Math.abs(zn.x1 - zn.x0) * 0.3 : 0.5, rz: zn ? Math.abs(zn.z1 - zn.z0) * 0.3 : 0.5, ph: r() * 6, sp: 0.25 + r() * 0.3 };
      });
      // The koi swim in the hole's own pond (it's part of the course, at felt height).
      update = (t) => {
        for (const k of koi) {
          const a = k.ph + t * k.sp, x = k.x + Math.cos(a) * k.rx, z = k.z + Math.sin(a) * k.rz;
          k.m.position.set(x, -FLOOR + 0.006, z);   // just above the felt
          k.m.rotation.y = Math.atan2(-Math.sin(a) * k.rx, Math.cos(a) * k.rz);
        }
      };
      env = { clear: '#121a1c', fog: [10, 32] };
      break;
    }
    case 'castle': {
      // Gravel, the castle's sloped stone base behind the cup with a white keep on top, pines either side.
      ground('#4a463c', 60);
      const z = b.z1 + 2.6, w = b.x1 - b.x0 + 5;
      for (let i = 0; i < 5; i++) box(w - i * 0.5, 0.45, 1.6 - i * 0.25, cx, i * 0.45, z + i * 0.12, ['#6a675e', '#625f57', '#6e6b62'][i % 3]!, 'ishigaki');
      box(3.2, 1.3, 1.2, cx, 2.25, z + 0.5, '#d8d4c8', 'keep');
      for (let i = 0; i < 2; i++) { const roof = cyl(0.55, 0.4 - i * 0.2, 4.2 - i * 1.4, cx, 3.55 + i * 0.9, z + 0.5, '#2a2a2c', 4); roof.rotation.y = Math.PI / 4; roof.scaling.z = 0.45; }
      box(2.2, 0.9, 1.0, cx, 4.0, z + 0.5, '#d8d4c8', 'keep2');
      const flag = box(0.04, 0.5, 0.35, cx + 1.4, 3.55, z + 0.1, SHU, 'nobori'); flag.material = flatOwn(scene, SHU, 'nobori');
      for (let i = 0; i < 16; i++) { const p = around(1.2, 7); if (p.z < b.z1 + 1) pine(p.x, p.z, S * (0.9 + r() * 0.6)); }
      env = { clear: '#16161a', fog: [12, 40] };
      break;
    }
    case 'zen': {
      // A temple's dry garden: raked gravel all round, a white plaster wall with a dark tiled roof behind,
      // big rocks in the gravel, red maples (they stay red in the film look) and a stone lantern.
      lined('#77736a', '#68645c', 50, 0.25, 0.03, 'z');   // raked gravel
      const wz = b.z1 + 2.2, ww = b.x1 - b.x0 + 8;
      box(ww, 1.3, 0.25, cx, 0, wz, '#d8d4c8', 'wall');
      box(ww, 0.12, 0.25, cx, 0, wz, '#3a3630', 'wall-foot');
      const roof = box(ww + 0.3, 0.14, 0.6, cx, 1.3, wz, '#2a2a2c', 'wall-roof'); roof.rotation.x = 0.0;
      for (const [x, z, s] of [[b.x0 - 1.4, b.z0 + 2, 0.6], [b.x1 + 1.6, cz, 0.8], [b.x0 - 2.2, b.z1 - 1, 0.5], [b.x1 + 1.2, b.z1 + 0.8, 0.45]] as const) rock(x, z, s, '#5e5c56', 2);
      const maple = (x: number, z: number, s: number) => {
        cyl(0.9 * s, 0.08 * s, 0.14 * s, x, 0, z, '#3a2a1e', 5);
        const leaf = flatOwn(scene, '#b8231a', 'maple'); leaf.fogEnabled = false;
        for (let i = 0; i < 3; i++) {
          const c = add(MeshBuilder.CreatePolyhedron('maple', { type: 2, size: (0.45 - i * 0.08) * s }, scene));
          c.position.set(x + (i - 1) * 0.25 * s, (1.0 + i * 0.25) * s, z + (r() - 0.5) * 0.3 * s); c.scaling.y = 0.7; c.material = leaf;
        }
      };
      maple(b.x1 + 1.4, b.z1 - 0.5, S * 1.6); maple(b.x0 - 1.6, cz + 1, S * 1.4); maple(b.x0 - 1.2, b.z1 + 1.2, S * 1.2);
      toro(b.x1 + 0.9, b.z0 + 1.2, S * 0.9);
      for (let i = 0; i < 8; i++) { const p = around(4, 9); pine(p.x, p.z, S * (0.9 + r() * 0.5)); }
      env = { clear: '#16161a', fog: [12, 36] };
      break;
    }
    case 'snow': {
      // Winter: snow everywhere, the frozen stream running on either side of the course, snowy pines,
      // the broken bridge's red rails, and snow falling.
      ground('#d4d8dc', 50);
      const wz = h.zones.find((z) => z.water);
      if (wz) {
        water('#9fb4c0', b.x0 - 12, wz.z0 - 0.8, b.x0 + 0.6, wz.z1 + 0.8, 0.03);   // ice on the stream
        water('#9fb4c0', b.x1 - 0.6, wz.z0 - 0.8, b.x1 + 12, wz.z1 + 0.8, 0.03);
        water('#1c2a34', b.x0 - 4, wz.z0 - 0.2, b.x0 + 0.6, wz.z1 + 0.2, 0.05);   // open water by the bridge (2 cm over the ice: closer layers flicker far off)
      }
      for (let i = 0; i < 18; i++) {
        const p = around(1.2, 8), s = S * (0.8 + r() * 0.6);
        pine(p.x, p.z, s);
        for (let k = 0; k < 3; k++) cyl(0.12 * s, 0, (1.2 - k * 0.35) * s, p.x, (1.2 + k * 0.55) * s, p.z, '#e8ecf0', 6);   // snow on the boughs
      }
      for (let i = 0; i < 8; i++) { const p = around(0.5, 4); rock(p.x, p.z, 0.15 + r() * 0.25, '#e2e6ea', 2); }   // snow drifts
      toro(b.x0 - 0.7, b.z1 + 0.4, S * 0.9);
      // Falling snow: small flakes that drift down and wrap round (looks only, Math.random-free so it's the same each time).
      // One flake mesh, the rest instances of it (one draw call, not 160).
      const flake = add(MeshBuilder.CreateBox('flake', { size: 0.025 }, scene)); flake.material = flat(scene, '#f4f6f8');
      const flakes = Array.from({ length: 160 }, (_, i) => {
        const m = i === 0 ? flake : flake.createInstance('flake'); m.parent = root; m.isPickable = false;
        return { m, x: b.x0 - 3 + r() * (b.x1 - b.x0 + 6), z: b.z0 - 3 + r() * (b.z1 - b.z0 + 6), y: r() * 4, sp: 0.25 + r() * 0.25, ph: r() * 6 };
      });
      update = (t) => {
        for (const f of flakes) {
          const y = (((f.y - t * f.sp) % 4) + 4) % 4;
          f.m.position.set(f.x + Math.sin(t * 0.7 + f.ph) * 0.15, y, f.z);
        }
      };
      env = { clear: '#2a2e34', fog: [8, 28] };
      break;
    }
    case 'torii': {
      // A shrine on a wooded hillside: the path carries on as a tunnel of red torii past the cup, stone
      // lanterns along it, and dark cedars all round.
      ground('#2c3226', 50);
      const ex = b.x1 + 0.6, ez = h.cup.z;
      box(9, 0.01, 1.2, ex + 4.5, 0, ez, '#5a5448', 'path');
      for (let i = 0; i < 12; i++) torii(ex + 0.4 + i * 0.7, ez, S * 0.55, Math.PI / 2);
      box(1.6, 1.0, 1.4, ex + 9.4, 0, ez, '#5a3a24', 'shrine');
      const shrineRoof = cyl(0.6, 0.05, 2.4, ex + 9.4, 1.0, ez, '#2a2a2c', 4); shrineRoof.rotation.y = Math.PI / 4;
      for (const dz of [-0.9, 0.9]) for (let i = 0; i < 3; i++) toro(ex + 1 + i * 2.6, ez + dz, S * 0.8);
      for (let i = 0; i < 90; i++) {
        const p = around(1.4, 7);
        if (Math.abs(p.z - ez) < 1.6 && p.x > b.x1) continue;   // keep the torii tunnel clear
        const hh = (4 + r() * 3) * S;
        cyl(hh, 0.14, 0.22, p.x, 0, p.z, ['#2a2018', '#33261c'][Math.floor(r() * 2)]!, 6);
        cyl(hh * 0.6, 0, 0.9 + r() * 0.4, p.x, hh * 0.45, p.z, ['#1e2a1e', '#223022'][Math.floor(r() * 2)]!, 6);
      }
      env = { clear: '#121614', fog: [8, 26] };
      break;
    }
    case 'mill': {
      // A mill house by the wheel, the stream running on past the cup, fields and a few pines.
      ground('#3a4a2c', 60);
      water('#30566e', cx - 0.6, b.z1 - 0.2, cx + 0.6, b.z1 + 12, 0.03);
      const wheel = h.gates?.[0]?.wall;
      const mz = wheel ? (wheel.a.z + wheel.b.z) / 2 : cz;
      const mx = b.x0 - 1.6;
      if (!h.blocks?.some((k) => k.kind === 'mill')) {   // the hole's own mill (a block) stands in for this one
        box(2.0, 1.2, 1.8, mx, 0, mz, '#6a5440', 'mill');
        const roof = cyl(0.9, 0.05, 3.0, mx, 1.2, mz, '#2e2620', 4); roof.rotation.y = Math.PI / 4; roof.scaling.z = 0.75;
        box(0.5, 0.8, 0.05, mx + 1.0, 0, mz, '#2a1e16', 'door');
        const sign = box(0.6, 0.18, 0.04, mx + 1.0, 0.9, mz, SHU, 'noren'); sign.material = flatOwn(scene, SHU, 'noren');
      }
      for (let i = 0; i < 14; i++) { const p = around(1.5, 8); pine(p.x, p.z, S * (0.8 + r() * 0.6)); }

      env = { clear: '#141a18', fog: [12, 38] };
      break;
    }
    case 'beach': {
      // Ganryū Island at sunset: sand, the sea all round, rocks, and a low red sun.
      // The island: a sand strip a few metres round the course, then the sea.
      water('#a89878', b.x0 - 2.5, b.z0 - 2.5, b.x1 + 2.5, b.z1 + 2.5, 0);
      water('#8a7c62', b.x0 - 3.2, b.z0 - 3.2, b.x1 + 3.2, b.z1 + 3.2, -0.03);   // wet sand at the edge
      water('#1c2c36', b.x0 - 40, b.z0 - 40, b.x1 + 40, b.z1 + 40, -0.08);
      for (let i = 0; i < 14; i++) { const p = around(0.6, 3); rock(p.x, p.z, 0.15 + r() * 0.35); }
      for (let i = 0; i < 5; i++) { const p = around(6, 14); rock(p.x, p.z, 0.4 + r() * 0.6, '#3a3a38'); }   // rocks out at sea
      const sun = add(MeshBuilder.CreateDisc('sun', { radius: 2.4, tessellation: 20 }, scene));
      const sm = new StandardMaterial('sun', scene); sm.emissiveColor = Color3.FromHexString('#e02a18'); sm.disableLighting = true; sm.fogEnabled = false;
      sun.material = sm; sun.position.set(cx, 2.2, b.z1 + 32);
      env = { clear: '#2a2024', fog: [14, 46] };
      break;
    }
    default: env = { clear: '#101014', fog: [14, 40] };
  }
  // The cat: one on every hole, somewhere just off the course (a different spot each hole), black with a red
  // collar. It turns its head to follow the ball. Walkabout's reviewers loved a small find on every hole.
  const catAt = around(0.8, 2.2);
  const cat = new TransformNode('cat', scene); cat.parent = root; cat.position.set(catAt.x, 0, catAt.z);
  cat.rotation.y = Math.atan2(cx - catAt.x, cz - catAt.z);   // facing the course
  const catPart = (m: Mesh, x: number, y: number, z: number, col: string, parent: TransformNode = cat) => {
    m.parent = parent; m.position.set(x, y, z); m.isPickable = false;
    m.material = col === SHU ? flatOwn(scene, SHU, 'collar') : flat(scene, col); return m;
  };
  const fur = '#1a1716';
  // Sitting: haunches low and wide at the back, chest up at the front, head on top.
  catPart(MeshBuilder.CreateBox('cat', { width: 0.09, height: 0.06, depth: 0.12 }, scene), 0, 0.03, -0.03, fur);          // haunches
  catPart(MeshBuilder.CreateBox('cat', { width: 0.065, height: 0.1, depth: 0.06 }, scene), 0, 0.075, 0.01, fur).rotation.x = -0.25;   // chest
  catPart(MeshBuilder.CreateBox('cat', { width: 0.022, height: 0.022, depth: 0.15 }, scene), 0.05, 0.011, 0.0, fur).rotation.y = 0.35;   // tail curled round the paws
  for (const s of [-1, 1]) catPart(MeshBuilder.CreateBox('cat', { width: 0.02, height: 0.08, depth: 0.02 }, scene), s * 0.022, 0.04, 0.045, fur);   // front legs
  catPart(MeshBuilder.CreateBox('cat', { width: 0.07, height: 0.018, depth: 0.065 }, scene), 0, 0.125, 0.02, SHU);   // collar
  const head = new TransformNode('cat-head', scene); head.parent = cat; head.position.set(0, 0.165, 0.025);
  catPart(MeshBuilder.CreateBox('cat', { width: 0.08, height: 0.065, depth: 0.065 }, scene), 0, 0, 0, fur, head);
  catPart(MeshBuilder.CreateBox('cat', { width: 0.035, height: 0.025, depth: 0.025 }, scene), 0, -0.012, 0.04, fur, head);   // muzzle
  for (const s of [-1, 1]) {
    const ear = catPart(MeshBuilder.CreateCylinder('cat', { height: 0.04, diameterTop: 0, diameterBottom: 0.035, tessellation: 4 }, scene), s * 0.024, 0.048, -0.005, fur, head);
    ear.rotation.z = -s * 0.25;
    catPart(MeshBuilder.CreateBox('cat', { width: 0.016, height: 0.012, depth: 0.004 }, scene), s * 0.02, 0.01, 0.0335, '#d8c040', head);   // eyes
  }
  const catHeadAt = (at: { x: number; z: number }) => {
    // Turn the head toward the ball, at most 70° either side of the body, easing there.
    const want = Math.atan2(at.x - (root.position.x + catAt.x), at.z - (root.position.z + catAt.z)) - cat.rotation.y;
    const a = Math.atan2(Math.sin(want), Math.cos(want)), lim = 1.2;
    head.rotation.y += (Math.max(-lim, Math.min(lim, a)) - head.rotation.y) * 0.08;
  };
  scene.clearColor = Color4.FromColor3(Color3.FromHexString(env.clear));
  scene.fogColor = Color3.FromHexString(env.clear);
  scene.fogStart = env.fog[0]; scene.fogEnd = env.fog[1];
  // Static props: merged per material and per 3 m patch (each separate mesh costs CPU every frame, and the
  // grove alone has ~170 stalks; patches, not one mesh, so the ones in front of the camera can fade), then
  // frozen. Ground and water never fade; the koi swim, so they stay as they are.
  const PATCH = 3;
  const groups = new Map<string, Mesh[]>();
  const fadeable: Mesh[] = [];
  const fadeSnap = new Map<Mesh, Ps1VertexSnap>();
  const replaced = new Set<Material>();
  const mats = new Map<unknown, number>();
  for (const m of own) {
    if (m.name === 'koi' || m.name === 'flake') continue;
    const flatThing = m.name === 'scenery-ground' || m.name === 'water' || m.name === 'seam';
    m.computeWorldMatrix(true);
    const p = m.getAbsolutePosition();
    const mi = mats.get(m.material) ?? mats.set(m.material, mats.size).get(m.material)!;
    const key = flatThing ? `flat:${mi}` : `${mi}:${Math.floor(p.x / PATCH)}:${Math.floor(p.z / PATCH)}`;
    const g = groups.get(key) ?? []; g.push(m); groups.set(key, g);
  }
  for (const [key, g] of groups) {
    const merged = g.length > 1 ? Mesh.MergeMeshes(g, true, true) : g[0]!;
    if (!merged) continue;
    if (merged !== g[0]) { merged.name = 'scenery'; merged.setParent(root); merged.isPickable = false; }
    merged.refreshBoundingInfo();
    merged.freezeWorldMatrix();   // after the refresh: freezing is what updates the box's world corners
    if (key.startsWith('flat:')) continue;
    // Each fadeable patch gets its own copy of the material, so its dither fade is its own.
    const own = merged.material?.clone(`${merged.material.name}-fade`);
    const snap = own?.pluginManager?.getPlugin<Ps1VertexSnap>('Ps1VertexSnap');
    if (own && snap) { replaced.add(merged.material!); merged.material = own; fadeSnap.set(merged, snap); } else own?.dispose();
    fadeable.push(merged);
  }
  // Originals nothing uses any more (a prop's own material; flat()'s shared ones stay cached).
  for (const m of replaced) if (!isSharedFlat(scene, m) && !scene.meshes.some((x) => x.material === m)) m.dispose();
  /** Does the segment from cam to p pass through the box (grown 15 cm)? Slab test. */
  const crosses = (cam: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }, lo: { x: number; y: number; z: number }, hi: { x: number; y: number; z: number }) => {
    let t0 = 0, t1 = 1;
    for (const [o, dd, a, b] of [[cam.x, p.x - cam.x, lo.x, hi.x], [cam.y, p.y - cam.y, lo.y, hi.y], [cam.z, p.z - cam.z, lo.z, hi.z]] as const) {
      const A = a - 0.15, B = b + 0.15;
      if (Math.abs(dd) < 1e-9) { if (o < A || o > B) return false; continue; }
      let ta = (A - o) / dd, tb = (B - o) / dd;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
    return true;
  };
  const occlude: Scenery['occlude'] = (cam, at) => {
    catHeadAt(at);
    // Five sight lines: to the point looked at, and to the floor a metre round it (the ball, the samurai).
    const pts = [at, { x: at.x, y: 0, z: at.z }, { x: at.x + 1, y: 0, z: at.z }, { x: at.x - 1, y: 0, z: at.z }, { x: at.x, y: 0, z: at.z + 1 }, { x: at.x, y: 0, z: at.z - 1 }];
    for (const m of fadeable) {
      const bb = m.getBoundingInfo().boundingBox, lo = bb.minimumWorld, hi = bb.maximumWorld;
      const hit = pts.some((p) => crosses(cam, p, lo, hi)), snap = fadeSnap.get(m);
      if (snap) {
        // Dithered (opaque, depth written): no draw-order swaps between faded pieces as the camera moves.
        const want = hit ? 0.75 : 0;
        if (snap.fade !== want) snap.fade += (want - snap.fade) * 0.25 + (Math.abs(want - snap.fade) < 0.02 ? want - snap.fade : 0);
        continue;
      }
      const want = hit ? 0.2 : 1;
      if (m.visibility !== want) m.visibility += (want - m.visibility) * 0.25 + (Math.abs(want - m.visibility) < 0.02 ? want - m.visibility : 0);
    }
  };
  return { root, update, occlude, dispose: () => root.dispose(false, true), cat: { x: catAt.x, z: catAt.z } };
}

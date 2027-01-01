/**
 * Blocks on the mini-golf course drawn as the things they stand for (presentation only: the physics is still the
 * block's box, physics.ts `Block`). By `kind`:
 *   wall:     a castle wall: battered ishigaki stone base, white plaster, a dark tiled cap
 *   mill:     a dark timber mill house under a deep thatched roof, a door and a window
 *   snowbank: lumps of snow along the footprint
 *   boat:     a beached wooden boat, its oar lying in it (Musashi carved his sword from one on the way to Ganryūjima)
 *   stone:    a memorial stone on a low plinth, an inscribed dark face
 * Anything else is the plain box. Everything stands on the hole's ground at the block's middle, from the plinth up.
 */
import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { flat } from '../render/ps1';
import type { Block } from './physics';

const shade = (hex: string, k: number) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');

export function buildBlock(scene: Scene, k: Block, ground: (x: number, z: number) => number, baseTop: number): Mesh[] {
  const out: Mesh[] = [];
  const cx = (k.x0 + k.x1) / 2, cz = (k.z0 + k.z1) / 2, w = k.x1 - k.x0, d = k.z1 - k.z0, g = ground(cx, cz), H = k.height;
  const alongX = w >= d, long = Math.max(w, d), short = Math.min(w, d);
  /** A box in the block's own frame: u along its long side, v across, y up from the ground. */
  const box = (lu: number, hy: number, lv: number, u: number, y: number, v: number, col: string, name = 'block') => {
    const m = MeshBuilder.CreateBox(name, { width: alongX ? lu : lv, height: hy, depth: alongX ? lv : lu }, scene);
    m.position.set(cx + (alongX ? u : v), g + y, cz + (alongX ? v : u)); m.material = flat(scene, col); out.push(m); return m;
  };
  /** A gable roof: eaves lu x lv at height y, the ridge `rise` above, running along u. */
  const roof = (lu: number, lv: number, y: number, rise: number, col: string) => {
    const P = (u: number, yy: number, v: number) => (alongX ? [cx + u, g + yy, cz + v] : [cx + v, g + yy, cz + u]);
    const a = P(-lu / 2, y, -lv / 2), b = P(lu / 2, y, -lv / 2), c = P(lu / 2, y, lv / 2), e = P(-lu / 2, y, lv / 2), r0 = P(-lu / 2, y + rise, 0), r1 = P(lu / 2, y + rise, 0);
    // One slope a shade darker than the other, so the roof reads as a roof under flat PS1 lighting.
    faces([...a, ...b, ...r1, ...r0, ...a, ...r0, ...e, ...b, ...c, ...r1], [0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9], col);
    faces([...c, ...e, ...r0, ...r1], [0, 1, 2, 0, 2, 3], shade(col, 0.6));
  };
  /** Faces seen from both sides: again with the other winding, on their own vertices (so the normals don't cancel). */
  const faces = (pos: number[], idx: number[], col: string) => {
    const n = pos.length / 3, all = [...pos, ...pos], both = [...idx];
    for (let i = 0; i < idx.length; i += 3) both.push(idx[i]! + n, idx[i + 2]! + n, idx[i + 1]! + n);
    const m = new Mesh('roof', scene), vd = new VertexData(), nrm: number[] = [];
    vd.positions = all; vd.indices = both; VertexData.ComputeNormals(all, both, nrm); vd.normals = nrm; vd.applyToMesh(m);
    m.material = flat(scene, col); out.push(m);
  };
  const low = baseTop - g;   // from the plinth, so no gap shows under it on a slope
  switch (k.kind) {
    case 'wall': {
      const sh = H * 0.45, ph = H * 0.38;
      box(long, sh - low, short, 0, (sh + low) / 2, 0, '#7a7468');                                      // stone base
      for (let i = 1; i < 3; i++) box(long + 0.004, 0.012, short + 0.004, 0, sh * (i / 3), 0, '#5e5a52');   // its courses
      box(long - 0.06, ph, short - 0.08, 0, sh + ph / 2, 0, '#e6e0d2');                                 // plaster
      box(long - 0.06, 0.03, short - 0.06, 0, sh + ph + 0.015, 0, '#3a3430');                            // beam under the tiles
      roof(long + 0.04, short + 0.12, sh + ph + 0.03, 0.1, '#2e2c2a');                                  // tiles
      break;
    }
    case 'mill': {
      const wh = H * 0.62;
      box(long, wh - low, short, 0, (wh + low) / 2, 0, '#5a3c24');
      for (const s of [-1, 1]) for (const t of [-1, 1]) box(0.06, wh, 0.06, s * (long / 2 - 0.02), wh / 2, t * (short / 2 - 0.02), '#3a2616');   // corner posts
      box(long + 0.01, 0.05, short + 0.01, 0, wh - 0.03, 0, '#3a2616');                                  // top beam
      box(0.26, 0.34, 0.02, -long * 0.2, 0.17, short / 2 + 0.01, '#2a1a10');                               // door (wheel side)
      box(0.22, 0.12, 0.02, long * 0.22, wh * 0.62, short / 2 + 0.01, '#1c140c');                          // window
      box(0.22, 0.12, 0.02, long * 0.1, wh * 0.62, -short / 2 - 0.01, '#1c140c');
      roof(long + 0.24, short + 0.3, wh, 0.34, '#7a6a4c');                                              // thatch
      box(long + 0.26, 0.06, 0.1, 0, wh + 0.34, 0, '#4a3e2a');                                          // ridge
      break;
    }
    case 'snowbank': {
      box(long - 0.1, H * 0.7 - low, short * 0.9, 0, (H * 0.7 + low) / 2, 0, '#e4eaee');
      const n = Math.max(2, Math.round(long / 0.32));
      for (let i = 0; i < n; i++) {
        const s = MeshBuilder.CreateSphere('snow', { diameter: 1, segments: 5 }, scene), u = -long / 2 + (i + 0.5) * (long / n);
        const sz = long / n * (1.25 + 0.2 * ((i * 7) % 3) / 2);
        s.scaling.set(alongX ? sz : short * 1.05, H * (1.6 + 0.3 * ((i * 5) % 3) / 2), alongX ? short * 1.05 : sz);
        s.position.set(cx + (alongX ? u : 0), g + H * 0.1, cz + (alongX ? 0 : u));
        s.material = flat(scene, i % 2 ? '#e8eef2' : '#dde5ea'); out.push(s);
      }
      break;
    }
    case 'boat': {
      // A hull: the rim at the top, narrowing to the keel, the bow pointed at +u.
      const outline = (sc: number, y: number) => {
        const pts: Vector3[] = [];
        const ring: [number, number][] = [[0.5, 0], [0.3, 0.45], [0, 0.5], [-0.35, 0.47], [-0.5, 0.35], [-0.5, -0.35], [-0.35, -0.47], [0, -0.5], [0.3, -0.45], [0.5, 0]];
        for (const [u, v] of ring) { const uu = u * long * sc, vv = v * short * sc * 0.95; pts.push(new Vector3(cx + (alongX ? uu : vv), g + y, cz + (alongX ? vv : uu))); }
        return pts;
      };
      const rim = outline(1, H), keel = outline(0.7, 0.02), inner = outline(0.88, H * 0.45);
      const hull = MeshBuilder.CreateRibbon('boat', { pathArray: [rim, keel], sideOrientation: Mesh.DOUBLESIDE }, scene);
      hull.material = flat(scene, '#4e3420'); out.push(hull);
      const inside = MeshBuilder.CreateRibbon('boat', { pathArray: [rim, inner], sideOrientation: Mesh.DOUBLESIDE }, scene);
      inside.material = flat(scene, '#6a4a2e'); out.push(inside);
      const mid = inner.map(() => new Vector3(cx, g + H * 0.45, cz));
      const floor = MeshBuilder.CreateRibbon('boat', { pathArray: [inner, mid], sideOrientation: Mesh.DOUBLESIDE }, scene);
      floor.material = flat(scene, '#5e4228'); out.push(floor);
      box(0.05, 0.03, short * 0.8, -long * 0.05, H * 0.8, 0, '#3e2a18');                               // thwart
      const oar = box(long * 0.95, 0.025, 0.035, 0.02, H * 0.55, short * 0.12, '#8a6a44');             // the oar
      oar.rotation.y = alongX ? 0.18 : Math.PI / 2 + 0.18;
      box(0.16, 0.02, 0.07, long * 0.42, H * 0.56, short * 0.2, '#8a6a44');                               // its blade
      break;
    }
    case 'stone': {
      box(long, H - low, short, 0, (H + low) / 2, 0, '#7e7a70');                                          // plinth
      const sw = long * 0.55, sd = short * 0.45, sh = 0.5;
      box(sw, sh, sd, 0, H + sh / 2, 0, '#8e8a80');                                                      // the stone
      box(sw * 0.62, sh * 0.7, 0.01, 0, H + sh * 0.48, -sd / 2 - 0.005, '#3e3c38');                       // inscribed face
      roof(sw + 0.02, sd + 0.02, H + sh, 0.07, '#8e8a80');                                              // rounded-off top
      break;
    }
    default: {
      const top = H + g;
      const bx = MeshBuilder.CreateBox('block', { width: w, depth: d, height: top - baseTop }, scene);
      bx.position.set(cx, (top + baseTop) / 2, cz); bx.material = flat(scene, k.colour); out.push(bx);
    }
  }
  return out;
}

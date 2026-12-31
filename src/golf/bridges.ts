/**
 * Bridges on the mini-golf course (presentation only: the deck's shape and rails are physics.ts `Bridge`).
 *   arch:  a red lacquered taiko-bashi: plank deck in one curve, red side beams, dark piers into the water,
 *          and with rails, red posts and handrails with bronze giboshi (onion finials) on the end posts.
 *   stone: the same curve in grey stone, its sides built down to the ground, a low stone parapet with rails.
 *   plank: a low flat boardwalk on short posts (rails: a plain wooden handrail).
 * Without rails, only the four end posts stand, outside the deck, so nothing looks like a wall that isn't one.
 */
import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Material } from '@babylonjs/core/Materials/material';
import { flat, ps1Material } from '../render/ps1';
import { bridgeProfile, type Bridge } from './physics';

const LOOKS = {
  arch: { deck: ['#6e4c30', '#634429'], side: '#b8241c', under: '#2a1810', post: '#b8241c', cap: '#a8873c', pier: '#2a1a10' },
  stone: { deck: ['#8c887e', '#827e74'], side: '#6e6a62', under: '#4a4842', post: '#8c887e', cap: '#9a968c', pier: '#5a5750' },
  plank: { deck: ['#7c5c3c', '#6f5135'], side: '#4a3220', under: '#2e2014', post: '#4a3220', cap: '#4a3220', pier: '#3a2818' },
} as const;

/** The bridge's meshes, standing on `ground` (the hole's terrain, bridges left out). Per-hole materials go in `mats`. */
export function buildBridge(scene: Scene, br: Bridge, ground: (x: number, z: number) => number, mats: Material[]): Mesh[] {
  const style = br.style ?? 'arch', look = LOOKS[style], out: Mesh[] = [];
  const ex = br.b.x - br.a.x, ez = br.b.z - br.a.z, L = Math.sqrt(ex * ex + ez * ez);
  if (L < 0.05) return out;
  const nx = -ez / L, nz = ex / L, hw = br.width / 2;
  const at = (u: number, s: number) => ({ x: br.a.x + ex * u + nx * s, z: br.a.z + ez * u + nz * s });
  const top = (u: number) => { const c = at(u, 0); return ground(c.x, c.z) + bridgeProfile(br, L, u).y; };
  const N = Math.max(6, Math.ceil(L / 0.11));   // planks
  const us = Array.from({ length: N + 1 }, (_, i) => i / N);
  const DECK = 0.07;   // deck thickness under the planks

  // Deck, side beams and underside: one vertex-coloured mesh, flat shaded.
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const quad = (p: [number, number, number][], hex: string) => {
    const k = pos.length / 3, c = Color3.FromHexString(hex);
    for (const v of p) { pos.push(...v); col.push(c.r, c.g, c.b, 1); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const V = (u: number, s: number, dy: number): [number, number, number] => { const p = at(u, s); return [p.x, top(u) + dy, p.z]; };
  const sideDown = style === 'stone';   // stone: built solid down to the ground
  for (let i = 0; i < N; i++) {
    const u0 = us[i]!, u1 = us[i + 1]!;
    quad([V(u0, -hw, 0), V(u1, -hw, 0), V(u1, hw, 0), V(u0, hw, 0)], look.deck[i % 2]!);   // planks across
    for (const s of [-1, 1]) {
      const o = s * (hw + 0.012);
      const lo = (u: number) => (sideDown ? ground(at(u, o).x, at(u, o).z) - 0.05 - top(u) : -DECK);
      const a = V(u0, o, 0.018), b = V(u1, o, 0.018), c = V(u1, o, lo(u1)), d = V(u0, o, lo(u0));
      quad(s > 0 ? [a, b, c, d] : [b, a, d, c], look.side);
    }
    quad([V(u0, hw, -DECK), V(u1, hw, -DECK), V(u1, -hw, -DECK), V(u0, -hw, -DECK)], look.under);
  }
  const deck = new Mesh('bridge', scene), vd = new VertexData();
  vd.positions = pos; vd.colors = col; vd.indices = idx;
  const normals: number[] = []; VertexData.ComputeNormals(pos, idx, normals); vd.normals = normals;
  vd.applyToMesh(deck);
  deck.hasVertexAlpha = false;
  deck.convertToFlatShadedMesh();
  // Both faces of every quad: the winding of the sides depends on which way the bridge runs.
  deck.material = ps1Material(scene, 'bridge'); deck.material.backFaceCulling = false; mats.push(deck.material);
  out.push(deck);

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, turn = 0) => {
    const m = MeshBuilder.CreateBox('bridge-part', { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z); m.rotation.y = turn; m.material = flat(scene, hex); out.push(m); return m;
  };
  const turn = Math.atan2(ex, ez);

  // Piers: pairs of posts under the deck where it's high enough to see under (not under a solid stone bridge).
  if (!sideDown) {
    const step = style === 'plank' ? 0.6 : 0.5;
    for (let k = 1; k * step < L - 0.15; k++) {
      const u = (k * step) / L, y = top(u) - DECK;
      for (const s of [-1, 1]) {
        const p = at(u, s * (hw - 0.05)), g = ground(p.x, p.z) - 0.12;
        if (y - g < 0.06) continue;
        const m = MeshBuilder.CreateCylinder('bridge-pier', { diameter: 0.05, height: y - g, tessellation: 6 }, scene);
        m.position.set(p.x, (y + g) / 2, p.z); m.material = flat(scene, look.pier); out.push(m);
      }
    }
  }

  // Posts and rails. With rails: posts all along both sides, a handrail and a lower rail following the deck.
  // Without: only the end posts, set just outside the deck.
  const POST_H = style === 'stone' ? 0.16 : 0.24, RAIL_GAP = 0.32;
  const postAt = (u: number, s: number, end: boolean) => {
    const off = br.rails ? hw + 0.025 : hw + 0.06, p = at(u, s * off), y = top(Math.min(1, Math.max(0, u)));
    const h = end ? POST_H + 0.05 : POST_H;
    box(style === 'stone' ? 0.07 : 0.045, h, style === 'stone' ? 0.07 : 0.045, p.x, y + h / 2 - 0.02, p.z, look.post, turn);
    if (end && style === 'arch') {
      // Giboshi: a bronze onion with a point, on each end post.
      const bulb = MeshBuilder.CreateSphere('bridge-giboshi', { diameter: 0.07, segments: 4 }, scene);
      bulb.position.set(p.x, y + h + 0.01, p.z); bulb.scaling.y = 0.8; bulb.material = flat(scene, look.cap); out.push(bulb);
      const tip = MeshBuilder.CreateCylinder('bridge-giboshi', { diameterTop: 0, diameterBottom: 0.035, height: 0.06, tessellation: 4 }, scene);
      tip.position.set(p.x, y + h + 0.06, p.z); tip.material = flat(scene, look.cap); out.push(tip);
    }
  };
  for (const s of [-1, 1]) for (const u of [0, 1]) postAt(u, s, true);
  if (br.rails) {
    const n = Math.max(1, Math.round(L / RAIL_GAP));
    for (const s of [-1, 1]) {
      for (let k = 1; k < n; k++) postAt(k / n, s, false);
      // Rails: a straight piece per plank, following the curve.
      for (const [dy, th] of style === 'stone' ? [[0.13, 0.05]] : [[POST_H - 0.02, 0.035], [0.1, 0.022]]) {
        for (let i = 0; i < N; i++) {
          const u0 = us[i]!, u1 = us[i + 1]!, p0 = at(u0, s * (hw + 0.025)), p1 = at(u1, s * (hw + 0.025));
          const y0 = top(u0) + dy!, y1 = top(u1) + dy!, seg = Math.sqrt((p1.x - p0.x) ** 2 + (p1.z - p0.z) ** 2 + (y1 - y0) ** 2);
          const m = box(th!, th!, seg + 0.01, (p0.x + p1.x) / 2, (y0 + y1) / 2, (p0.z + p1.z) / 2, look.post);
          m.rotation.set(-Math.atan2(y1 - y0, Math.sqrt((p1.x - p0.x) ** 2 + (p1.z - p0.z) ** 2)), turn, 0);
        }
      }
    }
  }
  // One mesh per colour (posts, rails and piers are many small pieces).
  const groups = new Map<Material, Mesh[]>();
  for (const m of out.slice(1)) { const k = m.material!; groups.set(k, [...(groups.get(k) ?? []), m]); }
  const merged = [deck];
  for (const list of groups.values()) { const m = list.length > 1 ? Mesh.MergeMeshes(list, true, true) : list[0]!; if (m) merged.push(m); }
  return merged;
}

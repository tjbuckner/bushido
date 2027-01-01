/**
 * Ink-brush trails (presentation only): your putt is painted on the green as a sumi-e brush stroke while
 * the ball rolls: it presses in thick, wobbles a little, and lifts off thin where the ball stops. Then it
 * fades. A hole in one turns the stroke red (the one colour the film look keeps). You see how your last
 * putt curved, which helps you read the slope for the next one.
 */
import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { makeDecal } from '../render/ps1';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';

const STEP = 0.03;          // a new brush point every 3 cm of travel
const WIDTH = 0.045;        // half-width of the stroke at full press (m)
const FADE = 4;             // seconds to fade once the ball has stopped (a hole in one stays longer)
const Y = 0.006;            // above the felt and the slope marks (0.003-0.004), under the ball rings (0.008); drawn as a decal, so it never sinks in
const ALPHA = 0.45;         // a light wash, not a black line
const INK = '#16120e', RED = '#c8201a';

interface Stroke { pts: { x: number; z: number }[]; mesh: Mesh | null; mat: StandardMaterial; done: boolean; age: number; hold: number }

export function makeInk(scene: Scene) {
  let cur: Stroke | null = null;
  const old: Stroke[] = [];

  /** Rebuild the ribbon: the width presses in over the first few points and lifts off over the last few once finished. */
  function rebuild(s: Stroke): void {
    s.mesh?.dispose();
    s.mesh = null;
    const n = s.pts.length;
    if (n < 2) return;
    const left: Vector3[] = [], right: Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const a = s.pts[Math.max(0, i - 1)]!, b = s.pts[Math.min(n - 1, i + 1)]!;
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
      const press = Math.min(1, (i + 1) / 3), lift = s.done ? Math.min(1, (n - i) / 6) : 1;
      const wobble = 0.85 + 0.15 * Math.sin(i * 1.7) * Math.sin(i * 0.6 + 1);   // a hand-held brush isn't even
      const w = WIDTH * press * (0.35 + 0.65 * lift) * wobble;
      const p = s.pts[i]!, lx = p.x - (dz / l) * w, lz = p.z + (dx / l) * w, rx = p.x + (dz / l) * w, rz = p.z - (dx / l) * w;
      left.push(new Vector3(lx, Y + api.ground(lx, lz), lz));
      right.push(new Vector3(rx, Y + api.ground(rx, rz), rz));
    }
    s.mesh = MeshBuilder.CreateRibbon('ink', { pathArray: [left, right], sideOrientation: Mesh.DOUBLESIDE }, scene);
    s.mesh.material = s.mat;
    s.mesh.isPickable = false;
  }

  const api = {
    /** The ground's height under (x, z) (hills): the page sets it for each hole. */
    ground: (_x: number, _z: number) => 0,
    /** Call every frame with your ball: starts a stroke when it rolls, adds to it, finishes it when it stops. */
    track(x: number, z: number, rolling: boolean): void {
      if (rolling) {
        if (!cur) {
          const mat = makeDecal(new StandardMaterial('ink', scene));
          mat.diffuseColor = Color3.FromHexString(INK); mat.specularColor = Color3.Black();
          mat.disableLighting = true; mat.emissiveColor = Color3.FromHexString(INK); mat.alpha = ALPHA;
          cur = { pts: [{ x, z }], mesh: null, mat, done: false, age: 0, hold: 0 };
        }
        const last = cur.pts[cur.pts.length - 1]!;
        const dx = x - last.x, dz = z - last.z;
        if (dx * dx + dz * dz >= STEP * STEP) { cur.pts.push({ x, z }); rebuild(cur); }
      } else if (cur) {
        cur.pts.push({ x, z });
        cur.done = true; rebuild(cur);
        old.push(cur); cur = null;
      }
    },
    /** A hole in one: the last stroke goes red and lingers. */
    ace(): void {
      const s = cur ?? old[old.length - 1];
      if (!s) return;
      const c = Color3.FromHexString(RED);
      s.mat.diffuseColor = c; s.mat.emissiveColor = c; s.mat.alpha = 0.75; s.hold = 4;
    },
    update(dt: number): void {
      for (let i = old.length - 1; i >= 0; i--) {
        const s = old[i]!;
        s.age += dt;
        const t = (s.age - s.hold) / FADE;
        if (t > 0) s.mat.alpha = Math.max(0, (s.hold > 0 ? 0.75 : ALPHA) * (1 - t));
        if (t >= 1) { s.mesh?.dispose(); s.mat.dispose(); old.splice(i, 1); }
      }
    },
    clear(): void {
      for (const s of [...old, ...(cur ? [cur] : [])]) { s.mesh?.dispose(); s.mat.dispose(); }
      old.length = 0; cur = null;
    },
  };
  return api;
}

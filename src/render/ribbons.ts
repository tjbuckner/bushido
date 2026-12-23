import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Scene, TransformNode } from '@babylonjs/core';
import { flat } from './ps1';

/**
 * Cloth strips that hang from a bone and flutter: headband tails, sash ends. Presentation only
 * (they never touch the sim). Each strip is a chain of points (Verlet integration): every frame a
 * point keeps its last motion (damped), gets gravity and a breeze, and then each link is pulled
 * back to its length. The first point is glued to the bone, so head turns and lunges drag the rest.
 */

export interface RibbonSpec {
  bone: 'head' | 'torso' | 'pelvis';
  anchor: [number, number, number];      // bone-local, metres (as authored in characters.py)
  color: string;
  length: number;
  width: number;
  segments?: number;
  /** -1 / 1: which way this strip fans out and twists (a pair of tails gets one of each). */
  side?: number;
}

const GRAVITY = new Vector3(0, -6, 0);  // a bit under real gravity: cloth has drag
const DAMPING = 0.9;

/** A standoff gust (set by the game, 0..1, fading): headband tails stream downwind. */
export const WIND = { gust: 0, dir: 1 as 1 | -1 };

export class Ribbon {
  private pts: Vector3[];
  private prev: Vector3[];
  private readonly n: number;
  private readonly link: number;
  private readonly mesh: Mesh;
  private t = Math.random() * 10;

  constructor(scene: Scene, private bone: TransformNode, private spec: RibbonSpec, private head?: TransformNode) {
    this.n = (spec.segments ?? 6) + 1;
    this.link = spec.length / (this.n - 1);
    const a = this.anchor();
    this.pts = Array.from({ length: this.n }, (_, i) => a.add(new Vector3(0, -i * this.link, 0)));
    this.prev = this.pts.map((p) => p.clone());
    this.mesh = MeshBuilder.CreateRibbon('ribbon', { pathArray: this.paths(), updatable: true, sideOrientation: Mesh.DOUBLESIDE }, scene);
    this.mesh.material = flat(scene, spec.color);
    const obs = scene.onBeforeRenderObservable.add(() => this.step(scene.getEngine().getDeltaTime() / 1000));
    bone.onDisposeObservable.add(() => { scene.onBeforeRenderObservable.remove(obs); this.mesh.dispose(); });
  }

  get meshes(): Mesh[] { return [this.mesh]; }

  private anchor(): Vector3 {
    const [x, y, z] = this.spec.anchor;
    return Vector3.TransformCoordinates(new Vector3(x, y, z), this.bone.computeWorldMatrix(true));
  }

  private paths(): Vector3[][] {
    // Width runs across the bone, twisted toward its back by the strip's side, so a pair of tails
    // shows its faces from behind and from the side instead of hanging edge-on.
    const m = this.bone.getWorldMatrix();
    const s = this.spec.side ?? 0;
    const x = Vector3.TransformNormal(new Vector3(1, 0, 0), m).normalize();
    const z = Vector3.TransformNormal(new Vector3(0, 0, 1), m).normalize();
    const side = x.scale(0.75).add(z.scale(s * 0.66)).normalize().scale(this.spec.width / 2);
    return [this.pts.map((p) => p.subtract(side)), this.pts.map((p) => p.add(side))];
  }

  private step(dt: number): void {
    // The strip lives in world space, not under the fighter: when the fighter is hidden (pooled between
    // rounds, swapped out for the kill replay's copy) it must hide too, or it hangs in the air where the
    // head was, like a headband left behind. Back on: re-hang from the head.
    const on = this.bone.isEnabled();
    if (on !== this.mesh.isEnabled()) {
      this.mesh.setEnabled(on);
      if (on) { const a = this.anchor(); this.pts = this.pts.map((_, i) => a.add(new Vector3(0, -i * this.link, 0))); this.prev = this.pts.map((p) => p.clone()); }
    }
    if (!on) return;
    dt = Math.min(dt, 1 / 30);
    if (dt <= 0) return;
    this.t += dt;
    const a = this.anchor();
    if (Vector3.Distance(a, this.pts[0]!) > 1) {            // teleported (new round): start hanging again
      this.pts = this.pts.map((_, i) => a.add(new Vector3(0, -i * this.link, 0)));
      this.prev = this.pts.map((p) => p.clone());
    }
    // A gusting breeze, so the tails never hang dead still.
    const wind = new Vector3(Math.sin(this.t * 1.3) * 1.2 + 0.6 + WIND.gust * WIND.dir * 9, Math.sin(this.t * 2.1) * 0.4, Math.cos(this.t * 0.9) * 1.0);
    // Cloth streams back from the knot and fans apart (relative to the head, so it follows turns).
    const m = this.bone.getWorldMatrix();
    const back = Vector3.TransformNormal(new Vector3(0, 0, -1), m).normalize().scale(4.5);
    const out = Vector3.TransformNormal(new Vector3(1, 0, 0), m).normalize().scale((this.spec.side ?? 0) * 1.6);
    const acc = GRAVITY.add(wind).add(back).add(out).scale(dt * dt);
    this.pts[0] = a; this.prev[0] = a.clone();
    for (let i = 1; i < this.n; i++) {
      const p = this.pts[i]!, v = p.subtract(this.prev[i]!).scale(DAMPING);
      this.prev[i] = p.clone();
      this.pts[i] = p.add(v).add(acc);
    }
    const centre = this.head?.getAbsolutePosition();
    for (let k = 0; k < 4; k++) {
      for (let i = 1; i < this.n; i++) {                      // links keep their length
        const p0 = this.pts[i - 1]!, p1 = this.pts[i]!;
        const d = p1.subtract(p0), l = d.length() || 1e-6;
        this.pts[i] = p0.add(d.scale(this.link / l));
      }
      if (centre) for (let i = 1; i < this.n; i++) {          // and stay outside the head
        const d = this.pts[i]!.subtract(centre), l = d.length();
        if (l < 0.1 && l > 1e-6) this.pts[i] = centre.add(d.scale(0.1 / l));
      }
    }
    MeshBuilder.CreateRibbon('ribbon', { pathArray: this.paths(), instance: this.mesh });
  }
}

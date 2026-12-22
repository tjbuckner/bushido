import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { loadModel } from './models';

/**
 * "Ooh" cameo (a "Toasty!"-style gag): a small caricature of director Akira Kurosawa pops up in the
 * bottom corner, flinches and covers his mouth when someone takes a cut to the groin. The bust is
 * parented to the camera (so it rides along with kill cams and gets the PS1 look like everything
 * else) and drawn in its own rendering group, on top of the scene. Presentation only.
 */
const DIST = 1.25;        // metres in front of the camera
const DUR = 1.7;          // seconds on screen
const SCALE = 0.5;        // the bust is life size; on screen it's a small corner pop-in

const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

export class Cameo {
  private root: TransformNode;
  private head: Mesh | null = null;
  private hand: Mesh | null = null;
  private t = -1;
  private side = 1;
  private ready = false;
  /** Dev (?cameo=hold): stay on screen, frozen mid-wince, for looking at the model. */
  hold = false;

  constructor(private scene: Scene, private camera: Camera, base: string) {
    this.root = new TransformNode('cameo', scene);
    this.root.parent = camera;
    this.root.setEnabled(false);
    this.root.scaling.setAll(SCALE);
    loadModel(scene, `${base}models/kurosawa.glb`).then((tpl) => {
      // His own copy of the model material, toned down: the fighters' fill light, rim glow and texture
      // boost washed the painted face out to white (worst in the black-and-white looks).
      const mat = tpl.material.clone('cameo-mat');
      mat.emissiveColor = new Color3(0.18, 0.18, 0.18);
      mat.emissiveFresnelParameters.isEnabled = false;
      if (mat.diffuseTexture) mat.diffuseTexture.level = 0.9;
      const take = (name: string) => {
        const src = tpl.parts.get(name);
        if (!src) return null;
        const m = src.clone(`cameo-${name}`, this.root)!;
        m.setEnabled(true);
        m.renderingGroupId = 2;         // over the scene and the fighters
        m.material = mat;
        return m;
      };
      take('bust'); this.head = take('head'); this.hand = take('hand');
      this.ready = true;
    }).catch(() => { /* no model: no cameo */ });
  }

  get active(): boolean { return this.t >= 0; }

  /** Pop up on that side of the screen (1 = right, -1 = left). Ignored while already showing. */
  show(side: 1 | -1 = 1): void {
    if (!this.ready || this.active) return;
    this.side = side;
    this.t = 0;
    this.root.setEnabled(true);
  }

  update(dt: number, aspect: number): void {
    if (this.t < 0) return;
    this.t += dt;
    if (this.hold) this.t = Math.min(this.t, 0.9);
    const t = this.t;
    if (t > DUR) { this.t = -1; this.root.setEnabled(false); return; }
    // Bottom corner of the view at DIST: rises in, holds, sinks out.
    const halfH = DIST * Math.tan(this.camera.fov / 2), halfW = halfH * aspect;
    const up = ease(t / 0.2) * (1 - ease((t - (DUR - 0.25)) / 0.25));
    this.root.position.set(this.side * (halfW - 0.14), -halfH - 0.16 + up * 0.34, DIST);
    // The model faces +z; turn it round to face the camera, then three-quarters toward the middle of the stage.
    this.root.rotation.set(0, Math.PI + this.side * 0.5, 0);
    // The flinch: head snaps back and to the side, then a little shake while the hand covers the mouth.
    const flinch = ease((t - 0.15) / 0.1) * (1 - 0.4 * ease((t - 0.5) / 0.4));
    const shake = t > 0.3 && t < 1.2 ? Math.sin(t * 38) * 0.04 * (1.2 - t) : 0;
    // Chin up a little throughout, so the glasses show under the brim (the camera is level with him).
    if (this.head) this.head.rotation.set(-0.22 - 0.25 * flinch, shake, 0.12 * flinch * this.side);
    if (this.hand) {
      const lift = ease((t - 0.2) / 0.2);
      // From below the frame up to in front of the mouth (head space: mouth ~0.12 up, 0.1 forward).
      const from = new Vector3(0.14, -0.45, 0.16), to = new Vector3(0.05, 0.0, 0.13);
      this.hand.position.copyFrom(Vector3.Lerp(from, to, lift));
      this.hand.position.x *= -this.side;          // the hand on the screen-edge side, so his face stays clear toward the stage
      this.hand.rotation.set(-0.15 - 0.35 * flinch, 0, (0.25 + 0.2 * (1 - lift)) * -this.side);   // fingers angled in across the corner of the mouth
    }
  }
}

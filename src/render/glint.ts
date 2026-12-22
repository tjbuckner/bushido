import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Charged-cut glimmer (presentation only). While a cut charges, a bright edge runs down the blade from
 * the tip toward the hilt; at full charge a four-point star flares at the tip (with the 'shing'
 * played by the caller) and keeps twinkling until the cut goes. Red in the black-and-white looks,
 * where red is the only colour on screen.
 */
export class Glint {
  private edge: Mesh;
  private star: TransformNode;
  private mat: StandardMaterial;
  private starT = -1;   // seconds since full charge (-1: not full)

  constructor(scene: Scene, weaponBone: TransformNode, private bladeStart: number, private bladeLength: number) {
    this.mat = new StandardMaterial('glint', scene);
    this.mat.disableLighting = true;
    this.mat.emissiveColor = Color3.White();
    this.edge = MeshBuilder.CreateBox('glintEdge', { width: 0.035, height: 1, depth: 0.02 }, scene);
    this.edge.material = this.mat;
    this.edge.parent = weaponBone;
    this.edge.isPickable = false;
    this.star = new TransformNode('glintStar', scene);
    this.star.parent = weaponBone;
    this.star.position.y = bladeStart + bladeLength;
    this.star.billboardMode = TransformNode.BILLBOARDMODE_ALL;
    for (const [w, h, rz] of [[0.5, 0.03, 0], [0.5, 0.03, Math.PI / 2], [0.2, 0.022, Math.PI / 4], [0.2, 0.022, -Math.PI / 4]] as const) {
      const ray = MeshBuilder.CreatePlane('glintRay', { width: w, height: h, sideOrientation: 2 }, scene);
      ray.material = this.mat; ray.parent = this.star; ray.rotation.z = rz; ray.isPickable = false;
    }
    this.hide();
  }

  /** The meshes hang off the weapon bone (disposed with the puppet); the material is ours. */
  dispose(): void { this.mat.dispose(); }

  private hide(): void { this.edge.setEnabled(false); this.star.setEnabled(false); this.starT = -1; }

  /**
   * @param frac   charge / full charge (0 = none); >= 1 is full
   * @returns true on the frame the charge becomes full (play the 'shing')
   */
  update(frac: number, dt: number, mono: boolean): boolean {
    if (frac <= 0) { this.hide(); return false; }
    this.mat.emissiveColor = mono ? new Color3(1, 0.1, 0.1) : new Color3(1, 1, 0.94);
    const f = Math.min(1, frac);
    const len = Math.max(0.01, this.bladeLength * f);
    this.edge.setEnabled(true);
    this.edge.scaling.y = len;
    this.edge.position.y = this.bladeStart + this.bladeLength - len / 2;   // grows from the tip toward the hilt
    let full = false;
    if (frac >= 1) {
      if (this.starT < 0) { this.starT = 0; full = true; }
      this.starT += dt;
      // Flare (big, quick), then a smaller twinkle.
      const t = this.starT;
      const s = t < 0.12 ? (t / 0.12) * 1.4 : t < 0.3 ? 1.4 - ((t - 0.12) / 0.18) * 0.8 : 0.6 + 0.15 * Math.sin(t * 18);
      this.star.setEnabled(true);
      this.star.scaling.setAll(s);
      this.star.rotation.z = t * 1.5;
    } else { this.star.setEnabled(false); this.starT = -1; }
    return full;
  }
}

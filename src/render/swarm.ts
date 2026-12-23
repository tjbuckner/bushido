import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';   // side-effect import: enables thinInstanceSetBuffer()

/**
 * Many copies of one small mesh (grass blades, raindrops, snowflakes, petals) as thin instances: the
 * mesh draws every copy from one buffer of matrices in a single draw call. Instanced meshes were scene
 * nodes each: thousands of them meant thousands of world-matrix, bounding-box and visibility updates
 * per frame (the grass stage: 3,800 nodes, most of the frame on a slow CPU).
 *
 * Per copy: position (pos), Euler rotation (rot, same order as a node's .rotation) and scale (scl), all
 * flat arrays the caller edits in place; then flush(). flush(false) only writes positions (copies that
 * never turn or resize, e.g. rain and snow), which is much cheaper.
 */
export class Swarm {
  readonly pos: Float32Array;
  readonly rot: Float32Array;
  readonly scl: Float32Array;
  private readonly buf: Float32Array;

  constructor(readonly mesh: Mesh, readonly count: number) {
    this.pos = new Float32Array(count * 3);
    this.rot = new Float32Array(count * 3);
    this.scl = new Float32Array(count * 3).fill(1);
    this.buf = new Float32Array(count * 16);
    for (let i = 0; i < count; i++) Matrix.IdentityReadOnly.copyToArray(this.buf, i * 16);
    mesh.thinInstanceSetBuffer('matrix', this.buf, 16, false);
    mesh.isVisible = true;
    mesh.alwaysSelectAsActiveMesh = true;   // the copies span the whole stage: no point culling the set
    mesh.isPickable = false;
  }

  set(i: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.rot[k] = rx; this.rot[k + 1] = ry; this.rot[k + 2] = rz;
    this.scl[k] = sx; this.scl[k + 1] = sy; this.scl[k + 2] = sz;
  }

  /** Write the copies into the GPU buffer: full = rotation and scale too (else positions only). */
  flush(full = true): void {
    const { pos, rot, scl, buf } = this;
    if (full) {
      for (let i = 0; i < this.count; i++) {
        const k = i * 3;
        Quaternion.RotationYawPitchRollToRef(rot[k + 1]!, rot[k]!, rot[k + 2]!, Q);
        S.set(scl[k]!, scl[k + 1]!, scl[k + 2]!);
        T.set(pos[k]!, pos[k + 1]!, pos[k + 2]!);
        Matrix.ComposeToRef(S, Q, T, M);
        M.copyToArray(buf, i * 16);
      }
    } else {
      for (let i = 0; i < this.count; i++) {
        const k = i * 3, o = i * 16;
        buf[o + 12] = pos[k]!; buf[o + 13] = pos[k + 1]!; buf[o + 14] = pos[k + 2]!;
      }
    }
    this.mesh.thinInstanceBufferUpdated('matrix');
  }

  /** flush() for copies turned only about y (yaw) and z (roll), no x: grass swaying on its root. The
   *  matrix written out directly (checked against Matrix.Compose to 1e-7), no quaternion. */
  flushYawRoll(): void {
    const { pos, rot, scl, buf } = this;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3, o = i * 16;
      const cy = Math.cos(rot[k + 1]!), sy = Math.sin(rot[k + 1]!), cz = Math.cos(rot[k + 2]!), sz = Math.sin(rot[k + 2]!);
      const a = scl[k]!, b = scl[k + 1]!, c = scl[k + 2]!;
      buf[o] = cz * cy * a; buf[o + 1] = sz * a; buf[o + 2] = -cz * sy * a;
      buf[o + 4] = -sz * cy * b; buf[o + 5] = cz * b; buf[o + 6] = sz * sy * b;
      buf[o + 8] = sy * c; buf[o + 9] = 0; buf[o + 10] = cy * c;
      buf[o + 12] = pos[k]!; buf[o + 13] = pos[k + 1]!; buf[o + 14] = pos[k + 2]!;
    }
    this.mesh.thinInstanceBufferUpdated('matrix');
  }
}

const Q = new Quaternion(), S = new Vector3(), T = new Vector3(), M = new Matrix();

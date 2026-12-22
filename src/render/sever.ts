import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

/**
 * Dismemberment (presentation only): a head or forearm cut clean off by the killing blow. Instead of
 * cloning meshes, the puppet's own bone keeps being driven after the ragdoll has posed the body, so
 * everything hanging off it (face, hat, headband tails, sleeve cuff, fist) flies with it, and a pooled
 * puppet comes back whole when the bone is posed normally again next round.
 * Simulated in the puppet's model space (fighter-local: x right, y up, z forward; floor at y = 0).
 */
export class Severed {
  private pos: Vector3;
  private q: Quaternion;
  private vel: Vector3;
  private spin: Vector3;
  private rests = 0;

  /**
   * @param bone    the bone to carry off (head, foreArmL/R), currently posed at the moment of the cut
   * @param away    local z direction away from the killer (+-1)
   * @param radius  how far the piece's origin sits above the floor when it lies there
   * @param rnd     0..1, varies the toss (deterministic per kill, so replays repeat it)
   */
  constructor(private bone: TransformNode, away: number, private radius: number, rnd: number) {
    this.pos = bone.position.clone();
    this.q = (bone.rotationQuaternion ?? Quaternion.Identity()).clone();
    this.vel = new Vector3((rnd - 0.5) * 0.6, 2.3 + rnd * 0.8, away * (1.1 + rnd * 0.7));
    this.spin = new Vector3(away * (7 + rnd * 5), (rnd - 0.5) * 6, (0.5 - rnd) * 4);
  }

  update(dt: number): void {
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vel.y -= 9.8 * h;
      this.pos.addInPlace(this.vel.scale(h));
      const w = this.spin.length();
      if (w > 1e-4) this.q = Quaternion.RotationAxis(this.spin.scale(1 / w), w * h).multiply(this.q);
      if (this.pos.y < this.radius) {             // hits the floor: thud, skid, roll to a stop
        this.pos.y = this.radius;
        if (this.vel.y < -0.6) this.rests = 0; else this.rests++;
        this.vel.y = -this.vel.y * 0.3;
        this.vel.x *= 0.75; this.vel.z *= 0.75;
        this.spin.scaleInPlace(0.7);
        if (this.rests > 20) { this.vel.setAll(0); this.spin.setAll(0); }
      }
    }
  }

  /** Where the piece is in the world (for the camera to follow it). */
  get world(): Vector3 { return this.bone.getAbsolutePosition(); }
  /** Lying still on the floor. */
  get resting(): boolean { return this.rests > 20; }

  /** Call after the puppet has been posed for the frame. */
  apply(): void {
    this.bone.position.copyFrom(this.pos);
    this.bone.rotationQuaternion = this.q.clone();
  }
}

import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh, Scene } from '@babylonjs/core';
import { flat } from './ps1';

/**
 * Presentation-only particles: blood spray that pools on the floor, and clash sparks.
 * Render code may use Math.random; none of this feeds back into the sim.
 */

interface Particle { mesh: Mesh; vel: Vector3; life: number; kind: 'blood' | 'spark'; landed: boolean }

const MAX_DECALS = 260;

export class Effects {
  private live: Particle[] = [];
  private decals: Mesh[] = [];
  private bloodMats: StandardMaterial[];
  private sparkMat: StandardMaterial;

  constructor(private scene: Scene) {
    this.bloodMats = ['#7a0a0e', '#9c1016', '#5e070a'].map((c) => flat(scene, c));
    this.sparkMat = new StandardMaterial('spark', scene);
    this.sparkMat.emissiveColor = Color3.FromHexString('#fff2b0');
    this.sparkMat.diffuseColor = Color3.Black();
    this.sparkMat.disableLighting = true;
  }

  /** Blood spray from `at`, thrown along `dir` (the cut's direction). Kills spray a lot more. */
  blood(at: Vector3, dir: Vector3, amount: number): void {
    for (let i = 0; i < amount; i++) {
      const s = 0.025 + Math.random() * 0.04;
      const m = MeshBuilder.CreateBox('blood', { size: s }, this.scene);
      m.material = this.bloodMats[i % this.bloodMats.length]!;
      m.position.copyFrom(at);
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      const speed = 1.5 + Math.random() * 3.5;
      const vel = dir.scale(speed).add(new Vector3((Math.random() - 0.5) * 1.6, 1 + Math.random() * 2.6, (Math.random() - 0.5) * 1.6));
      this.live.push({ mesh: m, vel, life: 3, kind: 'blood', landed: false });
    }
  }

  /** One slow drop from a wound; it falls straight down and pools. */
  drip(at: Vector3): void {
    const m = MeshBuilder.CreateBox('drop', { size: 0.018 + Math.random() * 0.012 }, this.scene);
    m.material = this.bloodMats[Math.floor(Math.random() * this.bloodMats.length)]!;
    m.position.copyFrom(at);
    const vel = new Vector3((Math.random() - 0.5) * 0.3, -0.2, (Math.random() - 0.5) * 0.3);
    this.live.push({ mesh: m, vel, life: 4, kind: 'blood', landed: false });
  }

  sparks(at: Vector3, amount = 14): void {
    for (let i = 0; i < amount; i++) {
      const m = MeshBuilder.CreateBox('spark', { width: 0.012, height: 0.012, depth: 0.06 }, this.scene);
      m.material = this.sparkMat;
      m.position.copyFrom(at);
      const vel = new Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().scale(3 + Math.random() * 3);
      m.lookAt(at.add(vel));
      this.live.push({ mesh: m, vel, life: 0.18 + Math.random() * 0.15, kind: 'spark', landed: false });
    }
  }

  private dustMat: StandardMaterial | null = null;
  private glints: { mesh: Mesh; follow: () => Vector3; t: number }[] = [];

  /** A four-point star that follows a point (the sword tip) for a moment: an attack's tell. */
  glint(follow: () => Vector3, color: string): void {
    const mat = new StandardMaterial('glint', this.scene);
    mat.emissiveColor = Color3.FromHexString(color);
    mat.diffuseColor = Color3.Black();
    mat.disableLighting = true;
    const a = MeshBuilder.CreateBox('glint', { width: 0.32, height: 0.025, depth: 0.001 }, this.scene);
    const b = MeshBuilder.CreateBox('glint2', { width: 0.025, height: 0.32, depth: 0.001 }, this.scene);
    a.material = b.material = mat;
    b.parent = a;
    a.billboardMode = 7;                       // always face the camera
    a.position.copyFrom(follow());
    this.glints.push({ mesh: a, follow, t: 0 });
  }

/** Steel on steel: a big white four-point star (bigger than the attack tell) at the contact point. */
  clashStar(at: Vector3, size = 1): void {
    const mat = new StandardMaterial('clash-star', this.scene);
    mat.emissiveColor = Color3.White(); mat.diffuseColor = Color3.Black(); mat.disableLighting = true;
    const s = 0.9 * size;
    const a = MeshBuilder.CreateBox('star', { width: s, height: 0.04, depth: 0.001 }, this.scene);
    const b = MeshBuilder.CreateBox('star2', { width: 0.04, height: s, depth: 0.001 }, this.scene);
    const c = MeshBuilder.CreateBox('star3', { width: s * 0.45, height: 0.025, depth: 0.001 }, this.scene);
    const d = MeshBuilder.CreateBox('star4', { width: s * 0.45, height: 0.025, depth: 0.001 }, this.scene);
    c.rotation.z = Math.PI / 4; d.rotation.z = -Math.PI / 4;
    a.material = b.material = c.material = d.material = mat;
    b.parent = c.parent = d.parent = a;
    a.billboardMode = 7;
    const p = at.clone();
    a.position.copyFrom(p);
    this.glints.push({ mesh: a, follow: () => p, t: 0 });
  }

  /** A puff of dust at the feet (knockdowns): grey sparks that drift up and fade. */
  dust(at: Vector3): void {
    for (let i = 0; i < 16; i++) {
      const m = MeshBuilder.CreateBox('dust', { size: 0.04 + Math.random() * 0.04 }, this.scene);
      m.material = this.dustMat ??= flat(this.scene, '#8f8576');
      m.position.copyFrom(at);
      const vel = new Vector3((Math.random() - 0.5) * 2.2, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2);
      this.live.push({ mesh: m, vel, life: 0.35 + Math.random() * 0.3, kind: 'spark', landed: false });
    }
  }

  update(dt: number): void {
    this.glints = this.glints.filter((g) => {
      g.t += dt;
      const u = g.t / 0.3;
      if (u >= 1) { g.mesh.material?.dispose(); g.mesh.dispose(); return false; }
      g.mesh.position.copyFrom(g.follow());
      const k = u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75;   // pop in, fade out
      g.mesh.scaling.setAll(0.2 + k);
      g.mesh.rotation.z = u * 1.2;
      return true;
    });
    this.live = this.live.filter((p) => {
      p.life -= dt;
      if (p.kind === 'blood') p.vel.y -= 9.8 * dt;
      p.mesh.position.addInPlace(p.vel.scale(dt));
      if (p.kind === 'blood' && p.mesh.position.y <= 0.004) {
        // Land: flatten into a little pool on the floor and keep it until the round resets.
        p.mesh.position.y = 0.004 + Math.random() * 0.002;
        p.mesh.rotation.set(0, Math.random() * 3, 0);
        p.mesh.scaling.set(1.8 + Math.random() * 1.5, 0.05, 1.4 + Math.random() * 1.5);
        this.decals.push(p.mesh);
        if (this.decals.length > MAX_DECALS) this.decals.shift()!.dispose();
        return false;
      }
      if (p.life <= 0) { p.mesh.dispose(); return false; }
      return true;
    });
  }

  clear(): void {
    for (const p of this.live) p.mesh.dispose();
    for (const g of this.glints) { g.mesh.material?.dispose(); g.mesh.dispose(); }
    this.glints = [];
    for (const d of this.decals) d.dispose();
    this.live = [];
    this.decals = [];
  }
}

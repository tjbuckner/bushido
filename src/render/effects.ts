import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh, Scene } from '@babylonjs/core';
import { flat, makeDecal } from './ps1';

/**
 * Presentation-only particles: blood spray that pools on the floor, and clash sparks.
 * Render code may use Math.random; none of this feeds back into the sim.
 */

interface Particle { mesh: Mesh; vel: Vector3; life: number; kind: 'blood' | 'spark' | 'steel'; landed: boolean; len?: number; max?: number }
interface Jet { follow: () => Vector3; dir: () => Vector3; t: number; dur: number; rate: number; acc: number }

const MAX_DECALS = 260;

export class Effects {
  private live: Particle[] = [];
  private decals: Mesh[] = [];
  private bloodMats: StandardMaterial[];
  private poolMats: StandardMaterial[];
  private jets: Jet[] = [];
  private sparkMat: StandardMaterial;

  constructor(private scene: Scene) {
    // Unlit, so blood stays the same red in any light (and survives the black-and-white look's red key).
    const unlit = (c: string, name: string) => { const m = new StandardMaterial(name, scene); m.emissiveColor = Color3.FromHexString(c); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.disableLighting = true; return m; };
    this.bloodMats = ['#b01018', '#c8141e', '#8e0c12'].map((c) => { const m = unlit(c, 'blood'); makeDecal(m, 0); m.disableDepthWrite = false; return m; });
    this.poolMats = ['#86090f', '#9a0c13', '#740810'].map((c) => makeDecal(unlit(c, 'pool')));
    this.sparkMat = new StandardMaterial('spark', scene);
    this.sparkMat.emissiveColor = Color3.FromHexString('#fffbea');
    this.sparkMat.diffuseColor = Color3.Black();
    this.sparkMat.disableLighting = true;
  }

  /** Blood spray from `at`, thrown along `dir` (the cut's direction). Kills spray a lot more. */
  blood(at: Vector3, dir: Vector3, amount: number): void {
    // A fan of streaks along the cut, like the spray in a 60s chanbara: most fast and tight to the
    // cut's line, a few slower fat drops.
    for (let i = 0; i < amount; i++) {
      const fast = Math.random() < 0.7;
      const speed = fast ? 3 + Math.random() * 4 : 1.2 + Math.random() * 2;
      const spread = fast ? 0.9 : 1.8;
      const vel = dir.scale(speed).add(new Vector3((Math.random() - 0.5) * spread, 0.8 + Math.random() * 2.2, (Math.random() - 0.5) * spread));
      this.spawnDrop(at, vel, fast ? 0.011 : 0.02, i);
    }
  }

  /**
   * An arterial jet: pulses of streaks from a moving point (the wound) for `dur` seconds, the
   * Sanjuro geyser. `dir` is re-read each frame so the jet follows a falling body.
   */
  jet(follow: () => Vector3, dir: () => Vector3, dur = 1.4, rate = 90): void {
    this.jets.push({ follow, dir, t: 0, dur, rate, acc: 0 });
  }

  private spawnDrop(at: Vector3, vel: Vector3, thick: number, i: number): void {
    const m = MeshBuilder.CreateBox('blood', { width: thick, height: thick, depth: 1 }, this.scene);
    m.material = this.bloodMats[i % this.bloodMats.length]!;
    m.position.copyFrom(at);
    this.live.push({ mesh: m, vel, life: 3, kind: 'blood', landed: false, len: thick * (2 + Math.random() * 2) });
  }

  /** One slow drop from a wound; it falls straight down and pools. */
  drip(at: Vector3): void {
    this.spawnDrop(at, new Vector3((Math.random() - 0.5) * 0.3, -0.2, (Math.random() - 0.5) * 0.3), 0.014, Math.floor(Math.random() * 3));
  }


  /**
   * Steel sparks: white-hot streaks like the blood spray, stretched along their flight, falling
   * under gravity and skipping off the floor, then dying out. Mostly fast and short-lived, a few
   * slower ones that arc to the ground.
   */
  sparks(at: Vector3, amount = 14): void {
    for (let i = 0; i < Math.round(amount * 1.6); i++) {
      const m = MeshBuilder.CreateBox('spark', { width: 0.014, height: 0.014, depth: 1 }, this.scene);
      m.material = this.sparkMat;
      m.position.copyFrom(at);
      const fast = Math.random() < 0.75;
      const vel = new Vector3(Math.random() - 0.5, 0.15 + Math.random() * 0.85, Math.random() - 0.5).normalize()
        .scale(fast ? 4 + Math.random() * 4 : 1.5 + Math.random() * 2);
      m.lookAt(at.add(vel));
      const life = fast ? 0.25 + Math.random() * 0.25 : 0.6 + Math.random() * 0.5;
      this.live.push({ mesh: m, vel, life, max: life, kind: 'steel', landed: false });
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
    this.jets = this.jets.filter((j) => {
      j.t += dt;
      if (j.t >= j.dur) return false;
      const pulse = 0.55 + 0.45 * Math.max(0, Math.sin(j.t * 14));          // heartbeat spurts
      const fade = 1 - j.t / j.dur;
      j.acc += j.rate * dt * pulse * fade;
      const at = j.follow(), d = j.dir();
      while (j.acc >= 1) {
        j.acc -= 1;
        const sp = (2.5 + Math.random() * 2.5) * (0.4 + 0.6 * fade);
        const vel = d.scale(sp).add(new Vector3((Math.random() - 0.5) * 0.5, 0.6 + Math.random() * 1.2, (Math.random() - 0.5) * 0.5));
        this.spawnDrop(at, vel, 0.013, Math.floor(Math.random() * 3));
      }
      return true;
    });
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
      if (p.kind === 'steel') {
        p.vel.y -= 7 * dt;
        if (p.mesh.position.y <= 0.01 && p.vel.y < 0) { p.mesh.position.y = 0.01; p.vel.y *= -0.35; p.vel.x *= 0.5; p.vel.z *= 0.5; }
        const sp = p.vel.length();
        const fade = Math.max(0, p.life / (p.max ?? 0.3));
        p.mesh.scaling.set(0.5 + fade * 0.7, 0.5 + fade * 0.7, Math.max(0.01, Math.min(0.16, sp * 0.018)) * (0.4 + fade * 0.6));
        if (sp > 0.01) p.mesh.lookAt(p.mesh.position.add(p.vel));
      }
      if (p.kind === 'blood' && p.len !== undefined) {
        // Stretch each drop along its flight: long streaks when fast, beads when slow.
        const sp = p.vel.length();
        p.mesh.scaling.z = Math.min(0.14, p.len + sp * 0.012);
        if (sp > 0.01) p.mesh.lookAt(p.mesh.position.add(p.vel));
      }
      if (p.kind === 'blood' && p.mesh.position.y <= 0.004) {
        // Land: flatten into a little pool on the floor and keep it until the round resets.
        // Splat: stretched along the direction it was travelling.
        const flat2 = new Vector3(p.vel.x, 0, p.vel.z);
        p.mesh.position.y = 0.028;   // above plank seams and leaves
        p.mesh.rotation.set(0, flat2.length() > 0.01 ? Math.atan2(flat2.x, flat2.z) : Math.random() * 3, 0);
        p.mesh.scaling.set(1.5 + Math.random() * 2, 0.05, Math.min(0.2, 0.03 + flat2.length() * 0.015) * (1 + Math.random() * 0.6));
        p.mesh.material = this.poolMats[Math.floor(Math.random() * this.poolMats.length)]!;
        this.decals.push(p.mesh);
        if (this.decals.length > MAX_DECALS) this.decals.shift()!.dispose();
        return false;
      }
      if (p.life <= 0) { p.mesh.dispose(); return false; }
      return true;
    });
  }

  clear(): void {
    this.jets = [];
    for (const p of this.live) p.mesh.dispose();
    for (const g of this.glints) { g.mesh.material?.dispose(); g.mesh.dispose(); }
    this.glints = [];
    for (const d of this.decals) d.dispose();
    this.live = [];
    this.decals = [];
  }
}

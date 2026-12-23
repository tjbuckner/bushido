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

interface Particle { mesh: Mesh; vel: Vector3; life: number; kind: 'blood' | 'spark' | 'steel' | 'tuft'; spin?: Vector3; landed: boolean; len?: number; max?: number; size: number }
type PoolKind = 'blood' | 'spark' | 'dust';
interface Jet { follow: () => Vector3; dir: () => Vector3; t: number; dur: number; rate: number; acc: number }

const MAX_DECALS = 260;

export class Effects {
  private live: Particle[] = [];
  private decals: Mesh[] = [];
  /** Set by the game to the current stage's Stage.bloodLand: true = the stage took a landing blood drop. */
  onLand: ((x: number, z: number, size: number) => boolean) | null = null;
  private bloodMats: StandardMaterial[];
  private poolMats: StandardMaterial[];
  private jets: Jet[] = [];
  private sparkMat: StandardMaterial;
  /**
   * Particles and floor pools reuse meshes instead of building new ones: a fight used to create
   * hundreds of boxes (garbage for the GC to collect mid-fight). All are unit boxes, sized by scaling.
   */
  private pools: Record<PoolKind, Mesh[]> = { blood: [], spark: [], dust: [] };
  private glintMats = new Map<string, StandardMaterial>();

  private take(kind: PoolKind): Mesh {
    const m = this.pools[kind].pop() ?? MeshBuilder.CreateBox(kind, { size: 1 }, this.scene);
    m.setEnabled(true);
    m.rotation.set(0, 0, 0); m.rotationQuaternion = null;
    return m;
  }
  private give(m: Mesh): void {
    m.setEnabled(false);
    const k = m.name as PoolKind;
    if (k in this.pools) this.pools[k].push(m); else m.dispose();
  }
  private glintMat(color: string): StandardMaterial {
    let m = this.glintMats.get(color);
    if (!m) {
      m = new StandardMaterial(`glint-${color}`, this.scene);
      m.emissiveColor = Color3.FromHexString(color); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.disableLighting = true;
      this.glintMats.set(color, m);
    }
    return m;
  }

  constructor(private scene: Scene) {
    // Unlit, so blood stays the same red in any light (and survives the black-and-white look's red key).
    const unlit = (c: string, name: string) => { const m = new StandardMaterial(name, scene); m.emissiveColor = Color3.FromHexString(c); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.disableLighting = true; return m; };
    this.bloodMats = ['#b01018', '#c8141e', '#8e0c12'].map((c) => { const m = unlit(c, 'blood'); makeDecal(m, 0); m.disableDepthWrite = false; return m; });
    this.poolMats = ['#86090f', '#9a0c13', '#740810'].map((c) => makeDecal(unlit(c, 'pool')));
    this.sparkMat = new StandardMaterial('spark', scene);
    this.sparkMat.emissiveColor = Color3.FromHexString('#fffbea');
    this.sparkMat.diffuseColor = Color3.Black();
    this.sparkMat.disableLighting = true;
    this.dustMat = flat(scene, '#8f8576');
    // Fill the pools up front: a killing blow sprays ~70 drops at once, and building those boxes
    // mid-fight made the first kill of a match a long frame.
    for (const [k, n] of [['blood', 170], ['spark', 48], ['dust', 48]] as const) for (let i = 0; i < n; i++) this.give(MeshBuilder.CreateBox(k, { size: 1 }, scene));
    // Warm every effect shader up front: the first blood of a match used to stall a frame ~200 ms.
    // Compiling isn't enough (the GPU driver finishes the job on the first real draw), so each
    // material is drawn once on a speck in front of the camera during the first frames (update()).
    for (const m of [...this.bloodMats, ...this.poolMats, this.sparkMat, this.dustMat, this.glintMat('#ffffff')]) {
      const p = this.take('blood');
      p.material = m;
      p.scaling.setAll(0.0005);
      p.alwaysSelectAsActiveMesh = true;
      this.probes.push(p);
    }
    // The wound flash (puppet.ts renderOverlay) has its own shader: warm that too.
    const o = this.take('blood');
    o.material = this.sparkMat; o.scaling.setAll(0.0005); o.alwaysSelectAsActiveMesh = true;
    o.renderOverlay = true; o.overlayAlpha = 0.01; o.overlayColor = new Color3(0.9, 0.06, 0.08);
    this.probes.push(o);
  }
  private probes: Mesh[] = [];
  private probeFrames = 0;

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
    // Chunky PS1 blood, after BB2: a share of square, unstretched blobs that hang in the air with the streaks.
    for (let i = 0; i < Math.round(amount * 0.25); i++) {
      const vel = dir.scale(1 + Math.random() * 3).add(new Vector3((Math.random() - 0.5) * 1.6, 1 + Math.random() * 2.4, (Math.random() - 0.5) * 1.6));
      this.spawnDrop(at, vel, 0.028 + Math.random() * 0.03, i, true);
    }
  }

  /**
   * An arterial jet: pulses of streaks from a moving point (the wound) for `dur` seconds, the
   * Sanjuro geyser. `dir` is re-read each frame so the jet follows a falling body.
   */
  jet(follow: () => Vector3, dir: () => Vector3, dur = 1.4, rate = 90): void {
    this.jets.push({ follow, dir, t: 0, dur, rate, acc: 0 });
  }

  private spawnDrop(at: Vector3, vel: Vector3, thick: number, i: number, chunk = false): void {
    const m = this.take('blood');
    m.material = this.bloodMats[i % this.bloodMats.length]!;
    m.position.copyFrom(at);
    m.scaling.set(thick, thick, chunk ? thick : 1);
    this.live.push({ mesh: m, vel, life: 3, kind: 'blood', landed: false, len: chunk ? undefined : thick * (2 + Math.random() * 2), size: thick });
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
      const m = this.take('spark');
      m.material = this.sparkMat;
      m.scaling.set(0.014, 0.014, 1);
      m.position.copyFrom(at);
      const fast = Math.random() < 0.75;
      const vel = new Vector3(Math.random() - 0.5, 0.15 + Math.random() * 0.85, Math.random() - 0.5).normalize()
        .scale(fast ? 4 + Math.random() * 4 : 1.5 + Math.random() * 2);
      m.lookAt(at.add(vel));
      const life = fast ? 0.25 + Math.random() * 0.25 : 0.6 + Math.random() * 0.5;
      this.live.push({ mesh: m, vel, life, max: life, kind: 'steel', landed: false, size: 0.014 });
    }
  }

  private dustMat: StandardMaterial;
  private glints: { mesh: Mesh; follow: () => Vector3; t: number }[] = [];

  /** A four-point star that follows a point (the sword tip) for a moment: an attack's tell. */
  glint(follow: () => Vector3, color: string): void {
    const mat = this.glintMat(color);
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
    const mat = this.glintMat('#ffffff');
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

  private puffMats = new Map<string, StandardMaterial>();
  /** A small kick of snow / dust / petals at the feet (steps, dodges, landings), in the stage's colour. */
  puff(at: Vector3, color: string, n = 6, power = 1): void {
    let mat = this.puffMats.get(color);
    if (!mat) { mat = flat(this.scene, color); this.puffMats.set(color, mat); }
    for (let i = 0; i < n; i++) {
      const m = this.take('dust');
      m.material = mat;
      const size = (0.025 + Math.random() * 0.03) * (0.7 + power * 0.3);
      m.scaling.setAll(size);
      m.position.set(at.x + (Math.random() - 0.5) * 0.2, 0.03, at.z + (Math.random() - 0.5) * 0.2);
      const vel = new Vector3((Math.random() - 0.5) * 1.6 * power, (0.4 + Math.random() * 0.7) * power, (Math.random() - 0.5) * 0.8 * power);
      this.live.push({ mesh: m, vel, life: 0.25 + Math.random() * 0.25, kind: 'spark', landed: false, size });
    }
  }

  /** A gust across the field (standoff wind): leaves / dust / snow blown sideways through the shot, centred on x. */
  gust(x: number, dir: 1 | -1, color: string, n = 40): void {
    let mat = this.puffMats.get(color);
    if (!mat) { mat = flat(this.scene, color); this.puffMats.set(color, mat); }
    for (let i = 0; i < n; i++) {
      const m = this.take('dust');
      m.material = mat;
      const size = 0.06 + Math.random() * 0.06;
      m.scaling.set(size * 1.6, size * 0.3, size);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const delay = Math.random() * 1.2;   // a ragged front: the far ones start further upwind
      const speed = 6 + Math.random() * 4;
      m.position.set(x - dir * (7 + Math.random() * 5 + delay * speed), 0.1 + Math.random() * 2.6, -1.5 + Math.random() * 4);
      const vel = new Vector3(dir * speed, (Math.random() - 0.4) * 0.8, (Math.random() - 0.5) * 0.6);
      this.live.push({ mesh: m, vel, life: 2.2 + delay, kind: 'spark', landed: false, size });
    }
  }

  /** A cut topknot: a tuft of hair that tumbles to the floor and stays there for the round, plus loose strands. */
  tuft(at: Vector3, vel: Vector3, color: string): void {
    let mat = this.puffMats.get(color);
    if (!mat) { mat = flat(this.scene, color); this.puffMats.set(color, mat); }
    const m = this.take('dust');
    m.material = mat; m.scaling.set(0.05, 0.11, 0.05); m.position.copyFrom(at);
    this.live.push({ mesh: m, vel: vel.clone(), life: 30, kind: 'tuft', landed: false, size: 0.05, spin: new Vector3(Math.random() * 8 - 4, Math.random() * 6 - 3, 6 + Math.random() * 6) });
    for (let i = 0; i < 12; i++) {
      const s = this.take('dust');
      s.material = mat; s.scaling.set(0.008, 0.05, 0.008); s.position.copyFrom(at);
      s.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const v = vel.add(new Vector3((Math.random() - 0.5) * 1.4, Math.random() * 1.2, (Math.random() - 0.5) * 1.2));
      this.live.push({ mesh: s, vel: v, life: 1.2 + Math.random() * 0.8, kind: 'tuft', landed: false, size: 0.008, spin: new Vector3(Math.random() * 10, 0, Math.random() * 10) });
    }
  }

  /** A puff of dust at the feet (knockdowns): grey sparks that drift up and fade. */
  dust(at: Vector3): void {
    for (let i = 0; i < 16; i++) {
      const m = this.take('dust');
      m.material = this.dustMat;
      const size = 0.04 + Math.random() * 0.04;
      m.scaling.setAll(size);
      m.position.copyFrom(at);
      const vel = new Vector3((Math.random() - 0.5) * 2.2, 0.3 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2);
      this.live.push({ mesh: m, vel, life: 0.35 + Math.random() * 0.3, kind: 'spark', landed: false, size });
    }
  }

  update(dt: number): void {
    if (this.probes.length) {
      const cam = this.scene.activeCamera;
      if (cam) for (const p of this.probes) p.position.copyFrom(cam.position.add(cam.getDirection(Vector3.Forward()).scale(0.5)));
      if (++this.probeFrames > 3) { for (const p of this.probes) { p.alwaysSelectAsActiveMesh = false; p.renderOverlay = false; this.give(p); } this.probes = []; }
    }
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
      if (u >= 1) { g.mesh.dispose(); return false; }   // materials are cached per colour
      g.mesh.position.copyFrom(g.follow());
      const k = u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75;   // pop in, fade out
      g.mesh.scaling.setAll(0.2 + k);
      g.mesh.rotation.z = u * 1.2;
      return true;
    });
    this.live = this.live.filter((p) => {
      p.life -= dt;
      if (p.kind === 'blood') p.vel.y -= 9.8 * dt;
      if (p.kind === 'tuft') {
        // Hair falls slowly (air drag) and tumbles, then lies still on the floor.
        if (!p.landed) {
          p.vel.y -= 5 * dt; p.vel.scaleInPlace(1 - 1.8 * dt);
          if (p.spin) p.mesh.rotation.addInPlace(p.spin.scale(dt));
          if (p.mesh.position.y <= 0.03 && p.vel.y < 0) { p.landed = true; p.vel.setAll(0); p.mesh.position.y = 0.025; p.mesh.rotation.set(Math.PI / 2, p.mesh.rotation.y, 0); }
        }
      }
      p.mesh.position.addInPlace(p.vel.scale(dt));
      if (p.kind === 'steel') {
        p.vel.y -= 7 * dt;
        if (p.mesh.position.y <= 0.01 && p.vel.y < 0) { p.mesh.position.y = 0.01; p.vel.y *= -0.35; p.vel.x *= 0.5; p.vel.z *= 0.5; }
        const sp = p.vel.length();
        const fade = Math.max(0, p.life / (p.max ?? 0.3));
        p.mesh.scaling.set(p.size * (0.5 + fade * 0.7), p.size * (0.5 + fade * 0.7), Math.max(0.01, Math.min(0.16, sp * 0.018)) * (0.4 + fade * 0.6));
        if (sp > 0.01) p.mesh.lookAt(p.mesh.position.add(p.vel));
      }
      if (p.kind === 'blood' && p.len !== undefined) {
        // Stretch each drop along its flight: long streaks when fast, beads when slow.
        const sp = p.vel.length();
        p.mesh.scaling.z = Math.min(0.14, p.len + sp * 0.012);
        if (sp > 0.01) p.mesh.lookAt(p.mesh.position.add(p.vel));
      }
      if (p.kind === 'blood' && p.mesh.position.y <= 0.004) {
        // The stage may take the drop instead (rain: blood blooms in a puddle rather than a crisp splat).
        if (this.onLand?.(p.mesh.position.x, p.mesh.position.z, p.size)) { this.give(p.mesh); return false; }
        // Land: flatten into a little pool on the floor and keep it until the round resets.
        // Splat: stretched along the direction it was travelling.
        const flat2 = new Vector3(p.vel.x, 0, p.vel.z);
        p.mesh.position.y = 0.028;   // above plank seams and leaves
        p.mesh.rotation.set(0, flat2.length() > 0.01 ? Math.atan2(flat2.x, flat2.z) : Math.random() * 3, 0);
        p.mesh.scaling.set(p.size * (1.5 + Math.random() * 2), p.size * 0.05, Math.min(0.2, 0.03 + flat2.length() * 0.015) * (1 + Math.random() * 0.6));
        p.mesh.material = this.poolMats[Math.floor(Math.random() * this.poolMats.length)]!;
        this.decals.push(p.mesh);
        if (this.decals.length > MAX_DECALS) this.give(this.decals.shift()!);
        return false;
      }
      if (p.life <= 0) { this.give(p.mesh); return false; }
      return true;
    });
  }

  clear(): void {
    this.jets = [];
    for (const p of this.live) this.give(p.mesh);
    for (const g of this.glints) g.mesh.dispose();
    this.glints = [];
    for (const d of this.decals) this.give(d);
    this.live = [];
    this.decals = [];
  }
}

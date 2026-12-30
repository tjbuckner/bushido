/**
 * Splashes (presentation only; random is fine here). Reviews of party golf games keep saying the laughs
 * when a shot goes horribly wrong are half the fun, so the water answers back: a burst of droplets and
 * a ripple ring, and on some holes a critter. A frog hops out of a pond to where the ball is dropped
 * and croaks; on the beach a red crab (it stays red in the film look) scuttles off sideways.
 */
import type { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { flat, flatOwn } from '../render/ps1';
import type { Vec2 } from './physics';

export type Critter = 'frog' | 'crab' | null;
interface Drop { m: Mesh; vx: number; vy: number; vz: number; life: number }
interface Ring { m: Mesh; t: number }
interface Hop { node: TransformNode; kind: 'frog' | 'crab'; from: Vec2; to: Vec2; t: number }

export function makeSplashes(scene: Scene) {
  const drops: Drop[] = [], rings: Ring[] = [], hops: Hop[] = [];
  const dropMat = flat(scene, '#dfe8ee'), ringMat = flatOwn(scene, '#c8d6de', 'ripple');
  ringMat.alpha = 0.7;

  const critter = (kind: 'frog' | 'crab'): TransformNode => {
    const node = new TransformNode(kind, scene);
    node.scaling.setAll(1.5);
    const part = (m: Mesh, x: number, y: number, z: number, col: string) => { m.parent = node; m.position.set(x, y, z); m.material = flat(scene, col); m.isPickable = false; };
    if (kind === 'frog') {
      part(MeshBuilder.CreateBox('frog', { width: 0.09, height: 0.04, depth: 0.11 }, scene), 0, 0.025, 0, '#3e6a2e');
      for (const s of [-1, 1]) {
        part(MeshBuilder.CreateBox('frog-eye', { size: 0.025 }, scene), s * 0.028, 0.055, 0.035, '#e8e4c8');
        part(MeshBuilder.CreateBox('frog-leg', { width: 0.03, height: 0.02, depth: 0.06 }, scene), s * 0.055, 0.012, -0.03, '#355c28');
      }
    } else {
      part(MeshBuilder.CreateBox('crab', { width: 0.12, height: 0.035, depth: 0.08 }, scene), 0, 0.03, 0, '#c81e16');
      for (const s of [-1, 1]) {
        part(MeshBuilder.CreateBox('crab-claw', { width: 0.04, height: 0.03, depth: 0.04 }, scene), s * 0.06, 0.035, 0.06, '#c81e16');
        for (const k of [-1, 0, 1]) part(MeshBuilder.CreateBox('crab-leg', { width: 0.05, height: 0.01, depth: 0.012 }, scene), s * 0.075, 0.015, k * 0.025, '#9c1610');
      }
    }
    return node;
  };

  return {
    /** A ball went in at (x, z). `to`: where it will be dropped (the critter heads there). */
    burst(x: number, z: number, kind: Critter = null, to?: Vec2, big = true): void {
      const n = big ? 14 : 7;
      for (let i = 0; i < n; i++) {
        const m = MeshBuilder.CreateBox('drop', { size: 0.018 + Math.random() * 0.014 }, scene);
        m.material = dropMat; m.isPickable = false; m.position.set(x, 0.02, z);
        const a = Math.random() * Math.PI * 2, s = 0.3 + Math.random() * 0.5;
        drops.push({ m, vx: Math.cos(a) * s, vy: 1.2 + Math.random() * 1.1, vz: Math.sin(a) * s, life: 1.2 });
      }
      const ring = MeshBuilder.CreateTorus('ripple', { diameter: 0.1, thickness: 0.012, tessellation: 16 }, scene);
      ring.material = ringMat; ring.isPickable = false; ring.position.set(x, 0.01, z);
      rings.push({ m: ring, t: 0 });
      if (kind && to) {
        const node = critter(kind);
        // The frog leaps from the splash toward the drop spot; the crab scuttles sideways past it.
        const dx = to.x - x, dz = to.z - z, d = Math.hypot(dx, dz) || 1;
        const dest = kind === 'frog' ? { x: x + (dx / d) * Math.min(d + 0.25, 0.9), z: z + (dz / d) * Math.min(d + 0.25, 0.9) } : { x: to.x - (dz / d) * 0.9, z: to.z + (dx / d) * 0.9 };
        node.position.set(x, 0, z);
        node.rotation.y = Math.atan2(dest.x - x, dest.z - z) + (kind === 'crab' ? Math.PI / 2 : 0);
        hops.push({ node, kind, from: { x, z }, to: dest, t: kind === 'frog' ? -0.35 : -0.6 });   // a beat after the splash
        node.setEnabled(false);
      }
    },
    /** Called every frame; returns true the moment a frog lands (the page croaks). */
    update(dt: number): { croak: boolean } {
      let croak = false;
      for (let i = drops.length - 1; i >= 0; i--) {
        const p = drops[i]!;
        p.vy -= 9.8 * dt; p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
        p.life -= dt;
        if (p.m.position.y < 0 || p.life <= 0) { p.m.dispose(); drops.splice(i, 1); }
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]!; r.t += dt;
        const s = 1 + r.t * 9; r.m.scaling.set(s, 1, s); r.m.visibility = Math.max(0, 1 - r.t / 1.1);
        if (r.t > 1.1) { r.m.dispose(); rings.splice(i, 1); }
      }
      for (let i = hops.length - 1; i >= 0; i--) {
        const h = hops[i]!, was = h.t; h.t += dt;
        if (h.t < 0) continue;
        h.node.setEnabled(true);
        const dur = h.kind === 'frog' ? 0.55 : 1.4, u = Math.min(1, h.t / dur);
        const x = h.from.x + (h.to.x - h.from.x) * u, z = h.from.z + (h.to.z - h.from.z) * u;
        // Frog: one big arc. Crab: a jittery sideways scuttle.
        const y = h.kind === 'frog' ? Math.sin(u * Math.PI) * 0.35 : Math.abs(Math.sin(h.t * 30)) * 0.01;
        h.node.position.set(x, y, z);
        if (h.kind === 'frog' && was < dur && h.t >= dur) croak = true;
        if (h.t > dur + 1.6) { h.node.dispose(false, true); hops.splice(i, 1); }
      }
      return { croak };
    },
    /** New hole: clear everything. */
    clear(): void {
      for (const p of drops) p.m.dispose();
      for (const r of rings) r.m.dispose();
      for (const h of hops) h.node.dispose(false, true);
      drops.length = rings.length = hops.length = 0;
    },
  };
}

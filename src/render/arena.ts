import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Scene } from '@babylonjs/core';
import { flat } from './ps1';

/**
 * Placeholder stage: a long dojo hall seen from the side. The fighting plane is z = 0; the back
 * wall sits behind the dodge depth (z ~ 0.9) so dodges never clip into it.
 * Real stages (bamboo grove, rain-soaked town...) replace this later.
 */
export function buildDojo(scene: Scene, halfWidth: number): void {
  const W = halfWidth * 2 + 6;
  // Small tiles, not one box: huge triangles wobble under the PS1 vertex snap (see stages.ts ground()).
  const floor = MeshBuilder.CreateGround('floor', { width: W, height: 6, subdivisionsX: Math.ceil(W / 1.5), subdivisionsY: 4 }, scene);
  floor.position.set(0, 0, 1);
  floor.material = flat(scene, '#5a4230');
  for (let x = -W / 2; x < W / 2; x += 0.6) {                         // board seams
    // Flat strips in 0.75 m segments: one 6 m box had long triangles that wobbled under the vertex snap.
    const seam = MeshBuilder.CreateGround('seam', { width: 0.025, height: 6, subdivisionsX: 1, subdivisionsY: 8 }, scene);
    seam.position.set(x, 0.008, 1);
    seam.material = flat(scene, '#3d2c20');
  }
  const wall = MeshBuilder.CreateBox('wall', { width: W, height: 3.4, depth: 0.1 }, scene);
  wall.position.set(0, 1.7, 2.6);
  wall.material = flat(scene, '#d9cfb4');                             // shoji paper
  for (let x = -W / 2; x <= W / 2; x += 0.9) {                        // shoji lattice
    const post = MeshBuilder.CreateBox('lattice', { width: 0.05, height: 3.4, depth: 0.06 }, scene);
    post.position.set(x, 1.7, 2.52);
    post.material = flat(scene, '#4a3222');
  }
  for (const y of [0.9, 1.8, 2.7]) {
    const rail = MeshBuilder.CreateBox('rail', { width: W, height: 0.05, depth: 0.06 }, scene);
    rail.position.set(0, y, 2.53);   // a cm behind the posts' fronts: coplanar crossings z-fought
    rail.material = flat(scene, '#4a3222');
  }
  for (let x = -W / 2 + 1.5; x < W / 2; x += 4.5) {                   // heavy pillars
    const pillar = MeshBuilder.CreateBox('pillar', { width: 0.3, height: 3.6, depth: 0.3 }, scene);
    pillar.position.set(x, 1.8, 2.3);
    pillar.material = flat(scene, '#2e2018');
  }
  const beam = MeshBuilder.CreateBox('beam', { width: W, height: 0.3, depth: 0.4 }, scene);
  beam.position.set(0, 3.45, 2.3);
  beam.material = flat(scene, '#2e2018');
  for (const side of [-1, 1]) {                                       // end walls at the bounds
    const end = MeshBuilder.CreateBox('end', { width: 0.3, height: 3.4, depth: 6 }, scene);
    end.position.set(side * (halfWidth + 0.55), 1.7, 1);
    end.material = flat(scene, '#2e2018');
  }
}

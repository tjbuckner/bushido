import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { InstancedMesh, Mesh, Scene } from '@babylonjs/core';
import '@babylonjs/core/Meshes/instancedMesh';          // side-effect import: enables createInstance()
import { closestSegSeg } from '../sim/combat';
import type { Seg } from '../sim/types';
import { v3 } from '../sim/types';
import { buildDojo } from './arena';
import { flat } from './ps1';
import { LIGHT } from './setup';

/**
 * Stages are presentation: the fight happens on the plane z = 0 between x = -half..half. A stage
 * builds its scenery under one root node and can react to blades (bamboo falls when cut). The
 * environment (sky colour, fog, light) comes with it.
 */

export interface Env { clear: string; fogStart: number; fogEnd: number; hemi: number; sun: number; ground: string }

export interface Stage {
  id: string;
  name: string;
  env: Env;
  root: TransformNode;
  /** Called every frame with the world-space blades currently live (for cuttable scenery). */
  update(dt: number, blades: Seg[]): void;
  dispose(): void;
}

export const STAGES = [
  { id: 'dojo', name: 'Dojo' },
  { id: 'bamboo', name: 'Bamboo Grove' },
  { id: 'snow', name: 'Snow Bridge' },
  { id: 'grass', name: 'Windswept Hill' },
] as const;
export type StageId = typeof STAGES[number]['id'];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function buildStage(scene: Scene, id: StageId, half: number): Stage {
  const root = new TransformNode(`stage-${id}`, scene);
  const before = new Set(scene.meshes);
  const adopt = () => { for (const m of scene.meshes) if (!before.has(m) && !m.parent) m.parent = root; };
  let stage: Omit<Stage, 'root' | 'dispose'>;
  switch (id) {
    case 'bamboo': stage = bamboo(scene, half); break;
    case 'snow': stage = snowBridge(scene, half); break;
    case 'grass': stage = grassHill(scene, half); break;
    default:
      buildDojo(scene, half);
      stage = { id: 'dojo', name: 'Dojo', env: { clear: '#141216', fogStart: 8, fogEnd: 22, hemi: 0.75, sun: 0.8, ground: '#5a4230' }, update() {} };
  }
  adopt();
  return { ...stage, root, dispose: () => root.dispose(false, true) };
}

export function applyEnv(scene: Scene, env: Env, lights: { hemi: { intensity: number }; sun: { intensity: number } }): void {
  const c = Color3.FromHexString(env.clear);
  scene.clearColor = Color4.FromColor3(c);
  scene.fogColor = c;
  scene.fogStart = env.fogStart;
  scene.fogEnd = env.fogEnd;
  lights.hemi.intensity = env.hemi * LIGHT.fill;
  lights.sun.intensity = env.sun * LIGHT.key;
}

// Big enough that the demo camera, which roams in front of and behind the fighters, never sees an edge.
function ground(scene: Scene, half: number, color: string, depth = 40): Mesh {
  const g = MeshBuilder.CreateBox('ground', { width: half * 2 + 60, height: 0.1, depth }, scene);
  g.position.set(0, -0.05, depth / 2 - 18);
  g.material = flat(scene, color);
  return g;
}

// ------------------------------------------------------------------------------------------
// Bamboo grove: cuttable stalks just behind the fighting plane fall when a blade passes through.

interface Stalk { x: number; z: number; h: number; mesh: Mesh; cut: boolean; top?: Mesh; fall?: { angle: number; vel: number; dir: number } }

function bambooStalk(scene: Scene, x: number, z: number, h: number, r: number, dark = false): Mesh {
  const m = MeshBuilder.CreateCylinder('bamboo', { height: h, diameter: r * 2, tessellation: 6 }, scene);
  m.position.set(x, h / 2, z);
  m.material = flat(scene, dark ? '#2f4a2a' : ['#6f8f46', '#7b9a4c', '#5f7f3c'][Math.floor(Math.random() * 3)]!);
  m.convertToFlatShadedMesh();
  for (let y = 0.6 + Math.random() * 0.3; y < h; y += 0.55 + Math.random() * 0.25) {        // nodes
    const n = MeshBuilder.CreateCylinder('node', { height: 0.03, diameter: r * 2.25, tessellation: 6 }, scene);
    n.position.set(0, y - h / 2, 0);
    n.parent = m;
    n.material = flat(scene, '#4d6b33');
  }
  return m;
}

function bamboo(scene: Scene, half: number): Omit<Stage, 'root' | 'dispose'> {
  ground(scene, half, '#4a4430');
  for (let i = 0; i < 120; i++) {                                    // leaf litter
    const leaf = MeshBuilder.CreateBox('litter', { width: 0.2, height: 0.01, depth: 0.06 }, scene);
    leaf.position.set(rnd(-half - 4, half + 4), 0.02, rnd(-1.5, 4));
    leaf.rotation.y = rnd(0, 3);
    leaf.material = flat(scene, Math.random() < 0.5 ? '#6d6a3a' : '#57502e');
  }
  for (let i = 0; i < 160; i++) bambooStalk(scene, rnd(-half - 8, half + 8), rnd(1.6, 9), rnd(5, 9), rnd(0.04, 0.07), Math.random() < 0.4);
  for (let i = 0; i < 10; i++) bambooStalk(scene, rnd(-half - 2, half + 2), rnd(-2.6, -1.8), rnd(5, 8), rnd(0.05, 0.08), true); // foreground silhouettes
  const stalks: Stalk[] = [];
  for (let x = -half + 0.5; x < half; x += rnd(0.9, 1.6)) {
    const z = rnd(0.25, 0.6), h = rnd(4.5, 7);
    stalks.push({ x, z, h, mesh: bambooStalk(scene, x, z, h, 0.045), cut: false });
  }
  const leafMat = flat(scene, '#8fae58');
  const falling: { m: Mesh; v: Vector3; life: number }[] = [];

  return {
    id: 'bamboo', name: 'Bamboo Grove',
    env: { clear: '#5e7356', fogStart: 4, fogEnd: 16, hemi: 0.85, sun: 0.55, ground: '#4a4430' },
    update(dt, blades) {
      for (const s of stalks) {
        if (!s.cut) {
          for (const b of blades) {
            const c = closestSegSeg(b.a, b.b, v3(s.x, 0.2, s.z), v3(s.x, Math.min(s.h, 2.2), s.z));
            if (c.dist2 < 0.06 * 0.06) {
              // Cut! Shrink the stalk into a stump and spawn the falling top.
              const cutY = 0.2 + c.t * (Math.min(s.h, 2.2) - 0.2);
              s.cut = true;
              s.mesh.dispose();
              const stump = bambooStalk(scene, s.x, s.z, cutY, 0.045);
              stump.rotation.z = 0;
              const top = bambooStalk(scene, 0, 0, s.h - cutY, 0.045);
              const pivot = new TransformNode('pivot', scene);
              pivot.position.set(s.x, cutY, s.z);
              top.parent = pivot;
              top.position.set(0, (s.h - cutY) / 2, 0);
              s.top = pivot as unknown as Mesh;
              s.fall = { angle: 0, vel: 0.4, dir: Math.sign(b.b.x - b.a.x) || 1 };
              for (let i = 0; i < 14; i++) {
                const m = MeshBuilder.CreateBox('leaf', { width: 0.08, height: 0.01, depth: 0.03 }, scene);
                m.material = leafMat;
                m.position.set(s.x + rnd(-0.6, 0.6), rnd(3, s.h), s.z + rnd(-0.4, 0.4));
                falling.push({ m, v: new Vector3(rnd(-0.3, 0.3), rnd(-0.6, -0.3), rnd(-0.2, 0.2)), life: 6 });
              }
              break;
            }
          }
        } else if (s.fall && s.top && s.fall.angle < 1.45) {
          s.fall.vel += 3.2 * Math.sin(s.fall.angle + 0.15) * dt;   // topples faster as it leans
          s.fall.angle = Math.min(1.45, s.fall.angle + s.fall.vel * dt);
          s.top.rotation.z = -s.fall.dir * s.fall.angle;
          s.top.rotation.x = 0.35 * s.fall.angle;                      // fall away from the camera a bit
        }
      }
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i]!;
        f.life -= dt;
        f.m.position.addInPlace(f.v.scale(dt));
        f.m.rotation.y += dt * 3;
        if (f.m.position.y < 0.01 || f.life < 0) { f.m.position.y = Math.max(f.m.position.y, 0.025); if (f.life < 0) { f.m.dispose(); falling.splice(i, 1); } else f.v.setAll(0); }
      }
    },
  };
}

// ------------------------------------------------------------------------------------------
// Snow bridge at night: white deck (blood shows), railings, lanterns, falling snow.

function snowBridge(scene: Scene, half: number): Omit<Stage, 'root' | 'dispose'> {
  const W = half * 2 + 4;
  const river = MeshBuilder.CreateBox('river', { width: W + 40, height: 0.1, depth: 40 }, scene);
  river.position.set(0, -2.2, 10);
  river.material = flat(scene, '#141c2a');
  const deck = MeshBuilder.CreateBox('deck', { width: W, height: 0.16, depth: 2.4 }, scene);
  deck.position.set(0, -0.08, 0.3);
  deck.material = flat(scene, '#e9edf2');
  for (let x = -W / 2; x < W / 2; x += 0.35) {                         // planks showing through
    const p = MeshBuilder.CreateBox('plank', { width: 0.02, height: 0.005, depth: 2.4 }, scene);
    p.position.set(x, 0.012, 0.3);     // well clear of the deck: thinner flickers (depth precision)
    p.material = flat(scene, '#c9cfd8');
  }
  // Front curb stays low so it never hides legs (stance and crouch are gameplay information).
  const curb = MeshBuilder.CreateBox('curb', { width: W, height: 0.14, depth: 0.14 }, scene);
  curb.position.set(0, 0.07, -0.95);
  curb.material = flat(scene, '#4a3022');
  for (const z of [1.45]) {
    const rail = MeshBuilder.CreateBox('rail', { width: W, height: 0.08, depth: 0.08 }, scene);
    rail.position.set(0, 0.85, z);
    rail.material = flat(scene, '#5a3b2a');
    const snowCap = MeshBuilder.CreateBox('cap', { width: W, height: 0.04, depth: 0.1 }, scene);
    snowCap.position.set(0, 0.91, z);
    snowCap.material = flat(scene, '#f2f4f7');
    for (let x = -W / 2; x <= W / 2; x += 1.6) {
      const post = MeshBuilder.CreateBox('post', { width: 0.12, height: 1.0, depth: 0.12 }, scene);
      post.position.set(x, 0.45, z);
      post.material = flat(scene, '#4a3022');
      const knob = MeshBuilder.CreateBox('knob', { width: 0.16, height: 0.06, depth: 0.16 }, scene);
      knob.position.set(x, 0.98, z);
      knob.material = flat(scene, '#f2f4f7');
    }
    for (const x of [-half + 1, half - 1]) {                            // lanterns
      const lantern = MeshBuilder.CreateBox('lantern', { width: 0.2, height: 0.28, depth: 0.2 }, scene);
      lantern.position.set(x, 1.15, z);
      const lm = new StandardMaterial('lantern', scene);
      lm.emissiveColor = Color3.FromHexString('#ffb860');
      lm.disableLighting = true;
      lantern.material = lm;
    }
  }
  for (let i = 0; i < 40; i++) {                                         // snowy pines on the far bank
    const x = rnd(-half - 12, half + 12), z = rnd(7, 16), h = rnd(2.5, 5);
    const tree = MeshBuilder.CreateCylinder('pine', { height: h, diameterTop: 0, diameterBottom: h * 0.45, tessellation: 5 }, scene);
    tree.position.set(x, h / 2 - 1, z);
    tree.material = flat(scene, Math.random() < 0.5 ? '#d6dde6' : '#2a3a3a');
  }
  const flakeMat = flat(scene, '#ffffff');
  const proto = MeshBuilder.CreateBox('flake', { size: 0.03 }, scene);
  proto.material = flakeMat;
  proto.isVisible = false;
  const flakes: InstancedMesh[] = [];
  for (let i = 0; i < 320; i++) {
    const f = proto.createInstance('f');
    f.position.set(rnd(-half - 4, half + 4), rnd(0, 6), rnd(-2.5, 6));
    flakes.push(f);
  }
  let t = 0;
  return {
    id: 'snow', name: 'Snow Bridge',
    env: { clear: '#1a2233', fogStart: 5, fogEnd: 20, hemi: 0.7, sun: 0.35, ground: '#e9edf2' },
    update(dt) {
      t += dt;
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i]!;
        f.position.y -= dt * (0.5 + (i % 5) * 0.08);
        f.position.x += Math.sin(t * 0.8 + i) * dt * 0.15;
        if (f.position.y < 0) f.position.y = 6;
      }
    },
  };
}

// ------------------------------------------------------------------------------------------
// Windswept hill at dusk: tall grass that sways in gusts and hides a low stance.

function grassHill(scene: Scene, half: number): Omit<Stage, 'root' | 'dispose'> {
  ground(scene, half, '#5d5a37', 30);
  const sun = MeshBuilder.CreateDisc('sun', { radius: 3.2, tessellation: 24 }, scene);
  sun.position.set(-4, 5, 28);
  const sm = new StandardMaterial('sunmat', scene);
  sm.emissiveColor = Color3.FromHexString('#d2452b');
  sm.disableLighting = true;
  sm.fogEnabled = false;
  sun.material = sm;
  const tree = MeshBuilder.CreateCylinder('trunk', { height: 3, diameterTop: 0.12, diameterBottom: 0.3, tessellation: 5 }, scene);
  tree.position.set(6, 1.5, 9);
  tree.rotation.z = 0.15;
  tree.material = flat(scene, '#241c16');
  const crown = MeshBuilder.CreateSphere('crown', { diameterX: 3, diameterY: 1.2, diameterZ: 2, segments: 2 }, scene);
  crown.position.set(6.3, 3.2, 9);
  crown.material = flat(scene, '#2c2a1c');
  const colors = ['#a79a5c', '#b8aa66', '#8f8550', '#c2b574'].map((c) => flat(scene, c));
  const protos = colors.map((m) => {
    const p = MeshBuilder.CreateBox('blade', { width: 0.035, height: 1, depth: 0.012 }, scene);
    p.position.y = 0.5;
    p.bakeCurrentTransformIntoVertices();             // origin at the base, so blades bend from the root
    p.material = m; p.isVisible = false; return p;
  });
  const blades: { m: InstancedMesh; x: number; phase: number }[] = [];
  const band = (z0: number, z1: number, count: number, hMin: number, hMax: number) => {
    for (let i = 0; i < count; i++) {
      const h = rnd(hMin, hMax);
      const m = protos[i % protos.length]!.createInstance('g');
      const x = rnd(-half - 6, half + 6);
      m.scaling.y = h;
      m.position.set(x, 0, rnd(z0, z1));
      m.rotation.y = rnd(-0.6, 0.6);
      blades.push({ m, x, phase: Math.random() * 6 });
    }
  };
  band(0.45, 4, 900, 0.5, 1.1);           // behind the fighters
  band(-1.3, -0.45, 380, 0.45, 0.75);     // in front: tall enough to hide a crouch or a low stance
  let t = 0;
  return {
    id: 'grass', name: 'Windswept Hill',
    env: { clear: '#8a7458', fogStart: 6, fogEnd: 26, hemi: 0.8, sun: 0.6, ground: '#5d5a37' },
    update(dt) {
      t += dt;
      const gust = 0.15 + 0.25 * Math.max(0, Math.sin(t * 0.6));
      for (const b of blades) b.m.rotation.z = Math.sin(t * 2.1 + b.x * 0.7 + b.phase * 0.3) * gust - gust * 0.6;
    },
  };
}

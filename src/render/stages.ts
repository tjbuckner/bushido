import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { InstancedMesh, Scene } from '@babylonjs/core';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Swarm } from './swarm';
import '@babylonjs/core/Meshes/instancedMesh';          // side-effect import: enables createInstance()
import { closestSegSeg } from '../sim/combat';
import type { Seg } from '../sim/types';
import { v3 } from '../sim/types';
import { buildDojo } from './arena';
import { flat, flatOwn } from './ps1';
import { LIGHT } from './setup';
import { SIL_PALETTES, applySilhouette, silhouetteEnv } from './silhouette';

/**
 * Stages are presentation: the fight happens on the plane z = 0 between x = -half..half. A stage
 * builds its scenery under one root node and can react to blades (bamboo falls when cut). The
 * environment (sky colour, fog, light) comes with it.
 */

export interface Env { clear: string; fogStart: number; fogEnd: number; hemi: number; sun: number; ground: string }

/** What the sim's stage hazards are doing this frame (sim/hazards.ts gustAt / fallerAt), for the scenery. */
export interface HazardView {
  gust: { dir: 1 | -1; phase: 'warn' | 'blow'; u: number } | null;
  faller: { x: number; u: number; k: number } | null;
}

export interface Stage {
  id: string;
  name: string;
  env: Env;
  root: TransformNode;
  /** The silhouette variant (silhouette.ts): fighters are drawn as flat shapes in this tone. */
  silhouette?: string;
  /** Called every frame with the world-space blades currently live (for cuttable scenery). */
  update(dt: number, blades: Seg[], hz?: HazardView): void;
  /** Moments the game tells the scenery about: the draw's signal (crows take off), a new round (they settle again). */
  cue?(what: 'signal' | 'reset'): void;
  /** A blood drop reached the floor at (x, z): true if the scenery took it (it draws it itself). */
  bloodLand?(x: number, z: number, size: number): boolean;
  dispose(): void;
}

export const STAGES = [
  { id: 'dojo', name: 'Dojo' },
  { id: 'bamboo', name: 'Bamboo Grove' },
  { id: 'snow', name: 'Snow Bridge' },
  { id: 'grass', name: 'Windswept Hill' },
  { id: 'dusk', name: 'Sunset Field' },
  { id: 'rain', name: 'Rain Village' },
] as const;
export type StageId = typeof STAGES[number]['id'];

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Every stage comes in two looks: its normal lit one, and a silhouette one (silhouette.ts). */
export type StageVariant = 'normal' | 'sil';

export function buildStage(scene: Scene, id: StageId, half: number, opts: { hazards?: boolean; variant?: StageVariant } = {}): Stage {
  const root = new TransformNode(`stage-${id}`, scene);
  const before = new Set<unknown>([...scene.meshes, ...scene.transformNodes]);
  // Everything the stage builds hangs off root (meshes and nodes), so dispose() takes it all.
  const adopt = () => {
    for (const m of [...scene.meshes, ...scene.transformNodes]) if (m !== root && !before.has(m) && !m.parent) m.parent = root;
  };
  let stage: Omit<Stage, 'root' | 'dispose'>;
  switch (id) {
    case 'bamboo': stage = bamboo(scene, half); break;
    case 'snow': stage = snowBridge(scene, half, !!opts.hazards); break;
    case 'grass': stage = grassHill(scene, half); break;
    case 'dusk': stage = duskField(scene, half); break;
    case 'rain': stage = rainVillage(scene, half); break;
    default:
      buildDojo(scene, half);
      dojoProps(scene, half);
      stage = { id: 'dojo', name: 'Dojo', env: { clear: '#141216', fogStart: 8, fogEnd: 22, hemi: 0.75, sun: 0.8, ground: '#5a4230' }, update() {} };
  }
  adopt();
  const pal = opts.variant === 'sil' ? SIL_PALETTES[id] : undefined;
  if (pal) {
    const watch = applySilhouette(scene, root, pal);
    const update = stage.update.bind(stage);
    stage = { ...stage, env: silhouetteEnv(pal), silhouette: pal.near, update: (dt, blades, hz) => { update(dt, blades, hz); watch(); } };
  }
  return { ...stage, root, dispose: () => root.dispose(false, true) };
}

export function applyEnv(scene: Scene, env: Env, lights: { hemi: { intensity: number; groundColor?: Color3 }; sun: { intensity: number } }): void {
  const c = Color3.FromHexString(env.clear);
  scene.clearColor = Color4.FromColor3(c);
  scene.fogColor = c;
  scene.fogStart = env.fogStart;
  scene.fogEnd = env.fogEnd;
  lights.hemi.intensity = env.hemi * LIGHT.fill;
  // Bounce light from the floor (lights the undersides: hakama, sleeves, jaw). Was a fixed near-black.
  if (lights.hemi.groundColor) lights.hemi.groundColor = Color3.Lerp(Color3.FromHexString(env.ground), Color3.White(), 0.25).scale(0.85);
  lights.sun.intensity = env.sun * LIGHT.key;
}

// Big enough that the demo camera, which roams in front of and behind the fighters, never sees an edge.
function ground(scene: Scene, half: number, color: string, depth = 40): Mesh {
  // A grid of ~2 m tiles, not one box: a face of two huge triangles has corners far off-screen (some
  // behind the camera), and the PS1 vertex snap moved those by metres in clip space, so the whole
  // surface (and its depth) wobbled and puddles, ruts and blood lying on it flickered in and out.
  const width = half * 2 + 60;
  const g = MeshBuilder.CreateGround('ground', { width, height: depth, subdivisionsX: Math.ceil(width / 2), subdivisionsY: Math.ceil(depth / 2) }, scene);
  g.position.set(0, 0, depth / 2 - 18);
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

/**
 * Scenery that never moves, merged into one mesh per material. Every separate mesh costs CPU each frame
 * (world matrix check, culling, a draw call) even when static: the bamboo grove's ~2,000 stalks, rings and
 * leaves were most of its frame on a slow machine.
 */
function mergeStatic(meshes: Mesh[], name: string): void {
  const groups = new Map<unknown, Mesh[]>();
  for (const m of meshes) { const g = groups.get(m.material) ?? []; g.push(m); groups.set(m.material, g); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const merged = Mesh.MergeMeshes(g, true, true);
    if (merged) { merged.name = name; merged.freezeWorldMatrix(); merged.isPickable = false; }
  }
}

function bamboo(scene: Scene, half: number): Omit<Stage, 'root' | 'dispose'> {
  ground(scene, half, '#4a4430');
  const still: Mesh[] = [];
  for (let i = 0; i < 120; i++) {                                    // leaf litter
    const leaf = MeshBuilder.CreateBox('litter', { width: 0.2, height: 0.01, depth: 0.06 }, scene);
    leaf.position.set(rnd(-half - 4, half + 4), 0.02, rnd(-1.5, 4));
    leaf.rotation.y = rnd(0, 3);
    leaf.material = flat(scene, Math.random() < 0.5 ? '#6d6a3a' : '#57502e');
    still.push(leaf);
  }
  const decor = (m: Mesh) => {   // the rings come off their stalk (keeping their place) so each merges on its own
    for (const n of m.getChildMeshes() as Mesh[]) { n.setParent(null); still.push(n); }
    still.push(m);
  };
  for (let i = 0; i < 160; i++) decor(bambooStalk(scene, rnd(-half - 8, half + 8), rnd(1.6, 9), rnd(5, 9), rnd(0.04, 0.07), Math.random() < 0.4));
  for (let i = 0; i < 10; i++) decor(bambooStalk(scene, rnd(-half - 2, half + 2), rnd(-2.6, -1.8), rnd(5, 8), rnd(0.05, 0.08), true)); // foreground silhouettes
  mergeStatic(still, 'bamboo-still');                                // the cuttable stalks on the line stay separate
  bambooProps(scene, half);
  const stalks: Stalk[] = [];
  for (let x = -half + 0.5; x < half; x += rnd(0.9, 1.6)) {
    const z = rnd(0.25, 0.6), h = rnd(4.5, 7);
    stalks.push({ x, z, h, mesh: bambooStalk(scene, x, z, h, 0.045), cut: false });
  }
  const leafMat = flat(scene, '#8fae58');
  const debris = new TransformNode('bamboo-debris', scene);   // cut stalks and leaves: adopted, so they go with the stage
  const falling: { m: Mesh; v: Vector3; life: number }[] = [];
  // Falling stalk hazard: a tall stalk behind the line creaks, leans, then crashes down across it.
  // Its shadow on the ground marks where it will land from the first creak.
  const FALL_Z = 1.9, FALL_H = 6.2;
  const shadowMat = flat(scene, '#14120c');
  let faller: { k: number; pivot: TransformNode; shadow: Mesh; x: number; after: number } | null = null;
  const dropFaller = () => { faller?.pivot.dispose(false, true); faller?.shadow.dispose(); faller = null; };

  return {
    id: 'bamboo', name: 'Bamboo Grove',
    env: { clear: '#b4c9ad', fogStart: 3, fogEnd: 17, hemi: 0.85, sun: 0.55, ground: '#4a4430' },
    update(dt, blades, hz) {
      const fv = hz?.faller ?? null;
      if (fv && (!faller || faller.k !== fv.k)) {
        dropFaller();
        const pivot = new TransformNode('faller', scene);
        pivot.parent = debris; pivot.position.set(fv.x, 0, FALL_Z);
        const stalk = bambooStalk(scene, 0, 0, FALL_H, 0.085, true);
        stalk.parent = pivot; stalk.position.set(0, FALL_H / 2, 0);
        const shadow = MeshBuilder.CreateBox('faller-shadow', { width: 0.22, height: 0.004, depth: FALL_Z + 1.6 }, scene);
        shadow.parent = debris; shadow.position.set(fv.x, 0.015, (FALL_Z - 1.6) / 2); shadow.material = shadowMat; shadow.visibility = 0;
        faller = { k: fv.k, pivot, shadow, x: fv.x, after: 0 };
      }
      if (faller) {
        if (fv) {
          // Creak and sway, then go: the last 30% of the warning is the fall (lands on the impact tick).
          const u = fv.u, go = Math.max(0, (u - 0.7) / 0.3);
          faller.pivot.rotation.x = -(Math.sin(u * 40) * 0.03 * (1 - go) + go * go * Math.PI / 2);
          faller.shadow.visibility = 0.15 + 0.45 * u;
          if (Math.random() < dt * 12) {
            const m = MeshBuilder.CreateBox('leaf', { width: 0.08, height: 0.01, depth: 0.03 }, scene);
            m.material = leafMat; m.parent = debris;
            m.position.set(faller.x + rnd(-0.5, 0.5), rnd(3, 5), rnd(-0.6, 0.6));
            falling.push({ m, v: new Vector3(rnd(-0.2, 0.2), rnd(-1.2, -0.7), rnd(-0.2, 0.2)), life: 5 });
          }
        } else {
          // Down: lie across the line a while, then sink into the leaf litter.
          faller.pivot.rotation.x = -Math.PI / 2; faller.shadow.visibility = 0;
          faller.after += dt;
          if (faller.after > 2.5) faller.pivot.position.y = -(faller.after - 2.5) * 0.15;
          if (faller.after > 3.5) dropFaller();
        }
      }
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
              stump.parent = debris;
              const top = bambooStalk(scene, 0, 0, s.h - cutY, 0.045);
              const pivot = new TransformNode('pivot', scene);
              pivot.parent = debris;
              pivot.position.set(s.x, cutY, s.z);
              top.parent = pivot;
              top.position.set(0, (s.h - cutY) / 2, 0);
              s.top = pivot as unknown as Mesh;
              s.fall = { angle: 0, vel: 0.4, dir: Math.sign(b.b.x - b.a.x) || 1 };
              for (let i = 0; i < 14; i++) {
                const m = MeshBuilder.CreateBox('leaf', { width: 0.08, height: 0.01, depth: 0.03 }, scene);
                m.material = leafMat;
                m.parent = debris;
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

function snowBridge(scene: Scene, half: number, broken = false): Omit<Stage, 'root' | 'dispose'> {
  // Broken (Ruleset.hazards): the middle span ends at the arena edges, a gap, then the bridge goes on.
  // Knocked off an end, you fall to the river (sim/hazards.ts ring-out).
  const GAP = 2.6, FAR = 14;
  const spans: [number, number][] = broken ? [[-half - FAR, -half - GAP], [-half, half], [half + GAP, half + FAR]] : [[-half - 2, half + 2]];
  // Tiled like ground(): one 40 m box had huge triangles that wobbled under the PS1 vertex snap.
  const RW = half * 2 + 60;
  const river = MeshBuilder.CreateGround('river', { width: RW, height: 40, subdivisionsX: Math.ceil(RW / 3), subdivisionsY: 14 }, scene);
  river.position.set(0, broken ? -5.45 : -2.15, 10);
  river.material = flat(scene, '#141c2a');
  const deckMat = flat(scene, '#e9edf2'), plankMat = flat(scene, '#c9cfd8'), woodMat = flat(scene, '#a8221a'), railMat = flat(scene, SHU), capMat = flat(scene, '#f2f4f7');   // a vermilion-lacquered bridge: red on snow at night
  const underMat = flat(scene, '#2e241c');
  for (const [a, b] of spans) {
    const W = b - a, cx = (a + b) / 2;
    const deck = MeshBuilder.CreateBox('deck', { width: W, height: 0.16, depth: 2.4 }, scene);
    deck.position.set(cx, -0.08, 0.3); deck.material = deckMat;
    const beam = MeshBuilder.CreateBox('beam', { width: W, height: 0.22, depth: 0.2 }, scene);   // a dark girder under the deck edge
    beam.position.set(cx, -0.27, -0.85); beam.material = underMat;
    for (let x = a + 0.17; x < b; x += 0.35) {                           // planks showing through
      const p = MeshBuilder.CreateBox('plank', { width: 0.02, height: 0.005, depth: 2.4 }, scene);
      p.position.set(x, 0.012, 0.3);     // well clear of the deck: thinner flickers (depth precision)
      p.material = plankMat;
    }
    // Front curb stays low so it never hides legs (stance and crouch are gameplay information).
    const curb = MeshBuilder.CreateBox('curb', { width: W, height: 0.14, depth: 0.14 }, scene);
    curb.position.set(cx, 0.07, -0.95); curb.material = flat(scene, '#3a2a20');   // dark: a long red strip along the front was too heavy
    const rail = MeshBuilder.CreateBox('rail', { width: W, height: 0.08, depth: 0.08 }, scene);
    rail.position.set(cx, 0.85, 1.45); rail.material = railMat;
    const snowCap = MeshBuilder.CreateBox('cap', { width: W, height: 0.04, depth: 0.1 }, scene);
    snowCap.position.set(cx, 0.91, 1.45); snowCap.material = capMat;
    for (let x = a; x <= b + 1e-6; x += 1.6) {
      const post = MeshBuilder.CreateBox('post', { width: 0.12, height: 1.0, depth: 0.12 }, scene);
      post.position.set(x, 0.45, 1.45); post.material = woodMat;
      const knob = MeshBuilder.CreateBox('knob', { width: 0.16, height: 0.06, depth: 0.16 }, scene);
      knob.position.set(x, 0.98, 1.45); knob.material = capMat;
    }
  }
  if (broken) {
    // Splintered ends: planks snapped at odd lengths, a few hanging into the drop, a torn rail.
    const ends: [number, number][] = [[-half, -1], [half, 1], [-half - GAP, 1], [half + GAP, -1]];
    for (const [x, dir] of ends) {
      for (let k = 0; k < 7; k++) {
        const z = -0.8 + k * 0.36 + rnd(-0.05, 0.05), len = rnd(0.12, 0.55), hang = k % 3 === 1;
        const pl = MeshBuilder.CreateBox('splinter', { width: len, height: 0.05, depth: 0.3 }, scene);
        pl.material = k % 2 ? plankMat : deckMat;
        pl.setPivotPoint(new Vector3(-dir * len / 2, 0, 0));
        pl.position.set(x + dir * len / 2, -0.04, z);
        pl.rotation.z = dir * -(hang ? rnd(0.7, 1.3) : rnd(0, 0.2));
        pl.rotation.y = rnd(-0.15, 0.15);
      }
      const torn = MeshBuilder.CreateBox('torn-rail', { width: 0.7, height: 0.08, depth: 0.08 }, scene);
      torn.setPivotPoint(new Vector3(-dir * 0.35, 0, 0));
      torn.position.set(x + dir * 0.35, 0.85, 1.45); torn.rotation.z = -dir * 0.9; torn.material = railMat;
      const stub = MeshBuilder.CreateBox('stub-girder', { width: 0.5, height: 0.22, depth: 0.2 }, scene);
      stub.setPivotPoint(new Vector3(-dir * 0.25, 0, 0));
      stub.position.set(x + dir * 0.25, -0.27, -0.85); stub.rotation.z = -dir * 0.35; stub.material = underMat;
    }
    // Stone piers under the middle span, so it reads as standing over a long drop.
    for (const x of [-half + 0.6, half - 0.6]) {
      const pier = MeshBuilder.CreateBox('pier', { width: 0.6, height: 5.4, depth: 1.2 }, scene);
      pier.position.set(x, -2.9, 0.3); pier.material = flat(scene, '#3a3f48');
    }
  }
  for (const x of [-half + 1, half - 1]) {                            // lanterns
    const lantern = MeshBuilder.CreateBox('lantern', { width: 0.2, height: 0.28, depth: 0.2 }, scene);
    lantern.position.set(x, 1.15, 1.45);
    const lm = new StandardMaterial('lantern', scene);
    lm.emissiveColor = Color3.FromHexString('#ffb860');
    lm.disableLighting = true;
    lantern.material = lm;
  }
  snowProps(scene, half, broken);
  for (let i = 0; i < 40; i++) {                                         // snowy pines on the far bank
    const x = rnd(-half - 12, half + 12), z = rnd(7, 16), h = rnd(2.5, 5);
    const tree = MeshBuilder.CreateCylinder('pine', { height: h, diameterTop: 0, diameterBottom: h * 0.45, tessellation: 5 }, scene);
    tree.position.set(x, h / 2 - 1, z);
    tree.material = flat(scene, Math.random() < 0.5 ? '#d6dde6' : '#2a3a3a');
  }
  const flakeMat = flat(scene, '#ffffff');
  const proto = MeshBuilder.CreateBox('flake', { size: 0.03 }, scene);
  proto.material = flakeMat;
  const flakes = new Swarm(proto, 560);           // thin instances (swarm.ts): one draw call, no per-flake node
  for (let i = 0; i < flakes.count; i++) flakes.set(i, rnd(-half - 4, half + 4), rnd(0, 6), rnd(-2.5, 6));
  flakes.flush();
  let t = 0;
  return {
    id: 'snow', name: 'Snow Bridge',
    env: { clear: '#1a2233', fogStart: 5, fogEnd: 20, hemi: 0.7, sun: 0.35, ground: '#e9edf2' },
    update(dt) {
      t += dt;
      const fp = flakes.pos;
      for (let i = 0; i < flakes.count; i++) {
        const k = i * 3;
        fp[k + 1] = fp[k + 1]! - dt * (0.5 + (i % 5) * 0.08);
        fp[k] = fp[k]! + Math.sin(t * 0.8 + i) * dt * 0.15;
        if (fp[k + 1]! < 0) fp[k + 1] = 6;
      }
      flakes.flush(false);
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
  sm.emissiveColor = Color3.FromHexString('#f6ead0');   // pale: Sunset Field has the red sun; here the red is the lilies
  sm.disableLighting = true;
  sm.fogEnabled = false;
  sun.material = sm;
  // The great sakura behind the fighters: a gnarled trunk that forks into heavy limbs, a broad canopy of
  // blossom clouds arching over the field, a carpet of fallen petals round its roots; a smaller one far off.
  const barkMat = flat(scene, '#2a1d18');
  // Blossoms glow a little so they stay pink in any light (lit, their tops washed out to white and undersides grey).
  const pinks = ['#e7a9bd', '#f2c6d3', '#d98aa5', '#f7d9e2'].map((c) => { const m = flat(scene, c); m.emissiveColor = Color3.FromHexString(c).scale(0.55); m.specularColor = Color3.Black(); return m; });
  const limb = (x0: number, y0: number, x1: number, y1: number, z: number, r0: number, r1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const l = MeshBuilder.CreateCylinder('trunk', { height: len, diameterTop: r1 * 2, diameterBottom: r0 * 2, tessellation: 6 }, scene);
    l.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); l.rotation.z = -Math.atan2(x1 - x0, y1 - y0); l.material = barkMat;
  };
  const sakura = (bx: number, bz: number, k: number, clouds: number) => {
    // trunk in two kinks, then limbs fanning out; blossom clouds hang off the limb ends and between them
    limb(bx, 0, bx - 0.25 * k, 1.3 * k, bz, 0.32 * k, 0.24 * k);
    limb(bx - 0.25 * k, 1.3 * k, bx + 0.1 * k, 1.9 * k, bz, 0.24 * k, 0.18 * k);
    const ends: [number, number][] = [];
    for (const [dx, dy, r] of [[-2.8, 0.7, 0.1], [-1.5, 1.1, 0.09], [0.3, 1.3, 0.09], [1.8, 1.0, 0.09], [3.0, 0.5, 0.08], [-3.4, 0.1, 0.07]] as const) {
      const x0 = bx + 0.1 * k, y0 = 1.9 * k, x1 = x0 + dx * k, y1 = y0 + dy * k;
      limb(x0, y0, x1, y1, bz, 0.15 * k, r * k); ends.push([x1, y1], [x0 + dx * k * 0.55, y0 + dy * k * 0.6]);   // blossom at the tip and along the limb
    }
    for (let i = 0; i < clouds; i++) {
      const [ex, ey] = ends[i % ends.length]!;
      const c = MeshBuilder.CreateIcoSphere('blossom', { radius: rnd(0.5, 0.85) * k, subdivisions: 1, flat: true }, scene);
      c.position.set(ex + rnd(-0.9, 0.9) * k, ey + rnd(-0.35, 0.5) * k, bz + rnd(-0.8, 0.8) * k);
      c.scaling.set(1.25, 0.62, 1); c.rotation.y = rnd(0, 3);
      c.material = pinks[i % pinks.length]!;
    }
    // fallen petals round the roots: flat pink discs on the grass
    for (let i = 0; i < 26; i++) {
      const d = MeshBuilder.CreateDisc('petal-carpet', { radius: rnd(0.25, 0.7) * k, tessellation: 7 }, scene);
      d.rotation.x = Math.PI / 2; d.scaling.y = 0.55;
      d.position.set(bx + rnd(-3.8, 3.8) * k, 0.012 + i * 0.0004, bz + rnd(-1.6, 1.6) * k); d.material = pinks[(i + 1) % pinks.length]!;
    }
  };
  sakura(5.5, 9, 1.2, 40);
  sakura(-12, 17, 1.0, 22);
  const petalProto = MeshBuilder.CreateBox('petal', { width: 0.045, height: 0.008, depth: 0.03 }, scene);
  petalProto.material = flat(scene, '#f4c8d6');
  const petals: { s: number; line: boolean }[] = [];
  const petalSw = new Swarm(petalProto, 340);     // thin instances (swarm.ts)
  for (let i = 0; i < petalSw.count; i++) {
    const line = i < 140;   // these drift down right on the fighting line, where blades can cut them
    const x = rnd(-half - 4, half + 6), y = rnd(0, 5.5), z = line ? rnd(-0.08, 0.08) : rnd(-2, 7);
    const sc = line ? 1.6 : 1;
    petalSw.set(i, x, y, z, rnd(0, 6), rnd(0, 6), rnd(0, 6), sc, sc, sc);
    petals.push({ s: rnd(0.6, 1.4), line });
  }
  const petalAt = new Vector3();
  // Cut petals: each splits into two halves that spin apart and fall (a pool, recycled).
  const halfProto = MeshBuilder.CreateBox('petal-half', { width: 0.03, height: 0.008, depth: 0.03 }, scene);
  halfProto.material = flat(scene, '#fbe3ea'); halfProto.isVisible = false;
  const halves: { m: InstancedMesh; vel: Vector3; life: number }[] = [];
  for (let i = 0; i < 80; i++) { const m = halfProto.createInstance('ph'); m.setEnabled(false); halves.push({ m, vel: Vector3.Zero(), life: 0 }); }
  let nextHalf = 0;
  const cutPetal = (p: Vector3, sx: number) => {
    for (const side of [1, -1]) {
      const h = halves[nextHalf]!; nextHalf = (nextHalf + 1) % halves.length;
      h.m.setEnabled(true); h.m.position.copyFrom(p); h.m.scaling.setAll(1.5); h.m.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      h.vel.set(sx * rnd(0.8, 1.6) + side * 0.25, side * rnd(0.6, 1.1), rnd(-0.3, 0.3)); h.life = 2.5;
    }
  };
  const colors = ['#a79a5c', '#b8aa66', '#8f8550', '#c2b574'].map((c) => flat(scene, c));
  const protos = colors.map((m) => {
    const p = MeshBuilder.CreateBox('blade', { width: 0.035, height: 1, depth: 0.012 }, scene);
    p.position.y = 0.5;
    p.bakeCurrentTransformIntoVertices();             // origin at the base, so blades bend from the root
    p.material = m; p.isVisible = false; return p;
  });
  const blades: { proto: number; i: number; x: number; z: number; h: number; ry: number; phase: number }[] = [];
  const band = (z0: number, z1: number, count: number, hMin: number, hMax: number) => {
    for (let i = 0; i < count; i++) {
      const h = rnd(hMin, hMax), x = rnd(-half - 6, half + 6), z = rnd(z0, z1), ry = rnd(-0.6, 0.6);
      blades.push({ proto: i % protos.length, i: 0, x, z, h, ry, phase: Math.random() * 6 });
    }
  };
  band(0.45, 4, 1500, 0.5, 1.1);          // behind the fighters
  band(4, 12, 1300, 0.8, 1.6);            // the far slope: taller, into the haze
  band(-0.45, 0.45, 260, 0.08, 0.22);     // short tufts on the fighting line (never hide feet)
  band(-1.3, -0.45, 380, 0.45, 0.75);     // in front: tall enough to hide a crouch or a low stance
  // One thin-instance set per colour (swarm.ts): 4 draw calls instead of 3,440 scene nodes.
  const grass = protos.map((pr, j) => new Swarm(pr, blades.filter((b) => b.proto === j).length));
  // Red spider lilies (higanbana) in drifts through the grass: a stem and a head of curled petals with long
  // stamens, baked with the origin at the root so they sway with the grass. The hill's red accent.
  const lilyStem = MeshBuilder.CreateBox('lily-stem', { width: 0.018, height: 0.62, depth: 0.018 }, scene);
  lilyStem.position.y = 0.31; lilyStem.bakeCurrentTransformIntoVertices(); lilyStem.material = flat(scene, '#5f6e2e'); lilyStem.isVisible = false;
  const parts: Mesh[] = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    const petal = MeshBuilder.CreateBox('lily-head', { width: 0.11, height: 0.022, depth: 0.03 }, scene);
    petal.position.set(Math.cos(a) * 0.05, 0.64, Math.sin(a) * 0.05); petal.rotation.y = -a; petal.rotation.z = 0.5;
    const stamen = MeshBuilder.CreateBox('lily-head', { width: 0.15, height: 0.006, depth: 0.006 }, scene);
    stamen.position.set(Math.cos(a) * 0.08, 0.7, Math.sin(a) * 0.08); stamen.rotation.y = -a; stamen.rotation.z = -0.7;
    parts.push(petal, stamen);
  }
  const lilyHead = Mesh.MergeMeshes(parts, true)!; lilyHead.name = 'lily-head';
  const lilyMat = flat(scene, '#d0181c').clone('lily');
  lilyMat.emissiveColor = Color3.FromHexString('#d0181c').scale(0.45);   // reads red in the shade of the grass too
  lilyHead.material = lilyMat; lilyHead.isVisible = false;
  const lilies: { x: number; z: number; s: number; phase: number }[] = [];
  for (const [cx, cz, n] of [[-6.5, 1.4, 22], [-2.8, 2.6, 16], [1.2, 1.1, 20], [4.6, 2.2, 18], [7.8, 1.5, 16], [-4.4, -0.9, 9], [3.4, -1.0, 8], [-10, 2.5, 14], [11, 2.8, 14]] as const)
    for (let i = 0; i < n; i++) lilies.push({ x: cx + rnd(-1.1, 1.1), z: cz + rnd(-0.45, 0.45), s: rnd(0.8, 1.2), phase: Math.random() * 6 });
  const stems = new Swarm(lilyStem, lilies.length), heads = new Swarm(lilyHead, lilies.length);
  lilies.forEach((l, i) => { const ry = rnd(0, 6); for (const sw of [stems, heads]) sw.set(i, l.x, 0, l.z, 0, ry, 0, l.s, l.s, l.s); });
  stems.flush(); heads.flush();
  const used = protos.map(() => 0);
  for (const b of blades) { b.i = used[b.proto]!++; grass[b.proto]!.set(b.i, b.x, 0, b.z, 0, b.ry, 0, 1, b.h, 1); }
  for (const g of grass) g.flush();
  let t = 0, windNow = 0;
  return {
    id: 'grass', name: 'Windswept Hill',
    env: { clear: '#cbb98f', fogStart: 9, fogEnd: 32, hemi: 0.8, sun: 0.6, ground: '#5d5a37' },
    update(dt, _blades, hz) {
      t += dt;
      // The sim's gusts (sim/hazards.ts) drive the wind: it builds through the warning, then howls.
      const g = hz?.gust ?? null;
      const target = g ? (g.phase === 'warn' ? 0.4 + 0.5 * g.u : 1.3) * g.dir : 0.15 + 0.25 * Math.max(0, Math.sin(t * 0.6));
      windNow += (target - windNow) * Math.min(1, dt * 4);
      const gust = Math.abs(windNow), wdir = windNow >= 0 ? 1 : -1;
      for (const b of blades) grass[b.proto]!.rot[b.i * 3 + 2] = Math.sin(t * 2.1 + b.x * 0.7 + b.phase * 0.3) * Math.min(gust, 0.5) * 0.6 - wdir * gust * 0.6;
      for (const g of grass) g.flushYawRoll();
      for (let i = 0; i < lilies.length; i++) {
        const l = lilies[i]!, roll = Math.sin(t * 2.1 + l.x * 0.7 + l.phase * 0.3) * Math.min(gust, 0.5) * 0.45 - wdir * gust * 0.45;
        stems.rot[i * 3 + 2] = roll; heads.rot[i * 3 + 2] = roll;
      }
      stems.flushYawRoll(); heads.flushYawRoll();
      for (const h of halves) {
        if (h.life <= 0) continue;
        h.life -= dt; h.vel.y -= dt * 1.6; h.vel.scaleInPlace(1 - dt * 1.5);
        h.m.position.addInPlace(h.vel.scale(dt)); h.m.rotation.x += dt * 9; h.m.rotation.z += dt * 6;
        if (h.life <= 0 || h.m.position.y < 0.02) { h.life = 0; h.m.setEnabled(false); }
      }
      const camX = scene.activeCamera?.position.x ?? 0;
      // Petals ride the same gusts: drift sideways, flutter, fall, wrap round. A blade through one on the line cuts it in two.
      const pp = petalSw.pos, pr = petalSw.rot;
      const put = (k: number, x: number, y: number, z: number) => { pp[k] = x; pp[k + 1] = y; pp[k + 2] = z; };
      for (let i = 0; i < petals.length; i++) {
        const p = petals[i]!, k = i * 3;
        if (p.line && Math.abs(pp[k]! - camX) > 6.5) pp[k] = camX + rnd(-5, 5);   // the line petals stay round the fight (the camera follows it)
        if (p.line && _blades.length) {
          const pt = { x: pp[k]!, y: pp[k + 1]!, z: pp[k + 2]! };
          const hit = _blades.find((sg) => closestSegSeg(sg.a, sg.b, pt, pt).dist2 < 0.11 * 0.11);
          if (hit) { cutPetal(petalAt.set(pt.x, pt.y, pt.z), hit.b.x > hit.a.x ? 1 : -1); put(k, camX + rnd(-5, 5), rnd(3.5, 4.5), rnd(-0.08, 0.08)); continue; }
        }
        pp[k + 1] = pp[k + 1]! - dt * 0.35 * p.s;
        pp[k] = pp[k]! + wdir * dt * (0.4 + gust * 3) * p.s;
        if (!p.line) pp[k + 2] = pp[k + 2]! + Math.sin(t * 1.3 + i) * dt * 0.2;
        pr[k] = pr[k]! + dt * 2.5 * p.s; pr[k + 2] = pr[k + 2]! + dt * 1.7;
        if (pp[k + 1]! < 0.03 || pp[k]! < -half - 7 || pp[k]! > half + 7) { put(k, wdir > 0 ? rnd(-half - 7, half) : rnd(-half, half + 7), rnd(3, 5.5), p.line ? rnd(-0.08, 0.08) : rnd(-2, 7)); if (p.line) put(k, camX + rnd(-5, 5), rnd(3, 4.5), rnd(-0.08, 0.08)); }
      }
      petalSw.flush();
    },
  };
}

/**
 * Sunset Field (the iaijutsu draw's stage): a huge setting sun on the horizon, the sky burning from
 * gold to deep red, hills and grass in black. Fighters are drawn as silhouettes against it (main.ts),
 * the end of Sanjuro by way of a PS1 title screen. The sky, sun and hills are unlit and unfogged.
 */
function duskField(scene: Scene, half: number): Omit<Stage, 'root' | 'dispose'> {
  // Art direction (reference/sunset/): Shibata Zeshin's "Rising Sun" (one plain red disc on a pale glow),
  // Kawase Hasui's Ikegami sunset (a row of black pines against a low sun), Hiroshige's graded skies
  // (a dark band at the top) and Hokusai's flat cloud bands. Everything but the sky is a silhouette.
  const unlit = (name: string, tex: DynamicTexture | null, color = '#000000') => {
    const m = new StandardMaterial(name, scene);
    m.disableLighting = true; m.fogEnabled = false; m.specularColor = Color3.Black();
    if (tex) { m.emissiveTexture = tex; m.diffuseTexture = tex; } else m.emissiveColor = Color3.FromHexString(color);
    return m;
  };
  // Sky: Hiroshige's bokashi, indigo at the top through crimson to a pale gold glow on the horizon.
  // Low-res and nearest-sampled, so it bands like a PS1 backdrop.
  const sky = new DynamicTexture('dusk-sky', { width: 4, height: 48 }, scene, false, Texture.NEAREST_SAMPLINGMODE);
  {
    const g = sky.getContext() as unknown as CanvasRenderingContext2D;
    const grad = g.createLinearGradient(0, 48, 0, 0);   // canvas rows map to the card bottom-up (the texture is flipped)
    // The camera sees y ~1-12 at the card (fractions ~0.55-0.85): the glow peaks just above the hills.
    grad.addColorStop(0, '#120c26'); grad.addColorStop(0.35, '#2a1236'); grad.addColorStop(0.5, '#3a1a4e');
    // The sun is the one red thing (the film look keeps only red in colour). The renderer saturates these
    // (blue and green drop), so plum and crimson came out pure red: a violet that steps straight to a
    // yellowish orange, no in-between shades.
    grad.addColorStop(0.565, '#3a1a4e'); grad.addColorStop(0.585, '#d0781c'); grad.addColorStop(0.66, '#e08a2a'); grad.addColorStop(0.74, '#f0a040'); grad.addColorStop(0.8, '#f8c872'); grad.addColorStop(0.86, '#fbe3a6'); grad.addColorStop(1, '#fbe3a6');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 48); sky.update(false);
  }
  const card = MeshBuilder.CreatePlane('dusk-sky', { width: 170, height: 36 }, scene);
  card.position.set(0, 13.5, 44); card.material = unlit('dusk-sky', sky);
  // The sun: one plain vermilion disc (no halo rings), low and half sunk behind the far hills.
  const sun = MeshBuilder.CreateDisc('dusk-sun', { radius: 8.5, tessellation: 40 }, scene);
  sun.position.set(-3, 3.2, 43); sun.material = unlit('dusk-sun', null, '#e01020');
  // Cloud bands across the sun (Red Fuji's flat strips): dark plum low, warm-lit higher up.
  const clouds: Mesh[] = [];
  for (const [x, y, w, h, c] of [[-14, 5.2, 26, 0.45, '#3a1028'], [6, 6.6, 34, 0.32, '#4a1430'], [-6, 3.9, 18, 0.28, '#3a1028'],
    [18, 11, 30, 0.5, '#8c5a18'], [-22, 13.5, 40, 0.6, '#4a1a3a'], [10, 17, 50, 0.7, '#2e1234']] as const) {
    const m = MeshBuilder.CreatePlane('dusk-cloud', { width: w, height: h }, scene);
    m.position.set(x, y, 42.5); m.material = unlit('dusk-cloud', null, c); clouds.push(m);
  }
  // Far hills: a low purple ridge with one tall peak off to the side, in front of the sun's lower half.
  const ridge = unlit('dusk-ridge', null, '#3c1a36'), nearRidge = unlit('dusk-ridge2', null, '#1e0c18');
  for (const [x, w, h, z, mat] of [[-40, 46, 3.4, 40, ridge], [-6, 40, 1.9, 40, ridge], [26, 50, 2.8, 40, ridge],
    [-24, 36, 1.6, 34, nearRidge], [14, 44, 2.2, 35, nearRidge], [48, 30, 3, 36, nearRidge]] as const) {
    const hill = MeshBuilder.CreateSphere('dusk-hill', { diameter: 1, segments: 5 }, scene);
    hill.scaling.set(w, h * 2, 6); hill.position.set(x, 0, z); hill.material = mat;
  }
  const peak = MeshBuilder.CreateCylinder('dusk-peak', { height: 10, diameterTop: 2.2, diameterBottom: 26, tessellation: 6 }, scene);
  peak.position.set(30, 4, 41); peak.material = ridge;
  // Hasui's pines: black umbrella pines (a leaning trunk and flat layered crowns) in a row on the right,
  // one lone pine on the left. Behind the fighting line.
  const pineMat = unlit('dusk-pine', null, '#0c0408');
  const pine = (x: number, z: number, h: number, lean: number) => {
    const trunk = MeshBuilder.CreateBox('dusk-pine', { width: 0.22 * h / 6, height: h, depth: 0.22 }, scene);
    trunk.position.set(x + lean * h / 2, h / 2, z); trunk.rotation.z = -lean; trunk.material = pineMat;
    const top = x + lean * h;
    for (let k = 0; k < 4; k++) {
      const w = (1.6 + rnd(0, 1.2)) * h / 7 * (1 - k * 0.15);
      const pad = MeshBuilder.CreateCylinder('dusk-pine', { height: 0.35 * h / 7, diameter: 1, tessellation: 6 }, scene);
      pad.scaling.set(w * 2, 1, 1.4); pad.position.set(top + rnd(-0.6, 0.6) * h / 7, h * (0.72 + k * 0.1), z); pad.material = pineMat;
    }
  };
  const PINES = [[9, 16, 7.5, 0.05], [12.5, 18, 9, -0.04], [15.5, 15, 6.5, 0.08], [19, 19, 8.5, 0.02], [23, 17, 7, -0.06], [27, 20, 9.5, 0.04], [-17, 13, 8, -0.1]] as const;
  for (const [x, z, h, lean] of PINES) pine(x, z, h, lean);
  // Crows perched on the pine tops. In the draw (iai) they are the signal: they burst up all at once.
  const crowMat = unlit('dusk-crow', null, '#050203');
  const crows: { node: TransformNode; wingL: TransformNode; wingR: TransformNode; home: Vector3; vel: Vector3; t: number; flying: boolean }[] = [];
  // On the lowest branches (the tops are out of shot in the low draw camera), and a few in the grass
  // in front of the sun so they lift right across it.
  const perches: [number, number, number][] = [];
  for (const [p, dx] of [[0, 0.3], [2, 0.1], [2, -0.5], [4, 0.4], [6, 0.2]] as const) {
    const [x, z, h, lean] = PINES[p]!;
    perches.push([x + lean * h * 0.72 + dx * h / 7, h * 0.72 + 0.25 * h / 7 + 0.08, z]);
  }
  for (const [x, z] of [[-6.5, 8], [-4.2, 9], [-2.6, 7.5], [-0.5, 8.5], [1.8, 9]] as const) perches.push([x, 0.95, z]);
  for (const [hx, hy, hz] of perches) {
    const node = new TransformNode('dusk-crow', scene);
    const body = MeshBuilder.CreateBox('dusk-crow', { width: 0.42, height: 0.16, depth: 0.14 }, scene); body.parent = node; body.material = crowMat;
    const head = MeshBuilder.CreateBox('dusk-crow', { width: 0.14, height: 0.13, depth: 0.12 }, scene); head.parent = node; head.position.set(0.24, 0.1, 0); head.material = crowMat;
    const tail = MeshBuilder.CreateBox('dusk-crow', { width: 0.2, height: 0.04, depth: 0.1 }, scene); tail.parent = node; tail.position.set(-0.27, -0.03, 0); tail.material = crowMat;
    const wing = (side: 1 | -1) => {
      const pivot = new TransformNode('dusk-crow-wing', scene); pivot.parent = node; pivot.position.set(0, 0.05, side * 0.06);
      const w = MeshBuilder.CreateBox('dusk-crow', { width: 0.3, height: 0.02, depth: 0.42 }, scene); w.parent = pivot; w.position.set(0, 0, side * 0.21); w.material = crowMat;
      pivot.rotation.x = side * -1.3;   // folded along the body
      return pivot;
    };
    const home = new Vector3(hx, hy, hz);
    node.position.copyFrom(home); node.scaling.setAll(1.6); node.rotation.y = Math.random() < 0.5 ? 0 : Math.PI;
    crows.push({ node, wingL: wing(1), wingR: wing(-1), home, vel: Vector3.Zero(), t: Math.random() * 5, flying: false });
  }
  // The field: warm dark earth on the path, darker grass beyond.
  const ground = MeshBuilder.CreateGround('dusk-ground', { width: 200, height: 80, subdivisionsX: 100, subdivisionsY: 40 }, scene);   // small tiles: see ground()
  ground.position.set(0, -0.005, 30); ground.material = unlit('dusk-ground', null, '#1c0c08');
  const path = MeshBuilder.CreateGround('dusk-path', { width: half * 2 + 30, height: 1.6, subdivisionsX: Math.ceil(half + 15), subdivisionsY: 1 }, scene);
  path.position.set(0, 0.002, 0); path.material = unlit('dusk-path', null, '#2c160e');
  // Susuki (pampas grass): black blades, and feathery plumes whose tips catch the low sun.
  const blade = MeshBuilder.CreateBox('dusk-blade', { width: 0.03, height: 1, depth: 0.01 }, scene);
  blade.position.y = 0.5; blade.bakeCurrentTransformIntoVertices();
  blade.material = unlit('dusk-blade', null, '#0a0304');
  const plume = MeshBuilder.CreateBox('dusk-plume', { width: 0.045, height: 0.2, depth: 0.02 }, scene);
  plume.position.y = 0.1; plume.bakeCurrentTransformIntoVertices();
  plume.material = unlit('dusk-plume', null, '#8e6a26');   // tips only faintly sunlit: brighter reads as flame
  const blades: { x: number; z: number; ry: number; phase: number; plume: number; h: number }[] = [];
  let plumeCount = 0;
  const band = (z0: number, z1: number, count: number, hMin: number, hMax: number, plumes = 0) => {
    for (let i = 0; i < count; i++) {
      const x = rnd(-half - 8, half + 8), h = rnd(hMin, hMax), z = rnd(z0, z1), ry = rnd(-0.6, 0.6);
      blades.push({ x, z, ry, phase: Math.random() * 6, h, plume: Math.random() < plumes ? plumeCount++ : -1 });
    }
  };
  band(1.2, 6, 700, 0.4, 1.1, 0.05);
  band(6, 26, 900, 0.4, 1.0, 0.04);        // a black fringe along the horizon
  band(-0.45, 0.45, 120, 0.06, 0.16);      // short tufts on the path (never hide feet)
  band(-1.6, -0.7, 240, 0.35, 0.7);       // (no plumes in front of the fighters)
  // Thin instances (swarm.ts): two draw calls instead of ~2,000 scene nodes.
  const bladeSw = new Swarm(blade, blades.length), plumeSw = new Swarm(plume, Math.max(1, plumeCount));
  blades.forEach((b, i) => { bladeSw.set(i, b.x, 0, b.z, 0, b.ry, 0, 1, b.h, 1); if (b.plume >= 0) plumeSw.set(b.plume, b.x, 0, b.z); });
  if (!plumeCount) plumeSw.set(0, 0, -50, 0);   // (no plumes this time: park the one copy underground)
  bladeSw.flush(); plumeSw.flush();
  // Seed fluff drifting on the evening wind, lit gold.
  const fluffMat = unlit('dusk-fluff', null, '#f6c47a');
  const fluff: Mesh[] = [];
  for (let i = 0; i < 40; i++) {
    const m = MeshBuilder.CreateBox('dusk-fluff', { size: 0.035 }, scene);
    m.position.set(rnd(-half - 6, half + 6), rnd(0.3, 3.5), rnd(-1.5, 8)); m.material = fluffMat; fluff.push(m);
  }
  let t = 0;
  return {
    id: 'dusk', name: 'Sunset Field',
    cue(what) {
      for (const c of crows) {
        if (what === 'signal') { c.flying = true; c.t = Math.random() * 0.15; c.vel.set(rnd(-1, 3), rnd(3.5, 5.5), rnd(-0.5, 1)); c.node.rotation.y = c.vel.x >= 0 ? 0 : Math.PI; }
        else { c.flying = false; c.node.position.copyFrom(c.home); c.node.setEnabled(true); c.wingL.rotation.x = -1.3; c.wingR.rotation.x = 1.3; }
      }
    },
    env: { clear: '#120c26', fogStart: 30, fogEnd: 90, hemi: 0.35, sun: 0.25, ground: '#140806' },
    update(dt) {
      t += dt;
      const wind = 0.18 + 0.12 * Math.sin(t * 0.7);
      for (let i = 0; i < blades.length; i++) {
        const b = blades[i]!;
        const r = Math.sin(t * 1.8 + b.x * 0.6 + b.phase) * 0.12 - wind;
        bladeSw.rot[i * 3 + 2] = r;
        // The plume rides the blade's tip (the blade leans by r about its foot).
        if (b.plume >= 0) { const k = b.plume * 3; plumeSw.pos[k] = b.x - Math.sin(r) * b.h; plumeSw.pos[k + 1] = Math.cos(r) * b.h; plumeSw.rot[k + 2] = r * 1.6; }
      }
      bladeSw.flushYawRoll(); plumeSw.flushYawRoll();
      for (let i = 0; i < fluff.length; i++) {
        const m = fluff[i]!;
        m.position.x += dt * (0.5 + wind * 2.5); m.position.y += Math.sin(t * 1.1 + i) * dt * 0.15;
        if (m.position.x > half + 7) m.position.set(-half - 7, rnd(0.3, 3.5), rnd(-1.5, 8));
      }
      for (let i = 0; i < clouds.length; i++) clouds[i]!.position.x += dt * 0.05 * (1 + i * 0.2);
      for (const c of crows) {
        c.t += dt;
        if (!c.flying) { c.node.rotation.z = Math.sin(c.t * 2.3) > 0.97 ? -0.25 : 0; continue; }   // now and then a peck
        if (c.t < 0) continue;
        const flap = Math.sin(c.t * 22) * 0.9;
        c.wingL.rotation.x = -0.2 - flap; c.wingR.rotation.x = 0.2 + flap;
        c.node.position.addInPlace(c.vel.scale(dt));
        c.vel.y = Math.max(1.2, c.vel.y - dt * 1.5); c.vel.x += dt * 1.2 * Math.sign(c.vel.x || 1);
        if (c.node.position.y > 30) c.node.setEnabled(false);
      }
    },
  };
}

// ------------------------------------------------------------------------------------------
// Rain Village: a muddy farm village in a downpour (after the last battle of Seven Samurai). The mud is
// slick (STAGE_HAZARDS.rain: knockback slides further); rain streaks fall and splash in the puddles.

function rainVillage(scene: Scene, half: number): Omit<Stage, 'root' | 'dispose'> {
  ground(scene, half, '#3a2d22', 60);
  // Puddles: flat pools catching the grey sky. A few lie on the fighting line.
  const POOL = '#7a828b', pool = flat(scene, POOL);
  const POOL_C = Color3.FromHexString(POOL), STAIN = Color3.FromHexString('#7a3b3d');   // fully bloodied water
  // The pools on the fighting line take blood: each has its own material to stain.
  const near: { x: number; z: number; rx: number; rz: number; y: number; mat: StandardMaterial; blood: number }[] = [];
  for (let i = 0; i < 26; i++) {
    const isNear = i < 7;
    const d = MeshBuilder.CreateDisc('rain-puddle', { radius: 1, tessellation: 9 }, scene);
    d.rotation.x = Math.PI / 2;
    d.scaling.set(rnd(0.4, isNear ? 1.1 : 2.4), rnd(0.18, 0.45), 1);
    // Well clear of the ground: 4 mm up they z-fought into it and never showed (PS1 vertex snap + low camera).
    d.position.set(rnd(-half - 6, half + 6), 0.014 + i * 0.0002, isNear ? rnd(-0.6, 0.9) : rnd(1.5, 16));
    d.material = isNear ? flatOwn(scene, POOL, 'rain-pool') : pool;
    if (isNear) near.push({ x: d.position.x, z: d.position.z, rx: d.scaling.x, rz: d.scaling.y, y: d.position.y, mat: d.material as StandardMaterial, blood: 0 });
  }
  // Blood in the water: a drop landing in a puddle doesn't splat, it blooms, a dark red cloud spreading
  // through the water and thinning out, and the whole pool slowly turns rust-red. Pooled discs, own materials.
  const blooms: { m: Mesh; mat: StandardMaterial; t: number; r: number; live: boolean }[] = [];
  for (let i = 0; i < 28; i++) {
    const m = MeshBuilder.CreateDisc('rain-bloom', { radius: 1, tessellation: 8 }, scene);
    m.rotation.x = Math.PI / 2; m.isVisible = false;
    const mat = new StandardMaterial('rain-bloom', scene);
    mat.disableLighting = true; mat.specularColor = Color3.Black(); mat.emissiveColor = Color3.FromHexString('#6a0a0e');
    m.material = mat;
    blooms.push({ m, mat, t: 1, r: 0.1, live: false });
  }
  let nextBloom = 0;
  const BLOOM_SECS = 4;
  // Ruts: darker wet tracks along the path.
  const rut = flat(scene, '#2a2019');
  for (const z of [-0.35, 0.4]) {
    const r = MeshBuilder.CreateGround('rain-rut', { width: half * 2 + 30, height: 0.12, subdivisionsX: Math.ceil(half + 15), subdivisionsY: 1 }, scene);
    r.position.set(0, 0.007, z); r.material = rut;
  }
  // Farmhouses: timber walls under heavy thatched roofs, behind the line.
  const wall = flat(scene, '#3b3128'), thatch = flat(scene, '#5b5141'), beam = flat(scene, '#1f1812');
  const house = (x: number, z: number, w: number, d: number, h: number) => {
    const body = MeshBuilder.CreateBox('rain-house', { width: w, height: h, depth: d }, scene);
    body.position.set(x, h / 2, z); body.material = wall;
    const roof = MeshBuilder.CreateCylinder('rain-roof', { height: w * 1.1, diameter: d * 1.25, tessellation: 3 }, scene);
    roof.rotation.z = Math.PI / 2; roof.rotation.x = Math.PI / 2;
    roof.scaling.set(1, 1, 0.9);
    roof.position.set(x, h + d * 0.24, z); roof.material = thatch;
    for (const px of [-w / 2 + 0.1, 0, w / 2 - 0.1]) {
      const post = MeshBuilder.CreateBox('rain-beam', { width: 0.14, height: h, depth: 0.14 }, scene);
      post.position.set(x + px, h / 2, z - d / 2 - 0.02); post.material = beam;
    }
    // Red paper lanterns (chōchin) glowing under the eaves: the village's red accent, unfogged so they
    // shine through the rain.
    for (const px of [-w / 4, w / 4]) chochin(x + px, h - 0.45, z - d / 2 - 0.3);
  };
  const lanternMat = new StandardMaterial('chochin', scene);
  lanternMat.emissiveColor = Color3.FromHexString('#d81a16'); lanternMat.diffuseColor = Color3.Black();
  lanternMat.disableLighting = true; lanternMat.fogEnabled = false; lanternMat.specularColor = Color3.Black();
  const capMat = flat(scene, '#141010');
  const chochin = (lx: number, ly: number, lz: number) => {
    const body = MeshBuilder.CreateSphere('chochin', { diameter: 0.42, segments: 4 }, scene);
    body.scaling.y = 1.35; body.position.set(lx, ly, lz); body.material = lanternMat;
    for (const dy of [-0.27, 0.27]) {
      const cap = MeshBuilder.CreateCylinder('chochin-cap', { height: 0.05, diameter: 0.2, tessellation: 6 }, scene);
      cap.position.set(lx, ly + dy, lz); cap.material = capMat;
    }
  };
  house(-12, 11, 6, 4, 2.6); house(-3, 15, 7, 4.5, 2.8); house(7, 12, 6.5, 4, 2.5); house(17, 16, 7, 5, 3); house(-22, 17, 6, 4, 2.6);
  // A red oil-paper umbrella (wagasa) dropped in the mud behind the line, open, on its side.
  const umb = MeshBuilder.CreateCylinder('wagasa', { height: 0.32, diameterTop: 0.05, diameterBottom: 1.05, tessellation: 14 }, scene);
  umb.position.set(2.6, 0.36, 1.6); umb.rotation.set(0.25, 0.4, 1.25); umb.material = flat(scene, SHU);
  const handle = MeshBuilder.CreateCylinder('wagasa-handle', { height: 0.75, diameter: 0.025, tessellation: 4 }, scene);
  handle.position.set(2.95, 0.18, 1.7); handle.rotation.set(0.1, 0.4, 1.45); handle.material = flat(scene, '#2a2019');
  // The stockade: a ragged line of sharpened posts between the path and the houses.
  const post = flat(scene, '#2b2119');
  for (let x = -half - 10; x < half + 10; x += rnd(0.35, 0.6)) {
    if (Math.random() < 0.12) continue;   // gaps where it was broken through
    const h = rnd(1.4, 2.1);
    const p = MeshBuilder.CreateCylinder('rain-post', { height: h, diameterTop: 0.02, diameterBottom: 0.16, tessellation: 5 }, scene);
    p.position.set(x, h / 2, rnd(5.6, 6.2)); p.rotation.z = rnd(-0.12, 0.12); p.material = post;
  }
  // Far hills, grey in the rain.
  for (const [x, w, h] of [[-30, 50, 9], [8, 60, 12], [40, 44, 8]] as const) {
    const hill = MeshBuilder.CreateSphere('rain-hill', { diameter: 1, segments: 5 }, scene);
    hill.scaling.set(w, h * 2, 10); hill.position.set(x, 0, 40); hill.material = flat(scene, '#474d52');
  }
  // Rain: thin streaks falling fast on a slant, recycled; splashes where they land near the camera.
  const drop = MeshBuilder.CreateBox('rain-drop', { width: 0.01, height: 0.38, depth: 0.01 }, scene);
  const dm = new StandardMaterial('rain-drop', scene);
  dm.disableLighting = true; dm.emissiveColor = Color3.FromHexString('#b9c3cc'); dm.alpha = 0.55; dm.specularColor = Color3.Black();
  drop.material = dm;
  const SLANT = 0.14, FALL = 15;
  const drops = new Swarm(drop, 950);             // thin instances (swarm.ts)
  for (let i = 0; i < drops.count; i++) drops.set(i, rnd(-half - 8, half + 8), rnd(0, 10), rnd(-1.2, 14), 0, 0, SLANT);   // (not right in front of the lens)
  drops.flush();
  const splashMat = flat(scene, '#9aa4ad');
  const splashes: { m: Mesh; t: number }[] = [];
  for (let i = 0; i < 40; i++) {
    const m = MeshBuilder.CreateTorus('rain-splash', { diameter: 0.18, thickness: 0.012, tessellation: 8 }, scene);
    m.material = splashMat; m.isVisible = false; splashes.push({ m, t: 1 });
  }
  let next = 0;
  return {
    id: 'rain', name: 'Rain Village',
    env: { clear: '#5a6066', fogStart: 9, fogEnd: 36, hemi: 0.62, sun: 0.32, ground: '#3a2d22' },
    update(dt) {
      const dp = drops.pos;
      for (let i = 0; i < drops.count; i++) {
        const k = i * 3;
        dp[k + 1] = dp[k + 1]! - FALL * dt; dp[k] = dp[k]! - FALL * SLANT * dt;
        if (dp[k + 1]! < 0) {
          if (dp[k + 2]! < 3 && Math.random() < 0.35) {
            const s = splashes[next++ % splashes.length]!;
            s.t = 0; s.m.isVisible = true; s.m.position.set(dp[k]!, 0.01, dp[k + 2]!);
          }
          dp[k] = rnd(-half - 8, half + 10); dp[k + 1] = rnd(9, 10.5); dp[k + 2] = rnd(-1.2, 14);
        }
      }
      drops.flush(false);
      for (const s of splashes) {
        if (s.t >= 1) continue;
        s.t += dt * 4;
        s.m.scaling.setAll(0.4 + s.t * 1.4);
        if (s.t >= 1) s.m.isVisible = false;
      }
      for (const b of blooms) {
        if (!b.live) continue;
        b.t = Math.min(1, b.t + dt / BLOOM_SECS);
        const e = 1 - (1 - b.t) * (1 - b.t) * (1 - b.t);              // fast spread, slowing
        b.m.scaling.set(b.r * (0.25 + 0.75 * e), b.r * (0.25 + 0.75 * e), 1);
        b.mat.alpha = 0.75 - 0.5 * e;                                  // thins as it spreads, then stays as a faint cloud
      }
    },
    bloodLand(x, z, size) {
      const p = near.find((q) => ((x - q.x) / q.rx) ** 2 + ((z - q.z) / q.rz) ** 2 < 1);
      if (!p) return false;
      p.blood = Math.min(1, p.blood + size * 0.9);
      Color3.LerpToRef(POOL_C, STAIN, p.blood, p.mat.diffuseColor);
      // Room to the pool's edge (a rough ellipse distance), so the cloud stays in the water.
      const q = Math.sqrt(((x - p.x) / p.rx) ** 2 + ((z - p.z) / p.rz) ** 2);
      const room = Math.max(0.04, (1 - q) * Math.min(p.rx, p.rz));
      const b = blooms[nextBloom++ % blooms.length]!;
      b.live = true; b.t = 0; b.r = Math.min(room, 0.08 + size * 5 * rnd(0.7, 1.3));
      b.m.isVisible = true;
      b.m.position.set(x, 0.022 + (nextBloom % 7) * 0.0002, z);   // over the pools (<= 0.02), under blood splats (0.028)
      return true;
    },
    cue(what) {
      if (what !== 'reset') return;
      for (const b of blooms) { b.live = false; b.m.isVisible = false; }
      for (const p of near) { p.blood = 0; p.mat.diffuseColor.copyFrom(POOL_C); }
    },
  };
}

// ---- Detail props (PS1 budget: plain boxes and low cones, flat colours, a few dozen meshes a stage) ----
// Everything sits behind the fighting line (z > 1.2) or low at the edges, so no prop hides a stance.

/** A box with a flat colour. */
function prop(scene: Scene, w: number, h: number, d: number, x: number, y: number, z: number, color: string, name = 'prop'): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.position.set(x, y, z); m.material = flat(scene, color);
  return m;
}

/** A stone lantern (tōrō): base, post, firebox with a lit window, roof cap. */
/**
 * Red accents (owner, 2026-12-23): one red thing per stage, so the B&W film look (only red stays in colour)
 * has a point of colour beyond the blood. The renderer saturates colours, so these are clear, mid-bright reds;
 * check new ones in the film sheet (scripts/stage-shots.ts).
 */
const SHU = '#c4201a';   // shu-iro, vermilion lacquer: torii, bridge rails, shrines

/** A torii gate (s = scale; 1 = 3.2 m tall): vermilion pillars and tie beam, a black top beam with upturned ends. */
function torii(scene: Scene, x: number, z: number, s = 1, color = SHU, misty = true): void {
  // Out of the fog (misty = false): deep in the bamboo mist the vermilion washed to grey in the film look.
  const red = misty ? flat(scene, color) : flatOwn(scene, color, 'torii'), black = flat(scene, '#141010');
  if (!misty) red.fogEnabled = false;
  for (const dx of [-1, 1]) {
    const pil = MeshBuilder.CreateCylinder('torii', { height: 2.9 * s, diameterTop: 0.2 * s, diameterBottom: 0.26 * s, tessellation: 8 }, scene);
    pil.position.set(x + dx * 0.95 * s, 1.45 * s, z); pil.material = red;
    prop(scene, 0.32 * s, 0.22 * s, 0.32 * s, x + dx * 0.95 * s, 0.11 * s, z, '#141010', 'torii-foot');
  }
  for (const [w, h, d, y] of [[2.5, 0.14, 0.16, 2.35], [0.14, 0.4, 0.12, 2.6], [2.9, 0.18, 0.24, 2.86]] as const) {   // nuki (tie beam), strut, shimaki
    const b = MeshBuilder.CreateBox('torii', { width: w * s, height: h * s, depth: d * s }, scene);
    b.position.set(x, y * s, z); b.material = red;
  }
  prop(scene, 3.0 * s, 0.12 * s, 0.28 * s, x, 3.0 * s, z, '#141010', 'torii-top');          // kasagi (black)
  for (const dx of [-1, 1]) {                                                                // its upturned ends
    const tip = MeshBuilder.CreateBox('torii-top', { width: 0.45 * s, height: 0.12 * s, depth: 0.28 * s }, scene);
    tip.position.set(x + dx * 1.65 * s, 3.05 * s, z); tip.rotation.z = dx * 0.28; tip.material = black;
  }
}

function toro(scene: Scene, x: number, z: number, s = 1, cap = '#6d6f72'): void {
  const stone = '#7d7f80';
  prop(scene, 0.5 * s, 0.14 * s, 0.5 * s, x, 0.07 * s, z, stone, 'toro');
  prop(scene, 0.18 * s, 0.6 * s, 0.18 * s, x, 0.44 * s, z, stone, 'toro');
  prop(scene, 0.4 * s, 0.08 * s, 0.4 * s, x, 0.78 * s, z, stone, 'toro');
  prop(scene, 0.3 * s, 0.28 * s, 0.3 * s, x, 0.96 * s, z, stone, 'toro');
  const win = MeshBuilder.CreateBox('toro-light', { width: 0.14 * s, height: 0.14 * s, depth: 0.32 * s }, scene);
  win.position.set(x, 0.96 * s, z);
  const lm = new StandardMaterial('toro-light', scene); lm.emissiveColor = Color3.FromHexString('#ffc070'); lm.disableLighting = true; win.material = lm;
  const roof = MeshBuilder.CreateCylinder('toro-roof', { height: 0.2 * s, diameterTop: 0.08 * s, diameterBottom: 0.62 * s, tessellation: 4 }, scene);
  roof.position.set(x, 1.2 * s, z); roof.rotation.y = Math.PI / 4; roof.material = flat(scene, cap);
}

function dojoProps(scene: Scene, half: number): void {
  const wood = '#2e2018', paper = '#e8e0c8';
  // Hanging scroll (kakejiku) between the pillars: paper on a dark mount, a brushed stroke, a weight rod.
  const sx = -2.3;
  prop(scene, 0.62, 1.5, 0.02, sx, 2.05, 2.44, '#3a2a20', 'scroll-mount');
  // The paper: 道 ("the way") brushed at PS1 texture size (16x40, nearest-filtered), with a red seal.
  const tex = new DynamicTexture('scroll-tex', { width: 16, height: 40 }, scene, false, Texture.NEAREST_SAMPLINGMODE);
  const g = tex.getContext() as unknown as CanvasRenderingContext2D;
  g.fillStyle = paper; g.fillRect(0, 0, 16, 40);
  g.fillStyle = '#141010'; g.font = 'bold 15px "Yu Mincho", "MS Mincho", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('道', 8, 15);
  g.fillStyle = '#c0101a'; g.fillRect(9, 29, 4, 4);
  tex.update(true);
  const sm = new StandardMaterial('scroll', scene); sm.diffuseTexture = tex; sm.specularColor = Color3.Black();
  const sheet = MeshBuilder.CreatePlane('scroll', { width: 0.46, height: 1.2 }, scene);
  sheet.position.set(sx, 2.08, 2.425); sheet.material = sm;
  prop(scene, 0.72, 0.04, 0.04, sx, 1.3, 2.42, wood, 'scroll-rod');
  // Name boards (nafudakake): a row of members' wooden tags under a little roof.
  const nx = 3.2;
  prop(scene, 2.0, 0.08, 0.14, nx, 2.95, 2.42, wood, 'nafuda-roof');
  // The board and its 12 tags are one painted plane: stacked slivers a few mm apart shimmered under
  // the PS1 vertex snap (each layer's edges jump separately), so the tags and ink live in the texture.
  prop(scene, 1.9, 0.5, 0.03, nx, 2.6, 2.45, '#5a4230', 'nafuda-board');
  const ntex = new DynamicTexture('nafuda-tex', { width: 64, height: 16 }, scene, false, Texture.NEAREST_SAMPLINGMODE);
  const ng = ntex.getContext() as unknown as CanvasRenderingContext2D;
  ng.fillStyle = '#5a4230'; ng.fillRect(0, 0, 64, 16);
  for (let i = 0; i < 12; i++) {
    const x = 2 + i * 5;
    ng.fillStyle = i % 4 === 0 ? '#c8b89a' : '#d8ccb0'; ng.fillRect(x, 1, 4, 14);
    ng.fillStyle = '#2a2020'; ng.fillRect(x + 1, 3 + (i % 3), 2, 7 - (i % 2) * 2);
  }
  ntex.update(true);
  const nm = new StandardMaterial('nafuda', scene); nm.diffuseTexture = ntex; nm.specularColor = Color3.Black();
  const tags = MeshBuilder.CreatePlane('nafuda', { width: 1.86, height: 0.46 }, scene);
  tags.position.set(nx, 2.6, 2.43); tags.material = nm;
  // Kamidana shrine shelf on the beam, with a sakaki branch each side.
  prop(scene, 1.3, 0.06, 0.4, 0.5, 3.18, 2.2, wood, 'kamidana');
  prop(scene, 0.5, 0.32, 0.28, 0.5, 3.37, 2.2, SHU, 'kamidana-shrine');   // red lacquer: the dojo's red accent
  const shRoof = MeshBuilder.CreateCylinder('kamidana-roof', { height: 0.14, diameterTop: 0.05, diameterBottom: 0.7, tessellation: 4 }, scene);
  shRoof.position.set(0.5, 3.6, 2.2); shRoof.rotation.y = Math.PI / 4; shRoof.scaling.z = 0.6; shRoof.material = flat(scene, '#3a2a20');
  for (const dx of [-0.45, 0.45]) prop(scene, 0.12, 0.2, 0.12, 0.5 + dx, 3.31, 2.2, '#3d5a2c', 'sakaki');
  // Weapon rack with bokken leaning in it.
  const rx = -5.6;
  for (const y of [0.35, 1.5]) prop(scene, 1.6, 0.07, 0.12, rx, y, 2.38, wood, 'rack');
  for (const dx of [-0.8, 0.8]) prop(scene, 0.08, 1.6, 0.1, rx + dx, 0.8, 2.38, wood, 'rack');
  for (let i = 0; i < 6; i++) {
    const b = prop(scene, 0.05, 1.05, 0.05, rx - 0.6 + i * 0.24, 0.85, 2.3, i % 2 ? '#8a6a44' : '#9c7a50', 'bokken');
    b.rotation.z = -0.12;
  }
  // A drum (taiko) on a stand by the far pillar, and a dark border strip along the front of the floor.
  const drum = MeshBuilder.CreateCylinder('taiko', { height: 0.45, diameter: 0.6, tessellation: 8 }, scene);
  drum.rotation.x = Math.PI / 2; drum.position.set(5.9, 0.72, 2.1); drum.material = flat(scene, '#6a3e1e');   // brown (a red-brown read as red in the film look)
  for (const dz of [-0.23, 0.23]) {
    const head = MeshBuilder.CreateCylinder('taiko-head', { height: 0.02, diameter: 0.56, tessellation: 8 }, scene);
    head.rotation.x = Math.PI / 2; head.position.set(5.9, 0.72, 2.1 + dz); head.material = flat(scene, '#d8cfb4');
  }
  prop(scene, 0.7, 0.42, 0.5, 5.9, 0.21, 2.1, wood, 'taiko-stand');
  prop(scene, half * 2 + 6, 0.03, 0.12, 0, 0.01, -1.9, '#2a1e16', 'floor-edge');
}

function snowProps(scene: Scene, half: number, broken: boolean): void {
  // Far mountains: big pale cones fading into the snow fog.
  for (let i = 0; i < 9; i++) {
    const h = rnd(7, 12), x = -half - 18 + i * rnd(4.5, 6);
    const m = MeshBuilder.CreateCylinder('mountain', { height: h, diameterTop: 0, diameterBottom: h * 1.6, tessellation: 5 }, scene);
    m.position.set(x, h / 2 - 2, rnd(17, 20)); m.rotation.y = rnd(0, 3); m.material = flat(scene, i % 2 ? '#5a6478' : '#4c556a');
    // A shade wider than the cone at that height (0.48 h): exactly on its faces, the two z-fought (flicker).
    const cap = MeshBuilder.CreateCylinder('mountain-snow', { height: h * 0.3, diameterTop: 0, diameterBottom: h * 0.53, tessellation: 5 }, scene);
    cap.position.set(x, h - 2 - h * 0.15 + 0.02, m.position.z); cap.rotation.y = m.rotation.y; cap.material = flat(scene, '#dfe4ec');
  }
  // Stone lanterns and a few snow mounds on the far bank.
  for (const x of [-half - 3.5, -1.5, half + 4]) toro(scene, x, 5.2, 1.3, '#e4e8ee');
  for (let i = 0; i < 10; i++) {
    const m = MeshBuilder.CreateSphere('drift', { diameter: rnd(0.8, 1.8), segments: 3 }, scene);
    m.scaling.y = 0.35; m.position.set(rnd(-half - 10, half + 10), -0.2, rnd(4.5, 7)); m.material = flat(scene, '#e6eaf0');
  }
  // Icicles under the front girder and snow piled against the rail posts.
  const spans: [number, number][] = broken ? [[-half, half]] : [[-half - 2, half + 2]];
  for (const [a, b] of spans) for (let x = a + 0.2; x < b; x += rnd(0.25, 0.6)) {
    const len = rnd(0.08, 0.3);
    const ic = MeshBuilder.CreateCylinder('icicle', { height: len, diameterTop: 0.05, diameterBottom: 0, tessellation: 3 }, scene);
    ic.position.set(x, -0.38 - len / 2, -0.86); ic.material = flat(scene, '#cfe0ee');
  }
  for (let x = -half; x <= half + 1e-6; x += 1.6) prop(scene, 0.4, 0.1, 0.3, x + 0.08, 0.05, 1.35, '#f2f4f7', 'post-snow');
}

function bambooProps(scene: Scene, half: number): void {
  // A red torii deep in the grove, half hidden by stalks and mist: the shrine path the grove grew over.
  torii(scene, -1.5, 6.5, 1.15, SHU, false);
  // A mossy stone lantern and boulders behind the line, a small jizō statue with a red bib.
  toro(scene, -half + 1.4, 1.5, 1.15, '#5d6a4a');
  for (let i = 0; i < 6; i++) {
    const r = MeshBuilder.CreateSphere('rock', { diameter: rnd(0.4, 0.9), segments: 3 }, scene);
    r.scaling.y = 0.6; r.position.set(rnd(-half, half), 0.1, rnd(1.3, 3)); r.rotation.y = rnd(0, 3);
    r.material = flat(scene, i % 2 ? '#5e6650' : '#6c7058'); r.convertToFlatShadedMesh();
  }
  const jx = half - 1.6, jz = 1.4;
  prop(scene, 0.34, 0.12, 0.3, jx, 0.06, jz, '#6c6e66', 'jizo-base');
  prop(scene, 0.24, 0.42, 0.2, jx, 0.33, jz, '#80827a', 'jizo');
  const head = MeshBuilder.CreateSphere('jizo-head', { diameter: 0.2, segments: 3 }, scene);
  head.position.set(jx, 0.62, jz); head.material = flat(scene, '#80827a');
  prop(scene, 0.26, 0.14, 0.04, jx, 0.45, jz - 0.11, '#b0201a', 'jizo-bib');
  // Overhead canopy: dark leaf clumps high up, so the grove closes over the fight.
  for (let i = 0; i < 26; i++) {
    const c = MeshBuilder.CreateSphere('canopy', { diameter: rnd(1.5, 3), segments: 3 }, scene);
    c.scaling.y = 0.45; c.position.set(rnd(-half - 6, half + 6), rnd(5.2, 6.6), rnd(0.5, 8)); c.rotation.y = rnd(0, 3);
    c.material = flat(scene, i % 3 ? '#3e5a2c' : '#4f6e36'); c.convertToFlatShadedMesh();
  }
}

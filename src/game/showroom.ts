/**
 * Character select "showroom" (presentation only): a dark set built far from the stage in the same
 * scene. Each pick stands on a pedestal in guard, breathing, and every few seconds shows off one of
 * their cuts (real sim frame data, cycling through the moveset). Behind each fighter a huge close-up
 * of their face, rendered from the model itself (public/mockups/portraits, baked by mockups.html).
 * (A live face camera was tried: the rim light is computed for the main camera, so it washed out.)
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh, Scene } from '@babylonjs/core';
import { idlePose } from '../render/anim';
import type { CharacterLook } from '../render/puppet';
import { Puppet } from '../render/puppet';
import { playerColors } from '../render/ps1';
import { WEAPONS } from '../sim/data/weapons';
import { createFighter, type Fighter } from '../sim/fighter';
import { jointsOf } from '../sim/combat';
import { solvePose } from '../sim/skeleton';
import type { MoveDef } from '../sim/types';

const ORIGIN = new Vector3(0, 0, 400);       // far from every stage
const SWING_EVERY = 3.2;                     // seconds between show-off cuts

interface Slot {
  key: string;
  puppet: Puppet;
  sim: Fighter | null;
  side: -1 | 1;
  yaw: number;
  face: Texture;
  faceMat: StandardMaterial;
  swing: { move: MoveDef; frame: number } | null;
  nextSwing: number;
  moveIdx: number;
}

export class Showroom {
  active = false;
  readonly camPos = ORIGIN.add(new Vector3(0, 1.05, -3.7));
  readonly camTarget = ORIGIN.add(new Vector3(0, 0.82, 0));
  private root: TransformNode;
  private slots: (Slot | null)[] = [null, null];
  private ringMats: StandardMaterial[] = [];
  private t = 0;
  private savedFog = 0;

  constructor(private scene: Scene) {
    this.root = new TransformNode('showroom', scene);
    this.root.position.copyFrom(ORIGIN);
    const dark = new StandardMaterial('showroom-dark', scene);
    dark.diffuseColor = Color3.Black(); dark.specularColor = Color3.Black();
    dark.emissiveColor = Color3.FromHexString('#0b0a0c'); dark.disableLighting = true;
    const back = MeshBuilder.CreatePlane('sr-back', { width: 40, height: 20 }, scene);
    back.position.set(0, 5, 4); back.material = dark; back.parent = this.root;
    const floor = MeshBuilder.CreateGround('sr-floor', { width: 40, height: 20 }, scene);
    floor.material = dark; floor.parent = this.root;
    for (const side of [-1, 1] as const) {
      const ped = MeshBuilder.CreateCylinder('sr-ped', { height: 0.06, diameter: 1.4, tessellation: 16 }, scene);
      ped.position.set(side * 1.45, 0.03, 0); ped.parent = this.root;
      const pm = new StandardMaterial('sr-ped', scene); pm.diffuseColor = Color3.FromHexString('#1a1718'); pm.specularColor = Color3.Black();
      ped.material = pm;
      const ring = MeshBuilder.CreateTorus('sr-ring', { diameter: 1.45, thickness: 0.03, tessellation: 24 }, scene);
      ring.position.set(side * 1.45, 0.07, 0); ring.parent = this.root;
      const rm = new StandardMaterial('sr-ring', scene); rm.disableLighting = true;
      ring.material = rm; this.ringMats.push(rm);
    }
    this.root.setEnabled(false);
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.root.setEnabled(on);
    for (const s of this.slots) if (s) s.puppet.root.setEnabled(on);
    // Stage fog would grey the set out (it's 400 m away from the stage's centre of interest).
    if (on) { this.savedFog = this.scene.fogMode; this.scene.fogMode = 0; } else this.scene.fogMode = this.savedFog;
  }

  /** Who stands on each pedestal (re-builds only when a pick changes). */
  setPicks(picks: readonly { look: CharacterLook; costume: number }[]): void {
    picks.slice(0, 2).forEach((p, i) => {
      const key = `${p.look.id}:${p.costume}`;
      if (this.slots[i]?.key === key) return;
      this.disposeSlot(i);
      this.slots[i] = this.build(p.look, p.costume, i === 0 ? -1 : 1, key);
    });
  }

  private build(look: CharacterLook, costume: number, side: -1 | 1, key: string): Slot {
    const scene = this.scene;
    const puppet = new Puppet(scene, look, look.costumes[costume] ?? look.costumes[0]!, costume > 0);
    // In profile toward each other, turned ~26 deg toward the camera (Tekken 3 / SF EX select screens).
    // (+z is the puppet's forward and the camera looks down +z, so the turn toward it adds to pi/2; it used to
    // subtract, which turned both fighters toward the back wall.)
    const yaw = side < 0 ? Math.PI / 2 + 0.45 : -Math.PI / 2 - 0.45;
    puppet.root.parent = this.root;
    puppet.root.position.set(side * 1.45, 0.06, 0);
    puppet.root.rotation.y = yaw;
    puppet.root.setEnabled(this.active);
    const face = new Texture(`${import.meta.env.BASE_URL}mockups/portraits/${look.id}.png`, scene, true, true, Texture.NEAREST_SAMPLINGMODE);
    if (side > 0) { face.uScale = -1; face.uOffset = 1; }   // the portrait looks screen-right: mirror P2's to face 1P
    const plane = MeshBuilder.CreatePlane(`sr-portrait-${side}`, { width: 3.3, height: 3.3 }, scene);
    plane.parent = puppet.root.parent as TransformNode;
    plane.position.set(side * 1.6, 1.9, 2.4);
    const faceMat = new StandardMaterial(`sr-portrait-${side}`, scene);
    faceMat.emissiveTexture = face; faceMat.disableLighting = true;
    faceMat.diffuseColor = Color3.Black(); faceMat.specularColor = Color3.Black();
    plane.material = faceMat;
    puppet.root.metadata = { plane };
    const wd = WEAPONS[look.weapon.id];
    const sim = wd ? createFighter(0, 0, wd, 0, 1) : null;
    return { key, puppet, sim, side, yaw, face, faceMat, swing: null, nextSwing: 1.2 + (side > 0 ? 1.6 : 0), moveIdx: side > 0 ? 3 : 0 };
  }

  private disposeSlot(i: number): void {
    const s = this.slots[i];
    if (!s) return;
    (s.puppet.root.metadata as { plane?: Mesh } | null)?.plane?.dispose();
    s.face.dispose(); s.faceMat.dispose(); s.puppet.dispose();
    this.slots[i] = null;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    const colors = playerColors();
    this.slots.forEach((s, i) => {
      const tint = Color3.FromHexString(colors[i] ?? '#ffffff');
      this.ringMats[i]!.emissiveColor = tint;
      if (!s) return;
      s.faceMat.emissiveColor = tint.scale(0.5);   // tinted like a poster print (P1's red survives the B&W look)
      const look = s.puppet.look;
      // Show-off cuts: every few seconds the next move in the set, at real speed.
      s.nextSwing -= dt;
      if (!s.swing && s.sim && s.nextSwing <= 0) {
        const moves = s.sim.weapon.moves;
        s.swing = { move: moves[s.moveIdx++ % moves.length]!, frame: 0 };
      }
      let joints;
      if (s.swing && s.sim) {
        const m = s.swing.move;
        s.swing.frame += dt * 60;
        const total = m.startup + m.active + m.recovery;
        s.sim.stance = m.stance;
        s.sim.state = { t: 'attack', move: m, frame: Math.min(s.swing.frame, total - 0.01), startTick: 0, hasHit: false };
        joints = jointsOf(s.sim);
        if (s.swing.frame >= total) { s.swing = null; s.sim.state = { t: 'idle' }; s.nextSwing = SWING_EVERY; }
      } else {
        joints = solvePose(idlePose(look.weapon, s.sim?.stance ?? 'mid', this.t + i * 1.7), look.weapon.offHand);
      }
      s.puppet.setJoints(joints);
    });
  }
}

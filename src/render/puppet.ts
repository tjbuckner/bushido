import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh, Scene } from '@babylonjs/core';
import { flat } from './ps1';
import type { Stance } from '../sim/types';

/**
 * A "rigid-segment" fighter: every body part is its own little mesh glued to a bone, with no
 * skinning (no mesh stretching over joints). Lots of PS1 games were built this way, and it
 * means a pose is just "where are the hands, feet and hips", with elbows and knees solved by
 * two-bone IK. All positions are fighter-local: x = right, y = up, z = forward, metres.
 */

export type Bone =
  | 'pelvis' | 'torso' | 'head'
  | 'upperArmL' | 'foreArmL' | 'upperArmR' | 'foreArmR'
  | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR'
  | 'weapon';
const BONES: Bone[] = ['pelvis', 'torso', 'head', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'weapon'];

/** Segment lengths, shared by every character (scale the whole model for big/small builds). */
export const LIMB = { torso: 0.55, upperArm: 0.28, foreArm: 0.27, thigh: 0.43, shin: 0.43, shoulder: 0.19, hip: 0.11 };

export type V = [number, number, number];
const vec = (v: V) => new Vector3(v[0], v[1], v[2]);

/** Helper handed to character/weapon definitions for attaching simple shapes to bones. */
export class Dresser {
  constructor(private scene: Scene, private bones: Record<Bone, TransformNode>) {}

  private put(m: Mesh, bone: Bone, at: V, color: string, rot?: V): Mesh {
    m.parent = this.bones[bone];
    m.position = vec(at);
    if (rot) m.rotation = vec(rot);
    m.material = flat(this.scene, color);
    m.convertToFlatShadedMesh();
    return m;
  }
  /** Box centred at `at` in the bone's frame. Limb bones run along +y from the joint. */
  box(bone: Bone, size: V, at: V, color: string, rot?: V): Mesh {
    return this.put(MeshBuilder.CreateBox('box', { width: size[0], height: size[1], depth: size[2] }, this.scene), bone, at, color, rot);
  }
  /** Low-poly cylinder/cone along the bone's y axis, centred at `at`. */
  cyl(bone: Bone, h: number, top: number, bottom: number, at: V, color: string, tess = 6, rot?: V): Mesh {
    return this.put(MeshBuilder.CreateCylinder('cyl', { height: h, diameterTop: top, diameterBottom: bottom, tessellation: tess }, this.scene), bone, at, color, rot);
  }
  /** Low-poly ellipsoid. segments 2-3 reads as properly PS1. */
  ball(bone: Bone, size: V, at: V, color: string, segments = 3, rot?: V): Mesh {
    const m = MeshBuilder.CreateSphere('ball', { diameterX: size[0], diameterY: size[1], diameterZ: size[2], segments }, this.scene);
    return this.put(m, bone, at, color, rot);
  }
  /** A limb segment: a tapered cylinder filling the bone from 0 to len. */
  limb(bone: Bone, len: number, top: number, bottom: number, color: string, tess = 5): Mesh {
    return this.cyl(bone, len, bottom, top, [0, len / 2, 0], color, tess);
  }
}

export interface WeaponLook {
  id: string;
  name: string;
  twoHanded: boolean;
  offHand: number;                         // two-handed: left hand sits this far down the grip
  guard: Record<Stance, { hand: V; dir: V }>;
  build(d: Dresser): void;                 // meshes on the 'weapon' bone; +y points at the business end
}

export interface CharacterLook {
  id: string;
  name: string;
  title: string;
  blurb: string;
  scale: number;
  weapon: WeaponLook;
  /** Hips height multiplier per stance (lower = deeper knee bend). */
  crouchiness?: number;
  dress(d: Dresser): void;
}

export interface Pose {
  hips: Vector3; lean: number;
  handR: Vector3; weaponDir: Vector3; handL: Vector3 | null; // null = left hand follows the weapon
  footL: Vector3; footR: Vector3;
}

// ------------------------------------------------------------------------------------------

/** Two-bone IK: where the elbow/knee goes so both segments keep their length. */
function solveJoint(root: Vector3, target: Vector3, a: number, b: number, pole: Vector3): { joint: Vector3; end: Vector3 } {
  const d = target.subtract(root);
  const full = d.length();
  const dir = full > 1e-6 ? d.scale(1 / full) : new Vector3(0, -1, 0);
  const len = Math.min(Math.max(full, 1e-4), a + b - 1e-4);
  const x = (a * a - b * b + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  let p = pole.subtract(dir.scale(Vector3.Dot(pole, dir)));
  if (p.lengthSquared() < 1e-8) p = new Vector3(0, 0, 1);
  p.normalize();
  return { joint: root.add(dir.scale(x)).add(p.scale(h)), end: root.add(dir.scale(len)) };
}

/** Place a bone at `from`, its +y axis pointing at `to`, its +z as close to `hint` as possible. */
function aim(node: TransformNode, from: Vector3, to: Vector3, hint = new Vector3(0, 0, 1)): void {
  const y = to.subtract(from).normalize();
  let z = hint.subtract(y.scale(Vector3.Dot(hint, y)));
  if (z.lengthSquared() < 1e-6) z = new Vector3(1, 0, 0).subtract(y.scale(y.x));
  z.normalize();
  const x = Vector3.Cross(y, z);
  node.position.copyFrom(from);
  node.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(x, y, z);
}

export class Puppet {
  readonly root: TransformNode;     // place/rotate this in the world
  readonly model: TransformNode;    // scaled per character
  readonly bones: Record<Bone, TransformNode>;
  /** Where the weapon actually ended up this pose (fighter-local, before scale). */
  readonly grip = new Vector3();

  constructor(scene: Scene, readonly look: CharacterLook) {
    this.root = new TransformNode(`fighter-${look.id}`, scene);
    this.model = new TransformNode('model', scene);
    this.model.parent = this.root;
    this.model.scaling.setAll(look.scale);
    const bones = {} as Record<Bone, TransformNode>;
    for (const b of BONES) {
      bones[b] = new TransformNode(b, scene);
      bones[b].parent = this.model;
      bones[b].rotationQuaternion = Quaternion.Identity();
    }
    this.bones = bones;
    const d = new Dresser(scene, bones);
    look.dress(d);
    look.weapon.build(d);
  }

  setPose(p: Pose): void {
    const B = this.bones;
    const up = new Vector3(0, LIMB.torso, p.lean);
    const neck = p.hips.add(up.normalize().scale(LIMB.torso));
    aim(B.pelvis, p.hips, p.hips.add(new Vector3(0, 1, 0)));
    aim(B.torso, p.hips, neck);
    aim(B.head, neck, neck.add(new Vector3(0, 1, p.lean * 0.3)));

    // Arms. Elbows point down and outward.
    const shoulderR = neck.add(new Vector3(LIMB.shoulder, -0.07, 0));
    const shoulderL = neck.add(new Vector3(-LIMB.shoulder, -0.07, 0));
    const armR = solveJoint(shoulderR, p.handR, LIMB.upperArm, LIMB.foreArm, new Vector3(0.6, -1, -0.3));
    aim(B.upperArmR, shoulderR, armR.joint);
    aim(B.foreArmR, armR.joint, armR.end);
    this.grip.copyFrom(armR.end);

    const dir = p.weaponDir.clone().normalize();
    aim(B.weapon, armR.end, armR.end.add(dir), new Vector3(1, 0, 0));

    const targetL = p.handL ?? armR.end.subtract(dir.scale(this.look.weapon.offHand));
    const armL = solveJoint(shoulderL, targetL, LIMB.upperArm, LIMB.foreArm, new Vector3(-0.6, -1, -0.3));
    aim(B.upperArmL, shoulderL, armL.joint);
    aim(B.foreArmL, armL.joint, armL.end);

    // Legs. Knees point forward.
    const hipR = p.hips.add(new Vector3(LIMB.hip, -0.04, 0));
    const hipL = p.hips.add(new Vector3(-LIMB.hip, -0.04, 0));
    const legR = solveJoint(hipR, p.footR, LIMB.thigh, LIMB.shin, new Vector3(0.1, 0, 1));
    const legL = solveJoint(hipL, p.footL, LIMB.thigh, LIMB.shin, new Vector3(-0.1, 0, 1));
    aim(B.thighR, hipR, legR.joint); aim(B.shinR, legR.joint, legR.end);
    aim(B.thighL, hipL, legL.joint); aim(B.shinL, legL.joint, legL.end);
    B.footR.position.copyFrom(legR.end); B.footR.rotationQuaternion = Quaternion.Identity();
    B.footL.position.copyFrom(legL.end); B.footL.rotationQuaternion = Quaternion.Identity();
  }
}

/** Standing guard pose for a stance. `t` (seconds) adds a little breathing. */
export function guardPose(look: CharacterLook, stance: Stance, t = 0): Pose {
  const g = look.weapon.guard[stance];
  const bend = { high: 0.0, mid: 0.03, low: 0.08 }[stance] * (look.crouchiness ?? 1);
  const breathe = Math.sin(t * 2.2) * 0.008;
  const hipsY = 0.92 - bend + breathe * 0.5;
  return {
    hips: new Vector3(0, hipsY, 0),
    lean: stance === 'low' ? 0.08 : 0.03,
    handR: vec(g.hand).add(new Vector3(0, breathe - bend * 0.6, 0)),
    weaponDir: vec(g.dir),
    handL: look.weapon.twoHanded ? null : new Vector3(-0.24, hipsY + 0.1, 0.08),
    footR: new Vector3(0.13, 0.07, 0.2),
    footL: new Vector3(-0.13, 0.07, -0.22),
  };
}

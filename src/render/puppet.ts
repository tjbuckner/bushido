import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
const FOOT_SPLAY = 0.25;   // radians each foot turns outward (presentation only)
const FOOT_SPLAY_R = Quaternion.RotationAxis(new Vector3(0, 1, 0), FOOT_SPLAY);
const FOOT_SPLAY_L = Quaternion.RotationAxis(new Vector3(0, 1, 0), -FOOT_SPLAY);
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { AbstractMesh, LinesMesh, Mesh, Scene } from '@babylonjs/core';
import '@babylonjs/core/Rendering/outlineRenderer';   // side effect: renderOverlay (wound flashes)
import { flat, flatOwn, makeDecal } from './ps1';

/** A weapon material drawn unlit in its own colours (texture x vertex colour), for silhouettes. */
const steelMats = new WeakMap<StandardMaterial, StandardMaterial>();
function steelMat(src: StandardMaterial): StandardMaterial {
  let m = steelMats.get(src);
  if (!m) {
    m = src.clone(`${src.name}-steel`);
    m.disableLighting = true; m.emissiveColor = Color3.White(); m.fogEnabled = false;
    steelMats.set(src, m);
  }
  return m;
}

/** One unlit pure-black material per scene for silhouettes (vertex-snapped like everything else). */
const silMats = new WeakMap<Scene, Map<string, StandardMaterial>>();
function silhouetteMat(scene: Scene, color: string): StandardMaterial {
  let byColor = silMats.get(scene);
  if (!byColor) silMats.set(scene, (byColor = new Map()));
  let m = byColor.get(color);
  if (!m) { m = flatOwn(scene, color, 'silhouette'); m.disableLighting = true; m.fogEnabled = false; m.emissiveColor = new Color3(0, 0, 0); byColor.set(color, m); }
  return m;
}
import { loadedModel, preloadModel } from './models';
import { Face, type Expression, type FaceSpec } from './faces';
import { Ribbon } from './ribbons';
import type { RibbonSpec } from './ribbons';
import type { BodyPart, Joints } from '../sim/skeleton';
import type { Seg, Vec3, WeaponDef, Zone } from '../sim/types';

/**
 * A "rigid-segment" fighter: every body part is its own little mesh glued to a bone, with no
 * skinning (no mesh stretching over joints). Lots of PS1 games were built this way. The sim's
 * skeleton (src/sim/skeleton.ts) solves the joints; this just places bones on them, so the model
 * and the hitboxes can never disagree. Fighter-local space: x right, y up, z forward, metres.
 */

export type Bone =
  | 'root'                       // the model origin on the floor; never posed (props like a cart)
  | 'pelvis' | 'torso' | 'head'
  | 'upperArmL' | 'foreArmL' | 'upperArmR' | 'foreArmR'
  | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR'
  | 'weapon';
/** The model's pieces for each hit zone (wound flashes). */
const ZONE_BONES: Record<Zone, Bone[]> = {
  head: ['head'], torso: ['torso', 'pelvis'], armL: ['upperArmL', 'foreArmL'], armR: ['upperArmR', 'foreArmR'],
  legL: ['thighL', 'shinL', 'footL'], legR: ['thighR', 'shinR', 'footR'],
};
const BONES: Bone[] = ['root', 'pelvis', 'torso', 'head', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'weapon'];

export type V = [number, number, number];
const vec = (v: V) => new Vector3(v[0], v[1], v[2]);
export const toV3 = (p: Vec3) => new Vector3(p.x, p.y, p.z);

/** Helper handed to character/weapon definitions for attaching simple shapes to bones. */
export class Dresser {
  readonly meshes: Mesh[] = [];
  constructor(private scene: Scene, private bones: Record<Bone, TransformNode>) {}

  private put(m: Mesh, bone: Bone, at: V, color: string, rot?: V): Mesh {
    m.parent = this.bones[bone];
    m.position = vec(at);
    if (rot) m.rotation = vec(rot);
    m.material = flat(this.scene, color);
    m.convertToFlatShadedMesh();
    this.meshes.push(m);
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

/** A weapon model. Guard poses use the same shape as the sim's WeaponDef, so sim code can pose it. */
export interface WeaponLook extends Pick<WeaponDef, 'guard' | 'twoHanded' | 'offHand' | 'offGuard'> {
  id: string;
  name: string;
  build(d: Dresser): void;                 // meshes on the 'weapon' bone; +y points at the business end
}

export interface Costume {
  name: string;
  colors: Record<string, string>;
  flags?: Record<string, boolean>;
}

export interface CharacterLook {
  id: string;
  name: string;
  title: string;
  blurb: string;
  scale: number;
  weapon: WeaponLook;
  costumes: Costume[];
  dress(d: Dresser, c: Costume): void;
  /** Blender models per costume index (paths under public/). Missing = use dress() primitives. */
  models?: Record<number, string>;
  /** Animated cloth strips (headband tails...) per costume model; see ribbons.ts. */
  ribbons?: Record<number, RibbonSpec[]>;
  /** Where the painted face's eyes, brows and mouth are, per costume model (faces.ts expressions). */
  faces?: Record<number, FaceSpec>;
}

/** Load every Blender model these characters use, so Puppets can be built synchronously. */
export async function preloadLooks(scene: Scene, looks: CharacterLook[]): Promise<void> {
  const urls = looks.flatMap((l) => l.costumes.map((_, i) => modelUrl(l, i))).filter((u): u is string => !!u);
  await Promise.all(urls.map((u) => preloadModel(scene, u).catch((e) => console.warn('model failed', u, e))));
}

/** URL of the Blender model for a costume, if there is one (and v2 models are enabled). */
export const MODELS = { enabled: true };
export function modelUrl(look: CharacterLook, costume: number): string | undefined {
  const path = MODELS.enabled ? look.models?.[costume] : undefined;
  return path ? `${import.meta.env.BASE_URL}${path}` : undefined;
}

/** Player 2's colours in a mirror match: the same model under a cool tint. */
const alts = new WeakMap<StandardMaterial, StandardMaterial>();
function altMaterial(base: StandardMaterial): StandardMaterial {
  let m = alts.get(base);
  if (!m) {
    m = base.clone(`${base.name}-alt`);
    m.diffuseColor = new Color3(0.62, 0.72, 1.0);
    alts.set(base, m);
  }
  return m;
}

let shadowMat: StandardMaterial | null = null;
function shadowMaterial(scene: Scene): StandardMaterial {
  if (shadowMat && shadowMat.getScene() === scene) return shadowMat;
  shadowMat = new StandardMaterial('shadow', scene);
  shadowMat.diffuseColor = Color3.Black();
  shadowMat.specularColor = Color3.Black();
  shadowMat.alpha = 0.45;
  shadowMat.disableLighting = true;
  makeDecal(shadowMat);                   // same depth as the floor, nudged up: no flicker
  return shadowMat;
}

// ------------------------------------------------------------------------------------------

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
  face: Face | null = null;
  readonly costume: Costume;
  private ownMaterial: StandardMaterial | null = null;
  readonly root: TransformNode;     // place/rotate this in the world
  readonly model: TransformNode;    // scaled per character; tilt this for falls
  readonly bones: Record<Bone, TransformNode>;
  readonly meshes: Mesh[];
  /** The wakizashi hilt at the hip (models with a 'wakizashi' part); hidden once it's thrown. */
  private sidearm: Mesh[] = [];

  constructor(scene: Scene, readonly look: CharacterLook, costume: Costume = look.costumes[0]!, alt = false) {
    // Player 2 in a mirror match wears the character's second built costume when there is one;
    // otherwise the first, tinted (altMaterial).
    if (alt && look.costumes[1] && look.models?.[1] && costume === look.costumes[0]) { costume = look.costumes[1]; alt = false; }
    this.costume = costume;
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
    const ci = Math.max(0, look.costumes.indexOf(costume));
    const url = modelUrl(look, ci);
    const tpl = url ? loadedModel(url) : undefined;
    if (tpl) {
      // Blender model: clone each part onto its bone (geometry is shared with the template).
      this.meshes = [];
      const mat = alt ? altMaterial(tpl.material) : tpl.material;
      // The head has its own, brighter material (models.ts); with a face spec each fighter gets a
      // private copy whose texture the expressions are painted into.
      let headMat = alt ? altMaterial(tpl.headMaterial) : tpl.headMaterial;
      const faceSpec = look.faces?.[ci] ?? (ci > 0 ? look.faces?.[0] : undefined);   // costumes share the head's face corner
      if (faceSpec && url) {
        const own = headMat.clone(`${headMat.name}-face`);
        headMat = own;
        this.face = new Face(scene, url.replace(/\.glb$/, '.png'), faceSpec, (t) => { t.level = own.diffuseTexture?.level ?? 1; own.diffuseTexture = t; });
        this.ownMaterial = own;
      }
      for (const [name, mesh] of tpl.parts) {
        const bone = bones[name as Bone] ?? (name === 'wakizashi' ? bones.pelvis : undefined);   // the hilt is authored in pelvis space
        if (!bone) continue;
        const m = mesh.clone(`${look.id}-${name}`, bone)!;
        m.position.setAll(0); m.rotationQuaternion = null; m.rotation.setAll(0); m.scaling.setAll(1);
        m.setEnabled(true);
        m.material = name === 'head' ? headMat : mat;
        this.meshes.push(m);
        if (name === 'wakizashi') this.sidearm.push(m);
      }
      for (const spec of look.ribbons?.[ci] ?? []) this.meshes.push(...new Ribbon(scene, bones[spec.bone], spec, bones.head).meshes);
      // A katana edge-on is thinner than a pixel at 240 lines and flickers in and out. A line down its
      // spine (same curve as characters.py's katana) always draws at least one pixel; it sits inside
      // the steel, so the blade's faces hide it whenever they're wide enough to show themselves.
      if (look.weapon.id === 'katana') {
        const pts: Vector3[] = [];
        for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(new Vector3(0, 0.058 + 0.71 * t, -0.03 * t * t)); }
        pts.push(new Vector3(0, 0.82, -0.045));
        const line = MeshBuilder.CreateLines(`${look.id}-bladeLine`, { points: pts }, scene);
        line.color = Color3.FromHexString('#d8dde4');
        line.parent = bones.weapon;
        line.metadata = { bladeLine: true };
        this.bladeLine = line;
        this.meshes.push(line);
      }
    } else {
      const d = new Dresser(scene, bones);
      look.dress(d, costume);
      look.weapon.build(d);
      this.meshes = d.meshes;
    }
    // Drop shadow: a soft dark disc on the floor, like every PS1 fighter.
    this.shadow = MeshBuilder.CreateDisc('shadow', { radius: 0.42 * look.scale, tessellation: 14 }, scene);
    this.shadow.rotation.x = Math.PI / 2;
    this.shadow.parent = this.root;
    this.shadow.position.y = 0.03;    // above plank seams (0.012) and fallen leaves (0.025)
    this.shadow.material = shadowMaterial(scene);
    this.meshes.push(this.shadow);
  }

  readonly shadow: Mesh;

  /** Keep the shadow on the floor (y = 0) while the fighter jumps, shrinking with height. */
  updateShadow(): void {
    // Under the body, not the feet's spot: follows the pelvis-to-head midpoint on the floor, so
    // knockback, ragdolls and falls carry the shadow with them. Lying down stretches it along the body.
    this.root.computeWorldMatrix(true);
    const inv = this.root.getWorldMatrix().clone().invert();
    const pel = Vector3.TransformCoordinates(this.bones.pelvis.getAbsolutePosition(), inv);
    const head = Vector3.TransformCoordinates(this.bones.head.getAbsolutePosition(), inv);
    const mid = pel.add(head).scale(0.5);
    const h = this.root.position.y + Math.max(0, pel.y - 1.0) * 0.5;
    this.shadow.position.set(mid.x, 0.03 - this.root.position.y, mid.z);
    const lie = Math.hypot(head.x - pel.x, head.z - pel.z);              // body length along the floor
    const k = Math.max(0.4, 1 - h * 0.6);
    this.shadow.scaling.set(k, k * (1 + lie * 1.4), 1);                   // disc is in x-y before its rotation
    this.shadow.rotation.y = Math.atan2(head.x - pel.x, head.z - pel.z);
  }

  /**
   * Where the head looks (root-local point, e.g. the opponent's head), or null for straight ahead.
   * Presentation only: the head turns toward it (up to ~70 degrees from the chest) and tips down/up.
   */
  lookAt: Vector3 | null = null;

  setJoints(j: Joints): void {
    const B = this.bones;
    const v = toV3;
    const hips = v(j.hips), neck = v(j.neck);
    aim(B.pelvis, hips, hips.add(new Vector3(0, 1, 0)), v(j.pelvisFwd));
    aim(B.torso, hips, neck, v(j.chest));             // the torso turns into the swing
    const head = v(j.head), up = head.subtract(neck).normalize();
    if (this.lookAt) {
      const d = this.lookAt.subtract(head);
      const flat = new Vector3(d.x, 0, d.z), dist = flat.length();
      if (dist > 0.05) {
        flat.scaleInPlace(1 / dist);
        // Yaw: toward the target, kept within ~70 degrees of the chest.
        const chest = new Vector3(j.chest.x, 0, j.chest.z).normalize();
        let face = flat;
        if (Vector3.Dot(face, chest) < 0.34) face = chest.scale(0.34).add(face.subtract(chest.scale(Vector3.Dot(face, chest))).normalize().scale(0.94)).normalize();
        // Pitch: tip the top of the head forward to look down (or back to look up), up to ~35 degrees.
        const pitch = Math.max(-0.4, Math.min(0.7, -d.y / dist));
        const tilted = up.add(face.scale(pitch)).normalize();
        aim(B.head, head, head.add(tilted), face);
      } else aim(B.head, head, head.add(up));
    } else aim(B.head, head, head.add(up));   // origin at the head's centre
    // A hand on the handle rolls its forearm so the handle runs along the forearm's local +z: the
    // model's fist is closed round that axis (fingers wrap the grip, thumb on the guard side).
    const dir = v(j.dir), grip = v(j.grip);
    const onHandle = (h: Vector3) => { const d = h.subtract(grip), t = Vector3.Dot(d, dir); return t > -0.12 && t < 0.3 && d.subtract(dir.scale(t)).lengthSquared() < 0.07 * 0.07; };
    const handR = v(j.handR), handL = v(j.handL);
    aim(B.upperArmR, v(j.shoulderR), v(j.elbowR)); aim(B.foreArmR, v(j.elbowR), handR, onHandle(handR) ? dir : undefined);
    aim(B.upperArmL, v(j.shoulderL), v(j.elbowL)); aim(B.foreArmL, v(j.elbowL), handL, onHandle(handL) ? dir : undefined);
    const hand = v(j.leftGrip ? j.handL : j.handR);
    aim(B.weapon, hand, hand.add(v(j.dir)), new Vector3(1, 0, 0));
    aim(B.thighR, v(j.hipR), v(j.kneeR)); aim(B.shinR, v(j.kneeR), v(j.footR));
    aim(B.thighL, v(j.hipL), v(j.kneeL)); aim(B.shinL, v(j.kneeL), v(j.footL));
    // Toes turned a little out, as a samurai stands (the target turnaround splays them ~15 degrees).
    B.footR.position.copyFrom(v(j.footR)); B.footR.rotationQuaternion = FOOT_SPLAY_R.clone();
    B.footL.position.copyFrom(v(j.footL)); B.footL.rotationQuaternion = FOOT_SPLAY_L.clone();
  }

  /** 0 = invisible, 1 = normal. Used by the blind-view prototype. */
  // ---- wound marks: a limb flashes red when cut, and pulses faintly while out of action ----
  private flash: Partial<Record<Zone, number>> = {};
  private out = new Set<Zone>();
  private zoneMeshes: Partial<Record<Zone, AbstractMesh[]>> = {};

  private meshesFor(z: Zone): AbstractMesh[] {
    const cached = this.zoneMeshes[z];
    if (cached) return cached;
    const bones = ZONE_BONES[z].map((b) => this.bones[b]);
    const list = this.meshes.filter((m) => {
      for (let n = m.parent; n; n = n.parent) { if (bones.includes(n as TransformNode)) return true; if (n === this.model) break; }
      return false;
    });
    this.zoneMeshes[z] = list;
    for (const m of list) { m.overlayColor = new Color3(0.9, 0.06, 0.08); m.overlayAlpha = 0; }
    return list;
  }

  /** A fresh wound on zone z: a bright red flash that fades. */
  flashZone(z: Zone): void { this.flash[z] = 1; }
  /** Show or hide the sidearm at the hip (Fighter.sidearm). */
  showSidearm(on: boolean): void { for (const m of this.sidearm) if (m.isEnabled() !== on) m.setEnabled(on); }

  /** Which zones are out of action (they keep a faint red pulse). */
  setDisabled(zones: Zone[]): void { this.out = new Set(zones); }

  /**
   * Flat black silhouette (Sunset Field, the draw): every mesh swaps to one unlit black material (and back).
   * A material swap, not an overlay: the overlay pass isn't vertex-snapped, so the lit model peeked out
   * along the edges as white specks. Wound flashes still use the overlay (red over black).
   */
  silhouette = false;
  private isWeapon(m: AbstractMesh): boolean {
    for (let n = m.parent; n; n = n.parent) if (n === this.bones.weapon) return true;
    return false;
  }
  private silColor = '#000000';
  setSilhouette(on: boolean, color = '#000000'): void {
    if (on === this.silhouette && color === this.silColor) return;
    if (on && this.silhouette) this.setSilhouette(false);   // a new tone: swap back first
    this.silhouette = on; this.silColor = color;
    const black = silhouetteMat(this.root.getScene(), color);
    for (const m of new Set([...this.root.getChildMeshes(), ...this.meshes])) {   // meshes: includes the ribbons (world space)
      if (m.metadata?.bladeLine) continue;
      // The sword stays bright (owner, 2026-12-23): reading the other blade is the game. Its own colours, unlit,
      // so the steel shines and the grip wrap stays dark.
      const blade = m.material && this.isWeapon(m);
      if (on) { m.metadata = { ...m.metadata, silOrig: m.material }; m.material = blade ? steelMat(m.material as StandardMaterial) : black; }
      else if (m.metadata && 'silOrig' in m.metadata) { m.material = m.metadata.silOrig; delete m.metadata.silOrig; }
    }
  }

  updateWounds(dt: number, t: number): void {
    for (const z of Object.keys(ZONE_BONES) as Zone[]) {
      const f = this.flash[z] ?? 0;
      const base = this.out.has(z) ? 0.18 + 0.12 * Math.sin(t * 5) : 0;
      const a = Math.max(base, f * 0.85);
      if (a <= 0.001 && !this.zoneMeshes[z]) continue;
      for (const m of this.meshesFor(z)) { m.renderOverlay = a > 0.001; m.overlayAlpha = a; }
      if (f > 0) this.flash[z] = Math.max(0, f - dt / 0.5);
    }
  }

  setVisibility(a: number): void {
    for (const m of this.meshes) { m.visibility = a; m.isVisible = a > 0.01; }
  }

  /** Back to a fresh fighter (pooled puppets are reused between rounds instead of rebuilt). */
  reset(): void {
    this.flash = {}; this.out.clear();
    for (const list of Object.values(this.zoneMeshes)) for (const m of list ?? []) { m.renderOverlay = false; m.overlayAlpha = 0; }
    this.lookAt = null;
    this.model.rotation.set(0, 0, 0);
    this.setVisibility(1);
    this.showSidearm(true);
    this.setFace('neutral');
    this.root.setEnabled(true);
  }

  private bladeLine: LinesMesh | null = null;
  dispose(): void { this.bladeLine?.material?.dispose(); this.root.dispose(); this.face?.texture.dispose(); this.ownMaterial?.dispose(); }

  /** Animated face (faces.ts); a no-op for characters without one. */
  setFace(e: Expression): void { this.face?.set(e); }
}

// ------------------------------------------------------------------------------------------
// Debug overlay: the sim's hit capsules (green) and live blade (red), drawn from sim data.

export class HitboxOverlay {
  private node: TransformNode;
  private caps: Mesh[] = [];
  private blade: LinesMesh | null = null;
  private mat: StandardMaterial;

  constructor(private scene: Scene, parent?: TransformNode) {
    this.node = new TransformNode('hitboxes', scene);
    if (parent) this.node.parent = parent;
    this.mat = new StandardMaterial('hitbox', scene);
    this.mat.diffuseColor = Color3.FromHexString('#3cff8a');
    this.mat.emissiveColor = Color3.FromHexString('#1b7a40');
    this.mat.wireframe = true;
  }

  set enabled(on: boolean) { this.node.setEnabled(on); }

  /** Capsules turn blue during a dodge's perfect-dodge window (a blade crossing the line then = PERFECT DODGE). */
  set dodgeWindow(on: boolean) {
    this.mat.diffuseColor = Color3.FromHexString(on ? '#5ab8ff' : '#3cff8a');
    this.mat.emissiveColor = Color3.FromHexString(on ? '#1d5f9a' : '#1b7a40');
  }

  dispose(): void { this.node.dispose(); this.blade?.dispose(); this.blade?.material?.dispose(); this.mat.dispose(); }

  /** Parts and blade in the overlay's space (fighter-local if parented, world otherwise). */
  update(parts: BodyPart[], blade: Seg | null): void {
    parts.forEach((p, i) => {
      const a = toV3(p.cap.a), b = toV3(p.cap.b);
      const len = Vector3.Distance(a, b);
      let m = this.caps[i];
      if (!m) {
        m = MeshBuilder.CreateCapsule('cap', { radius: p.cap.r, height: len + 2 * p.cap.r, tessellation: 8, subdivisions: 1 }, this.scene);
        m.material = this.mat;
        m.parent = this.node;
        m.rotationQuaternion = Quaternion.Identity();
        this.caps[i] = m;
      }
      m.position = a.add(b).scale(0.5);
      if (len > 1e-4) aim(m, m.position, m.position.add(b.subtract(a)));
      m.position = a.add(b).scale(0.5);
    });
    // One line mesh, its points updated in place (it used to be rebuilt every frame).
    if (blade) {
      const pts = [toV3(blade.a), toV3(blade.b)];
      if (this.blade) MeshBuilder.CreateLines('blade', { points: pts, instance: this.blade });
      else {
        this.blade = MeshBuilder.CreateLines('blade', { points: pts, updatable: true }, this.scene);
        this.blade.color = new Color3(1, 0.25, 0.2);
        this.blade.parent = this.node;
      }
    }
    this.blade?.setEnabled(!!blade);
  }
}

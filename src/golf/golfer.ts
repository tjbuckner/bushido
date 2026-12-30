import type { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Puppet, preloadLooks, type CharacterLook } from '../render/puppet';
import { flat, keepColourMaterial } from '../render/ps1';
import { Mesh as BMesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode as BNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { victoryPose, walkPose, STRIDE } from '../render/anim';
import { MUSASHI, ROSTER } from '../render/characters';
import { solvePose, type Pose } from '../sim/skeleton';
import { v3, type Vec3 } from '../sim/types';
import type { Expression } from '../render/faces';

/**
 * The samurai at the ball (presentation only: the physics never sees them). They stand side-on,
 * the ball in front of their feet, and putt with a putter where the katana would be (shaft, head,
 * a red ferrule), hands together, head down behind the ball. The putt goes toward their left (fighter-local -x).
 *
 * The backswing follows the power meter while charging; letting go plays a quick stroke, then a
 * hold; holing out raises both arms, the pond or a pick-up slumps them. Finished, they `retire`:
 * the duel game's chiburi and noto (flick, slide the putter home into the scabbard), then walk off
 * to a spot beside the green and stand watching whoever is still putting.
 */

export const GOLFERS: CharacterLook[] = ROSTER.filter((l) => l.id === 'musashi' || l.id === 'yojimbo' || l.id === 'ninja');
export const golferLook = (id: string | null | undefined): CharacterLook => GOLFERS.find((l) => l.id === id) ?? MUSASHI;

/** The course is drawn about 2.5x life size (the ball is 12 cm), so the samurai is shrunk to match. */
export const GOLFER_SCALE = 0.55;
/** Where the ball sits in front of their feet (fighter-local z, metres before scaling). */
const BALL_AHEAD = 0.46;
const HANDS: Vec3 = v3(0.02, 0.8, 0.26);
const BLADE = 0.78;   // hands to tip along the weapon bone (katana reach)

type Mood = 'address' | 'stroke' | 'cheer' | 'slump' | 'agony' | 'sheathe' | 'walk' | 'watch';
/** How long the lip-out reaction lasts (s) before they settle back over the ball. */
const AGONY = 1.7;
/**
 * The putter, built on the weapon bone (+y from the hands toward the head), in fighter units: the duel
 * game's katana hilt (same tsuka, tsuba and habaki as weapons.ts KATANA_LOOK, plus the diamond wrap and
 * an end cap), and where the blade would come out of the guard, a putter shaft and head. Golf only.
 */
function buildPutter(scene: Scene, bone: TransformNode): { meshes: Mesh[]; head: Mesh } {
  const IRON = '#2c2c30', WRAP = '#1f2433', SAME = '#e6e0d0', BRASS = '#b08d3c';
  const out: Mesh[] = [];
  const box = (name: string, size: [number, number, number], y: number, hex: string, rot: [number, number, number] = [0, 0, 0]) => {
    const m = MeshBuilder.CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, scene);
    m.position.y = y; m.rotation.set(...rot); m.material = flat(scene, hex); out.push(m); return m;
  };
  box('putter-tsuka', [0.03, 0.27, 0.035], -0.12, WRAP);                     // handle
  // The wrap's diamonds: pale ray-skin showing between the crossed cords, on all four faces.
  for (let i = 0; i < 5; i++) {
    const y = -0.225 + i * 0.05;
    box('putter-same', [0.014, 0.014, 0.039], y, SAME, [0, 0, Math.PI / 4]);
    box('putter-same', [0.034, 0.014, 0.014], y, SAME, [Math.PI / 4, 0, 0]);
  }
  box('putter-kashira', [0.034, 0.018, 0.039], -0.262, IRON);                // end cap
  const tsuba = MeshBuilder.CreateCylinder('putter-tsuba', { height: 0.012, diameter: 0.085, tessellation: 8 }, scene);
  tsuba.position.y = 0.03; tsuba.material = flat(scene, IRON); out.push(tsuba);
  box('putter-habaki', [0.016, 0.03, 0.036], 0.05, BRASS);                   // collar
  const len = BLADE - 0.1;
  const shaft = MeshBuilder.CreateCylinder('putter-shaft', { height: len, diameter: 0.018, tessellation: 5 }, scene);
  shaft.position.y = 0.065 + len / 2; shaft.material = flat(scene, '#b8bcc0'); out.push(shaft);
  const head = box('putter-head', [0.08, 0.07, 0.28], BLADE - 0.02, '#2a2a2e');
  head.position.z = 0.08;
  const sight = box('putter-sight', [0.082, 0.072, 0.02], 0, '#c81e16');   // a red sight line (the film look keeps red)
  for (const m of out) { m.parent = bone; m.convertToFlatShadedMesh(); }
  sight.parent = head; sight.position.set(0, 0, 0);   // hides with the head when it goes home
  return { meshes: out, head };
}
/**
 * The sashimono: the tall banner samurai wore on their backs so their side could find them in a battle.
 * Here it's in the player's colour (kept in the B&W looks, like the ball and ring) with a cream crest.
 * Built on the torso bone (y up the spine, z forward). The flag faces sideways (fighter-local ±x), so the
 * camera behind the putt sees it face on. Other players' flags are dithered.
 */
function buildBanner(scene: Scene, bone: TransformNode, ghost: boolean): { node: BNode; flag: ShaderMaterial; meshes: Mesh[] } {
  const node = new BNode('banner', scene);
  node.parent = bone; node.position.set(0, 0.2, -0.17);
  const pole = MeshBuilder.CreateCylinder('banner-pole', { height: 0.8, diameter: 0.022, tessellation: 5 }, scene);
  pole.position.y = 0.38; pole.material = flat(scene, '#1a1612'); pole.parent = node;
  const bar = MeshBuilder.CreateCylinder('banner-bar', { height: 0.26, diameter: 0.016, tessellation: 5 }, scene);
  bar.rotation.x = Math.PI / 2; bar.position.set(0, 0.76, -0.1); bar.material = pole.material; bar.parent = node;
  const flagMesh = MeshBuilder.CreatePlane('banner-flag', { width: 0.2, height: 0.38, sideOrientation: BMesh.DOUBLESIDE }, scene);
  flagMesh.rotation.y = Math.PI / 2; flagMesh.position.set(0, 0.57, -0.11); flagMesh.parent = node;
  const flag = keepColourMaterial(scene, 'banner-flag', '#d8202a', ghost);
  flagMesh.material = flag;
  // The crest: a cream circle on both faces.
  const crest: Mesh[] = [];
  for (const side of [1, -1]) {
    const c = MeshBuilder.CreateDisc('banner-crest', { radius: 0.05, tessellation: 10 }, scene);
    c.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2; c.position.set(side * 0.01, 0.63, -0.11);
    c.material = flat(scene, '#efe8d6'); c.parent = node; crest.push(c);
  }
  return { node, flag, meshes: [pole, bar, ...crest] };   // the flag stays out: its shader is opaque by design (dither, not alpha)
}
const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

export async function preloadGolfers(scene: Scene): Promise<void> { await preloadLooks(scene, GOLFERS); }

export class Golfer {
  readonly puppet: Puppet;
  private mood: Mood = 'address';
  private moodT = 0;
  private swing = 0;       // -1 follow-through .. 0 at the ball .. 1 full backswing
  private from = 0;        // the backswing the stroke started from
  private t = 0;
  private head: Mesh;
  /** Retiring: where to walk to, and what to watch once there (world x, z; null = the cup). */
  private spot: { x: number; z: number; y?: number } | null = null;
  private walkPhase = 0;
  watchAt: { x: number; z: number } | null = null;
  private banner: BNode;
  private flag: ShaderMaterial;
  /** The banner in this player's colour (their ring, ball and standings colour). */
  colour(hex: string): void { this.flag.setColor3('colour', Color3.FromHexString(hex)); }

  constructor(scene: Scene, readonly look: CharacterLook, ghost = false) {
    this.puppet = new Puppet(scene, look);
    this.puppet.root.scaling.setAll(GOLFER_SCALE);
    // The katana stays at home: hide every mesh on the weapon bone and give them a putter.
    const wb = this.puppet.bones.weapon;
    for (const m of this.puppet.root.getChildMeshes()) { for (let n = m.parent; n; n = n.parent) if (n === wb) { m.setEnabled(false); break; } }
    const putter = buildPutter(scene, wb);
    this.head = putter.head;
    this.puppet.meshes.push(...putter.meshes);
    const banner = buildBanner(scene, this.puppet.bones.torso, ghost);
    this.banner = banner.node; this.flag = banner.flag;
    this.puppet.meshes.push(...banner.meshes);
    if (ghost) this.puppet.setVisibility(0.45);
  }

  /** The ground's height under (x, z): the page sets it for each hole (hills). */
  ground: (x: number, z: number) => number = () => 0;
  /** Stand at the ball, facing across the putt (aim: radians from +z toward +x, like the page). */
  place(x: number, z: number, aim: number): void {
    // Babylon's rotation.y turns local +z to (sin θ, cos θ); local -x is the putt, so θ = aim + 90°.
    const th = aim + Math.PI / 2, k = BALL_AHEAD * GOLFER_SCALE * this.look.scale;
    this.puppet.root.rotation.y = th;
    const fx = x - Math.sin(th) * k, fz = z - Math.cos(th) * k;
    this.puppet.root.position.set(fx, this.ground(fx, fz), fz);
  }

  /** While charging: the club goes back with the meter (0..1). */
  backswing(power: number): void { if (this.mood === 'address') this.swing = 0.12 + power * 0.88; }
  stroke(): void { this.from = Math.max(this.swing, 0.15); this.set('stroke'); }
  cheer(): void { this.set('cheer'); this.face('yell'); }
  slump(): void { this.set('slump'); this.face('grimace'); }
  /** The ball lipped out: hands to the head, rock back, then sag (once per lip-out; ignored mid-reaction). */
  agony(): void { if (this.mood === 'agony' || this.mood === 'cheer') return; this.set('agony'); this.face('shock'); }
  /** Still reacting: the page waits before setting up the next putt. */
  get busy(): boolean { return this.mood === 'agony' && this.moodT < AGONY; }
  /** Back to the address position (the ball has stopped and they've walked up to it). */
  ready(): void { this.set('address'); this.swing = 0; this.face('neutral'); this.spot = null; this.head.setEnabled(true); }
  /** Finished the hole: after the cheer (or slump), sheathe, then walk to `spot` and watch. */
  retire(spot: { x: number; z: number; y?: number }, after = 1.2): void { this.spot = spot; this.retireIn = after; }
  get retired(): boolean { return this.mood === 'watch' || this.mood === 'walk' || this.mood === 'sheathe' || this.retireIn > 0; }
  private retireIn = 0;
  setVisible(on: boolean): void { this.puppet.root.setEnabled(on); }
  dispose(): void { this.puppet.dispose(); this.flag.dispose(); }

  private set(m: Mood): void { this.mood = m; this.moodT = 0; }
  private face(e: Expression): void { this.puppet.setFace(e); }

  update(dt: number): void {
    this.t += dt; this.moodT += dt;
    this.banner.rotation.y = Math.sin(this.t * 1.6) * 0.12;   // it sways a little
    if (this.retireIn > 0 && (this.retireIn -= dt) <= 0) { this.retireIn = 0; if (this.spot) { this.set('sheathe'); this.face('neutral'); } }
    if (this.mood === 'sheathe' && this.moodT > SHEATHE_END - SHEATHE_START) this.set('walk');
    if (this.mood === 'agony' && this.moodT > AGONY) { this.set('address'); this.swing = 0; this.face('neutral'); }
    const root = this.puppet.root;
    if (this.mood === 'walk' && this.spot) {
      // Walk there (feet planted: the walk cycle advances with the distance covered), then turn to watch.
      const dx = this.spot.x - root.position.x, dz = this.spot.z - root.position.z, d = Math.sqrt(dx * dx + dz * dz);
      const speed = 0.7 * GOLFER_SCALE * this.look.scale, step = Math.min(d, speed * dt);
      if (d > 0.02) {
        root.position.x += (dx / d) * step; root.position.z += (dz / d) * step;
        // Step down onto the plinth beside the course as they leave it (spread over the last ~0.4 m).
        const ty = this.spot.y ?? 0;
        if (d < 0.4) root.position.y += (ty - root.position.y) * Math.min(1, step / d);
        else root.position.y = this.ground(root.position.x, root.position.z);   // over the hills
        root.rotation.y = turnTo(root.rotation.y, Math.atan2(dx, dz), dt * 8);
        this.walkPhase += step / (STRIDE * GOLFER_SCALE * this.look.scale);
      } else this.set('watch');
    }
    if (this.mood === 'watch' && this.watchAt) root.rotation.y = turnTo(root.rotation.y, Math.atan2(this.watchAt.x - root.position.x, this.watchAt.z - root.position.z), dt * 3);
    this.head.setEnabled(!(this.mood === 'walk' || this.mood === 'watch' || (this.mood === 'sheathe' && this.moodT > 2.15 - SHEATHE_START)));   // home in the scabbard
    if (this.mood === 'stroke') {
      // Forward through the ball in 0.12 s, follow through, hold the finish.
      const u = ease(this.moodT / 0.16);
      this.swing = this.from + (-0.7 * this.from - this.from) * u;
    }
    this.puppet.setJoints(solvePose(this.pose(), this.look.weapon.offHand));
    this.puppet.updateShadow();
  }

  private pose(): Pose {
    const breathe = Math.sin(this.t * 2.2) * 0.006;
    // Every weapon goes home like a katana (the putter is the same length).
    const katana = { ...this.look.weapon, id: 'katana' };
    if (this.mood === 'sheathe') return victoryPose(katana, SHEATHE_START + this.moodT);
    if (this.mood === 'walk' || this.mood === 'watch') {
      const p = victoryPose(katana, SHEATHE_END);
      return this.mood === 'walk' ? walkPose(p, this.walkPhase, 1) : { ...p, hips: v3(p.hips.x, p.hips.y + breathe, p.hips.z) };
    }
    if (this.mood === 'cheer') {
      // Both arms up, blade to the sky; a little hop.
      const up = ease(this.moodT / 0.3), hop = Math.max(0, Math.sin(Math.min(this.moodT, 0.6) * Math.PI / 0.6)) * 0.06;
      return {
        hips: v3(0, 0.9 + hop * up, 0), lean: -0.02,
        handR: lerp3(HANDS, v3(0.1, 1.85, 0.08), up), dir: lerp3(v3(0, -1, 0.25), v3(0, 1, 0.1), up),
        handL: up > 0.5 ? v3(-0.28, 1.55 + hop, 0.1) : null,
        footL: v3(-0.17, 0, 0), footR: v3(0.17, 0, 0),
      };
    }
    if (this.mood === 'agony') {
      // Hands fly to the head and they rock back on their heels, then sag forward, blade over the shoulder.
      const t = this.moodT, up = ease(t / 0.18), sag = ease((t - 0.6) / 0.5), out = ease((t - AGONY + 0.3) / 0.3);
      const k = up * (1 - out), shake = Math.sin(t * 22) * 0.012 * k * (1 - sag);
      return {
        hips: v3(shake, 0.88 - sag * 0.05 * k, -0.04 * k), lean: 0.2 * (1 - k) + (-0.14 + sag * 0.3) * k,
        handR: lerp3(HANDS, v3(0.13, 1.6 - sag * 0.06, 0.03), k), dir: lerp3(v3(0, -1, 0.25), v3(0.35, 0.5, -0.8), k),
        handL: k > 0.4 ? v3(-0.13, 1.6 - sag * 0.06, 0.03) : null,
        footL: v3(-0.19, 0, -0.06 * k), footR: v3(0.19, 0, 0.04 * k),
        twist: shake * 4,
      };
    }
    if (this.mood === 'slump') {
      const d = ease(this.moodT / 0.5);
      return {
        hips: v3(0, 0.86 - d * 0.04, 0), lean: 0.12 + d * 0.16,
        handR: lerp3(HANDS, v3(0.05, 0.62, 0.2), d), dir: v3(0, -1, 0.15 - d * 0.1), handL: null,
        footL: v3(-0.17, 0, 0), footR: v3(0.17, 0, 0),
      };
    }
    // Address / backswing / stroke: a pendulum from the hands. Positive swing takes the tip away from
    // the target (+x) and a touch up; the hands rock the other way, like a real putting stroke.
    const s = this.swing;
    const tipX = s * 0.6, tipY = 0.03 + Math.max(0, Math.abs(s) - 0.2) * 0.3;
    const hands = v3(HANDS.x - s * 0.08, HANDS.y + breathe + Math.abs(s) * 0.04, HANDS.z);
    const tip = v3(tipX, tipY, BALL_AHEAD - 0.02);
    const dir = v3(tip.x - hands.x, tip.y - hands.y, tip.z - hands.z);
    const l = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
    // Keep the tip on the ground: slide the hands along the blade line if it's short or long.
    const k = (l - BLADE) / l;
    return {
      hips: v3(0, 0.86 + breathe * 0.5, -0.04), lean: 0.2,
      handR: v3(hands.x + dir.x * k, hands.y + dir.y * k, hands.z + dir.z * k), dir, handL: null,
      footL: v3(-0.2, 0, -0.02), footR: v3(0.2, 0, -0.02),
      twist: -s * 0.25,
    };
  }
}

const lerp3 = (a: Vec3, b: Vec3, t: number) => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
/** The part of the duel game's victory (anim.ts victoryPose) we play: from the raised blade, chiburi, noto, hand on the hilt. */
const SHEATHE_START = 0.4, SHEATHE_END = 3.5;
/** Turn an angle toward `to` by the short way, at most `k` of the gap. */
const turnTo = (from: number, to: number, k: number) => { const d = Math.atan2(Math.sin(to - from), Math.cos(to - from)); return from + d * Math.min(1, k); };

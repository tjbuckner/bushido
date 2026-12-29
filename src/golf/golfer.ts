import type { Scene } from '@babylonjs/core/scene';
import { Puppet, preloadLooks, type CharacterLook } from '../render/puppet';
import { MUSASHI, ROSTER } from '../render/characters';
import { solvePose, type Pose } from '../sim/skeleton';
import { v3, type Vec3 } from '../sim/types';
import type { Expression } from '../render/faces';

/**
 * The samurai at the ball (presentation only: the physics never sees them). They stand side-on,
 * the ball in front of their feet, and putt with the sheathed katana, hands together, tip down
 * behind the ball. The putt goes toward their left (fighter-local -x).
 *
 * The backswing follows the power meter while charging; letting go plays a quick stroke, then a
 * hold; holing out raises both arms, the pond or a pick-up slumps them.
 */

export const GOLFERS: CharacterLook[] = ROSTER.filter((l) => l.id === 'musashi' || l.id === 'yojimbo' || l.id === 'ninja');
export const golferLook = (id: string | null | undefined): CharacterLook => GOLFERS.find((l) => l.id === id) ?? MUSASHI;

/** The course is drawn about 2.5x life size (the ball is 12 cm), so the samurai is shrunk to match. */
export const GOLFER_SCALE = 0.55;
/** Where the ball sits in front of their feet (fighter-local z, metres before scaling). */
const BALL_AHEAD = 0.46;
const HANDS: Vec3 = v3(0.02, 0.8, 0.26);
const BLADE = 0.78;   // hands to tip along the weapon bone (katana reach)

type Mood = 'address' | 'stroke' | 'cheer' | 'slump';
const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

export async function preloadGolfers(scene: Scene): Promise<void> { await preloadLooks(scene, GOLFERS); }

export class Golfer {
  readonly puppet: Puppet;
  private mood: Mood = 'address';
  private moodT = 0;
  private swing = 0;       // -1 follow-through .. 0 at the ball .. 1 full backswing
  private from = 0;        // the backswing the stroke started from
  private t = 0;

  constructor(scene: Scene, readonly look: CharacterLook, ghost = false) {
    this.puppet = new Puppet(scene, look);
    this.puppet.root.scaling.setAll(GOLFER_SCALE);
    if (ghost) this.puppet.setVisibility(0.45);
  }

  /** Stand at the ball, facing across the putt (aim: radians from +z toward +x, like the page). */
  place(x: number, z: number, aim: number): void {
    // Babylon's rotation.y turns local +z to (sin θ, cos θ); local -x is the putt, so θ = aim + 90°.
    const th = aim + Math.PI / 2, k = BALL_AHEAD * GOLFER_SCALE * this.look.scale;
    this.puppet.root.rotation.y = th;
    this.puppet.root.position.set(x - Math.sin(th) * k, 0, z - Math.cos(th) * k);
  }

  /** While charging: the club goes back with the meter (0..1). */
  backswing(power: number): void { if (this.mood === 'address') this.swing = 0.12 + power * 0.88; }
  stroke(): void { this.from = Math.max(this.swing, 0.15); this.set('stroke'); }
  cheer(): void { this.set('cheer'); this.face('yell'); }
  slump(): void { this.set('slump'); this.face('grimace'); }
  /** Back to the address position (the ball has stopped and they've walked up to it). */
  ready(): void { this.set('address'); this.swing = 0; this.face('neutral'); }
  setVisible(on: boolean): void { this.puppet.root.setEnabled(on); }
  dispose(): void { this.puppet.dispose(); }

  private set(m: Mood): void { this.mood = m; this.moodT = 0; }
  private face(e: Expression): void { this.puppet.setFace(e); }

  update(dt: number): void {
    this.t += dt; this.moodT += dt;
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

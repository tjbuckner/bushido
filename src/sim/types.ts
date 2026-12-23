// Pure data types. Nothing in src/sim may import from the renderer or the DOM.

/**
 * World space: side view. x = along the field (screen right is +x), y = up,
 * z = depth (0 is the fighting plane; dodging steps toward +z, the background).
 */
export interface Vec3 { x: number; y: number; z: number }
export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export interface Seg { a: Vec3; b: Vec3 }
export interface Capsule extends Seg { r: number }

export type Stance = 'high' | 'mid' | 'low';
export const STANCES: readonly Stance[] = ['low', 'mid', 'high']; // ordered bottom -> top

// BB2 has two attack buttons; each one "parries" the other (see combat.ts resolveClash).
export type AttackKind = 'normal' | 'reverse';

export type Zone = 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR';
export const ZONES: readonly Zone[] = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'];

/** One tick of abstract input. Keyboard, gamepad, bots and (later) the network all produce this. */
export interface Intent {
  moveX: number;        // -1..1, screen right positive
  moveY: number;        // -1..1, up positive. Up/down *presses* change stance; down at low = crouch
  attackNormal: boolean;
  attackReverse: boolean;
  jump: boolean;
  dodge: boolean;       // quick step into the background and back
  catch: boolean;       // catch (DOA-style hold) at your stance's height; with forward held: shove
  throw?: boolean;      // throw your sidearm, then your sword (Ruleset.throwButton; optional so older inputs stay valid)
}
export const NO_INTENT: Intent = {
  moveX: 0, moveY: 0, attackNormal: false, attackReverse: false, jump: false, dodge: false, catch: false, throw: false,
};

/** Blade pose in the fighter's local space: x = right, y = up, z = forward (facing direction). */
export interface BladeKey { base: Vec3; tip: Vec3 }

export interface MoveDef {
  id: string;
  name?: string;        // what the button prompt calls it ("Overhead")
  kanji?: string;       // shown small beside the name (唐竹)
  kind: AttackKind;
  stance: Stance;
  startup: number;      // frames @60Hz before the blade is live
  active: number;       // frames the blade can hit
  recovery: number;     // frames of helplessness afterwards
  lunge: number;        // metres travelled forward over startup + active
  from: BladeKey;       // pose at first active frame
  to: BladeKey;         // pose at last active frame (linearly interpolated)
}

export type BodyEffect = 'none' | 'slow' | 'weakenAttack' | 'dropWeapon';

/** Properties of the *body*: how much damage a zone can take. Later: per character. */
export interface BodyRule { limit: number; fatal: boolean; effect: BodyEffect }

export interface WeaponDef {
  id: string;
  name: string;
  /** false = bare hands: hits stagger and push but never wound; can't block or clash with blades. */
  lethal?: boolean;
  twoHanded: boolean;
  offHand: number;                      // two-handed: left hand sits this far down the grip
  /** Guard pose per stance: right-hand position and weapon direction, fighter-local. */
  guard: Record<Stance, { hand: Vec3; dir: Vec3 }>;
  /** One-handed weapons: where the free left hand sits per stance (a shield, a parasol...). */
  offGuard?: Record<Stance, Vec3>;
  bladeStart: number;                   // metres from the hand to where the cutting part begins
  bladeLength: number;
  bladeRadius: number;
  cleanHitMinS: number;                 // 0 = hilt .. 1 = tip; hits at/after this are "clean"
  cleanMultiplier: number;
  zoneDamage: Record<Zone, number>;     // severity per hit, before the clean multiplier
  walkSpeed: number;                    // m/s while an enemy is close
  runSpeed: number;                     // m/s when nobody is close (tug-of-war running)
  crouchSpeedMul: number;
  staggerFrames: number;                // long stagger (you lost the clash / got hit)
  recoilFrames: number;                 // short recoil (you won the clash)
  moves: MoveDef[];
  /** Throwing this weapon itself (Catch + Back once the sidearm is gone): you're disarmed after. */
  throwable?: ThrowDef;
  /** A second, shorter blade carried with it and thrown first (Musashi's wakizashi). */
  sidearm?: ThrowDef;
}

/** A thrown blade: frame data for the throw and how it flies. Flies straight, point first. */
export interface ThrowDef {
  name: string;
  startup: number;                      // frames from the press to the release
  recovery: number;                     // frames after the release before you can act
  speed: number;                        // m/s
  range: number;                        // metres before it drops to the floor
  radius: number;                       // metres, for hit tests (a point swept along its flight)
  zoneDamage: Record<Zone, number>;     // wound per zone (2 = a head/body kill, a limb out)
}

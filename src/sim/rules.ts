// Global feel constants. Per-weapon numbers live in src/sim/data; these apply to everyone.
// ALL NUMBERS ARE PLACEHOLDERS to be tuned in the debug view.

export const TICK_RATE = 60;

/** Within this distance of an enemy you walk and auto-face them; beyond it you run. */
export const ENGAGE_RANGE = 3.5;

export const GRAVITY = 22;            // m/s^2 (a bit floatier than real, like most action games)
export const JUMP_VELOCITY = 6.2;     // m/s, about a 0.85 m hop

export const DODGE_FRAMES = 22;
export const DODGE_DEPTH = 0.9;       // metres into the background at the peak
/** A perfect dodge counts if a blade passes through where you were during these dodge frames. */
export const PERFECT_DODGE_FRAMES = 14;
/** ...and freezes the attacker this long (Bayonetta's Witch Time, in miniature): your opening. */
export const EVADE_FREEZE = 22;
/**
 * Charged cuts (Ruleset.chargedCuts). Holding the button through the windup pauses the swing just
 * before its blade can clash (startup - parryWindow - 1) and charges it, one point per frame held.
 *  full: frames of charge for a full charge (~0.4 s from the press with the katana)
 *  max:  held this long, the cut goes on its own
 *  pdWindow: a Perfect Defense still beats a full charge if the interceptor's blade has been live
 *            (able to clash) for at most this many frames: a tight, late read
 *  dodgeFreeze: a perfect dodge freezes a charged attacker this many times longer
 */
export const CHARGE = { full: 18, max: 60, pdWindow: 3, dodgeFreeze: 2 };

/** Presses are remembered this long, so pressing slightly before you can act still counts. */
export const INPUT_BUFFER_FRAMES = 6;

/**
 * Hitstop: both fighters freeze for a few frames on impact. It's what makes a hit *feel*
 * heavy (Sakurai's term; every Smash hit does it). It lives in the sim, not the renderer,
 * so it is deterministic and identical for every player online.
 */
export const HITSTOP = { hit: 8, kill: 24, clash: 7, perfect: 22 } as const;

/** Enemies on the same plane can't overlap closer than this. Allies pass through each other. */
export const MIN_SEPARATION = 0.5;

/**
 * Design switches that change how the game plays. They live in the World (not as globals) so
 * the experiment runner can compare variants side by side, and so online play can agree on them.
 */
export interface Ruleset {
  /** A clean cut that strikes an arm keeps going and can still reach the head/body behind it. */
  armPassThrough: boolean;
  /**
   * Your held sword is solid (Nidhogg-style): a cut that meets an idle fighter's guarding blade is
   * blocked. The attacker is knocked back and left open; stance choice now matters on defence.
   */
  guardBlocks: boolean;
  /**
   * Parry window: a swing's blade can *clash* this many frames before it can *cut*. Lets a
   * counter-swing thrown into an incoming attack meet it (Bushido Blade's parry), instead of
   * needing both blades live on the exact same frames.
   */
  parryWindow: number;
  /** Frames back on the fighting line after a dodge before you can act: a dodge read early can be punished. */
  dodgeRecovery: number;
  /** Dodging through a swing at the last moment freezes the attacker (EVADE_FREEZE) and skips the recovery. */
  perfectDodge: boolean;
  /** DOA-style catch button: catch a cut at your stance's height (late = lethal riposte), and a shove
   *  (catch + forward) that beats a catch. Cut > shove > catch > cut. */
  catches: boolean;
  /** Small pushes on clashes, blocks, deflects and wounds (BB-style spacing resets). See KNOCK. */
  knockback: boolean;
  /** A cut sword arm passes the sword to the other hand (one-handed, weaker) instead of dropping it;
   *  only losing both arms disarms. Off = BB-style disarm on the sword arm. */
  swordArmSwitch: boolean;
  /** Once an arm is out of action, cuts pass through it to the body instead of stopping on it. */
  disabledLimbsPassThrough: boolean;
  /** Frames to move between stances; attacks and catches wait for it (0 = instant). Makes a stance a
   *  commitment the opponent can read; switching late costs a beat. */
  stanceFrames: number;
  /**
   * Crossing cuts: when the two swings are a Perfect Defense pair (same stance, opposite buttons,
   * i.e. a vertical against a horizontal), the blades clash if they pass within this distance,
   * metres. Crossing blades rarely touch exactly; plain blade radius otherwise.
   */
  crossReach: number;
  /** Leg cuts cripple (one leg out: limp, no sprint/back-step/jump; both: kneeling, no dodge). */
  legWounds: boolean;
  /** Distance between the fighters at the start of a round, metres. */
  startGap: number;
  /** Hold an attack button to charge the cut at the top of its windup (see CHARGE). A full charge wins
   *  clashes against uncharged blades and breaks catches; it loses to being cut while charging, to a
   *  perfect dodge (longer freeze) and to a Perfect Defense thrown in a tight window. */
  chargedCuts: boolean;
  /** Catch + Back throws: the weapon's sidearm first (you keep your sword), then the sword itself
   *  (you're disarmed). Thrown blades fly straight at your stance's height; guards and blades deflect
   *  them, a catch at that height snatches them, a dodge lets them pass. See ThrowDef. */
  throws: boolean;
  /** Throws have their own button (Intent.throw; R1 / O) and Catch + Back is a plain catch. Off: Catch +
   *  Back throws, as before 2026-12-23 (older replays recorded it that way, so they keep it). */
  throwButton?: boolean;
  /** Two blades thrown at each other at the same height meet in the air and both fall (a clash),
   *  instead of passing through and killing both throwers. Different heights still pass. */
  throwClash?: boolean;
  /** Nidhogg's flick: while two guards' blades touch, changing stance knocks the other sword out of
   *  its owner's hand (it lands FLICK.fly metres behind them). Both changing on the same tick cancel. */
  stanceFlick: boolean;
  /** Stage hazards (src/sim/data/stages.ts): dojo walls, falling bamboo, wind on the hill, and a
   *  ring-out off the broken ends of the snow bridge. */
  hazards: boolean;
  /** Dive kick: in a jump, Down + either cut. A diagonal kick that knocks down (never kills); a
   *  live cut or a catch beats it, and a whiff lands with a long recovery (KICK). */
  diveKick: boolean;
  /** Slide: while sprinting, press Down. You slide under high and mid cuts (low ones still hit) and
   *  end crouched at low stance (SLIDE). */
  slide: boolean;
  /** Slide cut: a cut pressed during a slide comes out at once as the low sweep, carrying the rest of the
   *  slide's momentum (the knee-slide cut). Off: the press waits until you're up. */
  slideCut?: boolean;
  /** Hold to block: keep Catch held past the catch's live frames and you brace your sword (BRACE): every
   *  cut at your stance's height is blocked, but you can't attack and you walk slowly. A tap timed to the
   *  cut is still a catch. A different height, a charged cut, a throw or a shove gets through. */
  holdBlock?: boolean;
  /** HP-bar mode: hits cost hit points (HP) instead of a head or body wound killing outright; a kill
   *  is HP reaching 0. Limb wounds still cripple. Off = Bushido Blade (one good cut kills). */
  hpMode: boolean;
  /** With several enemies around: keep facing your target until it dies, leaves range, or another
   *  enemy is clearly closer (STICKY.margin), instead of flipping to whoever is nearest. Sidestep +
   *  Back turns round to an enemy behind you (a short TURN.lock before you can cut). */
  stickyFacing?: boolean;
  /** Sidestep + Forward rolls along the back line (ROLL.dist), past an enemy in your way. */
  rollPast?: boolean;
  /** Bare hands can catch a blade (shiraha-dori): a catch at the cut's height while unarmed takes the
   *  attacker's sword; they're left empty-handed and staggered. */
  barehandCatch?: boolean;
  /** Blade lock (tsubazeriai): two swings that meet at nearly the same moment lock; both mash attack,
   *  the pair slides toward whoever is losing, and the loser is shoved back wide open (LOCK). */
  bladeLock?: boolean;
  /** Bushido code (match rule, the sim ignores it): a kill on a knocked-down enemy, or a sneak attack during
   *  the bow (a human pressing a cut in the intro may move and cut), is DISHONOURED (round log `dishonour`). It still wins the round; Gauntlet ends. */
  bushidoCode?: boolean;
  /** Sneak attack (match rule, off by default): a human pressing a cut during the intro bow breaks it and can
   *  move and cut while the other still bows; with bushidoCode a kill that way is DISHONOURED. */
  bowAttack?: boolean;
  /** Dirt kick: Down + Catch kicks dirt in the eyes of an enemy in front (DIRT). Dishonourable under bushidoCode. */
  dirtKick?: boolean;
  /** Dying blow: glancing kills and body kills mid-swing leave a last cut before the fall (DYING); aiuchi if it lands. */
  dyingBlow?: boolean;
  /** Sheathe mid-fight (iai): Up at high stance sheathes; the next cut is a fast draw-cut (SHEATHE). No guard meanwhile. */
  sheathe?: boolean;
}
export const DEFAULT_RULES: Ruleset = { armPassThrough: false, guardBlocks: true, parryWindow: 6, dodgeRecovery: 10, perfectDodge: true, catches: true, knockback: true, disabledLimbsPassThrough: true, stanceFrames: 8, crossReach: 0.6, legWounds: true, startGap: 4.5, chargedCuts: true, swordArmSwitch: true, throws: true, throwClash: true, stanceFlick: true, hazards: true, diveKick: true, slide: true, hpMode: false, stickyFacing: true, rollPast: true, barehandCatch: true, bladeLock: true, bushidoCode: true, dirtKick: true, dyingBlow: true, sheathe: true, throwButton: true, slideCut: true, holdBlock: true };

/**
 * Catch (a DOA-style hold) and shove frame data. A catch is live CATCH.active frames after a short
 * startup; if a cut of the same height arrives within the first CATCH.critical live frames (you
 * reacted late, right before impact) it's a lethal riposte, otherwise a deflect that staggers the
 * attacker. A whiffed or wrong-height catch leaves you in recovery. The shove (catch + forward)
 * knocks down anyone idle, catching or recovering within reach, but loses to a cut already coming.
 */
/**
 * Knockback distances (metres) and how fast they play out: each tick moves `rate` of what's left,
 * so a push slides over ~6 frames after any hitstop instead of teleporting. Kills don't push
 * (the ragdoll sells those); the shove uses SHOVE.push.
 */
export const KNOCK = { clash: 0.4, clashLoser: 0.55, perfect: 0.6, block: 0.2, deflect: 0.4, wound: 0.15, punch: 0.35, rate: 0.35 } as const;

/** Picking a dropped weapon back up: stand over it and press catch. You're open the whole time. */
export const PICKUP = { reach: 0.5, grab: 14, total: 26 } as const;

/** Double-tap forward to sprint (even when close); it lasts while forward is held and you stay idle. */
export const SPRINT = { window: 14, speedMul: 0.85 } as const;   // speedMul x the weapon's runSpeed
/** Back-step: double-tap back while engaged. A quick hop `dist` m away over `move` frames (fastest
 *  at the start), then `recovery` frames before you can act. Gets you out of range of a lunge. */
export const BACKSTEP = { dist: 1.0, move: 12, recovery: 8 } as const;
/** Sticky facing (Ruleset.stickyFacing): switch targets only for an enemy `margin` m closer; keep one
 *  until it's `keep` m away. */
export const STICKY = { margin: 0.8, keep: 4.0 } as const;
/** Sidestep + Back with an enemy behind you: turn round, then `lock` frames before you can cut or catch. */
export const TURN = { lock: 10 } as const;
/** Roll past (Ruleset.rollPast): `dist` m along your facing over the sidestep (fastest in the middle). */
export const ROLL = { dist: 2.4 } as const;
/**
 * Blade lock. window: swings that started at most this many ticks apart lock (instead of the later one
 * staggering). win: net presses that break it. max: ticks before it breaks anyway (whoever is ahead wins;
 * a dead tie = both recoil). drift: metres per tick the pair slides toward the loser at a full lead.
 * dist: gap between the two while locked. open: the loser's stagger after the break (long enough to be
 * cut down); knock: how far the loser is shoved.
 */
export const LOCK = { window: 4, win: 8, max: 300, drift: 0.012, dist: 1.0, open: 62, knock: 0.35 } as const;

/** Thrown blades leave the hand at the thrower's stance height: head, chest, belt (throws.ts). */
export const THROW_HEIGHT = { high: 1.6, mid: 1.25, low: 0.9 } as const;   // low = the belt: at the knees it would pass between the legs

/** Stance flick: guard blades within `reach` m of each other count as touching (see Ruleset.stanceFlick). */
export const FLICK = { reach: 0.06, fly: 1.4 } as const;

export const CATCH = { startup: 2, active: 8, recovery: 20, critical: 3, deflectStagger: 30 } as const;
/** HP-bar mode (Ruleset.hpMode): `max` HP; each wound point (a graze is 1, a clean cut 2) costs
 *  perWound[zone]; a catch riposte costs `riposte`. */
export const HP = { max: 100, perWound: { head: 32, torso: 24, armL: 10, armR: 10, legL: 8, legR: 8 }, riposte: 45 } as const;
/** Dive kick (Ruleset.diveKick): flies forward-down at speed/drop m/s; the foot hits within `reach` m
 *  of a body capsule. Lands `hitRecovery` frames after a hit, `whiffRecovery` after a miss. */
export const KICK = { speed: 8, drop: 3.6, reach: 0.1, knockdown: 40, push: 0.6, hitRecovery: 8, whiffRecovery: 34, bounce: 3 } as const;
/** Slide (Ruleset.slide): `dist` m over `move` frames (fastest first), then `recovery` frames, ending crouched. */
export const SLIDE = { dist: 2.4, move: 22, recovery: 14 } as const;
/** Hold to block (Ruleset.holdBlock): walking speed while braced (x walkSpeed) and the recovery after letting go. */
export const BRACE = { walkMul: 0.4, release: 8 } as const;
export const SHOVE = { startup: 7, active: 3, recovery: 22, reach: 0.95, push: 0.7, knockdown: 36 } as const;
/** Dirt kick (Ruleset.dirtKick, Down + Catch): a shove-timed flick of the foot that throws dirt in the eyes of an enemy
 *  in front within `reach`: `blind` frames unable to catch (bots lose their reads; a human's screen goes dark). A long recovery. */
/** Dying blow (Ruleset.dyingBlow): a fighter killed by a glancing cut, or by a body cut while swinging, has `window`
 *  frames to finish one cut (rooted, no defence) before falling. If it lands, both die (aiuchi). */
/** Sheathe (Ruleset.sheathe): Up at high stance puts the sword away (`time` frames, can't act). Sheathed: no guard, no
 *  catch, no throw; a cut press draws with that kind's mid cut, `faster` frames quicker (min `minStartup`). */
export const SHEATHE = { time: 22, faster: 7, minStartup: 5, hold: 18 } as const;   // hold: frames Up must be held at high (a tap never sheathes)
export const DYING = { window: 34 } as const;
export const DIRT = { reach: 2.1, depth: 0.5, blind: 150, recovery: 32, undo: 10 } as const;

/** Frames an attacker is left open after being blocked by a guard. */
export const BLOCKED_FRAMES = 22;

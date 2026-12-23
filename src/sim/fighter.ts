import { HUMAN_BODY } from './body';
import {
  BACKSTEP, BRACE, DIRT, DYING, SHEATHE, ROLL, TURN, CATCH, CHARGE, HP, KICK, KNOCK, SLIDE, PICKUP, SHOVE, SPRINT, DODGE_DEPTH, DODGE_FRAMES, ENGAGE_RANGE, GRAVITY, INPUT_BUFFER_FRAMES, JUMP_VELOCITY, TICK_RATE,
} from './rules';
import type { Ruleset } from './rules';
import type { AttackKind, Intent, MoveDef, Seg, Stance, ThrowDef, Vec3, WeaponDef, Zone } from './types';
import { NO_INTENT, STANCES, ZONES, v3 } from './types';

export { TICK_RATE };

export type FState =
  | { t: 'idle' }
  // startTick: world tick the swing began. Used to decide who attacked first in a clash.
  // hasHit: the swing is spent. cut: "defenderId:zone" already struck by a swing that kept going.
  | { t: 'attack'; move: MoveDef; frame: number; startTick: number; hasHit: boolean; cut?: string[]; charge?: number; held?: boolean; draw?: boolean }   // draw: an iai draw-cut from the scabbard (Ruleset.sheathe)
  | { t: 'dodge'; frame: number; evaded?: boolean; roll?: boolean }   // evaded: a perfect dodge (no recovery); roll: rolling past (Ruleset.rollPast)
  | { t: 'stagger'; frame: number; duration: number; down?: boolean }   // down: knocked down by a shove
  | { t: 'catch'; frame: number; stance: Stance; brace?: boolean }    // a hold, live at that stance's height; brace: held on (Ruleset.holdBlock)
  | { t: 'shove'; frame: number; landed?: boolean; dirt?: boolean }   // landed: it has knocked someone down (lands once); dirt: a dirt kick (Ruleset.dirtKick)
  | { t: 'pickup'; frame: number }                  // bending to grab a dropped weapon
  | { t: 'backstep'; frame: number }                // double-tap back: a quick hop away
  | { t: 'throw'; frame: number; kind: 'side' | 'main'; stance: Stance }   // Catch + Back (throws.ts releases it)
  | { t: 'kick'; frame: number; hit?: boolean; land?: number }   // dive kick; land: frames since touching down
  | { t: 'slide'; frame: number }                   // sprint + Down: under high cuts, ends crouched
  | { t: 'lock'; frame: number; with: number; bal: number }   // blade lock with fighter `with`; bal = my net presses (+ = winning)
  | { t: 'dead' };

type Action = 'normal' | 'reverse' | 'jump' | 'dodge' | 'catch' | 'shove' | 'dirt' | 'throw' | 'kick' | 'roll' | 'turn';

export interface Fighter {
  id: number;
  team: number;
  weapon: WeaponDef;                   // what's in hand now (FISTS once disarmed)
  sword: WeaponDef;                    // your own weapon (respawns and pick-ups give it back)
  pos: Vec3;
  vy: number;                          // vertical velocity, m/s
  facing: 1 | -1;                      // +1 = facing +x (screen right)
  target: number;                      // id of the enemy you're facing (sticky facing), -1 none, -2 just turned: take the nearest ahead
  stance: Stance;
  stanceFrom: Stance;                  // the stance being left while stanceT > 0
  stanceDur: number;                   // length of the current stance change, frames
  stanceT: number;                     // frames of stance change left (rules.stanceFrames); can't attack or catch until 0
  crouching: boolean;
  state: FState;
  wounds: Record<Zone, number>;
  hp: number;                          // HP-bar mode only (Ruleset.hpMode); full = HP.max
  disarmed: boolean;
  sidearm: boolean;                    // still carrying the weapon's sidearm (thrown first)
  hitstop: number;                     // frames left frozen (see rules.ts HITSTOP)
  blind: number;                       // frames of dirt in the eyes left (DIRT): can't catch
  dying: number;                       // frames left of a dying blow (DYING); 0 = not dying
  sheathed: boolean;                   // sword in the scabbard (Ruleset.sheathe): no guard; the next cut is a draw-cut
  push: number;                        // knockback still to slide, metres along world x (see KNOCK)
  sprint: boolean;                     // double-tapped forward: running (see SPRINT)
  lastFwd: number;                     // tick of the last forward press, for the double tap
  lastBack: number;                    // tick of the last back press (back-step double tap)
  upHold: number;                      // frames Up has been held since a fresh press at high (hold to sheathe); 0 = not counting
  undoTick: number;                    // tick of the last Down press that changed stance (a dirt kick soon after undoes it)
  undoStance: Stance;                  // ...and the stance / crouch it changed from
  undoCrouch: boolean;
  buffer: { action: Action; ttl: number } | null;
  prev: Intent;                        // last tick's intent, for edge detection
  lastBlade: Seg | null;               // live blade at the end of last tick, for swept hit tests
  lastClashBlade: Seg | null;          // same, for clash tests (includes the parry window)
}

export function createFighter(id: number, team: number, weapon: WeaponDef, x: number, facing: 1 | -1): Fighter {
  const wounds = {} as Record<Zone, number>;
  for (const zone of ZONES) wounds[zone] = 0;
  return {
    id, team, weapon, sword: weapon, pos: v3(x, 0, 0), vy: 0, facing, target: -1, stance: 'mid', stanceFrom: 'mid', stanceDur: 0, stanceT: 0, crouching: false,
    state: { t: 'idle' }, wounds, hp: HP.max, disarmed: false, sidearm: !!weapon.sidearm, hitstop: 0, blind: 0, dying: 0, sheathed: false, push: 0, sprint: false, lastFwd: -999, lastBack: -999, upHold: 0, undoTick: -999, undoStance: 'mid', undoCrouch: false, buffer: null,
    prev: NO_INTENT, lastBlade: null, lastClashBlade: null,
  };
}

export const isAlive = (f: Fighter) => f.state.t !== 'dead';
/** Frame data for a throw in progress (the sword's own data even once it has left the hand). */
export const throwDef = (f: Fighter, kind: 'side' | 'main'): ThrowDef | undefined => kind === 'side' ? f.sword.sidearm : f.sword.throwable;
export const grounded = (f: Fighter) => f.pos.y <= 0 && f.vy <= 0;

export function zoneDisabled(f: Fighter, zone: Zone): boolean {
  return f.wounds[zone] >= HUMAN_BODY[zone].limit;
}

/** Sword arm cut but still armed: the left hand holds the sword, the right arm hangs. */
export function gripsLeft(f: Fighter): boolean {
  return !f.disarmed && zoneDisabled(f, 'armR');
}

/** How many legs are out of action (0, 1 or 2). */
export function legsOut(f: Fighter): number {
  return (zoneDisabled(f, 'legL') ? 1 : 0) + (zoneDisabled(f, 'legR') ? 1 : 0);
}

function attackRate(f: Fighter): number {
  let r = 1;
  for (const z of ZONES) if (zoneDisabled(f, z) && HUMAN_BODY[z].effect === 'weakenAttack') r *= 0.75;
  if (gripsLeft(f)) r *= 0.75;   // swinging with the off hand
  return r;
}

function moveSpeed(f: Fighter, engaged: boolean): number {
  let s = engaged ? f.weapon.walkSpeed : f.weapon.runSpeed;
  if (f.crouching) s *= f.weapon.crouchSpeedMul;
  const legs = legsOut(f);
  if (legs === 1) s = Math.min(s, f.weapon.walkSpeed) * 0.5;   // a limp: never runs
  if (legs === 2) s = f.weapon.walkSpeed * 0.15;               // on your knees: a shuffle
  return s;
}

/** The windup frame where a held swing waits and charges: just before its blade can clash. */
export const chargePoint = (m: MoveDef, rules: Ruleset): number => Math.max(1, m.startup - rules.parryWindow - 1);
/** A fully charged swing (released or still held at full). */
export const isCharged = (s: FState): boolean => s.t === 'attack' && (s.charge ?? 0) >= CHARGE.full;

export function startAttack(f: Fighter, kind: AttackKind, tick: number): boolean {
  if (f.sheathed) {
    // Iai: draw and cut in one motion, the kind's mid cut, much sooner (SHEATHE). Never charged.
    const base = f.weapon.moves.find((m) => m.stance === 'mid' && m.kind === kind);
    if (!base) return false;
    const move: MoveDef = { ...base, startup: Math.max(SHEATHE.minStartup, base.startup - SHEATHE.faster) };
    f.sheathed = false; f.stance = f.stanceFrom = 'mid';
    f.state = { t: 'attack', move, frame: 0, startTick: tick, hasHit: false, charge: 0, held: false, draw: true };
    return true;
  }
  const move = f.weapon.moves.find((m) => m.stance === f.stance && m.kind === kind);
  if (!move) return false;
  f.state = { t: 'attack', move, frame: 0, startTick: tick, hasHit: false, charge: 0, held: true };
  return true;
}

const up = (i: Intent) => i.moveY > 0.5;
const down = (i: Intent) => i.moveY < -0.5;

/** Up raises stance (or stands up from a crouch); down lowers it, and down at low crouches. */
function changeStance(f: Fighter, dir: 1 | -1, frames: number): void {
  const idx = STANCES.indexOf(f.stance), before = f.stance;
  if (dir > 0) {
    if (f.crouching) f.crouching = false;
    else f.stance = STANCES[Math.min(idx + 1, STANCES.length - 1)]!;
  } else if (idx === 0) f.crouching = true;
  else f.stance = STANCES[idx - 1]!;
  if (f.stance !== before) f.sheathed = false;   // any stance change draws the sword
  if (f.stance !== before && frames > 0) { f.stanceFrom = before; f.stanceT = frames; f.stanceDur = frames; }
}

/** Try to perform a buffered action. Returns true if it happened (and the buffer is spent). */
function tryAction(f: Fighter, a: Action, tick: number, rules?: Ruleset, behind = false): boolean {
  switch (a) {
    case 'turn':
      if (!behind) return tryAction(f, 'dodge', tick, rules);  // nobody behind you: an ordinary sidestep
      if (!grounded(f)) return false;
      f.facing = f.facing > 0 ? -1 : 1;
      f.target = -2;                                       // the world picks the nearest enemy ahead next tick
      f.stanceFrom = f.stance; f.stanceT = TURN.lock; f.stanceDur = TURN.lock;
      return true;
    case 'roll':
      if (!grounded(f) || legsOut(f) > 0) return false;   // a roll needs both legs
      f.crouching = false;
      f.state = { t: 'dodge', frame: 0, roll: true };
      return true;
    case 'normal': case 'reverse':
      if (f.stanceT > 0) return false;                    // still changing stance (buffered meanwhile)
      return startAttack(f, a, tick);
    case 'dodge':
      if (!grounded(f) || legsOut(f) === 2) return false;      // can't sidestep on your knees
      f.crouching = false;
      f.state = { t: 'dodge', frame: 0 };
      return true;
    case 'catch':
      if (!grounded(f) || (f.disarmed && !rules?.barehandCatch) || f.stanceT > 0 || f.blind > 0 || f.sheathed) return false;   // can't catch what you can't see   // bare hands catch only with Ruleset.barehandCatch (pick-ups: world.ts)
      f.crouching = false;
      f.state = { t: 'catch', frame: 0, stance: f.stance };
      return true;
    case 'shove':
      if (!grounded(f) || legsOut(f) === 2) return false;      // no leverage on your knees
      f.crouching = false;
      f.state = { t: 'shove', frame: 0 };
      return true;
    case 'dirt':
      if (!grounded(f) || legsOut(f) > 0) return false;      // needs a good leg to kick with
      if (tick - f.undoTick <= DIRT.undo) { f.stance = f.undoStance; f.stanceT = 0; f.undoTick = -999; }   // the Down was for the kick, not a stance change
      f.crouching = false;
      f.state = { t: 'shove', frame: 0, dirt: true };
      return true;
    case 'throw': {
      if (!grounded(f) || f.disarmed || f.stanceT > 0 || f.sheathed) return false;
      const kind = f.sidearm && f.weapon.sidearm ? 'side' : f.weapon.throwable ? 'main' : null;
      if (!kind) return false;
      f.crouching = false;
      f.state = { t: 'throw', frame: 0, kind, stance: f.stance };
      return true;
    }
    case 'kick':
      if (grounded(f)) return startAttack(f, 'normal', tick);   // landed before it came out: a plain cut
      f.crouching = false;
      f.state = { t: 'kick', frame: 0 };
      return true;
    case 'jump':
      if (!grounded(f) || legsOut(f) > 0) return false;
      f.crouching = false;
      f.vy = JUMP_VELOCITY;
      return true;
  }
}

/**
 * Advance one fighter one tick. `foe` is the nearest living enemy as of the start of the tick
 * (the world computes it for everyone before anyone moves, so step order doesn't matter).
 */
export function stepFighter(f: Fighter, intent: Intent, tick: number, foe: Fighter | null, rules?: Ruleset, behind = false): void {
  // Dying blow: rooted, only a cut. Falls when the window runs out or the last swing is spent.
  if (f.dying > 0 && f.hitstop === 0) {
    const s = f.state;
    const live = s.t === 'attack' && !s.hasHit && s.frame < s.move.startup + s.move.active;
    f.dying--;
    if ((f.dying <= 0 && !live) || (s.t === 'attack' && !live) || (s.t !== 'attack' && s.t !== 'idle')) { f.dying = 0; f.state = { t: 'dead' }; f.prev = intent; return; }
    if (f.dying <= 0) f.dying = 1;   // a swing already under way gets to finish
    intent = { ...NO_INTENT, attackNormal: intent.attackNormal, attackReverse: intent.attackReverse };
  }
  const prev = f.prev;
  f.prev = intent;

  // Remember fresh presses. Attacks win over dodge, dodge over jump, if pressed together.
  const cutPress = (intent.attackNormal && !prev.attackNormal) || (intent.attackReverse && !prev.attackReverse);
  const pressed: Action | null =
    cutPress && rules?.diveKick && down(intent) && !grounded(f) && f.state.t === 'idle' ? 'kick'
    : intent.attackNormal && !prev.attackNormal ? 'normal'
    : intent.attackReverse && !prev.attackReverse ? 'reverse'
    : rules?.throws && (rules.throwButton ? !!intent.throw && !prev.throw : intent.catch && !prev.catch && intent.moveX * f.facing < -0.5) ? 'throw'
    : intent.catch && !prev.catch && rules?.dirtKick && down(intent) && Math.abs(intent.moveX) < 0.5 && grounded(f) ? 'dirt'
    : intent.catch && !prev.catch && rules?.catches ? (intent.moveX * f.facing > 0.5 ? 'shove' : 'catch')
    : intent.dodge && !prev.dodge ? (rules?.rollPast && intent.moveX * f.facing > 0.5 ? 'roll' : rules?.stickyFacing && intent.moveX * f.facing < -0.5 ? 'turn' : 'dodge')
    : intent.jump && !prev.jump ? 'jump' : null;
  if (pressed) f.buffer = { action: pressed, ttl: INPUT_BUFFER_FRAMES };

  if (f.blind > 0) f.blind--;
  if (f.hitstop > 0) { f.hitstop--; return; }   // frozen: no movement, no gravity, no timers
  if (f.push !== 0) {                           // knockback slides out over a few frames
    const d = f.push * KNOCK.rate;
    f.pos.x += d;
    f.push = f.push - d;
    if (f.push < 0.002 && f.push > -0.002) f.push = 0;
  }
  const s = f.state;
  if (s.t !== 'idle') { f.sprint = false; f.stanceT = 0; f.upHold = 0; }
  if (s.t !== 'idle' && s.t !== 'dodge' && s.t !== 'attack' && s.t !== 'backstep') f.sheathed = false;   // knocked about: hand off the hilt
  if (f.disarmed) f.sheathed = false;

  switch (s.t) {
    case 'idle': {
      if (f.stanceT > 0) f.stanceT--;
      if (up(intent) && !up(prev)) {
        // A fresh Up press at high (already as high as it goes) starts the hold-to-sheathe count; anywhere else it raises stance.
        if (rules?.sheathe && f.stance === 'high' && !f.crouching) f.upHold = 1;
        else { f.upHold = 0; changeStance(f, 1, rules?.stanceFrames ?? 0); }
      } else if (up(intent) && f.upHold > 0) {
        // Held long enough: sheathe (SHEATHE.time to put it away). A tap, or mashing Up, never does.
        if (++f.upHold >= SHEATHE.hold && !f.sheathed && !f.disarmed && f.stanceT === 0 && grounded(f)) {
          f.upHold = 0; f.sheathed = true; f.stanceFrom = 'high'; f.stanceT = SHEATHE.time; f.stanceDur = SHEATHE.time;
        }
      } else f.upHold = 0;
      if (down(intent) && !down(prev)) {
        if (rules?.slide && f.sprint && grounded(f) && legsOut(f) === 0) { f.sprint = false; f.state = { t: 'slide', frame: 0 }; break; }
        // Down with Catch already held is the dirt kick, not a stance change. Otherwise remember what it changed,
        // so a dirt kick a moment later (Down, then Catch) can put it back.
        if (!(rules?.dirtKick && intent.catch)) { f.undoTick = tick; f.undoStance = f.stance; f.undoCrouch = f.crouching; changeStance(f, -1, rules?.stanceFrames ?? 0); }
      }

      const dx = foe ? foe.pos.x - f.pos.x : 0;
      const engaged = foe !== null && Math.abs(dx) <= ENGAGE_RANGE;
      if (engaged && dx !== 0) f.facing = dx > 0 ? 1 : -1;
      else if (!engaged && intent.moveX !== 0 && f.buffer?.action !== 'throw') f.facing = intent.moveX > 0 ? 1 : -1;   // Catch + Back throws, it doesn't turn you

      const mx = Math.max(-1, Math.min(1, intent.moveX));
      // Sprint: double-tap forward; held forward keeps it going.
      const fwd = mx * f.facing > 0.5, wasFwd = prev.moveX * f.facing > 0.5;
      if (fwd && !wasFwd) { if (tick - f.lastFwd <= SPRINT.window && legsOut(f) === 0) f.sprint = true; f.lastFwd = tick; }
      if (!fwd) f.sprint = false;
      // Back-step: double-tap back while facing an opponent in range.
      const back = engaged && mx * f.facing < -0.5, wasBack = prev.moveX * f.facing < -0.5;
      if (back && !wasBack) {
        if (tick - f.lastBack <= SPRINT.window && f.stanceT === 0 && legsOut(f) === 0) { f.state = { t: 'backstep', frame: 0 }; f.lastBack = -999; break; }
        f.lastBack = tick;
      }
      const speed = f.sprint ? Math.max(moveSpeed(f, engaged), f.weapon.runSpeed * SPRINT.speedMul) : moveSpeed(f, engaged);
      f.pos.x += mx * speed / TICK_RATE;

      if (f.buffer && tryAction(f, f.buffer.action, tick, rules, behind)) f.buffer = null;
      break;
    }
    case 'attack': {
      const m = s.move;
      // Charging: the button has been held since the press; the swing waits at the top of its windup.
      if (s.held && !(m.kind === 'normal' ? intent.attackNormal : intent.attackReverse)) s.held = false;
      if (rules?.chargedCuts && s.held && s.frame >= chargePoint(m, rules) && (s.charge ?? 0) < CHARGE.max) {
        s.charge = (s.charge ?? 0) + 1;
        s.startTick++;                  // for clash timing the swing starts when it's released
        break;
      }
      const rate = attackRate(f);
      const lungeFrames = m.startup + m.active;
      if (s.frame < lungeFrames) f.pos.x += f.facing * (m.lunge / lungeFrames) * rate;
      s.frame += rate;
      if (s.frame >= m.startup + m.active + m.recovery) f.state = { t: 'idle' };
      break;
    }
    case 'dodge': {
      s.frame += 1;
      const u = s.frame / DODGE_FRAMES;
      f.pos.z = u < 1 ? DODGE_DEPTH * 4 * u * (1 - u) : 0;   // parabola out and back: no trig in the sim
      // Roll: along your facing too, fastest at the deepest point (6u(1-u) sums to 1 over the sidestep).
      if (s.roll && s.frame <= DODGE_FRAMES) f.pos.x += f.facing * ROLL.dist * 6 * u * (1 - u) / DODGE_FRAMES;
      // Back on the line, then a short recovery (skipped after a perfect dodge).
      if (s.frame >= DODGE_FRAMES + (s.evaded ? 0 : rules?.dodgeRecovery ?? 0)) { f.pos.z = 0; f.state = { t: 'idle' }; }
      break;
    }
    case 'backstep': {
      // Fastest at the start, easing out: frame k moves (move - k) / (1 + 2 + ... + move) of the distance.
      if (s.frame < BACKSTEP.move) f.pos.x -= f.facing * BACKSTEP.dist * (BACKSTEP.move - s.frame) * 2 / (BACKSTEP.move * (BACKSTEP.move + 1));
      s.frame += 1;
      if (s.frame >= BACKSTEP.move + BACKSTEP.recovery) f.state = { t: 'idle' };
      break;
    }
    case 'catch':
      if (s.brace) {
        // Braced: blocks at its height while Catch is held; a slow walk; letting go costs a short recovery.
        if (!intent.catch) { s.brace = false; s.frame = CATCH.startup + CATCH.active + CATCH.recovery - BRACE.release; break; }
        const dx = foe ? foe.pos.x - f.pos.x : 0;
        f.pos.x += Math.max(-1, Math.min(1, intent.moveX)) * moveSpeed(f, foe !== null && Math.abs(dx) <= ENGAGE_RANGE) * BRACE.walkMul / TICK_RATE;
        break;
      }
      s.frame += 1;
      // Still held when the catch's live frames end: brace instead of recovering (a press too early just blocks).
      if (rules?.holdBlock && intent.catch && s.frame === CATCH.startup + CATCH.active) { s.brace = true; break; }
      if (s.frame >= CATCH.startup + CATCH.active + CATCH.recovery) f.state = { t: 'idle' };
      break;
    case 'pickup':
      s.frame += 1;
      if (s.frame >= PICKUP.total) f.state = { t: 'idle' };
      break;
    case 'shove':
      s.frame += 1;
      if (s.frame >= SHOVE.startup + SHOVE.active + (s.dirt ? DIRT.recovery : SHOVE.recovery)) f.state = { t: 'idle' };
      break;
    case 'throw': {
      // The blade leaves the hand on frame `startup` (throws.ts); the katana's throw is read from
      // the sword, which is gone by then, so its numbers come from the thrower's own sword.
      const td = throwDef(f, s.kind);
      s.frame += 1;
      if (!td || s.frame >= td.startup + td.recovery) f.state = { t: 'idle' };
      break;
    }
    case 'kick': {
      s.frame += 1;
      if (s.land === undefined) {
        if (!s.hit) { f.pos.x += f.facing * KICK.speed / TICK_RATE; f.vy = -KICK.drop + GRAVITY / TICK_RATE; }   // a straight diagonal (gravity below takes its tick back off)
        if (f.pos.y <= 0 && f.vy <= 0) s.land = 0;
      } else if (++s.land >= (s.hit ? KICK.hitRecovery : KICK.whiffRecovery)) f.state = { t: 'idle' };
      break;
    }
    case 'slide': {
      // Slide cut (Ruleset.slideCut): a cut pressed while still sliding comes out at once as the low sweep;
      // what's left of the slide carries on as a push, so the cut travels.
      const cut = f.buffer && (f.buffer.action === 'normal' || f.buffer.action === 'reverse') ? f.buffer.action : null;
      if (rules?.slideCut && cut && s.frame < SLIDE.move && !f.disarmed) {
        let left = 0;
        for (let k = s.frame; k < SLIDE.move; k++) left += SLIDE.dist * (SLIDE.move - k) * 2 / (SLIDE.move * (SLIDE.move + 1));
        f.stance = f.stanceFrom = 'low'; f.crouching = true; f.buffer = null;
        if (startAttack(f, 'normal', tick)) { if (f.state.t === 'attack') f.state.held = false; f.push += f.facing * left; break; }
      }
      // Fastest at the start, easing out (like the back-step), then get up into a low crouch.
      if (s.frame < SLIDE.move) f.pos.x += f.facing * SLIDE.dist * (SLIDE.move - s.frame) * 2 / (SLIDE.move * (SLIDE.move + 1));
      s.frame += 1;
      if (s.frame >= SLIDE.move + SLIDE.recovery) { f.state = { t: 'idle' }; f.stance = 'low'; f.crouching = true; }
      break;
    }
    case 'lock':
      s.frame += 1;
      f.buffer = null;                                  // mashing must not queue a cut for afterwards
      break;
    case 'stagger': {
      s.frame += 1;
      if (s.frame >= s.duration) f.state = { t: 'idle' };
      break;
    }
    case 'dead':
      break;
  }

  // Gravity applies in every state (a fighter killed mid-jump still falls).
  if (!grounded(f)) {
    f.vy -= GRAVITY / TICK_RATE;
    f.pos.y += f.vy / TICK_RATE;
    if (f.pos.y <= 0) { f.pos.y = 0; f.vy = 0; }
  }

  if (f.buffer && f.stanceT <= 0 && --f.buffer.ttl <= 0) f.buffer = null;   // a press made mid-change waits for it
}

import { HUMAN_BODY } from './body';
import type { AttackKind, Intent, MoveDef, Seg, Stance, Vec3, WeaponDef, Zone } from './types';
import { NO_INTENT, STANCES, ZONES, v3 } from './types';

export const TICK_RATE = 60;

export type FState =
  | { t: 'idle' }
  // startTick: world tick the swing began. Used to decide who attacked first in a clash.
  | { t: 'attack'; move: MoveDef; frame: number; startTick: number; hasHit: boolean }
  | { t: 'stagger'; frame: number; duration: number }
  | { t: 'dead' };

export interface Fighter {
  id: 0 | 1;
  weapon: WeaponDef;
  pos: Vec3;
  yaw: number;                         // radians; forward = (sin yaw, cos yaw) on the xz plane
  stance: Stance;
  crouching: boolean;
  state: FState;
  wounds: Record<Zone, number>;
  disarmed: boolean;
  prev: Intent;                        // last tick's intent, for edge detection
  lastBlade: Seg | null;               // live blade at the end of last tick, for swept hit tests
}

export function createFighter(id: 0 | 1, weapon: WeaponDef, x: number, z: number): Fighter {
  const wounds = {} as Record<Zone, number>;
  for (const zone of ZONES) wounds[zone] = 0;
  return {
    id, weapon, pos: v3(x, 0, z), yaw: 0, stance: 'mid', crouching: false,
    state: { t: 'idle' }, wounds, disarmed: false, prev: NO_INTENT, lastBlade: null,
  };
}

export const forward = (yaw: number) => ({ x: Math.sin(yaw), z: Math.cos(yaw) });
export const right = (yaw: number) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });

export function zoneDisabled(f: Fighter, zone: Zone): boolean {
  return f.wounds[zone] >= HUMAN_BODY[zone].limit;
}

function attackRate(f: Fighter): number {
  let r = 1;
  for (const z of ZONES) if (zoneDisabled(f, z) && HUMAN_BODY[z].effect === 'weakenAttack') r *= 0.75;
  return r;
}

function moveSpeed(f: Fighter): number {
  let s = f.weapon.walkSpeed * (f.crouching ? f.weapon.crouchSpeedMul : 1);
  for (const z of ZONES) if (zoneDisabled(f, z) && HUMAN_BODY[z].effect === 'slow') s *= 0.5;
  return s;
}

/** Lock-on: turn to face the opponent. The world calls this for both fighters before either moves. */
export function faceFoe(f: Fighter, foe: Fighter): void {
  if (f.state.t === 'dead') return;
  f.yaw = Math.atan2(foe.pos.x - f.pos.x, foe.pos.z - f.pos.z);
}

export function startAttack(f: Fighter, kind: AttackKind, tick: number): boolean {
  const move = f.weapon.moves.find((m) => m.stance === f.stance && m.kind === kind);
  if (!move) return false;
  f.state = { t: 'attack', move, frame: 0, startTick: tick, hasHit: false };
  return true;
}

export function stepFighter(f: Fighter, intent: Intent, tick: number): void {
  const prev = f.prev;
  f.prev = intent;
  if (f.state.t === 'dead') return;

  const fwd = forward(f.yaw);
  const rgt = right(f.yaw);
  const s = f.state;

  switch (s.t) {
    case 'idle': {
      if (intent.stanceCycle && !prev.stanceCycle) {
        f.stance = STANCES[(STANCES.indexOf(f.stance) + 1) % STANCES.length]!;
      }
      f.crouching = intent.crouch;

      let mx = intent.moveX, mz = intent.moveZ;
      const len = Math.hypot(mx, mz);
      if (len > 1) { mx /= len; mz /= len; }
      const sp = moveSpeed(f) / TICK_RATE;
      f.pos.x += (rgt.x * mx + fwd.x * mz) * sp;
      f.pos.z += (rgt.z * mx + fwd.z * mz) * sp;

      if (!f.disarmed) {
        if (intent.attackNormal && !prev.attackNormal) startAttack(f, 'normal', tick);
        else if (intent.attackReverse && !prev.attackReverse) startAttack(f, 'reverse', tick);
      }
      break;
    }
    case 'attack': {
      const m = s.move;
      const rate = attackRate(f);
      const lungeFrames = m.startup + m.active;
      if (s.frame < lungeFrames) {
        const step = (m.lunge / lungeFrames) * rate;
        f.pos.x += fwd.x * step;
        f.pos.z += fwd.z * step;
      }
      s.frame += rate;
      if (s.frame >= m.startup + m.active + m.recovery) f.state = { t: 'idle' };
      break;
    }
    case 'stagger': {
      s.frame += 1;
      if (s.frame >= s.duration) f.state = { t: 'idle' };
      break;
    }
  }
}

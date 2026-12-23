import type { Fighter, FState } from './fighter';
import type { World } from './world';

/**
 * Fast copies of the world for rollback netcode: save a frame, restore it later, re-simulate.
 * Static data (weapons, moves, rules) is shared by reference; everything that changes is copied.
 */

function cloneState(s: FState): FState {
  return s.t === 'attack' ? { ...s, cut: s.cut ? [...s.cut] : undefined } : { ...s };
}

function cloneFighter(f: Fighter): Fighter {
  return {
    ...f,
    pos: { ...f.pos },
    state: cloneState(f.state),
    wounds: { ...f.wounds },
    buffer: f.buffer ? { ...f.buffer } : null,
    // prev (Intent), lastBlade and lastClashBlade are replaced, never mutated, so sharing is safe.
  };
}

export function cloneWorld(w: World): World {
  return { ...w, fighters: w.fighters.map(cloneFighter), events: [...w.events] };
}

/**
 * 32-bit FNV-1a hash of everything that matters in the world. Peers compare these to detect a
 * desync (both sides should compute exactly the same number for the same frame).
 */
export function hashWorld(w: World): number {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    // Hash the exact bits of each number, so 0.1 + 0.2 differences can't hide.
    const buf = new Float64Array([n]);
    const bytes = new Uint8Array(buf.buffer);
    for (let i = 0; i < 8; i++) { h ^= bytes[i]!; h = Math.imul(h, 0x01000193); }
  };
  mix(w.tick);
  mix(w.stage ? w.stage.id.length * 31 + w.stage.id.charCodeAt(0) : 0);
  mix(w.tug?.runner ?? -2);
  mix(w.drops.length); for (const d of w.drops) { mix(d.x); mix(d.owner); }
  mix(w.projectiles.length); for (const p of w.projectiles) { mix(p.id); mix(p.x); mix(p.y); mix(p.travelled); }
  for (const f of w.fighters) {
    mix(f.pos.x); mix(f.pos.y); mix(f.pos.z); mix(f.vy); mix(f.facing); mix(f.target); mix(f.hitstop); mix(f.push); mix(f.sprint ? 1 : 0); mix(f.lastFwd); mix(f.lastBack); mix(f.upHold); mix(f.undoTick); mix(['low', 'mid', 'high'].indexOf(f.undoStance)); mix(f.undoCrouch ? 1 : 0); mix(f.stanceT); mix(f.stanceDur); mix(['low', 'mid', 'high'].indexOf(f.stanceFrom));
    mix(['idle', 'attack', 'dodge', 'stagger', 'dead', 'catch', 'shove', 'pickup', 'backstep', 'throw', 'kick', 'slide', 'lock'].indexOf(f.state.t)); mix(f.sidearm ? 1 : 0); mix(f.hp); mix(f.blind); mix(f.dying); mix(f.sheathed ? 1 : 0); mix(f.state.t === 'attack' ? f.state.move.startup : 0); mix(f.state.t === 'shove' && f.state.dirt ? 1 : 0); mix(f.weapon.lethal === false ? 1 : 0);
    if (f.state.t === 'attack' || f.state.t === 'dodge' || f.state.t === 'stagger' || f.state.t === 'catch' || f.state.t === 'shove' || f.state.t === 'pickup' || f.state.t === 'backstep' || f.state.t === 'throw' || f.state.t === 'kick' || f.state.t === 'slide' || f.state.t === 'lock') mix(f.state.frame);
    if (f.state.t === 'lock') { mix(f.state.with); mix(f.state.bal); }
    if (f.state.t === 'kick') { mix(f.state.hit ? 13 : 0); mix(f.state.land ?? -1); }
    if (f.state.t === 'attack') { mix(f.state.charge ?? 0); mix(f.state.held ? 1 : 0); }
    if (f.state.t === 'dodge' && f.state.evaded) mix(7);
    if (f.state.t === 'dodge' && f.state.roll) mix(17);
    if (f.state.t === 'shove' && f.state.landed) mix(11);
    mix(['low', 'mid', 'high'].indexOf(f.stance)); mix(f.crouching ? 1 : 0); mix(f.disarmed ? 1 : 0);
    for (const v of Object.values(f.wounds)) mix(v);
  }
  return h >>> 0;
}

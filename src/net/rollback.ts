import type { Intent } from '../sim/types';
import { NO_INTENT } from '../sim/types';

/**
 * Rollback netcode for 2-4 players (GGPO-style), independent of the transport and the game.
 *
 * The idea: never wait for the network. Each frame we simulate immediately, using the remote
 * player's last known input as a guess. When their real input for an earlier frame arrives and
 * it differs from the guess, we rewind to the saved state from that frame and re-simulate up to
 * now with the corrected inputs. Because the sim is deterministic, both machines end up with
 * exactly the same world; the only visible artefact of lag is a small correction ("pop").
 *
 * A little input delay (a couple of frames) hides most corrections; maxRollback caps how far we
 * rewind, and if the other side falls further behind than that we briefly wait for them.
 */

export interface RollbackGame<S> {
  save(): S;
  load(s: S): void;
  step(inputs: Intent[]): void;     // inputs[slot]
  hash(): number;
}

/** Compact wire format: one small integer per input. */
export function packIntent(i: Intent): number {
  const ax = (v: number) => (v > 0.5 ? 2 : v < -0.5 ? 1 : 0);
  return ax(i.moveX) | (ax(i.moveY) << 2) | (+i.attackNormal << 4) | (+i.attackReverse << 5) | (+i.jump << 6) | (+i.dodge << 7) | (+i.catch << 8) | (+!!i.throw << 9);
}
export function unpackIntent(n: number): Intent {
  const ax = (v: number) => (v === 2 ? 1 : v === 1 ? -1 : 0);
  return {
    moveX: ax(n & 3), moveY: ax((n >> 2) & 3),
    attackNormal: !!(n & 16), attackReverse: !!(n & 32), jump: !!(n & 64), dodge: !!(n & 128), catch: !!(n & 256), throw: !!(n & 512),
  };
}

export type NetMsg =
  /** Slot s's inputs for frames [start, start + inputs.length), plus its frame, and per slot: the newest
   *  frame it has every input up to (acks) and how far ahead of that slot it thinks it is (advs). */
  | { t: 'in'; s: number; start: number; inputs: number[]; frame: number; acks: number[]; advs: number[] }
  | { t: 'hash'; s: number; frame: number; hash: number };

export interface RollbackStats {
  frame: number; rollbacks: number; maxRollbackSeen: number; stalls: number;
  remoteFrame: number; advantage: number; desync: number | null;
}

/** What we know about one other player. */
interface Remote {
  inputs: Map<number, number>;   // their confirmed inputs by frame
  last: number;                  // packed input of their newest confirmed frame: the prediction
  confirmedUpTo: number;         // all their inputs <= this are known
  ack: number;                   // newest of my frames they have received
  frame: number;                 // the newest frame they told us they're on
  adv: number;                   // how far ahead of me they think they are
  hashes: Map<number, number>;
}

/**
 * One player's side of a 2-4 player rollback session. Every message goes to every other player
 * (in a party the host relays them); `players` and `slot` must match on every machine.
 */
export class RollbackSession<S> {
  frame = 0;                                     // next frame to simulate
  readonly stats: RollbackStats = { frame: 0, rollbacks: 0, maxRollbackSeen: 0, stalls: 0, remoteFrame: 0, advantage: 0, desync: null };

  private local = new Map<number, number>();     // my inputs by frame (already delayed)
  private remotes = new Map<number, Remote>();   // by slot
  private used = new Map<number, number[]>();    // the inputs we actually simulated each frame with (by slot)
  private snapshots = new Map<number, S>();      // state *before* simulating frame f
  private localHashes = new Map<number, number>();
  private ticks = 0;
  private nextHash = 60;
  private nextConfirm = 0;
  /** Called once per frame, in order, when every player's input for it is final (packed, by slot):
   *  what a replay records. Predicted inputs never reach it. */
  onConfirmed: ((frame: number, inputs: number[]) => void) | null = null;

  constructor(
    private game: RollbackGame<S>,
    readonly slot: number,
    private send: (m: NetMsg) => void,
    readonly inputDelay = 2,
    readonly maxRollback = 10,
    /** Called after every simulated frame. resim = re-running a frame during a rollback. */
    private onStep: (frame: number, resim: boolean) => void = () => {},
    readonly players = 2,
  ) {
    for (let s = 0; s < players; s++) if (s !== slot) this.remotes.set(s, { inputs: new Map(), last: 0, confirmedUpTo: -1, ack: -1, frame: 0, adv: 0, hashes: new Map() });
  }

  /** Every frame up to this has all players' inputs. */
  private get confirmedUpTo(): number { let c = Infinity; for (const r of this.remotes.values()) c = Math.min(c, r.confirmedUpTo); return c === Infinity ? this.frame - 1 : c; }

  /** Feed a message from another player. */
  receive(m: NetMsg): void {
    const r = this.remotes.get(m.s);
    if (!r) return;
    if (m.t === 'hash') { r.hashes.set(m.frame, m.hash); this.checkHashes(); return; }
    r.frame = Math.max(r.frame, m.frame);
    r.ack = Math.max(r.ack, m.acks[this.slot] ?? -1);
    r.adv = m.advs[this.slot] ?? 0;
    this.stats.remoteFrame = Math.min(...[...this.remotes.values()].map((x) => x.frame));
    let earliestWrong = Infinity;
    m.inputs.forEach((packed, k) => {
      const f = m.start + k;
      if (r.inputs.has(f)) return;
      r.inputs.set(f, packed);
      const used = this.used.get(f);
      if (used && used[m.s] !== packed) earliestWrong = Math.min(earliestWrong, f);
    });
    while (r.inputs.has(r.confirmedUpTo + 1)) r.confirmedUpTo++;
    if (r.inputs.has(r.confirmedUpTo)) r.last = r.inputs.get(r.confirmedUpTo)!;
    if (earliestWrong < this.frame) this.rollbackTo(earliestWrong);
    this.emitConfirmed();
  }

  private inputsOf(f: number): number[] {
    const out: number[] = [];
    for (let s = 0; s < this.players; s++) out.push(s === this.slot ? this.local.get(f) ?? 0 : this.remotes.get(s)!.inputs.get(f) ?? 0);
    return out;
  }

  private emitConfirmed(): void {
    if (!this.onConfirmed) return;
    const c = this.confirmedUpTo;
    for (; this.nextConfirm <= c && this.nextConfirm < this.frame; this.nextConfirm++) this.onConfirmed(this.nextConfirm, this.inputsOf(this.nextConfirm));
  }

  /**
   * Advance one frame with this tick's local input (call at 60 Hz).
   * Returns false if we had to wait for another player this tick.
   */
  tick(input: Intent): boolean {
    this.ticks++;
    const target = this.frame + this.inputDelay;
    if (!this.local.has(target)) this.local.set(target, packIntent(input));
    this.flush();

    // Too far ahead of what we've heard from someone: wait instead of guessing further.
    if (this.frame - (this.confirmedUpTo + 1) >= this.maxRollback) { this.stats.stalls++; return false; }
    // Time sync (GGPO-style), against each other player: both sides measure how far ahead they seem;
    // latency inflates both equally, so half the difference is the real lead. Ahead of anyone: idle now and then.
    let lead = 0, adv = -Infinity;
    for (const r of this.remotes.values()) { const a = this.frame - r.frame; adv = Math.max(adv, a); lead = Math.max(lead, (a - r.adv) / 2); }
    this.stats.advantage = adv === -Infinity ? 0 : adv;
    if (lead >= 1.5 && this.ticks % 3 === 0) { this.stats.stalls++; return false; }

    this.simulate(this.frame, false);
    this.frame++;
    this.stats.frame = this.frame;
    this.hashConfirmed();
    this.emitConfirmed();
    this.prune();
    return true;
  }

  private simulate(f: number, resim: boolean): void {
    this.snapshots.set(f, this.game.save());
    const packed: number[] = [];
    for (let s = 0; s < this.players; s++) {
      if (s === this.slot) { packed.push(this.local.get(f) ?? 0); continue; }
      const r = this.remotes.get(s)!;
      packed.push(r.inputs.get(f) ?? r.last);       // prediction: they keep doing what they did
    }
    this.used.set(f, packed);
    this.game.step(packed.map(unpackIntent));
    this.onStep(f, resim);
  }

  private rollbackTo(f: number): void {
    const snap = this.snapshots.get(f);
    if (!snap) return;                    // too old to fix; the hash check will flag it
    this.stats.rollbacks++;
    this.stats.maxRollbackSeen = Math.max(this.stats.maxRollbackSeen, this.frame - f);
    this.game.load(snap);
    for (let g = f; g < this.frame; g++) this.simulate(g, true);
  }

  /** Hash the state after each 60th frame once its inputs are all confirmed, and swap with the others. */
  private hashConfirmed(): void {
    while (this.nextHash <= this.confirmedUpTo && this.snapshots.has(this.nextHash + 1)) {
      this.recordHash(this.nextHash);
      this.nextHash += 60;
    }
  }

  private recordHash(f: number): void {
    const snap = this.snapshots.get(f + 1);       // state before frame f+1 = state after frame f
    if (snap === undefined) return;
    const current = this.game.save();
    this.game.load(snap);
    const h = this.game.hash();
    this.game.load(current);
    this.localHashes.set(f, h);
    this.send({ t: 'hash', s: this.slot, frame: f, hash: h });
    this.checkHashes();
  }

  private checkHashes(): void {
    for (const r of this.remotes.values()) for (const [f, h] of r.hashes) {
      const mine = this.localHashes.get(f);
      if (mine === undefined) continue;
      if (mine !== h && this.stats.desync === null) this.stats.desync = f;
      r.hashes.delete(f);
    }
  }

  /** Send every local input someone hasn't acknowledged yet (redundancy covers packet loss). */
  private flush(): void {
    let ack = Infinity;
    for (const r of this.remotes.values()) ack = Math.min(ack, r.ack);
    if (ack === Infinity) ack = this.frame;
    const start = Math.max(ack + 1, this.frame + this.inputDelay - 40, 0);
    const inputs: number[] = [];
    for (let f = start; this.local.has(f) || f < this.inputDelay; f++) inputs.push(this.local.get(f) ?? 0);
    const acks: number[] = [], advs: number[] = [];
    for (let s = 0; s < this.players; s++) {
      const r = this.remotes.get(s);
      acks.push(r ? r.confirmedUpTo : -1);
      advs.push(r ? this.frame - r.frame : 0);
    }
    this.send({ t: 'in', s: this.slot, start, inputs, frame: this.frame, acks, advs });
  }

  private prune(): void {
    const keepFrom = Math.min(this.frame - this.maxRollback - 2, this.confirmedUpTo - 1, this.nextHash);
    for (const m of [this.snapshots, this.used] as Map<number, unknown>[]) for (const k of m.keys()) if (k < keepFrom) m.delete(k);
    let ack = Infinity;
    for (const r of this.remotes.values()) ack = Math.min(ack, r.ack);
    for (const k of this.local.keys()) if (k < Math.min(keepFrom, ack)) this.local.delete(k);
    for (const r of this.remotes.values()) for (const k of r.inputs.keys()) if (k < keepFrom) r.inputs.delete(k);
    for (const k of this.localHashes.keys()) if (k < this.nextHash - 600) this.localHashes.delete(k);
  }
}

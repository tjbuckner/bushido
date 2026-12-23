import type { Intent } from '../sim/types';
import { NO_INTENT } from '../sim/types';

/**
 * Rollback netcode for two players (GGPO-style), independent of the transport and the game.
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
  /** Inputs for frames [start, start + inputs.length), plus the sender's frame and what it has received. */
  | { t: 'in'; start: number; inputs: number[]; frame: number; ack: number; adv: number }
  | { t: 'hash'; frame: number; hash: number };

export interface RollbackStats {
  frame: number; rollbacks: number; maxRollbackSeen: number; stalls: number;
  remoteFrame: number; advantage: number; desync: number | null;
}

export class RollbackSession<S> {
  frame = 0;                                     // next frame to simulate
  readonly stats: RollbackStats = { frame: 0, rollbacks: 0, maxRollbackSeen: 0, stalls: 0, remoteFrame: 0, advantage: 0, desync: null };

  private local = new Map<number, number>();     // my inputs by frame (already delayed)
  private remote = new Map<number, number>();    // confirmed remote inputs by frame
  private used = new Map<number, number>();      // the remote input we actually simulated with
  private snapshots = new Map<number, S>();      // state *before* simulating frame f
  private lastRemote = 0;                        // packed input of the newest confirmed remote frame
  private confirmedUpTo = -1;                    // all remote inputs < this+1 are known
  private remoteAck = -1;                        // newest of my frames the remote has received
  private localHashes = new Map<number, number>();
  private remoteHashes = new Map<number, number>();
  private ticks = 0;
  private remoteAdv = 0;
  private nextHash = 60;
  private nextConfirm = 0;
  /** Called once per frame, in order, when both players' inputs for it are final (packed, by slot):
   *  what a replay records. Predicted inputs never reach it. */
  onConfirmed: ((frame: number, inputs: [number, number]) => void) | null = null;

  constructor(
    private game: RollbackGame<S>,
    readonly slot: 0 | 1,
    private send: (m: NetMsg) => void,
    readonly inputDelay = 2,
    readonly maxRollback = 10,
    /** Called after every simulated frame. resim = re-running a frame during a rollback. */
    private onStep: (frame: number, resim: boolean) => void = () => {},
  ) {}

  /** Feed a message from the other player. */
  receive(m: NetMsg): void {
    if (m.t === 'hash') { this.remoteHashes.set(m.frame, m.hash); this.checkHashes(); return; }
    this.stats.remoteFrame = Math.max(this.stats.remoteFrame, m.frame);
    this.remoteAck = Math.max(this.remoteAck, m.ack);
    this.remoteAdv = m.adv;
    let earliestWrong = Infinity;
    m.inputs.forEach((packed, k) => {
      const f = m.start + k;
      if (this.remote.has(f)) return;
      this.remote.set(f, packed);
      const used = this.used.get(f);
      if (used !== undefined && used !== packed) earliestWrong = Math.min(earliestWrong, f);
    });
    while (this.remote.has(this.confirmedUpTo + 1)) this.confirmedUpTo++;
    if (this.remote.has(this.confirmedUpTo)) this.lastRemote = this.remote.get(this.confirmedUpTo)!;
    if (earliestWrong < this.frame) this.rollbackTo(earliestWrong);
    this.emitConfirmed();
  }

  private emitConfirmed(): void {
    if (!this.onConfirmed) return;
    for (; this.nextConfirm <= this.confirmedUpTo && this.nextConfirm < this.frame; this.nextConfirm++) {
      const f = this.nextConfirm, mine = this.local.get(f) ?? 0, theirs = this.remote.get(f) ?? 0;
      this.onConfirmed(f, this.slot === 0 ? [mine, theirs] : [theirs, mine]);
    }
  }

  /**
   * Advance one frame with this tick's local input (call at 60 Hz).
   * Returns false if we had to wait for the other player this tick.
   */
  tick(input: Intent): boolean {
    this.ticks++;
    const target = this.frame + this.inputDelay;
    if (!this.local.has(target)) this.local.set(target, packIntent(input));
    this.flush();

    // Too far ahead of what we've heard from them: wait instead of guessing further.
    if (this.frame - (this.confirmedUpTo + 1) >= this.maxRollback) { this.stats.stalls++; return false; }
    // Time sync (GGPO-style): both sides measure how far ahead they seem; latency inflates both
    // equally, so half the difference is the real lead. The side that's ahead idles now and then.
    this.stats.advantage = this.frame - this.stats.remoteFrame;
    if ((this.stats.advantage - this.remoteAdv) / 2 >= 1.5 && this.ticks % 3 === 0) { this.stats.stalls++; return false; }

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
    const mine = this.local.get(f) ?? 0;
    const theirs = this.remote.get(f) ?? this.lastRemote;    // prediction: they keep doing what they did
    this.used.set(f, theirs);
    const inputs: Intent[] = [NO_INTENT, NO_INTENT];
    inputs[this.slot] = unpackIntent(mine);
    inputs[1 - this.slot] = unpackIntent(theirs);
    this.game.step(inputs);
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

  /** Hash the state after each 60th frame once its inputs are all confirmed, and swap with the peer. */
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
    this.send({ t: 'hash', frame: f, hash: h });
    this.checkHashes();
  }

  private checkHashes(): void {
    for (const [f, h] of this.remoteHashes) {
      const mine = this.localHashes.get(f);
      if (mine !== undefined) {
        if (mine !== h && this.stats.desync === null) this.stats.desync = f;
        this.remoteHashes.delete(f);
        this.localHashes.delete(f);
      }
    }
  }

  /** Send every local input the remote hasn't acknowledged yet (redundancy covers packet loss). */
  private flush(): void {
    const start = Math.max(this.remoteAck + 1, this.frame + this.inputDelay - 40, 0);
    const inputs: number[] = [];
    for (let f = start; this.local.has(f) || f < this.inputDelay; f++) inputs.push(this.local.get(f) ?? 0);
    this.send({ t: 'in', start, inputs, frame: this.frame, ack: this.confirmedUpTo, adv: this.frame - this.stats.remoteFrame });
  }

  private prune(): void {
    const keepFrom = Math.min(this.frame - this.maxRollback - 2, this.confirmedUpTo - 1, this.nextHash);
    for (const m of [this.snapshots, this.used] as Map<number, unknown>[]) for (const k of m.keys()) if (k < keepFrom) m.delete(k);
    for (const k of this.local.keys()) if (k < Math.min(keepFrom, this.remoteAck)) this.local.delete(k);
    for (const k of this.remote.keys()) if (k < keepFrom) this.remote.delete(k);
  }
}

/**
 * Replays: the sim is deterministic, so a match is its setup (sides, seed, rules) plus the humans'
 * inputs, one per tick. Bots live inside Match and re-think the same way from the same seed, so
 * they need nothing recorded. Playback builds the same Match and feeds the inputs back.
 *
 * Inputs are stored packed (rollback.ts's packIntent: one small integer per slot per tick); analog
 * stick values that packing would round are kept exactly in `analog`, so local pad play replays
 * bit-for-bit too.
 */
import { Match, type Side, type SideKind, type Structure } from './match';
import { packIntent, unpackIntent } from '../net/rollback';
import { NO_INTENT, type Intent } from '../sim/types';
import type { Ruleset } from '../sim/rules';
import { hashWorld } from '../sim/snapshot';
import type { CharacterLook } from '../render/puppet';

export interface ReplaySide { name: string; look: string; costume: number; control: SideKind }
export interface ReplayData {
  v: 1;
  date: string;
  sides: ReplaySide[];                        // 2, or 3-4 (brawl, 2v2)
  firstTo: number; seed: number; rules: Ruleset; structure: Structure; teamSize?: number; queue?: number;
  teams?: boolean;                            // 2v2 (Match.teams)
  slots: number;                              // human input slots per tick
  inputs: number[];                           // packed, tick-major: inputs[t * slots + slot]
  analog: [number, number, number, number][]; // [tick, slot, moveX, moveY] where packing would round
  hashes: [number, number][];                 // [tick, world hash] every HASH_EVERY ticks, to catch drift
  meta?: { rounds: number[]; stage?: string }; // rounds that ended in a kill; where it was fought
  stage?: string;                             // the stage, for its hazards (Ruleset.hazards); older replays: meta.stage
}
const HASH_EVERY = 300;
const exact = (v: number) => v === 0 || v === 1 || v === -1;

export class ReplayRecorder {
  readonly data: ReplayData;
  private t = 0;
  constructor(m: Match, seed: number, slots = 2) {
    this.data = {
      v: 1, date: new Date().toISOString(),
      sides: m.sides.map((s) => ({ name: s.name, look: s.look.id, costume: s.costume, control: s.control })),
      firstTo: m.firstTo, seed, rules: m.rules, structure: m.structure, stage: m.stage, teamSize: m.teamSize, queue: m.queue, slots, inputs: [], analog: [], hashes: [],
      ...(m.teams ? { teams: true } : {}),
    };
  }
  /** Call with exactly what was passed to Match.step, right after stepping. */
  record(human: Intent[], m: Match): void {
    for (let s = 0; s < this.data.slots; s++) {
      const i = human[s] ?? NO_INTENT;
      this.data.inputs.push(packIntent(i));
      if (!exact(i.moveX) || !exact(i.moveY)) this.data.analog.push([this.t, s, i.moveX, i.moveY]);
    }
    this.t++;
    if (this.t % HASH_EVERY === 0) this.data.hashes.push([this.t, hashWorld(m.world)]);
  }
  /** Online: one confirmed frame's packed inputs (RollbackSession.onConfirmed). No world hashes:
   *  the live world may be ahead of this frame on a prediction. */
  recordPacked(packed: readonly number[]): void {
    for (let s = 0; s < this.data.slots; s++) this.data.inputs.push(packed[s] ?? 0);
    this.t++;
  }
  get ticks(): number { return this.t; }
}

export class ReplayPlayer {
  readonly match: Match;
  private t = 0;
  private analog = new Map<string, [number, number]>();
  private hashes: Map<number, number>;
  /** First tick whose world hash didn't match the recording (-1 = none so far). */
  drift = -1;
  constructor(readonly data: ReplayData, lookOf: (id: string) => CharacterLook) {
    const sides = data.sides.map((s): Side => ({ name: s.name, look: lookOf(s.look), costume: s.costume, control: s.control, wins: 0 }));
    this.match = new Match(sides, data.firstTo, data.seed, data.rules, data.structure, data.stage ?? data.meta?.stage ?? 'dojo', data.teamSize ?? 1, data.queue ?? 0, !!data.teams);
    for (const [t, s, x, y] of data.analog) this.analog.set(`${t}:${s}`, [x, y]);
    this.hashes = new Map(data.hashes);
  }
  get ticks(): number { return this.data.inputs.length / this.data.slots; }
  get tick(): number { return this.t; }
  get done(): boolean { return this.t >= this.ticks; }
  /** The inputs for the next tick (NO_INTENT once the recording ends). */
  inputs(): Intent[] {
    const out: Intent[] = [];
    for (let s = 0; s < this.data.slots; s++) {
      const n = this.data.inputs[this.t * this.data.slots + s];
      if (n === undefined) { out.push(NO_INTENT); continue; }
      const i = unpackIntent(n), a = this.analog.get(`${this.t}:${s}`);
      out.push(a ? { ...i, moveX: a[0], moveY: a[1] } : i);
    }
    return out;
  }
  /** Step the match one tick with the recorded inputs. */
  step(): void {
    this.match.step(this.inputs());
    this.t++;
    const h = this.hashes.get(this.t);
    if (h !== undefined && this.drift < 0 && h !== hashWorld(this.match.world)) this.drift = this.t;
  }
}

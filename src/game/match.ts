import { Bot } from '../bot/bot';
import { KATANA } from '../sim/data/katana';
import type { Intent } from '../sim/types';
import { NO_INTENT } from '../sim/types';
import type { World } from '../sim/world';
import { createDuel, stepWorld } from '../sim/world';
import type { CharacterLook } from '../render/puppet';

/**
 * Round flow for a 1v1 duel: intro -> fight -> outcome (slow-mo kill cam) -> next round, first to
 * N kills. Owns the world and the bots. Knows nothing about rendering or input devices; each tick
 * it is handed the humans' intents. (Online play will drive this same class from network inputs.)
 */

export type SideKind = { kind: 'human'; slot: number } | { kind: 'bot'; level: number };

export interface Side {
  name: string;
  look: CharacterLook;
  costume: number;
  control: SideKind;
  wins: number;
}

export type Phase = 'intro' | 'fight' | 'outcome' | 'over';

export const INTRO_TICKS = 100;
export const OUTCOME_TICKS = 170;
const SLOWMO_TICKS = 80;          // first part of the outcome plays in slow motion

export interface RoundLog { round: number; winner: number; ticks: number; how: string }

export class Match {
  world!: World;
  phase: Phase = 'intro';
  phaseTick = 0;
  round = 0;
  roundTicks = 0;
  lastResult = '';
  readonly log: RoundLog[] = [];
  private bots: (Bot | null)[] = [];
  private fatalZone = '';

  constructor(readonly sides: [Side, Side], readonly firstTo = 5, private seed = 1) {
    this.nextRound();
  }

  nextRound(): void {
    this.round++;
    this.world = createDuel(KATANA, KATANA, 3.2);
    this.bots = this.sides.map((s, i) => (s.control.kind === 'bot' ? new Bot(i, s.control.level, this.seed * 1000 + this.round * 2 + i) : null));
    this.phase = 'intro';
    this.phaseTick = 0;
    this.roundTicks = 0;
  }

  /** Simulation speed multiplier for the current moment (kill cam slow motion). */
  get timeScale(): number {
    return this.phase === 'outcome' && this.phaseTick < SLOWMO_TICKS ? 0.3 : 1;
  }

  /** Advance one tick. `human[slot]` is the intent for each human slot. */
  step(human: Intent[]): void {
    const w = this.world;
    const intents = this.sides.map((s, i) => {
      const bot = this.bots[i];
      const live = bot ? bot.think(w) : human[(s.control as { slot: number }).slot] ?? NO_INTENT;
      return this.phase === 'fight' ? live : NO_INTENT;
    });
    stepWorld(w, intents);
    for (const e of w.events) if (e.type === 'hit' && e.fatal) this.fatalZone = e.zone;
    this.phaseTick++;

    if (this.phase === 'intro' && this.phaseTick >= INTRO_TICKS) { this.phase = 'fight'; this.phaseTick = 0; }
    else if (this.phase === 'fight') {
      this.roundTicks++;
      const dead = w.fighters.map((f) => f.state.t === 'dead');
      if (dead.some(Boolean)) {
        // Give a same-moment trade two more ticks to land before calling it.
        if (this.phaseTick > 0 && !w.events.length) this.decide(dead);
      }
    } else if (this.phase === 'outcome' && this.phaseTick >= OUTCOME_TICKS) {
      if (this.sides.some((s) => s.wins >= this.firstTo)) { this.phase = 'over'; this.phaseTick = 0; }
      else this.nextRound();
    }
  }

  private decide(dead: boolean[]): void {
    const w = this.world;
    let winner = -1;
    if (dead[0] && !dead[1]) winner = 1;
    else if (dead[1] && !dead[0]) winner = 0;
    if (winner >= 0) this.sides[winner]!.wins++;
    const zone = this.fatalZone || '?';
    this.fatalZone = '';
    this.lastResult = winner < 0 ? 'DOUBLE KILL' : `${this.sides[winner]!.name} cuts down ${this.sides[1 - winner]!.name}`;
    this.log.push({ round: this.round, winner, ticks: this.roundTicks, how: winner < 0 ? 'trade' : zone });
    this.phase = 'outcome';
    this.phaseTick = 0;
  }

  rematch(): void {
    for (const s of this.sides) s.wins = 0;
    this.round = 0;
    this.seed++;
    this.nextRound();
  }
}

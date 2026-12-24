import { BOT_STYLE_BY_CHAR, Bot } from '../bot/bot';
import { weaponById } from '../sim/data/weapons';
import type { Intent } from '../sim/types';
import { NO_INTENT } from '../sim/types';
import type { World } from '../sim/world';
import { createDuel, createWorld, stepWorld } from '../sim/world';
import { STAGE_HAZARDS } from '../sim/data/stages';
import { createFighter } from '../sim/fighter';
import { cloneWorld } from '../sim/snapshot';
import { DEFAULT_RULES } from '../sim/rules';
import type { Ruleset } from '../sim/rules';
import type { Zone } from '../sim/types';
import type { CharacterLook } from '../render/puppet';
import { IAI_RULES, cloneIai, iaiIntents, iaiRound, reactionMs } from './iai';
import type { IaiState } from './iai';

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

/** Round intro: both fighters bow (presentation), then a 3-2-1 count; fighting starts at 0. */
export const INTRO = { bow: 80, count: 30 } as const;
export const INTRO_TICKS = INTRO.bow + 3 * INTRO.count;
/** The count showing at an intro tick: 3, 2, 1, or 0 while still bowing. */
export const countdownAt = (tick: number): number => (tick < INTRO.bow ? 0 : 3 - Math.floor((tick - INTRO.bow) / INTRO.count));
export const OUTCOME_TICKS = 300;   // slow motion, then long enough for the winner's victory emote (chiburi + noto) to finish
const SLOWMO_TICKS = 80;          // first part of the outcome plays in slow motion

/**
 * Match structures. 'duel': rounds, first to N kills (Bushido Blade). 'tug': Nidhogg's tug of war.
 * A kill gives the killer right of way: they run for their end of the map while the victim respawns
 * ahead of them to block. Leaving the screen at your end moves the fight one screen along; leave
 * the last screen and you win. Killing the runner steals right of way.
 */
export type Structure = 'duel' | 'tug' | 'iai';   // iai: the iaijutsu draw bonus mode (iai.ts)
export const TUG = {
  screens: 2,           // screens on each side of the middle one (5 in all)
  respawn: 90,          // ticks a cut-down fighter stays down
  ahead: 5,             // metres ahead of the runner the defender respawns
  slowmo: 36,           // kill slow motion, short: the run is the reward
  enter: 30,            // ticks of no input after a screen change (covers the wipe)
};

/** One row per round. Bot-vs-bot experiments and the in-game "export log" button both use this. */
export interface RoundLog {
  round: number;
  winner: number;              // side index, -1 = double kill / timeout
  ticks: number;
  how: string;                 // zone of the killing cut, 'trade' or 'timeout'
  hits: Partial<Record<Zone, number>>;   // every landed cut this round, by zone (fatal included)
  clashes: number;               // blade-on-blade while both swing
  perfects: number;
  blocks: number;                // swings stopped by a held guard
  evades: number;                // perfect dodges
  catches: number;               // cuts caught (DOA-style holds)
  shoves: number;                // knockdowns
  throws: number;                // blades thrown (Ruleset.throws)
  throwKills: number;            // kills by a thrown blade
  deflects: number;              // thrown blades guarded, knocked aside or caught
  flicks: number;                // swords knocked away by a stance flick (Ruleset.stanceFlick)
  disarms: number;
  dishonour?: number;            // team that won by a dishonourable kill (Ruleset.bushidoCode), -1 none
  why?: string;                  // 'downed' | 'blinded' | 'bow'
}

export interface MatchSnapshot {
  world: World; phase: Phase; phaseTick: number; round: number; roundSeq: number; roundTicks: number; lastResult: string;
  wins: number[]; log: RoundLog[]; fatalZone: string;
  tug: { screen: number; seq: number; respawnIn: number[]; slow: number; hold: number; winner: number };
  up: number[];
  king: { seat: number[]; line: number[]; wins: number[] } | null;
  iai: IaiState | null;
  broke: boolean[];
  tally: { hits: Partial<Record<Zone, number>>; clashes: number; perfects: number; blocks: number; evades: number; catches: number; shoves: number; throws: number; throwKills: number; deflects: number; flicks: number; disarms: number; dishonour: number; why: string };
}

export class Match {
  world!: World;
  phase: Phase = 'intro';
  phaseTick = 0;
  round = 0;
  /** Bumps on every new round, rematches included (round numbers repeat after a rematch). */
  roundSeq = 0;
  roundTicks = 0;
  lastResult = '';
  readonly log: RoundLog[] = [];
  /** Bushido code: sides that broke the bow (attacked during the intro) this round; they can move and cut while the other still bows. */
  broke: boolean[] = [];
  private bots: (Bot | null)[] = [];
  /** The intents the world was stepped with last tick (bots included). Output only, for kill replays. */
  lastIntents: Intent[] = [];
  private fatalZone = '';
  private tally = { hits: {} as Partial<Record<Zone, number>>, clashes: 0, perfects: 0, blocks: 0, evades: 0, catches: 0, shoves: 0, throws: 0, throwKills: 0, deflects: 0, flicks: 0, disarms: 0, dishonour: -1, why: '' };
  /** Tug of war state. screen: 0 = middle, + toward side 0's end. seq counts screen changes (the
   *  renderer wipes on change). respawnIn: ticks until a downed fighter returns, -1 = up. */
  tug = { screen: 0, seq: 0, respawnIn: [-1, -1], slow: 0, hold: 0, winner: -1 };
  /** Relay (teamSize > 1): which member of each team is fighting (0-based). Teammates share the
   *  side's controller and pass it on: in tug of war the next member takes over each time the
   *  side is cut down; in a duel the team that lost the round sends in its next member. */
  up = [0, 0];
  /** Winner stays on (queue >= 3 players, duel only): seat[i] = the player on side i's controller,
   *  line = who waits, in order; wins per player. The round's loser hands the controller to the
   *  next in line and joins the back; first player to firstTo wins takes the match. */
  king: { seat: number[]; line: number[]; wins: number[] } | null = null;
  /** Game over + a cut press = rematch. Off in a party (the lobby picks what's next); set before the
   *  first step, identically on every peer. */
  rematchOnInput = true;
  /** Iaijutsu draw state for this round (structure 'iai' only). */
  iai: IaiState | null = null;

  /**
   * teams: 2v2 (or 3v3...) fought at the same time: sides alternate team A, team B (side i is on team
   * i % 2, so sides 0 and 1 are the two captains). A round ends when one team is wiped out; every
   * member of the winning team scores it. Off: with 3+ sides it's a brawl, everyone for themselves.
   */
  constructor(readonly sides: Side[], readonly firstTo = 5, public seed = 1, readonly rules: Ruleset = DEFAULT_RULES,
    readonly structure: Structure = 'duel', readonly stage = 'dojo', readonly teamSize = 1, readonly queue = 0, readonly teams = false) {
    if (this.teams && (sides.length < 4 || sides.length % 2 || structure !== 'duel')) this.teams = false;   // teams need 2+ a side, duels only
    if (structure === 'iai') this.rules = { ...rules, ...IAI_RULES };   // its own fixed rules (same for both peers)
    this.resetKing();
    this.nextRound();
  }

  private resetKing(): void {
    this.king = this.queue >= 3 && this.structure === 'duel'
      ? { seat: [0, 1], line: Array.from({ length: this.queue - 2 }, (_, k) => k + 2), wins: Array.from({ length: this.queue }, () => 0) } : null;
    if (this.king) this.sides.forEach((s) => { s.wins = 0; });
  }

  /** Side i's team: i % 2 in a team match, else its own (brawl: everyone for themselves). */
  teamOf(i: number): number { return this.teams ? i % 2 : i; }
  /** The sides on side i's team (just i outside team matches). */
  teammates(i: number): number[] { const t = this.teamOf(i); return this.sides.flatMap((_, k) => (this.teamOf(k) === t ? [k] : [])); }
  /** A team's name for results: its members joined ("Ann & Bo"). */
  teamName(t: number): string { return this.teammates(t).map((k) => this.memberName(k)).join(' & '); }

  /** Who is fighting for side i right now: the side's name, plus the member number in a relay. */
  memberName(i: number, member = this.up[i] ?? 0): string {
    if (this.king) return `P${(this.king.seat[i] ?? 0) + 1}`;
    const n = this.sides[i]?.name ?? '?';
    return this.teamSize > 1 ? `${n}·${member + 1}` : n;
  }
  /** The next member up for side i (relay only). */
  nextUp(i: number): number { return ((this.up[i] ?? 0) + 1) % this.teamSize; }
  private passOn(i: number): void { if (this.teamSize > 1) this.up[i] = this.nextUp(i); }

  /** Side index that has right of way in tug of war, -1 if nobody. */
  get runner(): number { return this.world.tug?.runner ?? -1; }
  /** Which side won the match (once phase is 'over'). */
  /** This round's dishonourable kill (Ruleset.bushidoCode), until the round is logged. */
  get shame(): { by: number; why: string } | null { return this.tally.dishonour >= 0 ? { by: this.tally.dishonour, why: this.tally.why } : null; }
  /** Did this team win any round of the match dishonourably? */
  dishonoured(team: number): boolean { return this.log.some((r) => r.dishonour === team && r.winner === team) || this.shame?.by === team; }
  get matchWinner(): number {
    if (this.structure === 'tug') return this.tug.winner;
    // By team: teammates share their wins, so a team match is won by one team (its captain's index).
    const best = Math.max(...this.sides.map((s) => s.wins));
    const top = [...new Set(this.sides.flatMap((s, i) => (s.wins === best ? [this.teamOf(i)] : [])))];
    return top.length === 1 ? top[0]! : -1;
  }

  nextRound(): void {
    this.broke = this.sides.map(() => false);
    this.round++;
    this.roundSeq++;
    // Brawl (3-4 sides, everyone for themselves): spread evenly across the floor, facing the middle.
    const n = this.sides.length, gap = this.rules.startGap ?? 4.5;
    // Each fighter plays their character's weapon (the look names it; same data on every peer).
    const wpn = (i: number) => weaponById(this.sides[i]!.look.weapon.id);
    this.world = n === 2 ? createDuel(wpn(0), wpn(1), gap, this.rules)
      // Teams: each team on its own half, members one behind the other; who stands in front swaps every round.
      : this.teams ? createWorld(this.sides.map((_, i) => {
        const t = i % 2, per = n / 2, k = (Math.floor(i / 2) + this.round) % per, x = (t === 0 ? -1 : 1) * (gap / 2 + k * 1.4);
        return { weapon: wpn(i), team: t, x, facing: t === 0 ? 1 : -1 };
      }), undefined, this.rules)
      // Starting spots rotate every round: on one line, the middle gets attacked from both sides.
      : createWorld(this.sides.map((_, i) => { const spot = (i + this.round) % n; const x = -gap * 0.75 + (gap * 1.5 * spot) / (n - 1); return { weapon: wpn(i), team: i, x, facing: x <= 0 ? 1 : -1 }; }), undefined, this.rules);
    this.world.stage = STAGE_HAZARDS[this.stage];
    if (this.structure === 'tug') {
      this.world.tug = { runner: -1 };
      this.tug = { screen: 0, seq: this.tug.seq, respawnIn: [-1, -1], slow: 0, hold: 0, winner: -1 };
    }
    this.tally = { hits: {}, clashes: 0, perfects: 0, blocks: 0, evades: 0, catches: 0, shoves: 0, throws: 0, throwKills: 0, deflects: 0, flicks: 0, disarms: 0, dishonour: -1, why: '' };
    this.bots = this.sides.map((s, i) => (s.control.kind === 'bot' ? new Bot(i, s.control.level, this.seed * 1000 + this.round * 2 + i, BOT_STYLE_BY_CHAR[s.look.id]) : null));
    if (this.structure === 'iai') {
      for (const f of this.world.fighters) f.stance = 'low';             // hand on the hilt, ready to draw
      this.iai = iaiRound(this.seed, this.round, this.sides.map((s) => (s.control.kind === 'bot' ? s.control.level : null)));
    } else this.iai = null;
    this.phase = 'intro';
    this.phaseTick = 0;
    this.roundTicks = 0;
  }

  /** Simulation speed multiplier for the current moment (kill cam slow motion). */
  get timeScale(): number {
    if (this.structure === 'tug') return this.tug.slow > 0 ? 0.3 : 1;
    return this.phase === 'outcome' && this.phaseTick < SLOWMO_TICKS ? 0.3 : 1;
  }

  /** Advance one tick. `human[slot]` is the intent for each human slot. */
  step(human: Intent[]): void {
    // Game over: any human pressing attack starts a rematch. Decided here (from the synced inputs)
    // rather than in the UI, so both machines restart on exactly the same frame online.
    if (this.rematchOnInput && this.phase === 'over' && this.phaseTick > 40 && human.some((h) => h?.attackNormal || h?.attackReverse)) {
      this.rematch();
      return;
    }
    const w = this.world;
    // Bushido code: a human who presses a cut during the bow breaks it (BB2's sneak attack). Humans only.
    const bowing = this.phase === 'intro' && !!this.rules.bowAttack && this.structure !== 'tug' && !this.iai;
    if (bowing) this.sides.forEach((s, i) => {
      const h = s.control.kind === 'human' ? human[s.control.slot] : undefined;
      if (h && (h.attackNormal || h.attackReverse)) this.broke[i] = true;
    });
    let intents = this.sides.map((s, i) => {
      const bot = this.bots[i];
      if (bowing && this.broke[i] && s.control.kind === 'human') return human[s.control.slot] ?? NO_INTENT;
      // Bots only think once the fight is on: thinking through the intro, they queued a throw that
      // fired on the first tick (both at once: 13% of level-8 rounds were throw-for-throw draws).
      if (this.phase !== 'fight') return NO_INTENT;
      const live = bot ? bot.think(w) : human[(s.control as { slot: number }).slot] ?? NO_INTENT;
      return this.tug.hold <= 0 ? live : NO_INTENT;
    });
    if (this.iai && this.phase === 'fight') {
      const raw = this.sides.map((s) => (s.control.kind === 'human' ? human[s.control.slot] ?? NO_INTENT : NO_INTENT));
      intents = iaiIntents(this.iai, this.phaseTick, raw, w.fighters.map((f) => f.state.t === 'idle'));
    }
    // Bushido code: how each fighter stood before this tick (down, or running away with their back turned).
    // (A real fleeing back can't happen in 1v1: fighters always turn to face their opponent.)
    const code = this.rules.bushidoCode && (this.phase === 'fight' || bowing) && this.structure !== 'tug';
    const pre = code ? w.fighters.map((f) => (f.state.t === 'stagger' && f.state.down ? 'downed' : f.blind > 0 ? 'blinded' : '')) : null;
    stepWorld(w, intents);
    this.lastIntents = intents;
    if (pre) for (const e of w.events) {
      const why = e.type === 'hit' && e.fatal ? pre[e.defender] || (bowing && this.broke[e.attacker] ? 'bow' : '') : '';   // (needs bushidoCode: pre)
      if (why && e.type === 'hit') { this.tally.dishonour = w.fighters[e.attacker]!.team; this.tally.why = why; }
    }
    for (const e of w.events) {
      if (e.type === 'hit') {
        this.tally.hits[e.zone] = (this.tally.hits[e.zone] ?? 0) + 1;
        if (e.fatal) this.fatalZone = e.zone;
        if (e.fatal && e.thrown) this.tally.throwKills++;
      } else if (e.type === 'evade') this.tally.evades++;
      else if (e.type === 'catch') this.tally.catches++;
      else if (e.type === 'shove' || e.type === 'kick') this.tally.shoves++;
      else if (e.type === 'throw') this.tally.throws++;
      else if (e.type === 'ringout') this.fatalZone = 'ringout';
      else if (e.type === 'deflect') this.tally.deflects++;
      else if (e.type === 'disarm' && e.flick !== undefined) this.tally.flicks++;
      else if (e.type === 'clash') {
        if (e.block) this.tally.blocks++;
        else { this.tally.clashes++; if (e.perfect) this.tally.perfects++; }
      }
    }
    this.phaseTick++;

    // A sneak attack during the bow killed someone: the round is on (and decided like any other).
    if (this.phase === 'intro' && w.fighters.some((f) => f.state.t === 'dead')) { this.phase = 'fight'; this.phaseTick = 1; }
    else if (this.phase === 'intro' && this.phaseTick >= INTRO_TICKS) { this.phase = 'fight'; this.phaseTick = 0; }
    else if (this.phase === 'fight' && this.structure === 'tug') this.stepTug();
    else if (this.phase === 'fight') {
      this.roundTicks++;
      const dead = w.fighters.map((f) => f.state.t === 'dead');
      // The round ends when at most one team is left standing (in a 1v1: the first death).
      if (new Set(w.fighters.flatMap((f, i) => (dead[i] ? [] : [f.team]))).size <= 1) {
        // Give a same-moment trade two more ticks to land before calling it.
        // (Not while someone is still dealing a dying blow: they fall when it's spent, maybe taking the killer with them.)
        if (this.phaseTick > 0 && !w.events.length && !w.fighters.some((f) => f.dying > 0)) this.decide(dead);
      }
    } else if (this.phase === 'outcome' && this.phaseTick >= OUTCOME_TICKS) {
      if (this.sides.some((s) => s.wins >= this.firstTo)) { this.phase = 'over'; this.phaseTick = 0; }
      else this.nextRound();
    }
  }

  /** One tick of tug-of-war flow (after the world has stepped). */
  private stepTug(): void {
    const w = this.world, t = this.tug;
    this.roundTicks++;
    if (t.slow > 0) t.slow--;
    if (t.hold > 0) t.hold--;
    // New deaths (after the same two-tick grace as duels, so a trade can land).
    const fresh = w.fighters.map((f, i) => f.state.t === 'dead' && t.respawnIn[i]! < 0);
    if (fresh.some(Boolean) && !w.events.length && !w.fighters.some((f) => f.dying > 0)) {
      // Who died just now decides it: a fighter already down and waiting to respawn (whose thrown blade
      // may still land) doesn't turn the kill into a trade.
      let killer = -1;
      if (fresh[0] && !fresh[1]) killer = 1; else if (fresh[1] && !fresh[0]) killer = 0;
      fresh.forEach((d, i) => { if (d) { t.respawnIn[i] = TUG.respawn; this.passOn(i); } });
      if (killer >= 0) { this.sides[killer]!.wins++; w.tug = { runner: killer }; }
      this.lastResult = killer < 0 ? 'DOUBLE KILL' : `${this.memberName(killer)} cuts down ${this.memberName(1 - killer, (this.up[1 - killer]! + this.teamSize - 1) % this.teamSize)}`;
      this.tally.disarms = w.fighters.filter((f) => f.disarmed).length;
      this.log.push({ round: this.log.length + 1, winner: killer, ticks: this.roundTicks, how: killer < 0 ? 'trade' : this.fatalZone || '?', ...this.tally });
      this.tally = { hits: {}, clashes: 0, perfects: 0, blocks: 0, evades: 0, catches: 0, shoves: 0, throws: 0, throwKills: 0, deflects: 0, flicks: 0, disarms: 0, dishonour: -1, why: '' };
      this.fatalZone = '';
      this.roundTicks = 0;
      t.slow = TUG.slowmo;
    }
    // Respawns: ahead of the runner, facing them. With no room ahead, wait for the next screen.
    const run = this.runner;
    w.fighters.forEach((f, i) => {
      if (t.respawnIn[i]! < 0 || f.state.t !== 'dead') return;
      if (t.respawnIn[i]! > 0) { t.respawnIn[i]!--; return; }
      const r = run >= 0 && run !== i ? w.fighters[run]! : null;
      let x: number;
      if (r && r.state.t !== 'dead') {
        const dir = run === 0 ? 1 : -1;
        x = r.pos.x + dir * TUG.ahead;
        if (x > w.bounds.max - 0.8 || x < w.bounds.min + 0.8) return;          // no room: next screen
      } else x = i === 0 ? -1.6 : 1.6;                                           // double kill: back to the middle
      this.respawn(i, x);
    });
    // The runner leaves the screen at their end: next screen, or the match.
    if (run >= 0) {
      const r = w.fighters[run]!, dir = run === 0 ? 1 : -1;
      if (r.state.t !== 'dead' && (dir > 0 ? r.pos.x >= w.bounds.max - 0.05 : r.pos.x <= w.bounds.min + 0.05)) {
        if (Math.abs(t.screen + dir) > TUG.screens) {
          t.winner = run;
          this.lastResult = `${this.sides[run]!.name} reaches the end`;
          this.phase = 'over'; this.phaseTick = 0;
          return;
        }
        t.screen += dir; t.seq++; t.hold = TUG.enter; t.slow = 0;
        const entry = dir > 0 ? w.bounds.min + 1 : w.bounds.max - 1;
        this.respawn(run, entry, dir as 1 | -1);
        this.respawn(1 - run, entry + dir * (TUG.ahead + 1));
      }
    }
  }

  /** Put side i back on its feet at x, fresh (wounds healed, armed), facing `facing` or the other fighter. */
  private respawn(i: number, x: number, facing?: 1 | -1): void {
    const w = this.world, old = w.fighters[i]!, other = w.fighters[1 - i]!;
    const face = facing ?? (other.pos.x >= x ? 1 : -1);
    w.fighters[i] = createFighter(i, old.team, old.sword, x, face);
    w.drops = w.drops.filter((d) => d.owner !== i);       // a fresh fighter has their sword again
    w.projectiles = w.projectiles.filter((p) => p.owner !== i);   // ...and their wakizashi
    this.tug.respawnIn[i] = -1;
  }

  private decide(dead: boolean[]): void {
    const w = this.world;
    // The winner is a team (in a team match, the index of its captain: side 0 or 1).
    const standing = [...new Set(dead.flatMap((d, i) => (d ? [] : [this.teamOf(i)])))];
    const winner = standing.length === 1 ? standing[0]! : -1;
    if (winner >= 0) for (const k of this.teammates(winner)) this.sides[k]!.wins++;
    const loserIdx = this.sides.length === 2 ? 1 - Math.max(0, winner) : -1;
    const zone = this.fatalZone || '?';
    this.fatalZone = '';
    const wn = winner >= 0 ? this.memberName(winner) : '', ln = loserIdx >= 0 ? this.memberName(loserIdx) : '';
    this.lastResult = winner < 0 ? 'DOUBLE KILL' : this.teams ? `${this.teamName(winner)} win the round` : loserIdx < 0 ? `${wn} is the last one standing`
      : zone === 'ringout' ? `${wn} throws ${ln} off the bridge` : `${wn} cuts down ${ln}`;
    if (this.iai && winner >= 0) {
      const ms = reactionMs(this.iai, winner);
      this.lastResult = this.iai.fault === loserIdx ? `${ln} drew too soon` : ms !== null ? `${wn} draws in ${ms} ms` : this.lastResult;
    }
    // Relay: the beaten team sends in its next member (a double kill rotates both).
    dead.forEach((d, i) => { if (d) this.passOn(i); });
    // Winner stays on: the winner's tally grows (the side shows the seated player's wins), the loser
    // hands over the controller and joins the back of the line. A trade: both stay for a rematch.
    if (this.king && winner >= 0) {
      const k = this.king, champ = k.seat[winner]!, loser = 1 - winner;
      k.wins[champ] = (k.wins[champ] ?? 0) + 1;
      if (k.wins[champ]! < this.firstTo && k.line.length) {
        k.line.push(k.seat[loser]!);
        k.seat[loser] = k.line.shift()!;
      }
      this.sides.forEach((s, i) => { s.wins = k.wins[k.seat[i]!] ?? 0; });
    }
    this.tally.disarms = w.fighters.filter((f) => f.disarmed).length;
    this.log.push({ round: this.round, winner, ticks: this.roundTicks, how: winner < 0 ? 'trade' : zone, ...this.tally });
    this.phase = 'outcome';
    this.phaseTick = 0;
  }

  /** Abandon a round that's going nowhere (experiments only). */
  timeout(): void {
    this.log.push({ round: this.round, winner: -1, ticks: this.roundTicks, how: 'timeout', ...this.tally,
      disarms: this.world.fighters.filter((f) => f.disarmed).length });
    this.nextRound();
  }

  /** Everything that changes, for rollback netcode. Bots are not snapshotted (online is human vs human). */
  snapshot(): MatchSnapshot {
    return {
      world: cloneWorld(this.world), phase: this.phase, phaseTick: this.phaseTick, round: this.round, roundSeq: this.roundSeq,
      roundTicks: this.roundTicks, lastResult: this.lastResult, wins: this.sides.map((s) => s.wins),
      log: [...this.log], fatalZone: this.fatalZone,   // entries are never mutated, so sharing them is safe
      tally: { ...this.tally, hits: { ...this.tally.hits } },
      tug: { ...this.tug, respawnIn: [...this.tug.respawnIn] },
      up: [...this.up],
      king: this.king ? { seat: [...this.king.seat], line: [...this.king.line], wins: [...this.king.wins] } : null,
      iai: this.iai ? cloneIai(this.iai) : null,
      broke: [...this.broke],
    };
  }

  restore(s: MatchSnapshot): void {
    this.world = cloneWorld(s.world);
    this.phase = s.phase; this.phaseTick = s.phaseTick; this.round = s.round; this.roundSeq = s.roundSeq; this.roundTicks = s.roundTicks;
    this.lastResult = s.lastResult;
    this.sides.forEach((side, i) => { side.wins = s.wins[i] ?? 0; });
    this.log.splice(0, this.log.length, ...s.log);
    this.fatalZone = s.fatalZone;
    this.tally = { ...s.tally, hits: { ...s.tally.hits } };
    this.tug = { ...s.tug, respawnIn: [...s.tug.respawnIn] };
    this.up = [...s.up];
    this.king = s.king ? { seat: [...s.king.seat], line: [...s.king.line], wins: [...s.king.wins] } : null;
    this.iai = s.iai ? cloneIai(s.iai) : null;
    this.broke = [...s.broke];
  }

  rematch(): void {
    for (const s of this.sides) s.wins = 0;
    this.up = [0, 0];
    this.resetKing();
    this.round = 0;
    this.seed++;
    this.nextRound();
  }
}

import { PERFECT_DODGE_FRAMES } from '../sim/rules';
/**
 * Training room: you against a dummy that does one thing on purpose, so you can practise against
 * it. The dummy plays slot 1 as a "human" whose intents come from here (no bot brain, no RNG), and
 * a readout tells you what just happened and the frame advantage after it: how many frames sooner
 * (+) or later (-) than the dummy you could act again. Render-free, so tests can drive it.
 */
import { isAlive } from '../sim/fighter';
import type { Fighter } from '../sim/fighter';
import type { World } from '../sim/world';
import { NO_INTENT, type Intent, type Stance } from '../sim/types';

export const BEHAVIOURS = ['guard', 'attack', 'dodge', 'catch', 'block → attack'] as const;
export type Behaviour = (typeof BEHAVIOURS)[number];
export const BEHAVIOUR_HELP: Record<Behaviour, string> = {
  guard: 'stands in its stance: its guard blocks cuts that come in at that height',
  attack: 'cuts on a steady rhythm: practise Perfect Defense, dodges and catches',
  dodge: 'side-steps the moment you start a cut: punish the recovery',
  catch: 'tries to catch every cut: practise shoves and charged cuts',
  'block → attack': 'blocks, then cuts back at once: is your cut safe?',
};
const STANCE_LIST: Stance[] = ['high', 'mid', 'low'];

export interface DummyConfig { behaviour: Behaviour; stance: Stance; reverse: boolean; period: number }
export const defaultDummy = (): DummyConfig => ({ behaviour: 'guard', stance: 'mid', reverse: false, period: 80 });

/** Can this fighter act right now (not swinging, staggered, frozen or mid stance change)? */
export function actionable(f: Fighter): boolean {
  return isAlive(f) && f.state.t === 'idle' && f.hitstop === 0 && f.stanceT === 0;
}

export class Dummy {
  cfg = defaultDummy();
  private t = 0;
  private answerAt = -1;
  /** The last exchange, for the readout. */
  last = '';
  advantage: number | null = null;
  private watch: { from: number; you: number; dummy: number } | null = null;
  /** Your current or last dodge: the tick it started and when it ended (for dodge-timing feedback). */
  private dodge: { start: number; end: number } | null = null;

  constructor(private readonly me = 1, private readonly you = 0) {}

  cycle(what: 'behaviour' | 'stance' | 'cut'): void {
    if (what === 'behaviour') this.cfg.behaviour = BEHAVIOURS[(BEHAVIOURS.indexOf(this.cfg.behaviour) + 1) % BEHAVIOURS.length]!;
    if (what === 'stance') this.cfg.stance = STANCE_LIST[(STANCE_LIST.indexOf(this.cfg.stance) + 1) % 3]!;
    if (what === 'cut') this.cfg.reverse = !this.cfg.reverse;
    this.t = 0;
  }

  /** The dummy's intent for this tick. */
  intent(w: World): Intent {
    this.t++;
    const me = w.fighters[this.me], foe = w.fighters[this.you];
    if (!me || !foe || !isAlive(me)) return NO_INTENT;
    const i: Intent = { ...NO_INTENT };
    // Walk the stance ladder one press at a time (release between presses: stance changes on a press).
    if (me.stance !== this.cfg.stance && me.stanceT === 0 && me.prev.moveY === 0 && me.state.t === 'idle') {
      const up = STANCE_LIST.indexOf(this.cfg.stance) < STANCE_LIST.indexOf(me.stance);
      i.moveY = up ? 1 : -1;
      return i;
    }
    const press = (): void => { if (this.cfg.reverse) i.attackReverse = true; else i.attackNormal = true; };
    const foeSwingStart = foe.state.t === 'attack' && foe.state.frame <= 2;
    const foeSwing = foe.state.t === 'attack' ? foe.state : null;
    switch (this.cfg.behaviour) {
      case 'attack':
        if (this.t % this.cfg.period === 0 && !me.prev.attackNormal && !me.prev.attackReverse) press();
        break;
      case 'dodge':
        if (foeSwingStart && !me.prev.dodge) i.dodge = true;
        break;
      case 'catch':
        // Hold the catch so it's live as the blade arrives (catches open 2 frames after the press).
        if (foeSwing && foeSwing.frame >= foeSwing.move.startup - 6 && foeSwing.frame <= foeSwing.move.startup - 4 && !me.prev.catch) i.catch = true;
        break;
      case 'block → attack':
        for (const e of w.events) if (e.type === 'clash' && e.block && e.b === me.id) this.answerAt = w.tick;
        if (this.answerAt >= 0 && actionable(me) && !me.prev.attackNormal && !me.prev.attackReverse) { press(); this.answerAt = -1; }
        break;
      case 'guard':
        break;
    }
    return i;
  }

  /** After each tick: describe events and measure frame advantage once both sides can act again. */
  observe(w: World): void {
    const you = w.fighters[this.you], me = w.fighters[this.me];
    if (!you || !me) return;
    // Track your dodge so a cut or a perfect dodge can say where in the window you were.
    if (you.state.t === 'dodge') { if (!this.dodge || this.dodge.end >= 0) this.dodge = { start: w.tick - you.state.frame, end: -1 }; }
    else if (this.dodge && this.dodge.end < 0) this.dodge.end = w.tick;
    const dodgeNote = (): string => {
      const d = this.dodge;
      if (!d) return '';
      const at = w.tick - d.start;
      if (d.end >= 0 && w.tick - d.end < 40) return ` · your dodge ended ${w.tick - d.end}f before the blade arrived: dodge later`;
      if (d.end < 0 && at > PERFECT_DODGE_FRAMES) return ` · cut on dodge frame ${at}: the perfect window is frames 1-${PERFECT_DODGE_FRAMES}, dodge earlier`;
      return '';
    };
    for (const e of w.events) {
      const who = (id: number) => (id === you.id ? 'you' : 'dummy');
      let text = '';
      if (e.type === 'hit') text = `${who(e.attacker)} cut ${who(e.defender)}: ${e.zone}${e.fatal ? ' (kill)' : e.clean ? '' : ' (glancing)'}${e.defender === you.id ? dodgeNote() : ''}`;
      else if (e.type === 'clash') text = e.block ? `${who(e.b)} blocked` : e.perfect ? `PERFECT DEFENSE by ${who(e.by ?? e.b)}` : e.charged !== undefined ? `charged cut won the clash` : 'clash';
      else if (e.type === 'evade') text = `perfect dodge by ${who(e.defender)}${e.defender === you.id && this.dodge ? ` on dodge frame ${w.tick - this.dodge.start} of 1-${PERFECT_DODGE_FRAMES}` : ''}`;
      else if (e.type === 'catch') text = `${who(e.catcher)} caught the cut${e.critical ? ' (riposte)' : ''}`;
      else if (e.type === 'shove') text = `${who(e.shover)} shoved`;
      else if (e.type === 'disarm') text = `${who(e.fighter)} disarmed`;
      if (text) { this.last = text; this.watch = { from: w.tick, you: -1, dummy: -1 }; this.advantage = null; }
    }
    const watch = this.watch;
    if (!watch) return;
    if (!isAlive(you) || !isAlive(me)) { this.watch = null; return; }
    if (watch.you < 0 && actionable(you)) watch.you = w.tick;
    if (watch.dummy < 0 && actionable(me)) watch.dummy = w.tick;
    if (watch.you >= 0 && watch.dummy >= 0) { this.advantage = watch.dummy - watch.you; this.watch = null; }
    else if (w.tick - watch.from > 240) this.watch = null;
  }
}

import { CRT_PRESETS, DEFAULT_PRESET, type CrtScreen } from '../render/crt';
import { CONTROLS, CONTROL_INFO, cycleControl } from '../input/controls';
import { JP_NAMES } from './names';
import { LOOKS, type LookId } from '../render/ps1';
import type { CharacterLook } from '../render/puppet';
import type { Ruleset } from '../sim/rules';
import { basicsHtml, tips } from './basics';
import { PRESET_INFO, PRESET_NAMES, RULE_PRESETS, presetOf, savePreset, type PresetName } from './presets';
import type { Structure } from './match';
import { matchSize, nextFighters, nextIsTeams, tournamentLive, type LobbyState, type Member } from '../net/party';
import { bracketChampion, nextBracketPair, roundName, stillIn } from '../net/bracket';
import type { Item, Screen, Screens } from './screens';

/**
 * Every menu screen and how they link up (the look is screens.css):
 *   title (demo plays behind) -> main -> setup -> select -> vs -> fight -> results
 *   main -> online -> lobby (room code, players, chat) -> fight
 *   main -> learn to play (lessons, practice, video, basics) · options -> crt / rules / controls · extras
 *   in a fight: Esc / Start -> pause
 */

export type OnlineView = { s: 'idle'; error?: string } | { s: 'working'; text: string } | { s: 'lobby'; code: string };
export interface PartyView {
  me: string; host: boolean; members: Member[]; lobby: LobbyState;
  call: { ids: string[]; secs: number } | null;   // "get ready": the next pair, seconds to auto-start
  auto: boolean; inMatch: boolean;
}

export interface MenuSettings {
  botLevel: number; blind: boolean; stage: string; variant: 'normal' | 'sil'; structure: Structure; rules: Ruleset;
  /** Relay: players per team, sharing the side's controller (1 = normal 1v1). */
  teamSize: number;
  /** Winner stays on: players in the line (3-8), 0 = off. Duel only. */
  queue: number;
  /** Brawl: fighters on the field at once (2-4; past the humans they're bots). Offline duels only. */
  fighters: number;
  picks: { p1: number; p2: number; alt1: boolean; alt2: boolean };   // indices into ctx.playable
}

export interface MenuCtx {
  settings: MenuSettings;
  /** The rules in play: the running match's, else the menu settings (the cheat sheet lists only what's on). */
  activeRules(): Ruleset;
  stages: readonly { id: string; name: string }[];
  roster: readonly CharacterLook[];
  /** Character select's 3D showroom (live fighters + faces) on/off. */
  showroom(on: boolean): void;
  playable: readonly CharacterLook[];       // fighters the sim can play (weapon exists)
  /** Start a match with the current settings: vs CPU or two local players. */
  startMatch(kind: 'cpu' | 'local' | 'gauntlet'): void;
  startMode(mode: 'botbot' | 'demo'): void;
  /** The How to Play video (howto.ts). */
  howTo(): void;
  /** The training room (training.ts). */
  training(lessons: boolean): void;
  /** Lessons completed so far (saved in the browser) and how many there are. */
  lessonCount(): { done: number; total: number };
  /** The title screen's attract loop: a demo bout behind the logo. */
  attract(): void;
  inMatch(): boolean;
  isOnline(): boolean;
  resume(): void;
  restart(): void;
  quitToTitle(): void;
  rematch(): void;
  results(): { winner: string; lines: string[]; rank?: { kanji: string; name: string; why: string } | null };
  online: {
    view(): OnlineView;
    party(): PartyView | null;
    host(): void;
    join(code: string): void;
    leave(): void;
    start(): void;
    invite(): string;
    chat: { from: string; text: string }[];
    say(text: string): void;
    name(): string;
    setName(n: string): void;
    looks(): { id: string; name: string }[];
    look(): string;
    cycleLook(d: number): void;
    /** Host: change the lobby settings (format, first to) and send them to everyone. */
    edit(fn: (l: LobbyState) => void): void;
    toggleAuto(): void;
  };
  video: { ps1(): boolean; crt(): boolean; togglePs1(): void; toggleCrt(): void; screen: CrtScreen };
  sound: { volume(): number; setVolume(v: number): void };
  downloadLogs(): void;
  hud: { promptMode(): string; prompts(): boolean; foeStance(): boolean; togglePrompts(): void; toggleFoeStance(): void; look(): LookId; setLook(id: LookId): void };
  controlsText: string;
}

const cycle = <T,>(xs: readonly T[], cur: T, dir: number): T => xs[(xs.indexOf(cur) + dir + xs.length) % xs.length]!;
const h = (tag: string, cls: string, text = ''): HTMLElement => {
  const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e;
};

/** Title-screen logo choice, kept in localStorage. */
const LOGO_KEY = 'chanbara.titleLogo';
/** Idle time on the title before the logo tucks into the corner (?tuck=ms to test). */
const TUCK_AFTER_MS = Number(new URLSearchParams(location.search).get('tuck')) || 12000;
const titleLogo = (): 'chunky' | 'brush' => (localStorage.getItem(LOGO_KEY) === 'brush' ? 'brush' : 'chunky');
const setTitleLogo = (v: 'chunky' | 'brush'): void => localStorage.setItem(LOGO_KEY, v);
/** On silhouette stages: fighters as flat shapes too (the poster look), or lit in full colour over the shapes. */
export const SIL_FIGHTERS_KEY = 'chanbara.silFighters';
const silFighters = (): 'shape' | 'lit' => (localStorage.getItem(SIL_FIGHTERS_KEY) === 'lit' ? 'lit' : 'shape');

export function registerMenus(screens: Screens, ctx: MenuCtx): void {
  const S = ctx.settings;
  let pending: 'cpu' | 'local' | 'gauntlet' = 'cpu';
  let sel: { phase: 'p1' | 'p2' | 'ready'; cursor: number } = { phase: 'p1', cursor: 0 };
  /** The cursor previews its fighter in the showroom (only playable ones). */
  const pickHover = () => {
    const i = ctx.playable.indexOf(ctx.roster[sel.cursor]!);
    if (i < 0) return;
    if (sel.phase === 'p1') S.picks.p1 = i; else if (sel.phase === 'p2') S.picks.p2 = i;
  };
  const selConfirm = () => {
    if (sel.phase === 'ready') { screens.push('vs'); return; }
    if (!ctx.playable.includes(ctx.roster[sel.cursor]!)) return;          // locked
    pickHover();
    if (sel.phase === 'p1') { sel.phase = 'p2'; sel.cursor = Math.max(0, ctx.roster.indexOf(ctx.playable[S.picks.p2]!)); pickHover(); }
    else sel.phase = 'ready';
  };

  const matchItem = (): Item => ({
    label: 'Match', value: () => (S.structure === 'tug' ? 'Tug of war' : S.structure === 'iai' ? 'The draw · first to 3' : S.queue ? 'Winner stays on' : 'Duel · first to 5'),
    sub: S.structure === 'tug' ? 'A kill gives you right of way: run for your end of the map.'
      : S.structure === 'iai' ? 'Iaijutsu: swords sheathed. Wait for the  !  then press a cut. Too soon and you lose. Fastest draws are saved.'
      : S.queue ? 'A line of players, two controllers: win and you stay on; lose and you hand over the pad. First to 5 wins.'
      : 'Bushido Blade rules: one clean cut ends the round.',
    change: () => { S.structure = S.structure === 'duel' ? 'tug' : S.structure === 'tug' ? 'iai' : 'duel'; S.queue = 0; S.fighters = 2; },   // winner stays on: Party modes
  });
  /** Party modes (bigger groups), one at a time: winner stays on, relay, brawl. Offline only. */
  const partyItems = (): Item[] => [
    { label: 'Winner stays on', tag: 'BETA', value: () => (S.queue ? `${S.queue} players` : 'Off'),
      sub: 'A line of players, two controllers: win and you stay on; lose and you hand over the pad.',
      change: (d: number) => { const q = S.queue ? S.queue + (d < 0 ? -1 : 1) : d < 0 ? 0 : 4; S.queue = q < 3 || q > 8 ? 0 : q; if (S.queue) { S.structure = 'duel'; S.teamSize = 1; S.fighters = 2; } } },
    { label: 'Relay', tag: 'BETA', value: () => (S.teamSize > 1 ? `${S.teamSize} per side` : 'Off'),
      sub: 'Teammates share a controller and pass it on: in a tug each time your side is cut down, in a duel when your side loses a round.',
      change: (d: number) => { S.teamSize = Math.max(1, Math.min(4, S.teamSize + (d < 0 ? -1 : 1))); if (S.teamSize > 1) { S.queue = 0; S.fighters = 2; } } },
    { label: 'Brawl', tag: 'BETA', value: () => (S.fighters > 2 ? `${S.fighters} fighters` : 'Off'),
      sub: 'Everyone for themselves, last one standing takes the round. Extra fighters are bots. Duels only.',
      change: (d: number) => { S.fighters = Math.max(2, Math.min(4, S.fighters + (d < 0 ? -1 : 1))); if (S.fighters > 2) { S.queue = 0; S.teamSize = 1; S.structure = 'duel'; } } },
    { label: 'BACK', act: () => screens.pop() },
  ];
  const partyValue = () => (S.queue ? 'Winner stays on' : S.teamSize > 1 ? `Relay ${S.teamSize}` : S.fighters > 2 ? `Brawl ${S.fighters}` : 'Off');
  // Rules: the preset and the few switches people actually change; every experimental switch lives under Advanced.
  const CORE_RULES = ['Preset', 'Throws', 'Hold to block', 'HP bars', 'Stage hazards'];
  const ruleItems = (advanced: boolean): Item[] => {
    const r = S.rules;
    const apply = (n: PresetName): void => { Object.assign(r, RULE_PRESETS[n]); for (const k of Object.keys(r) as (keyof Ruleset)[]) if (!(k in RULE_PRESETS[n])) delete r[k]; savePreset(n); };
    const all: Item[] = [
      { label: 'Preset', value: () => presetOf(r), sub: ((p) => (p === 'Custom' ? 'Your own mix. Pick a preset to reset.' : PRESET_INFO[p]))(presetOf(r)),
        change: (d) => { const p = presetOf(r), i = p === 'Custom' ? (d > 0 ? -1 : 0) : PRESET_NAMES.indexOf(p); apply(PRESET_NAMES[(i + d + PRESET_NAMES.length) % PRESET_NAMES.length]!); } },
      { label: 'Arm cuts', value: () => (r.armPassThrough ? 'Clean cuts pass through' : 'Arms stop the blade'), change: () => { r.armPassThrough = !r.armPassThrough; } },
      { label: 'Guard blocks', value: () => (r.guardBlocks ? 'On' : 'Off'), sub: 'A held sword stops a cut.', change: () => { r.guardBlocks = !r.guardBlocks; } },
      { label: 'Parry window', value: () => `${r.parryWindow} frames`, sub: 'How early a counter-swing can meet a cut.', change: (d) => { r.parryWindow = Math.max(0, Math.min(14, r.parryWindow + d * 2)); } },
      { label: 'Dodge recovery', value: () => `${r.dodgeRecovery} frames`, change: (d) => { r.dodgeRecovery = Math.max(0, Math.min(24, r.dodgeRecovery + d * 2)); } },
      { label: 'Catch / shove', value: () => (r.catches ? 'On' : 'Off'), change: () => { r.catches = !r.catches; } },
      { label: 'Hold to block', value: () => ((r.holdBlock ?? false) ? 'On' : 'Off'), sub: 'Hold the catch button to brace: blocks every cut at your stance\u2019s height, but no attacks and a slow walk. A tap timed to the cut is still a catch.', change: () => { r.holdBlock = !r.holdBlock; } },
      { label: 'Stance flick', value: () => (r.stanceFlick ? 'On' : 'Off'), sub: 'Blades crossed: change stance to knock their sword away.', change: () => { r.stanceFlick = !r.stanceFlick; } },
      { label: 'Throws', value: () => (r.throws ? 'On' : 'Off'), sub: 'R1 (O on the keyboard) throws your wakizashi, then your katana.', change: () => { r.throws = !r.throws; } },
      { label: 'Blade meets blade', value: () => ((r.throwClash ?? true) ? 'On' : 'Off'), sub: 'Two blades thrown at each other at the same height clash in the air and fall. Off: they pass and both throwers die.', change: () => { r.throwClash = !(r.throwClash ?? true); } },
      { label: 'Dive kick', value: () => (r.diveKick ? 'On' : 'Off'), sub: 'In a jump, Down + a cut: a diagonal kick that knocks down. A catch or a live cut beats it.', change: () => { r.diveKick = !r.diveKick; } },
      { label: 'Roll past', value: () => ((r.rollPast ?? false) ? 'On' : 'Off'), sub: 'Sidestep + Forward: roll along the back line, past the enemy in your way.', change: () => { r.rollPast = !r.rollPast; } },
      { label: 'Sticky facing', value: () => ((r.stickyFacing ?? false) ? 'On' : 'Off'), sub: 'With enemies on both sides, keep facing your target. Sidestep + Back turns round to the one behind you.', change: () => { r.stickyFacing = !r.stickyFacing; } },
      { label: 'Bare-hand catch', value: () => ((r.barehandCatch ?? false) ? 'On' : 'Off'), sub: 'No sword? Catch a cut at its height to take the blade from them (shiraha-dori).', change: () => { r.barehandCatch = !r.barehandCatch; } },
      { label: 'Bushido code', value: () => ((r.bushidoCode ?? false) ? 'On' : 'Off'), sub: 'Killing an enemy who is down (or a sneak attack during the bow) is DISHONOURED: the round counts, but it\u2019s your title (and ends a Gauntlet).', change: () => { r.bushidoCode = !r.bushidoCode; } },
      { label: 'Dirt kick', value: () => ((r.dirtKick ?? false) ? 'On' : 'Off'), sub: 'Down + Catch kicks dirt in their eyes: they can\u2019t see or catch for 2.5 s. A slow recovery, and a kill on a blinded enemy is dishonourable.', change: () => { r.dirtKick = !r.dirtKick; } },
      { label: 'Sheathe (iai)', value: () => ((r.sheathe ?? false) ? 'On' : 'Off'), sub: 'Up at high stance sheathes your sword: no guard, but your next cut is a fast draw-cut. Any stance change draws it.', change: () => { r.sheathe = !r.sheathe; } },
      { label: 'Dying blow', value: () => ((r.dyingBlow ?? false) ? 'On' : 'Off'), sub: 'Killed by a glancing cut, or a body cut mid-swing? You get one last cut before you fall. If it lands, both die (aiuchi).', change: () => { r.dyingBlow = !r.dyingBlow; } },
      { label: 'Sneak attack', value: () => ((r.bowAttack ?? false) ? 'On' : 'Off'), sub: 'Press a cut during the bow to break it and attack while they still bow. With the bushido code, a kill that way is DISHONOURED.', change: () => { r.bowAttack = !r.bowAttack; } },
      { label: 'Blade lock', value: () => ((r.bladeLock ?? false) ? 'On' : 'Off'), sub: 'Swings that meet at the same moment lock: mash attack to overpower them and leave them open.', change: () => { r.bladeLock = !r.bladeLock; } },
      { label: 'Slide', value: () => (r.slide ? 'On' : 'Off'), sub: 'Sprinting, press Down: slide under high and mid cuts, end crouched. Low cuts still hit.', change: () => { r.slide = !r.slide; } },
      { label: 'Slide cut', value: () => ((r.slideCut ?? false) ? 'On' : 'Off'), sub: 'Press a cut during a slide: a low sweep that keeps the slide\u2019s speed.', change: () => { r.slideCut = !r.slideCut; } },
      { label: 'HP bars', value: () => (r.hpMode ? 'On' : 'Off'), sub: 'Off: one good cut kills (Bushido Blade). On: hits cost HP and you die at 0; limb wounds still cripple.', change: () => { r.hpMode = !r.hpMode; } },
      { label: 'Stage hazards', value: () => (r.hazards ? 'On' : 'Off'), sub: 'Dojo walls stun, bamboo falls, wind on the hill, a broken snow bridge to knock them off.', change: () => { r.hazards = !r.hazards; } },
      { label: 'Dead arms', value: () => (r.disabledLimbsPassThrough ? 'Cuts pass through' : 'Still block'), sub: 'Once an arm is out of action, does it still stop a cut?', change: () => { r.disabledLimbsPassThrough = !r.disabledLimbsPassThrough; } },
      { label: 'Knockback', value: () => (r.knockback ? 'On' : 'Off'), sub: 'Clashes, blocks and wounds push fighters apart a little.', change: () => { r.knockback = !r.knockback; } },
      { label: 'Perfect dodge', value: () => (r.perfectDodge ? 'On' : 'Off'), sub: 'Dodge through a cut at the last moment to freeze the attacker.', change: () => { r.perfectDodge = !r.perfectDodge; } },
    ];
    return advanced ? all.filter((it) => !CORE_RULES.includes(it.label))
      : [...all.filter((it) => CORE_RULES.includes(it.label)),
        { label: 'Advanced…', sub: 'Every experimental switch (dive kick, dirt kick, blade lock, slide...). The preset already sets them; most people never need this.', act: () => screens.push('rules-adv') }];
  };
  // Friends see the simple game; ?dev=1 shows the unfinished or fiddly parts too (extras, offline party modes,
  // online 2v2 / free-for-all, CRT tuning, the title logo choice).
  const DEV = new URLSearchParams(location.search).get('dev') === '1';
  const stageItem = (): Item => ({
    // Each stage twice: its normal look, then its silhouette version.
    label: 'Stage', value: () => (ctx.stages.find((s) => s.id === S.stage)?.name ?? S.stage) + (S.variant === 'sil' ? ' · Silhouette' : ''),
    change: (d) => {
      const all = ctx.stages.flatMap((s) => [`${s.id}|normal`, `${s.id}|sil`]);
      const [id, v] = cycle(all, `${S.stage}|${S.variant}`, d).split('|') as [string, 'normal' | 'sil'];
      S.stage = id; S.variant = v;
    },
  });

  screens.register(
    {
      id: 'title', overlay: true, footer: '',
      body: (b) => {
        // Two title logos (Options > Title logo): the chunky チャンバラ type (default), or the brushed 剣
        // (public/title/logo.png, keyed from the owner's mockup: red kanji, white slash and name).
        if (titleLogo() === 'brush') {
          const logo = document.createElement('img');
          logo.className = 'logo-img'; logo.alt = 'CHANBARA CLASH'; logo.src = `${import.meta.env.BASE_URL}title/logo.png`;
          b.append(logo);
        } else b.append(h('div', 'logo-jp', 'チャンバラ'), h('div', 'logo', 'CHANBARA CLASH'));
        b.append(h('div', 'press', 'PRESS START'));
      },
      enter: () => {
        ctx.attract();
        // Just watching: after a while the logo shrinks into the top-left corner so the demo bout shows,
        // while PRESS START stays where it was (a copy pinned at its spot). Moving the mouse brings it back.
        let timer = 0;
        const tuck = () => {
          const scr = document.querySelector<HTMLElement>('#menu .screen-title');
          const press = scr?.querySelector<HTMLElement>('.press');
          if (!scr || !scr.offsetWidth) return;
          // The menu layer is a 1280 x 720 page (zoomed to the frame), so these are fixed numbers.
          const s = Math.min(0.42, (1280 * 0.24) / scr.offsetWidth);
          const dx = 1280 * 0.03 - scr.offsetLeft, dy = 720 * 0.04 - scr.offsetTop;
          scr.style.transform = `translate(${dx}px, ${dy}px) scale(${s})`;
          // PRESS START undoes the logo's move and shrink, so it stays where it was at full size.
          if (press) press.style.transform = `translate(${(press.offsetLeft - dx) / s - press.offsetLeft}px, ${(press.offsetTop - dy) / s - press.offsetTop}px) scale(${1 / s})`;
          scr.classList.add('tucked'); document.querySelector('#menu')?.classList.add('title-tucked');
        };
        const untuck = () => {
          const scr = document.querySelector<HTMLElement>('#menu .screen-title');
          if (scr) { scr.style.transform = ''; scr.classList.remove('tucked'); const pr = scr.querySelector<HTMLElement>('.press'); if (pr) pr.style.transform = ''; }
          document.querySelector('#menu')?.classList.remove('title-tucked');
          clearTimeout(timer); timer = window.setTimeout(tuck, TUCK_AFTER_MS);
        };
        untuck();
        addEventListener('mousemove', untuck);
        return () => { document.querySelector('#menu')?.classList.remove('title-tucked'); clearTimeout(timer); removeEventListener('mousemove', untuck); };
      },
      anyKey: () => screens.push('main'),
    },
    {
      id: 'main', jp: '始', title: 'MAIN MENU', overlay: true,
      items: () => [
        { section: 'FIGHT · 戦', label: 'VS CPU', sub: 'You against the computer.', act: () => { pending = 'cpu'; screens.push('setup'); } },
        { label: 'VS PLAYER', sub: 'Two players, one machine: shared keyboard or two pads.', act: () => { pending = 'local'; screens.push('setup'); } },
        { label: 'GAUNTLET', sub: 'Five opponents in a row, one round each, one life. A new stage and a tougher foe every fight.', act: () => { pending = 'gauntlet'; screens.push('select'); } },
        { label: 'ONLINE', tag: 'BETA', sub: 'Play a friend anywhere with a 4-letter room code. Beta: some strict networks (office Wi-Fi) can\u2019t connect yet.', act: () => screens.push('online') },
        { section: 'MORE · 他', label: 'LEARN TO PLAY', sub: 'Lessons, free practice on a dummy, the two-minute video and the one-page basics.', act: () => screens.push('training') },
        { label: 'OPTIONS', sub: 'Display, sound, controls and rules.', act: () => screens.push('options') },
        ...(DEV ? [{ label: 'EXTRAS', sub: 'Bot vs bot, attract demo, character viewer, game logs.', act: () => screens.push('extras') }] : []),
      ],
      back: () => { screens.reset('title'); return false; },
    },
    {
      id: 'party', jp: '宴', title: 'PARTY MODES', subtitle: 'One at a time; picking one turns the others off.', overlay: true,
      items: partyItems,
    },
    {
      id: 'setup', jp: '仕度', title: 'MATCH SETUP', overlay: true,
      items: () => [
        matchItem(), stageItem(),
        ...(pending === 'cpu' ? [
          { label: 'CPU level', value: () => String(S.botLevel), change: (d: 1 | -1) => { S.botLevel = Math.max(1, Math.min(9, S.botLevel + d)); } },
        ] : []),
        ...(DEV ? [{ label: 'Party modes…', tag: 'BETA', value: partyValue, sub: 'For bigger groups: winner stays on, relay, brawl.', act: () => screens.push('party') } as Item] : []),
        { label: 'Rules…', act: () => screens.push('rules') },
        { label: 'CONTINUE', act: () => screens.push('select') },
      ],
    },
    {
      // Smash-style: a row of portraits; pick yourself, then the CPU (or P2), then READY TO FIGHT.
      // The 3D showroom previews whoever the cursor is on. Picking the same fighter twice gives
      // the second one the other colours.
      id: 'select', jp: '剣士', title: 'SELECT CHARACTER', overlay: true, footer: '←→ choose · Enter / ✕ pick · ↑ colours · Esc / ○ back',
      enter: () => { ctx.showroom(true); sel = { phase: 'p1', cursor: Math.max(0, ctx.roster.indexOf(ctx.playable[S.picks.p1]!)) }; return () => ctx.showroom(false); },
      back: () => {
        if (sel.phase === 'ready') { sel.phase = 'p2'; screens.refresh(); return false; }
        if (sel.phase === 'p2') { sel.phase = 'p1'; sel.cursor = Math.max(0, ctx.roster.indexOf(ctx.playable[S.picks.p1]!)); screens.refresh(); return false; }
        return true;
      },
      body: (b) => {
        const tag2 = pending === 'local' ? '2P' : 'CPU';
        const plate = (look: CharacterLook | undefined, side: 'left' | 'right', tag: string, live: boolean) => {
          const p = h('div', `plate plate-${side}${live ? ' live' : ''}`);
          if (look) p.append(h('div', 'plate-tag', tag), h('div', 'plate-jp', JP_NAMES[look.id] ?? ''), h('div', 'plate-en', look.name.toUpperCase()), h('div', 'plate-sub', look.title ?? ''));
          return p;
        };
        b.append(plate(ctx.playable[S.picks.p1], 'left', '1P', sel.phase === 'p1'));
        if (sel.phase !== 'p1') b.append(plate(ctx.playable[S.picks.p2], 'right', tag2, sel.phase === 'p2'));
        const row = h('div', 'tiles');
        ctx.roster.forEach((look, k) => {
          const ok = ctx.playable.includes(look);
          const t = h('div', `tile${ok ? '' : ' locked'}${k === sel.cursor && sel.phase !== 'ready' ? ' cursor' : ''}`);
          t.style.backgroundImage = `url(${import.meta.env.BASE_URL}mockups/portraits/${look.id}.png)`;
          if (!ok) t.append(h('span', 'lock', '?'));
          if (k === sel.cursor && sel.phase !== 'ready') t.append(h('span', 'tile-tag', sel.phase === 'p1' ? '1P' : tag2));
          t.addEventListener('click', () => { sel.cursor = k; pickHover(); selConfirm(); screens.refresh(); });
          row.appendChild(t);
        });
        b.appendChild(row);
        if (sel.phase === 'ready') {
          const bar = h('div', 'ready-bar');
          bar.append(h('span', 'ready-jp', '勝負'), h('span', 'ready-en', 'READY TO FIGHT'), h('span', 'ready-key', 'PRESS ✕ / K'));
          bar.addEventListener('click', () => screens.push('vs'));
          b.appendChild(bar);
        }
      },
      items: () => [{
        label: '',
        change: (d) => { if (sel.phase === 'ready') return; sel.cursor = (sel.cursor + d + ctx.roster.length) % ctx.roster.length; pickHover(); },
        act: () => selConfirm(),
      }],
      verticalLabel: '▲ COLOURS',
      vertical: () => { if (sel.phase === 'ready') return; const k = sel.phase === 'p1' ? 'alt1' : 'alt2'; S.picks[k] = !S.picks[k]; },
    },
    {
      id: 'vs', overlay: true, footer: 'any button: skip',
      body: (b) => {
        const a = ctx.playable[S.picks.p1], c = ctx.playable[S.picks.p2];
        b.append(h('div', 'vs-left', a?.name ?? ''), h('div', 'vs-mark', 'VS'), h('div', 'vs-right', c?.name ?? ''),
          h('div', 'vs-info', `${ctx.stages.find((s) => s.id === S.stage)?.name ?? ''} · ${S.structure === 'tug' ? 'Tug of war' : S.structure === 'iai' ? 'The draw' : 'Duel'}`));
        const tl = tips(S.rules);
        b.appendChild(h('div', 'vs-tip', `心得 · ${tl[Math.floor(Math.random() * tl.length)] ?? ''}`));
      },
      enter: () => { const t = window.setTimeout(() => ctx.startMatch(pending), 2200); return () => window.clearTimeout(t); },
      anyKey: () => ctx.startMatch(pending),
    },
    {
      id: 'online', jp: '通信', title: 'ONLINE', subtitle: 'Create a room and send your friends the code (up to 8), or join theirs.', overlay: true,
      body: (b) => {
        const v = ctx.online.view();
        if (v.s === 'idle' && v.error) b.appendChild(h('div', 'error', v.error));
        // Your name, shown in the lobby and over your fighter (saved in this browser).
        const nrow = h('div', 'code-row');
        const name = document.createElement('input');
        name.className = 'name-in'; name.placeholder = 'Your name'; name.maxLength = 12; name.value = ctx.online.name() === 'Player' ? '' : ctx.online.name();
        name.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); };
        name.onchange = () => ctx.online.setName(name.value);
        nrow.append(h('span', 'code-label', 'Your name:'), name);
        b.appendChild(nrow);
        const row = h('div', 'code-row');
        const inp = document.createElement('input');
        inp.className = 'code-in'; inp.placeholder = 'CODE'; inp.maxLength = 4;
        inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { ctx.online.join(inp.value); screens.push('lobby'); } };
        row.append(h('span', 'code-label', 'Join with code:'), inp);
        b.appendChild(row);
      },
      items: () => [
        { label: 'CREATE ROOM', sub: 'You host: you pick the stage and rules.', act: () => { ctx.online.host(); screens.push('lobby'); } },
        { label: 'JOIN ROOM', sub: 'Type the code above, then press Enter (or choose this).', act: () => {
          const inp = document.querySelector<HTMLInputElement>('.screen-online .code-in');
          if (inp && inp.value.length === 4) { ctx.online.join(inp.value); screens.push('lobby'); } else inp?.focus();
        } },
      ],
    },
    {
      id: 'lobby', jp: '控室', title: 'LOBBY', overlay: true,
      // The party room: everyone stays here between matches (Halo-style). The host sets the format;
      // the queue decides who fights next; everyone else watches the match live.
      body: (b) => {
        const v = ctx.online.view(), p = ctx.online.party();
        if (v.s === 'working') { b.appendChild(h('div', 'status', v.text)); return; }
        if (v.s === 'idle' || !p) { b.appendChild(h('div', 'error', (v.s === 'idle' && v.error) || 'Not connected.')); return; }
        b.appendChild(h('div', 'room-code', v.code));
        const L = p.lobby, nameOf = (id: string) => p.members.find((m) => m.id === id)?.name ?? '?';
        // Who's up: the match in progress, or the next pair with the countdown.
        // The countdown number lives in .cd spans that main.ts updates in place (a re-render would wipe typed chat).
        const cd = () => (p.call && p.call.secs < 99 ? `<span class="cd">${p.call.secs}</span>` : '');
        if (p.call && p.call.ids.includes(p.me) && !L.fighters) { const g = h('div', 'get-ready'); g.innerHTML = `GET READY: you're up${cd() ? ` in ${cd()}` : ''}!`; b.appendChild(g); }
        const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
        const nx = h('div', 'status next-up');
        // "A vs B", "A & B vs C & D" (2v2: by slot, team = slot % 2) or "A vs B vs C" (free-for-all).
        const versus = (ids: readonly string[], teams: boolean) => (teams
          ? [0, 1].map((t) => ids.filter((_, i) => i % 2 === t).map((id) => esc(nameOf(id))).join(' &amp; ')) : ids.map((id) => esc(nameOf(id)))).join(' vs ');
        const n = matchSize(L), up = nextFighters(L), teamsNext = nextIsTeams(L);
        const live = tournamentLive(L), tb = (L.kind ?? 'duel') === 'bracket' ? L.bracket ?? null : null;
        const stage = live && tb ? `${roundName(tb, nextBracketPair(tb)?.round ?? 0).toUpperCase()} · ` : '';
        nx.innerHTML = L.fighters ? `NOW FIGHTING: ${stage}${versus(L.fighters, !!L.teams)}`
          : up.length >= 2 ? `NEXT: ${stage}${versus(up, teamsNext)}${cd() ? ` · starts in ${cd()}` : ''}`
          : n >= 2 ? `NEXT: a new tournament for ${L.queue.length}, drawn by lot when it starts`
          : 'Waiting for a challenger: send the code.';
        b.appendChild(nx);
        // Tournament: the bracket, one line per round ("A beat B · C vs D · E (bye)"), and the champion.
        if (tb) {
          const card = h('div', 'last-match bracket');
          const champ = bracketChampion(tb);
          card.append(h('div', 'lm-title', champ ? `TOURNAMENT · 優勝 ${nameOf(champ)}` : champ === null ? 'TOURNAMENT · over' : 'TOURNAMENT'));
          for (let r = 0; r + 1 < tb.rounds.length; r++) {
            const here = tb.rounds[r]!, next = tb.rounds[r + 1]!;
            const bouts = next.map((w, k) => {
              const a = here[2 * k], c = here[2 * k + 1];
              if (a === '' || c === '' || a === undefined || c === undefined) return '…';
              if (a === null || c === null) return a ?? c ? `${esc(nameOf((a ?? c)!))} (bye)` : '';
              if (w) return `<b>${esc(nameOf(w))}</b> beat ${esc(nameOf(w === a ? c : a))}`;
              return `${esc(nameOf(a))} vs ${esc(nameOf(c))}`;
            }).filter(Boolean);
            const row = h('div', 'accolade');
            row.innerHTML = `<b>${roundName(tb, r)}</b> ${bouts.join(' · ')}`;
            card.appendChild(row);
          }
          b.appendChild(card);
        }
        // The party: queue order, character, record this session.
        const players = h('div', 'players party');
        L.queue.forEach((id, k) => {
          const m = p.members.find((x) => x.id === id);
          if (!m) return;
          const t = L.table[id] ?? { w: 0, l: 0, kills: 0, deaths: 0 };
          const role = L.fighters?.includes(id) ? 'fighting' : !L.fighters && up.includes(id) ? 'next'
            : live && tb ? (stillIn(tb, id) ? 'still in' : tb.rounds[0]!.includes(id) ? 'out' : 'watching')
            : (L.kind ?? 'duel') === 'bracket' ? 'ready' : `#${k + 1}`;
          const look = ctx.online.looks().find((l) => l.id === m.look)?.name ?? m.look;
          const row = h('div', `slot${id === p.me ? ' you' : ''}${role === 'fighting' || role === 'next' ? ' up' : ''}`);
          row.append(h('b', '', `${m.name}${id === p.me ? ' (you)' : ''}${id === 'H' ? ' ★' : ''}`), h('span', 'look', look), h('span', 'rec', `${t.w}W ${t.l}L`), h('span', 'role', role));
          players.appendChild(row);
        });
        b.appendChild(players);
        // Last match: the scoreboard and its accolades.
        if (L.last) {
          const r = L.last, card = h('div', 'last-match');
          // 2v2: "A & B 3 – 1 C & D"; free-for-all: "A 2 · B 1 · C 0".
          const team = (t: number) => r.names.filter((_, i) => i % 2 === t).join(' & ');
          const score = r.teams ? `${team(0)} ${r.wins[0]} – ${r.wins[1]} ${team(1)}`
            : r.names.length === 2 ? `${r.names[0]} ${r.wins[0]} – ${r.wins[1]} ${r.names[1]}` : r.names.map((nm, i) => `${nm} ${r.wins[i]}`).join(' · ');
          const won = r.winners?.length ? r.winners.map(nameOf).join(' & ') : r.winner ? nameOf(r.winner) : '';
          card.append(h('div', 'lm-title', `LAST MATCH · ${score}${won ? ` · ${won} win${r.winners && r.winners.length > 1 ? '' : 's'}` : ''}`));
          for (const a of r.accolades) { const row = h('div', 'accolade'); row.append(h('em', '', a.jp), h('b', '', a.title), document.createTextNode(` ${a.who}: ${a.why}`)); card.appendChild(row); }
          b.appendChild(card);
        }
        // Chat: a paper scroll of messages and a line to type on.
        const chat = h('div', 'chat');
        const log = h('div', 'chat-log');
        for (const m of ctx.online.chat.slice(-40)) { const line = h('div', 'msg'); if (m.from) line.append(h('b', '', `${m.from}: `)); line.append(document.createTextNode(m.text)); log.appendChild(line); }
        const inp = document.createElement('input');
        inp.className = 'chat-in'; inp.placeholder = 'Say something… (Enter)'; inp.maxLength = 160;
        inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && inp.value.trim()) { ctx.online.say(inp.value.trim()); inp.value = ''; requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.chat-in')?.focus()); } };
        chat.append(log, inp);
        b.appendChild(chat);
        requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
      },
      items: () => {
        const v = ctx.online.view(), p = ctx.online.party();
        const its: Item[] = [];
        if (v.s !== 'lobby' || !p) { its.push({ label: 'LEAVE', act: () => { ctx.online.leave(); screens.reset('title', 'main', 'online'); } }); return its; }
        if (p.inMatch) its.push({ label: 'BACK TO THE MATCH', act: () => ctx.resume() });
        its.push({ label: 'Your fighter', value: () => ctx.online.looks().find((l) => l.id === ctx.online.look())?.name ?? '?', change: (d) => ctx.online.cycleLook(d) });
        if (p.host) {
          const L = p.lobby;
          const kind = L.kind ?? 'duel';
          const newCup = kind === 'bracket' && !tournamentLive(L);
          if (!L.fighters && L.queue.length >= 2) its.push({ label: newCup ? 'START TOURNAMENT' : 'START NEXT MATCH', act: () => ctx.online.start(),
            sub: newCup ? `Draws a knockout tournament for everyone in the room (${L.queue.length}), one match at a time; everyone else watches.`
              : kind === 'bracket' ? 'The next match of the tournament; everyone else watches.'
              : nextIsTeams(L) ? 'The first four in the line fight 2v2 (first two against the next two); everyone else watches.'
              : matchSize(L) > 2 ? `The first ${matchSize(L)} in the line fight, everyone for themselves; everyone else watches.`
              : 'The first two in the line fight; everyone else watches.' });
          its.push(
            { label: 'Fighters', value: () => { const k = ctx.online.party()?.lobby.kind ?? 'duel'; return k === 'teams' ? '2 vs 2' : k === 'ffa' ? 'Free-for-all' : k === 'bracket' ? 'Tournament' : '1 vs 1'; },
              sub: kind === 'teams' ? 'Two teams of two, at the same time. Wipe out the other team to take the round. Needs 4 players (3: free-for-all). Duels only.'
                : kind === 'ffa' ? 'Up to four at once, everyone for themselves: last one standing takes the round. Duels only.'
                : kind === 'bracket' ? 'Knockout: everyone is drawn by lot, win your match to go through, until one is left. Set Match to The draw for a quick-draw tournament.'
                : 'One on one.',
              // 2v2 and free-for-all haven't been played by people yet: ?dev=1 only.
              change: (d) => ctx.online.edit((l) => { const ks = DEV ? ['duel', 'teams', 'ffa', 'bracket'] as const : ['duel', 'bracket'] as const; l.kind = ks[(Math.max(0, (ks as readonly string[]).indexOf(l.kind ?? 'duel')) + (d < 0 ? ks.length - 1 : 1)) % ks.length]; }) },
            ...(kind === 'bracket' ? [] : [{ label: 'Format', value: () => (ctx.online.party()?.lobby.format === 'rotate' ? 'Rotate' : 'Winner stays on'),
              sub: 'Winner stays on: the loser goes to the back of the line. Rotate: both go to the back, so everyone gets a turn.',
              change: () => ctx.online.edit((l) => { l.format = l.format === 'winner' ? 'rotate' : 'winner'; }) } as Item]),
            { label: 'First to', value: () => String(ctx.online.party()?.lobby.firstTo ?? 3), change: (d) => ctx.online.edit((l) => { l.firstTo = Math.max(1, Math.min(9, l.firstTo + (d < 0 ? -1 : 1))); }) },
            { label: 'Match', value: () => (S.structure === 'tug' ? 'Tug of war' : S.structure === 'iai' ? 'The draw' : 'Duel') + ((kind === 'teams' || kind === 'ffa') && S.structure !== 'duel' ? ' (1v1 only: 2v2 and free-for-all are duels)' : ''),
              change: () => { S.structure = S.structure === 'duel' ? 'tug' : S.structure === 'tug' ? 'iai' : 'duel'; S.queue = 0; S.teamSize = 1; S.fighters = 2; } },
            stageItem(),
            { label: 'Auto-start', value: () => (ctx.online.party()?.auto ? 'On' : 'Off'), sub: 'After a match, the next one starts by itself after a short countdown.', change: () => ctx.online.toggleAuto() },
          );
        }
        its.push({ label: 'Copy invite link', sub: ctx.online.invite(), act: () => { void navigator.clipboard?.writeText(ctx.online.invite()); } });
        its.push({ label: 'LEAVE', act: () => { ctx.online.leave(); screens.reset('title', 'main', 'online'); } });
        return its;
      },
      back: () => { const p = ctx.online.party(); if (p?.inMatch) { ctx.resume(); return false; } ctx.online.leave(); screens.reset('title', 'main', 'online'); return false; },
    },
    {
      id: 'training', jp: '稽古', title: 'LEARN TO PLAY', overlay: true,
      items: () => {
        const c = ctx.lessonCount();
        return [
          { label: 'LESSONS', value: () => `${c.done} / ${c.total}`, sub: 'Six short lessons against the dummy: cut, stance, block, dodge, catch, then a duel. N skips a lesson.', act: () => ctx.training(true) },
          { label: 'FREE PRACTICE', sub: 'A dummy that guards, attacks, dodges or catches (keys 1/2/3). Shows frame advantage.', act: () => ctx.training(false) },
          { label: 'HOW TO PLAY', sub: 'A two-minute video of every move, played on the real game.', act: () => ctx.howTo() },
          { label: 'THE BASICS', sub: 'One page: how a duel works and what the buttons do.', act: () => screens.push('basics') },
        ];
      },
    },
    {
      id: 'tournament', jp: '大会', title: 'TOURNAMENT', overlay: true,
      body: (b) => {
        b.append(h('div', 'note', 'Coming later: 4/8-player brackets for game night, played online or on one machine.'),
          h('div', 'note', 'A host runs the bracket from the lobby chat: calls the next match, picks stages, announces winners.'));
      },
      items: () => [{ label: 'BACK', act: () => screens.pop() }],
    },
    {
      id: 'options', jp: '設定', title: 'OPTIONS', overlay: true,
      items: () => [
        { section: 'DISPLAY', label: 'Look', value: () => LOOKS[ctx.hud.look()].name, sub: 'Kurosawa film: B&W, only blood in colour · Noir · Video game · Colour film',
          change: (d: number) => { const ids = Object.keys(LOOKS) as LookId[]; ctx.hud.setLook(ids[(ids.indexOf(ctx.hud.look()) + (d < 0 ? ids.length - 1 : 1)) % ids.length]!); } },
        { label: 'PS1 filter', value: () => (ctx.video.ps1() ? 'On' : 'Off'), sub: 'Wobbly low-res polygons, like the real console.', change: () => ctx.video.togglePs1() },
        { label: 'CRT filter', value: () => (ctx.video.crt() ? 'On' : 'Off'), sub: 'Scanlines and a curved tube.', change: () => ctx.video.toggleCrt() },
        ...(DEV ? [{ label: 'CRT settings…', act: () => screens.push('crt') } as Item] : []),
        { label: 'Silhouette fighters', value: () => (silFighters() === 'lit' ? 'Lit, in colour' : 'Shapes'),
          sub: 'On silhouette stages: fighters drawn as flat shapes too, or lit in full colour over the silhouettes. The draw always uses shapes.',
          change: () => { localStorage.setItem(SIL_FIGHTERS_KEY, silFighters() === 'lit' ? 'shape' : 'lit'); dispatchEvent(new Event('chanbara:silfighters')); } },
        ...(DEV ? [{ label: 'Title logo', value: () => (titleLogo() === 'brush' ? 'Brush 剣' : 'Chunky チャンバラ'), sub: 'Which logo the title screen shows.',
          change: () => setTitleLogo(titleLogo() === 'brush' ? 'chunky' : 'brush') } as Item] : []),
        { section: 'SOUND', label: 'Sound volume', value: () => `${Math.round(ctx.sound.volume() * 10)}`, change: (d) => ctx.sound.setVolume(Math.max(0, Math.min(1, ctx.sound.volume() + d * 0.1))) },
        { section: 'CONTROLS', label: 'P1 controls', value: () => CONTROL_INFO[CONTROLS[0]].name, sub: CONTROL_INFO[CONTROLS[0]].sub, change: (d: number) => cycleControl(0, d) },
        { label: 'P2 controls', value: () => CONTROL_INFO[CONTROLS[1]].name, sub: CONTROL_INFO[CONTROLS[1]].sub, change: (d: number) => cycleControl(1, d) },
        { label: 'Button prompts', value: () => ctx.hud.promptMode(), sub: 'The controller diagram beside each fighter. Learning: a label fades once you\u2019ve used that button a dozen times.', change: () => ctx.hud.togglePrompts() },
        { label: 'Enemy stance', value: () => (ctx.hud.foeStance() ? 'Shown' : 'Hidden'), sub: 'Hidden makes catches a real read.', change: () => ctx.hud.toggleFoeStance() },
        { label: 'Key list…', sub: 'Every key and button.', act: () => screens.push('controls') },
        { section: 'GAME', label: 'Rules…', sub: 'Beginner or Full, and a few switches (throws, HP bars, hazards).', act: () => screens.push('rules') },
      ],
    },
    {
      // Dial in the tube. Changes show live behind the menu.
      id: 'crt', jp: '画面', title: 'CRT SETTINGS', subtitle: 'Changes show live. Presets first, then fine-tune.', overlay: true,
      items: () => {
        const c = ctx.video.screen, s = () => c.settings;
        const names = Object.keys(CRT_PRESETS);
        const num = (label: string, k: 'scanlines' | 'grille' | 'vignette' | 'curve' | 'flicker' | 'blur' | 'saturation' | 'contrast' | 'brightness' | 'pitch',
          step: number, min: number, max: number, fmt = (v: number) => v.toFixed(2), sub?: string): Item => ({
          label, sub, value: () => fmt(s()[k]),
          change: (d) => c.set(k, Math.round(Math.max(min, Math.min(max, s()[k] + d * step)) * 100) / 100),
        });
        return [
          { label: 'Preset', value: () => c.preset, change: (d) => {
            const i = names.indexOf(c.preset);
            c.usePreset(names[((i < 0 ? 0 : i + d) + names.length) % names.length]!);
          } },
          { label: 'CRT filter', value: () => (ctx.video.crt() ? 'On' : 'Off'), change: () => ctx.video.toggleCrt() },
          num('Scanlines', 'scanlines', 0.05, 0, 0.9),
          { label: 'Lines', value: () => String(s().lines), sub: '240 = the PS1 picture', change: (d) => c.set('lines', Math.max(120, Math.min(480, s().lines + d * 30))) },
          num('Aperture grille', 'grille', 0.05, 0, 1, undefined, 'The Trinitron\u2019s vertical RGB stripes.'),
          num('Grille pitch', 'pitch', 1, 2, 6, (v) => `${v} px`),
          num('Beam blur', 'blur', 0.05, 0, 2, (v) => `${v.toFixed(2)} px`),
          num('Colour', 'saturation', 0.02, 0.5, 1.6),
          num('Contrast', 'contrast', 0.02, 0.7, 1.4),
          num('Brightness', 'brightness', 0.02, 0.7, 1.5),
          num('Vignette', 'vignette', 0.05, 0, 1),
          num('Tube shape', 'curve', 0.05, 0, 1, (v) => (v < 0.35 ? `flat-ish ${v.toFixed(2)}` : v < 0.7 ? `curved ${v.toFixed(2)}` : `bulging ${v.toFixed(2)}`)),
          { label: 'Damper wires', value: () => (s().wires ? 'On' : 'Off'), sub: 'Two faint lines every Trinitron has.', change: () => c.set('wires', !s().wires) },
          num('Flicker', 'flicker', 0.05, 0, 1),
          { label: 'Reset to Trinitron', act: () => c.usePreset(DEFAULT_PRESET) },
        ];
      },
    },
    {
      id: 'rules', jp: '掟', title: 'RULES', subtitle: 'A preset and the common switches. Online, the host\u2019s rules are used.', overlay: true,
      items: () => ruleItems(false),
    },
    {
      id: 'rules-adv', jp: '奥義', title: 'ADVANCED RULES', subtitle: 'Experimental switches. Online, the host\u2019s rules are used.', overlay: true,
      items: () => ruleItems(true),
    },
    {
      id: 'basics', jp: '心得', title: 'THE BASICS', overlay: true,
      body: (b) => { const d = document.createElement('div'); d.innerHTML = basicsHtml(ctx.activeRules()); b.appendChild(d); },
      items: () => [{ label: 'BACK', act: () => screens.pop() }],
    },
    {
      id: 'controls', jp: '操作', title: 'CONTROLS', overlay: true,
      body: (b) => { b.appendChild(h('pre', 'keys', ctx.controlsText)); },
      items: () => [{ label: 'BACK', act: () => screens.pop() }],
    },
    {
      id: 'extras', jp: '特典', title: 'EXTRAS', overlay: true,
      items: () => [
        { label: 'Bot vs bot', sub: 'Watch two CPUs fight (debug panel: speed, pause, hitboxes, stats).', act: () => ctx.startMode('botbot') },
        { label: 'Attract demo', sub: 'CPUs spar while the camera roams. Esc for the menu.', act: () => ctx.startMode('demo') },
        { label: 'Character viewer', act: () => { location.href = 'characters.html'; } },
        // Dev tool: only with ?dev=1.
        ...(new URLSearchParams(location.search).get('dev') === '1' ? [{ label: 'Download game logs', sub: 'Every human-played match (last 30): rounds, hits by zone, clashes, catches.', act: () => ctx.downloadLogs() }] : []),
      ],
    },
    {
      id: 'pause', jp: '休止', title: 'PAUSED', overlay: true,
      items: () => [
        { label: 'RESUME', act: () => ctx.resume() },
        { label: 'Controls…', act: () => screens.push('controls') },
        { label: ctx.isOnline() ? 'Your controls' : 'P1 controls', value: () => CONTROL_INFO[CONTROLS[0]].name, sub: CONTROL_INFO[CONTROLS[0]].sub, change: (d: number) => cycleControl(0, d) },
        ...(ctx.isOnline() ? [] : [{ label: 'P2 controls', value: () => CONTROL_INFO[CONTROLS[1]].name, sub: CONTROL_INFO[CONTROLS[1]].sub, change: (d: number) => cycleControl(1, d) }]),
        { label: 'Button prompts', value: () => ctx.hud.promptMode(), change: () => ctx.hud.togglePrompts() },
        ...(ctx.isOnline() ? [] : [{ label: 'Restart', act: () => ctx.restart() }]),
        { label: ctx.isOnline() ? 'LEAVE MATCH' : 'QUIT TO TITLE', act: () => (ctx.isOnline() ? ctx.online.leave() : ctx.quitToTitle()) },
      ],
      back: () => { ctx.resume(); return false; },
    },
    {
      id: 'results', jp: '結果', title: 'RESULTS', overlay: true,
      body: (b) => {
        const r = ctx.results();
        b.appendChild(h('div', 'winner', r.winner));
        if (r.rank) {   // the victory title (rank.ts), a red stamp like BB2's kanji rank
          const st = h('div', 'rank');
          st.append(h('div', 'rank-kanji', r.rank.kanji), h('div', 'rank-name', r.rank.name), h('div', 'rank-why', r.rank.why));
          b.appendChild(st);
        }
        for (const l of r.lines) b.appendChild(h('div', 'stat', l));
      },
      items: () => [
        { label: 'REMATCH', act: () => ctx.rematch() },
        { label: 'Character select', act: () => { screens.reset('title', 'main', 'setup', 'select'); } },
        { label: 'Main menu', act: () => ctx.quitToTitle() },
      ],
      back: () => false,
    },
  );
}

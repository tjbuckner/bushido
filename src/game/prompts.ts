import type { Fighter } from '../sim/fighter';
import type { Intent } from '../sim/types';
import type { KeyMap } from '../input/input';

/**
 * Contextual button prompts, laid out like the controller (Wind Waker style): the four face buttons
 * in their diamond, L1 and R1 above, each labelled with what it does right now. Labels change with context
 * (catch -> shove while holding forward; cuts grey out when disarmed) and everything dims while the
 * fighter can't act. On keyboard, the key sits on top of each button.
 * Presentation only: reads the fighter and the player's current intent, never the sim's internals.
 */

export type Btn = 'tri' | 'sq' | 'ci' | 'x' | 'l1' | 'r1';
type Label = { text: string; kanji?: string } | null;
const GLYPH: Record<Btn, string> = { tri: '△', sq: '□', ci: '○', x: '✕', l1: 'L1', r1: 'R1' };
const COLOR: Record<Btn, string> = { tri: '#4fc29a', sq: '#e07ab3', ci: '#e2605a', x: '#6f9ee6', l1: '#c9c2b4', r1: '#c9c2b4' };
/** Button centre (px) inside a 350 x 195 box; each label sits under its button. */
const POS: Record<Btn, { x: number; y: number }> = {
  l1: { x: 50, y: 24 },
  r1: { x: 322, y: 20 },
  tri: { x: 235, y: 28 },
  sq: { x: 165, y: 88 },
  ci: { x: 305, y: 88 },
  x: { x: 235, y: 148 },
};

const KEY_NAMES: Record<string, string> = {
  Space: 'SPC', Quote: "'", Comma: ',', Period: '.', Slash: '/', Semicolon: ';', ShiftRight: 'R⇧', ShiftLeft: 'L⇧',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};
export function keyName(code: string): string {
  return KEY_NAMES[code] ?? code.replace(/^Key|^Digit/, '');
}

export interface PromptPlayer {
  fighter: Fighter;
  intent: Intent;
  keys: KeyMap;
  pad: boolean;          // last input came from a gamepad: hide the key overlays
  catches: boolean;      // rules.catches
  throws?: boolean;      // rules.throws
  nearDrop: boolean;     // disarmed and standing over a dropped weapon
  bareCatch?: boolean;   // rules.barehandCatch: bare hands can catch a blade
  dirt?: boolean;        // rules.dirtKick: Down + L1 kicks dirt
  throwBtn?: boolean;    // rules.throwButton: R1 throws (else Back + L1)
  sheathe?: boolean;     // rules.sheathe (and Expert controls): hold Up at high sheathes
  jump?: boolean;        // false: this player's control level has no jump (Beginner)
  holdBlock?: boolean;   // rules.holdBlock: holding catch braces (blocks at that height)
  hint?: string | null;  // a one-line tip for the moment (enemy behind you, they're open...)
  learned?: Partial<Record<Btn, boolean>>;   // used often enough: the label fades (unless it says something unusual)
}

function verbs(p: PromptPlayer): Record<Btn, Label> {
  const f = p.fighter;
  const fwd = p.intent.moveX * f.facing > 0.5, back = p.intent.moveX * f.facing < -0.5, dn = p.intent.moveY < -0.5;
  const thrown = f.sidearm ? f.weapon.sidearm : f.weapon.throwable;
  if (f.state.t === 'lock') return { sq: { text: 'MASH!' }, tri: { text: 'MASH!' }, ci: null, x: null, l1: null, r1: null };   // blade lock
  // The cut you'd throw from this stance, named by the weapon's data.
  const cut = (kind: 'normal' | 'reverse'): Label => {
    const m = f.weapon.moves.find((mv) => mv.stance === (f.sheathed ? 'mid' : f.stance) && mv.kind === kind);   // sheathed: the draw-cut is the mid cut
    return m ? { text: (f.sheathed ? 'Draw ' : '') + (m.name ?? (kind === 'normal' ? 'Cut' : 'Reverse')), kanji: f.sheathed ? '居合' : m.kanji } : null;
  };
  return {
    sq: cut('normal'),
    tri: cut('reverse'),
    ci: { text: 'Sidestep' },
    x: p.jump === false ? null : { text: 'Jump' },
    r1: p.throwBtn && p.throws && !f.disarmed && !f.sheathed && thrown ? { text: 'Throw' } : null,   // short: it sits beside the △ label
    l1: f.sheathed ? null : p.nearDrop ? { text: 'Pick up' } : dn && !fwd && !back && p.dirt && f.pos.y <= 0 ? { text: 'Dirt kick' } : back && !p.throwBtn && p.throws && !f.disarmed && thrown ? { text: `Throw ${thrown.name.toLowerCase()}` } : !p.catches ? null : fwd ? { text: 'Shove' } : f.disarmed ? (p.bareCatch ? { text: `Blade catch ${f.stance}` } : null)
      : f.state.t === 'catch' && f.state.brace ? { text: `Blocking ${f.state.stance}` } : { text: `Catch ${f.stance}`, kanji: p.holdBlock ? 'hold: block' : undefined },
  };
}

const KEY_OF: Record<Btn, Exclude<keyof KeyMap, 'jumpAlt'>> = { sq: 'normal', tri: 'reverse', ci: 'dodge', x: 'jump', l1: 'catch', r1: 'throw' };
const HELD: Record<Btn, (i: Intent) => boolean> = {
  sq: (i) => i.attackNormal, tri: (i) => i.attackReverse, ci: (i) => i.dodge, x: (i) => i.jump, l1: (i) => i.catch, r1: (i) => !!i.throw,
};

export function promptsHtml(p: PromptPlayer, over = false): string {
  const f = p.fighter;
  const free = (f.state.t === 'idle' || f.state.t === 'dodge' || f.state.t === 'lock') && f.hitstop === 0;
  const v = verbs(p);
  const parts = (Object.keys(POS) as Btn[]).map((b) => {
    const { x, y } = POS[b];
    const verb = v[b];
    const on = verb !== null;
    const cls = `pbtn${b === 'l1' || b === 'r1' ? ' shoulder' : ''}${on ? '' : ' off'}${HELD[b](p.intent) ? ' held' : ''}`;
    const key = p.pad ? '' : `<span class="pkey">${keyName(p.keys[KEY_OF[b]])}</span>`;
    // Learned: the usual label fades; unusual ones (Shove, Throw, Blade catch, Dirt kick, MASH!) always show.
    const usual = b === 'l1' ? !!verb && (verb.text.startsWith('Catch') || verb.text.startsWith('Blocking')) : b === 'r1' ? false : verb?.text !== 'MASH!';
    const text = verb && !(p.learned?.[b] && usual) ? `<span class="pverb" style="left:${x}px;top:${y + (b === 'l1' || b === 'r1' ? 22 : verb?.kanji ? 37 : 30)}px">${verb.text}${verb.kanji ? `<em>${verb.kanji}</em>` : ''}</span>` : '';
    return `<div class="${cls}" style="left:${x}px;top:${y}px;--c:${COLOR[b]}"><span class="pglyph">${GLYPH[b]}</span>${key}</div>${on ? text : ''}`;
  });
  // The stick: stance up/down, and crouch while at low.
  const up = p.pad ? '' : `<span class="pkey">${keyName(p.keys.up)}</span>`;
  const dn = p.pad ? '' : `<span class="pkey low">${keyName(p.keys.down)}</span>`;
  const stickLabel = f.sheathed ? 'Draw ↓' : f.stance === 'low' ? (f.crouching ? 'Rise' : 'Crouch ↓') : f.stance === 'high' && p.sheathe && !f.disarmed ? 'Hold ↑ sheathe' : 'Stance';
  parts.push(`<div class="pstick" style="left:50px;top:100px">✚${up}${dn}</div><span class="pverb" style="left:50px;top:134px">${stickLabel}</span>`);
  if (p.hint) parts.push(`<div class="phint">${p.hint}</div>`);
  // Learned every everyday button: the pad shrinks into a small corner reminder (a hint or an unusual
  // label like Shove / Throw / MASH! brings it back to full size).
  const unusual = (Object.keys(v) as Btn[]).some((b) => { const t = v[b]?.text ?? ''; return /^(Shove|Throw|Pick|Dirt|Blade|MASH|Draw)/.test(t); });
  const compact = !!p.learned && (['sq', 'tri', 'ci', 'x', 'l1'] as Btn[]).every((b) => p.learned![b]) && !p.hint && !unusual;
  return `<div class="prompts${over ? ' over' : free ? '' : ' busy'}${compact ? ' compact' : ''}">${parts.join('')}</div>`;
}

/** Stance ladder: 上 中 下 with the current stance lit (crouch shows under low). */
export function stanceHtml(f: Fighter, color: string): string {
  const rows: [string, string][] = [['high', '上'], ['mid', '中'], ['low', '下']];
  return `<div class="stance" style="--c:${color}">${rows.map(([s, k]) =>
    `<i class="${f.stance === s ? 'on' : ''}">${k}</i>`).join('')}${f.crouching ? '<b>伏</b>' : ''}</div>`;
}

export const PROMPTS_CSS = `
.hud .prompt-wrap { position: absolute; bottom: 10px; width: 350px; height: 195px; }
.hud .prompt-wrap { transform: scale(0.8); }
.hud .prompt-wrap.right { right: 6px; transform-origin: bottom right; } .hud .prompt-wrap.left { left: 40px; transform-origin: bottom left; }   /* the catch label hangs left of its button */
.hud .prompts { position: relative; width: 100%; height: 100%; transition: opacity 120ms; font-family: 'Trebuchet MS', sans-serif; }
.hud .prompts .phint { position: absolute; left: 0; right: 0; top: -34px; text-align: center; font: bold 15px 'Trebuchet MS', sans-serif; color: #fff8e4; text-shadow: 2px 2px 0 #000, -1px -1px 0 #000; animation: phint 0.5s ease-out; }
.hud .prompts .phint b { color: #e8383f; }
@keyframes phint { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.hud .prompts.busy { opacity: 0.6; }
.hud .prompts { transition: opacity 120ms, transform 300ms ease-out; }
.hud .prompts.compact { transform: scale(0.6); opacity: 0.55; }
.hud .prompt-wrap.left .prompts { transform-origin: bottom left; } .hud .prompt-wrap.right .prompts { transform-origin: bottom right; }
.hud .prompts.over { opacity: 0.45; }
.hud .pbtn { position: absolute; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #4a4a50, #1b1b1f 70%); border: 2px solid #0b0b0d;
  box-shadow: 0 2px 0 #000, inset 0 0 0 1px #5a5a60; display: grid; place-items: center; transition: transform 60ms; }
.hud .pbtn.shoulder { width: 54px; height: 22px; margin: -11px 0 0 -27px; border-radius: 9px 9px 5px 5px; }
.hud .pbtn .pglyph { color: var(--c); font-size: 19px; font-weight: bold; line-height: 1; text-shadow: 0 0 4px rgba(0,0,0,.8); }
.hud .pbtn.shoulder .pglyph { font-size: 12px; letter-spacing: 1px; }
.hud .pbtn.held { transform: scale(0.88); background: #d0101a !important; border-color: #ff4040 !important; box-shadow: 0 0 12px #d0101a; }
.hud .pbtn.held .pglyph { color: #fff !important; }
.hud .pbtn.off { opacity: 0.35; }
.hud .pkey { position: absolute; right: -9px; top: -10px; min-width: 16px; padding: 1px 3px; border-radius: 3px;
  background: #efe8d8; color: #1a1712; font: bold 10px/13px monospace; text-align: center; box-shadow: 0 1px 0 #6d6656; }
.hud .pverb { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; color: #f6efdc; font-size: 15px;
  font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 1px 6px 2px; border-radius: 3px;
  background: rgba(12, 10, 8, 0.78); text-shadow: 0 1px 0 #000; }
.hud .pverb em { display: block; font-style: normal; font-size: 12px; line-height: 1.1; text-align: center; color: #d8b56a; letter-spacing: 1px; }
.hud .pstick { position: absolute; width: 40px; height: 40px; margin: -20px 0 0 -20px; display: grid; place-items: center;
  color: #2a2a2e; font-size: 40px; line-height: 1; text-shadow: 0 0 0 #000, 1px 1px 0 #5a5a60, -1px -1px 0 #0b0b0d; }
.hud .pstick .pkey { right: -12px; top: -8px; } .hud .pstick .pkey.low { top: auto; bottom: -6px; }
.hud .stance { display: flex; flex-direction: column; gap: 2px; align-self: center; margin-left: 6px; font: bold 11px/1 serif; }
.hud .stance i { font-style: normal; width: 18px; text-align: center; padding: 2px 0; color: #6b655a; border-radius: 2px; }
.hud .stance i.on { color: #111; background: var(--c); }
.hud .stance b { font-size: 10px; color: var(--c); text-align: center; }
/* PS1 filter on: labels in the pixel font at whole PS1 pixels (the wrap is zoomed by --uiz and scaled 0.8). */
html.ps1 .hud .pverb { font: calc(var(--pxh, 1.333px) * 8 / 0.8)/1.3 'Press Start 2P', monospace; letter-spacing: 0; padding: 2px 5px; }
html.ps1 .hud .pverb em { font: calc(var(--pxh, 1.333px) * 12 / 0.8)/1.1 'DotGothic16', sans-serif; margin-top: 2px; }
html.ps1 .hud .pkey { font: calc(var(--pxh, 1.333px) * 7 / 0.8)/1.4 'Press Start 2P', monospace; }
html.ps1 .hud .pbtn.shoulder .pglyph { font: calc(var(--pxh, 1.333px) * 7 / 0.8)/1 'Press Start 2P', monospace; }
`;

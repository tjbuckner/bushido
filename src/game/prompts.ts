import type { Fighter } from '../sim/fighter';
import type { Intent } from '../sim/types';
import type { KeyMap } from '../input/input';

/**
 * Contextual button prompts, laid out like the controller (Wind Waker style): the four face buttons
 * in their diamond, L1 above, each labelled with what it does right now. Labels change with context
 * (catch -> shove while holding forward; cuts grey out when disarmed) and everything dims while the
 * fighter can't act. On keyboard, the key sits on top of each button.
 * Presentation only: reads the fighter and the player's current intent, never the sim's internals.
 */

type Btn = 'tri' | 'sq' | 'ci' | 'x' | 'l1';
const GLYPH: Record<Btn, string> = { tri: '△', sq: '□', ci: '○', x: '✕', l1: 'L1' };
const COLOR: Record<Btn, string> = { tri: '#4fc29a', sq: '#e07ab3', ci: '#e2605a', x: '#6f9ee6', l1: '#c9c2b4' };
/** Button centre (px) inside a 300 x 175 box; each label sits under its button. */
const POS: Record<Btn, { x: number; y: number }> = {
  l1: { x: 66, y: 22 },
  tri: { x: 210, y: 30 },
  sq: { x: 148, y: 80 },
  ci: { x: 272, y: 80 },
  x: { x: 210, y: 130 },
};

const KEY_NAMES: Record<string, string> = {
  Space: 'SPC', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', ShiftRight: 'R⇧', ShiftLeft: 'L⇧',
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
}

function verbs(p: PromptPlayer): Record<Btn, string | null> {
  const f = p.fighter;
  const fwd = p.intent.moveX * f.facing > 0.5;
  const armed = !f.disarmed;
  return {
    sq: armed ? 'Cut' : null,
    tri: armed ? 'Reverse' : null,
    ci: 'Dodge',
    x: 'Jump',
    l1: !p.catches ? null : fwd ? 'Shove' : `Catch ${f.stance}`,
  };
}

const KEY_OF: Record<Btn, keyof KeyMap> = { sq: 'normal', tri: 'reverse', ci: 'dodge', x: 'jump', l1: 'catch' };
const HELD: Record<Btn, (i: Intent) => boolean> = {
  sq: (i) => i.attackNormal, tri: (i) => i.attackReverse, ci: (i) => i.dodge, x: (i) => i.jump, l1: (i) => i.catch,
};

export function promptsHtml(p: PromptPlayer): string {
  const f = p.fighter;
  const free = (f.state.t === 'idle' || f.state.t === 'dodge') && f.hitstop === 0;
  const v = verbs(p);
  const parts = (Object.keys(POS) as Btn[]).map((b) => {
    const { x, y } = POS[b];
    const verb = v[b];
    const on = verb !== null;
    const cls = `pbtn${b === 'l1' ? ' shoulder' : ''}${on ? '' : ' off'}${HELD[b](p.intent) ? ' held' : ''}`;
    const key = p.pad ? '' : `<span class="pkey">${keyName(p.keys[KEY_OF[b]])}</span>`;
    const text = `<span class="pverb" style="left:${x}px;top:${y + (b === 'l1' ? 22 : 30)}px">${verb}</span>`;
    return `<div class="${cls}" style="left:${x}px;top:${y}px;--c:${COLOR[b]}"><span class="pglyph">${GLYPH[b]}</span>${key}</div>${on ? text : ''}`;
  });
  return `<div class="prompts${free ? '' : ' busy'}">${parts.join('')}</div>`;
}

/** Stance ladder: 上 中 下 with the current stance lit (crouch shows under low). */
export function stanceHtml(f: Fighter, color: string): string {
  const rows: [string, string][] = [['high', '上'], ['mid', '中'], ['low', '下']];
  return `<div class="stance" style="--c:${color}">${rows.map(([s, k]) =>
    `<i class="${f.stance === s ? 'on' : ''}">${k}</i>`).join('')}${f.crouching ? '<b>伏</b>' : ''}</div>`;
}

export const PROMPTS_CSS = `
.hud .prompt-wrap { position: absolute; bottom: 14px; width: 300px; height: 175px; }
.hud .prompt-wrap { transform: scale(0.7); }
.hud .prompt-wrap.right { right: 6px; transform-origin: bottom right; } .hud .prompt-wrap.left { left: 6px; transform-origin: bottom left; }
.hud .prompts { position: relative; width: 100%; height: 100%; transition: opacity 120ms; font-family: 'Trebuchet MS', sans-serif; }
.hud .prompts.busy { opacity: 0.6; }
.hud .pbtn { position: absolute; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #4a4a50, #1b1b1f 70%); border: 2px solid #0b0b0d;
  box-shadow: 0 2px 0 #000, inset 0 0 0 1px #5a5a60; display: grid; place-items: center; transition: transform 60ms; }
.hud .pbtn.shoulder { width: 54px; height: 22px; margin: -11px 0 0 -27px; border-radius: 9px 9px 5px 5px; }
.hud .pbtn .pglyph { color: var(--c); font-size: 19px; font-weight: bold; line-height: 1; text-shadow: 0 0 4px rgba(0,0,0,.8); }
.hud .pbtn.shoulder .pglyph { font-size: 12px; letter-spacing: 1px; }
.hud .pbtn.held { transform: scale(0.88); box-shadow: 0 0 10px var(--c), inset 0 0 0 1px var(--c); }
.hud .pbtn.off { opacity: 0.35; }
.hud .pkey { position: absolute; right: -9px; top: -10px; min-width: 16px; padding: 1px 3px; border-radius: 3px;
  background: #efe8d8; color: #1a1712; font: bold 10px/13px monospace; text-align: center; box-shadow: 0 1px 0 #6d6656; }
.hud .pverb { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; color: #f6efdc; font-size: 15px;
  font-weight: bold; letter-spacing: 1px; text-transform: uppercase; padding: 1px 6px 2px; border-radius: 3px;
  background: rgba(12, 10, 8, 0.78); text-shadow: 0 1px 0 #000; }
.hud .stance { display: flex; flex-direction: column; gap: 2px; align-self: center; margin-left: 6px; font: bold 11px/1 serif; }
.hud .stance i { font-style: normal; width: 18px; text-align: center; padding: 2px 0; color: #6b655a; border-radius: 2px; }
.hud .stance i.on { color: #111; background: var(--c); }
.hud .stance b { font-size: 10px; color: var(--c); text-align: center; }
`;

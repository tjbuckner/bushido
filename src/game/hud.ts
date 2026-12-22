import { PROMPTS_CSS, promptsHtml, type PromptPlayer } from './prompts';
import { playerColors } from '../render/ps1';
import { JP_NAMES } from './names';
import { HUMAN_BODY } from '../sim/body';
import type { Fighter } from '../sim/fighter';
import type { Zone } from '../sim/types';
import type { Match, Side } from './match';
import { countdownAt } from './match';
import { TUG } from './match';



/** Streets of Rage-style GO sign with 走れ (run!), pointing the runner's way. */
function runSign(dir: number, color: string): string {
  return `<div class="tug-run" style="position:absolute;top:30%;${dir > 0 ? 'right:3%' : 'left:3%'};text-align:center;animation:tugblink .5s steps(2) infinite">
    <svg viewBox="0 0 420 200" style="width:clamp(160px,24vw,320px);overflow:visible;filter:drop-shadow(0 6px 0 #000);${dir < 0 ? 'transform:scaleX(-1)' : ''}">
      <polygon points="10,52 250,52 250,8 410,100 250,192 250,148 10,148" fill="#d42a1c" stroke="#fff3c4" stroke-width="10" stroke-linejoin="round"/>
      <text x="150" y="128" text-anchor="middle" font-family="Anton,Impact,sans-serif" font-size="92" font-style="italic" fill="#fff3c4" stroke="#1a0804" stroke-width="6" paint-order="stroke" ${dir < 0 ? 'transform="translate(300,0) scale(-1,1)"' : ''}>RUN!</text>
    </svg>
    <div style="font-family:'Yuji Boku',serif;font-size:clamp(24px,3.4vw,46px);color:#fff3c4;margin-top:-4px;text-shadow:0 3px 0 #1a0804,0 0 10px ${color}">走れ！</div>
  </div>`;
}

/** The tug-of-war map: one cell per screen, 終 at each end, the current screen marked. */
function tugStrip(m: Match): string {
  const n = TUG.screens, run = m.runner;
  const cells: string[] = [];
  // Side 1's end on the left, side 0's on the right (side 0 runs toward +x).
  cells.push(`<span style="width:26px;height:26px;display:grid;place-items:center;border:2px solid ${playerColors()[1]};background:#120f0e;font-family:'Yuji Boku',serif;color:${playerColors()[1]}">終</span>`);
  for (let k = -n; k <= n; k++) {
    const cur = k === m.tug.screen;
    const fill = cur ? (run >= 0 ? playerColors()[run]! : '#cfc6ad') : '#2c2924';
    cells.push(`<span style="position:relative;width:${k === 0 ? 14 : 32}px;height:${k === 0 ? 14 : 11}px;${k === 0 ? 'transform:rotate(45deg)' : 'transform:skewX(-14deg)'};background:${fill};border:1px solid #000">${cur && run >= 0 ? `<span style="position:absolute;left:50%;top:-22px;transform:translateX(-50%) ${k === 0 ? 'rotate(-45deg)' : 'skewX(14deg)'};font:12px Anton,Impact,sans-serif;color:${playerColors()[run]}">${run === 0 ? '▶' : '◀'}</span>` : ''}</span>`);
  }
  cells.push(`<span style="width:26px;height:26px;display:grid;place-items:center;border:2px solid ${playerColors()[0]};background:#120f0e;font-family:'Yuji Boku',serif;color:${playerColors()[0]}">終</span>`);
  const who = run >= 0 ? `RIGHT OF WAY: ${m.sides[run]!.name}` : 'FIRST BLOOD TAKES RIGHT OF WAY';
  return `<div style="position:absolute;left:50%;top:3%;transform:translateX(-50%);display:flex;align-items:center;gap:7px;background:rgba(10,9,8,.75);padding:7px 12px;border:1px solid #2a2722">${cells.join('')}</div>
    <div style="position:absolute;left:50%;top:calc(3% + 46px);transform:translateX(-50%);color:#cfc6ad;font-size:11px;letter-spacing:.2em;text-shadow:0 2px 0 #000;white-space:nowrap">${who}</div>`;
}

/**
 * DOM overlay. No health bars (there's no health): a card per player with a portrait, names,
 * round pips, and a tiny wound diagram, because with one-hit kills the only lasting damage is a
 * crippled arm, and it's worth being able to read that at a glance.
 */

const ZONE_SHAPES: Record<Zone, string> = {
  head: '<circle cx="20" cy="9" r="6"/>',
  torso: '<rect x="13" y="16" width="14" height="20" rx="2"/>',
  armL: '<rect x="5" y="17" width="6" height="18" rx="2"/>',
  armR: '<rect x="29" y="17" width="6" height="18" rx="2"/>',
  legL: '<rect x="13" y="38" width="6" height="20" rx="2"/>',
  legR: '<rect x="21" y="38" width="6" height="20" rx="2"/>',
};

function doll(f: Fighter): string {
  const dead = f.state.t === 'dead';
  const parts = (Object.keys(ZONE_SHAPES) as Zone[]).map((z) => {
    const w = f.wounds[z], lim = HUMAN_BODY[z].limit;
    // The doll is drawn facing the viewer, so the fighter's left arm is on the doll's right.
    const fill = dead && HUMAN_BODY[z].fatal && w >= lim ? '#c0161e' : w >= lim ? '#c0161e' : w > 0 ? '#d08a2c' : dead ? '#4a1416' : '#5b564c';
    return ZONE_SHAPES[z].replace('/>', ` fill="${fill}"/>`);
  });
  return `<svg viewBox="0 0 40 60" class="doll" aria-label="wounds">${parts.join('')}</svg>`;
}


/** Who is playing on this screen, for the button prompts and stance ladders. */
export interface HudView {
  players: (PromptPlayer & { index: number; side: 'left' | 'right' })[];
  prompts: boolean;      // show the button prompts
  foeStance: boolean;    // show the opponent's stance ladder too
}

export class Hud {
  private root: HTMLElement;
  private cards: HTMLElement[];
  private banner: HTMLElement;
  private sub: HTMLElement;
  private flash: HTMLElement;
  private lastKey = '';

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.innerHTML = `
      <div class="card left"></div><div class="card right"></div><div class="card left b"></div><div class="card right b"></div>
      <div class="banner"><div class="big"></div><div class="small"></div></div>
      <div class="flash"></div><div class="tug"></div>
      <div class="prompt-wrap left"></div><div class="prompt-wrap right"></div>
      <div class="callouts left"></div><div class="callouts right"></div>
      <style>@keyframes tugblink { 50% { opacity: 0.25 } }${PROMPTS_CSS}
      /* Side banners (Street Fighter 6 style): a strip from the screen edge at mid-height on the side of
         the player who did it, newest at the bottom. */
      .hud .callouts { position: absolute; top: 36%; display: flex; flex-direction: column; gap: 5px; }
      .hud .callouts.left { left: 0; align-items: flex-start; } .hud .callouts.right { right: 0; align-items: flex-end; }
      .hud .callout { font: 900 24px/1 'Trebuchet MS', sans-serif; letter-spacing: 3px; color: #fff4d8; min-width: 250px; box-sizing: border-box;
        padding: 6px 60px 7px 22px; background: linear-gradient(90deg, var(--c) 0%, var(--c) 55%, transparent 100%);
        border-top: 1px solid rgba(255,244,216,0.35); border-bottom: 1px solid rgba(0,0,0,0.5); text-shadow: 2px 2px 0 #000;
        animation: callin 140ms cubic-bezier(.2,1.2,.4,1), callout 300ms ease-in forwards; animation-delay: 0s, var(--life); }
      .hud .callouts.right .callout { background: linear-gradient(270deg, var(--c) 0%, var(--c) 55%, transparent 100%); padding: 6px 22px 7px 60px; text-align: right; }
      .hud .callout small { display: block; font: bold 11px/1.3 sans-serif; letter-spacing: 1px; color: #f0e4c8; margin-top: 2px; }
      @keyframes callin { from { transform: translateX(-100%) } to { transform: none } }
      .hud .callouts.right .callout { animation-name: callinr, callout; }
      @keyframes callinr { from { transform: translateX(100%) } to { transform: none } }
      @keyframes callout { to { opacity: 0 } }
      </style>`;
    parent.appendChild(this.root);
    this.cards = [...this.root.querySelectorAll<HTMLElement>('.card')];
    this.banner = this.root.querySelector('.banner .big')!;
    this.sub = this.root.querySelector('.banner .small')!;
    this.flash = this.root.querySelector('.flash')!;
    this.tug = this.root.querySelector('.tug')!;
    this.promptEls = { left: this.root.querySelector('.prompt-wrap.left')!, right: this.root.querySelector('.prompt-wrap.right')! };
  }
  private tug: HTMLElement;
  private promptEls: Record<'left' | 'right', HTMLElement>;

  /**
   * Fighting-game style callout on one player's side ("PERFECT DODGE", "RIPOSTE"...), so the cool
   * thing that just happened is obvious. side 0 = left card, 1 = right card.
   */
  callout(side: number, text: string, sub = '', color = '#b8202a', life = 1.3): void {
    const box = this.root.querySelector<HTMLElement>(side === 0 ? '.callouts.left' : '.callouts.right');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'callout';
    el.style.setProperty('--c', color);
    el.style.setProperty('--life', `${life}s`);
    el.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild!.remove();
    setTimeout(() => el.remove(), (life + 0.5) * 1000);
  }

  set visible(on: boolean) { this.root.style.display = on ? '' : 'none'; }

  /** White screen flash for big moments (kills, perfect defense). */
  pop(strength = 0.6): void {
    this.flash.style.transition = 'none';
    this.flash.style.opacity = String(strength);
    requestAnimationFrame(() => { this.flash.style.transition = 'opacity 260ms ease-out'; this.flash.style.opacity = '0'; });
  }

  update(m: Match, extraSub = '', view?: HudView): void {
    this.cards.forEach((c, i) => { c.style.display = i < m.sides.length ? '' : 'none'; });
    m.sides.forEach((s, i) => {
      const f = m.world.fighters[i]!;
      const pips = m.structure === 'tug' ? `<span>${s.wins} kills</span>`
        : m.firstTo > 9
        ? `<span>${s.wins} wins</span>`                       // endless (bot vs bot) matches
        : Array.from({ length: m.firstTo }, (_, k) => `<span class="pip${k < s.wins ? ' on' : ''}">${k < s.wins ? '勝' : ''}</span>`).join('');
      const costume = s.look.costumes[0]!;
      const accent = s.costume > 0 ? '#4a5a7a' : Object.values(costume.colors)[0] ?? '#888';
      const pc = playerColors()[i] ?? accent;
      const jp = JP_NAMES[s.look.id] ?? '';
      const html = `
        <div class="frame" style="--pc:${pc}">
          <div class="portrait" style="background-image:url(${import.meta.env.BASE_URL}mockups/portraits/${s.look.id}.png)"></div>
          <div class="seal pxfont">${m.memberName(i)}</div>
        </div>
        <div class="meta">
          ${jp ? `<div class="jpname">${jp}</div>` : ''}
          <div class="enname pxfont">${s.look.name.replace(/^The /, '').toUpperCase()}${s.costume > 0 ? ' <i>ALT</i>' : ''}</div>
          <div class="pips">${pips}</div>
          ${m.world.rules.hpMode ? `<div class="hpbar"><i style="width:${Math.max(0, f.hp)}%"></i><b>${Math.max(0, Math.ceil(f.hp))}</b></div>` : ''}
          ${f.disarmed ? '<div class="status pxfont">DISARMED</div>' : ''}
          ${m.king ? (f.state.t === 'dead' && m.phase !== 'over' ? `<div class="relay pass pxfont">PASS THE PAD ▸ ${m.memberName(i)}</div>`
            : i === 0 && m.king.line.length ? `<div class="relay pxfont">IN LINE ▸ ${m.king.line.map((p) => `P${p + 1}`).join(' ')}</div>` : '') : ''}
          ${m.teamSize > 1 ? (f.state.t === 'dead' ? `<div class="relay pass pxfont">PASS THE PAD ▸ ${m.memberName(i)}</div>` : `<div class="relay pxfont">${Array.from({ length: m.teamSize }, (_, k) => `<i class="${k === m.up[i] ? 'on' : ''}">${k + 1}</i>`).join('')} NEXT ▸ ${m.memberName(i, m.nextUp(i))}</div>`) : ''}
        </div>
        ${doll(f)}`;
      if (this.cards[i]!.dataset.html !== html) { this.cards[i]!.innerHTML = html; this.cards[i]!.dataset.html = html; }
    });

    for (const side of ['left', 'right'] as const) {
      // Prompts stay up through the kill cam and the round end (dimmed), so a learner has time to look.
      const p = view?.prompts && (m.phase === 'fight' || m.phase === 'outcome' || m.phase === 'intro') ? view.players.find((q) => q.side === side) : undefined;
      const html = p ? promptsHtml(p, m.phase !== 'fight') : '';
      const el = this.promptEls[side];
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    }

    let big = '', jp = '', small = extraSub;
    const KANJI_NUM = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
    if (m.structure === 'tug') {
      // Tug of war: the map, and a RUN! sign while the runner has an open road.
      const run = m.runner, f = run >= 0 ? m.world.fighters[run] : undefined;
      const open = f && f.state.t !== 'dead' && m.world.fighters.some((o, i) => i !== run && o.state.t === 'dead') && m.phase === 'fight';
      const html = tugStrip(m) + (open ? runSign(run === 0 ? 1 : -1, playerColors()[run]!) : '');
      if (this.tug.dataset.html !== html) { this.tug.innerHTML = html; this.tug.dataset.html = html; }
    } else if (this.tug.dataset.html) { this.tug.innerHTML = ''; this.tug.dataset.html = ''; }
    const iai = m.structure === 'iai' && m.iai && m.phase !== 'over' ? m.iai : null;
    if (iai) {
      // The draw: no countdown; a lone "!" when it's time; the winner once the wound has burst.
      if (m.phase === 'intro') { big = 'THE DRAW'; jp = '居合'; small = m.round === 1 ? 'wait for the  !  then press a cut · too soon and you lose' : `round ${m.round}`; }
      else if (m.phase === 'fight') { if (m.phaseTick > iai.signalAt && iai.press.every((p) => p < 0)) { big = '!'; jp = '今'; } }
      else if (m.phase === 'outcome' && m.phaseTick >= 66) {
        const wi = m.log[m.log.length - 1]?.winner ?? -1;
        big = wi >= 0 ? `${m.memberName(wi)} WINS` : 'DRAW'; jp = wi >= 0 ? '勝' : '引分';
        small = m.lastResult + (extraSub ? ` · ${extraSub}` : '');
      }
    } else if (m.phase === 'intro') {
      const c = countdownAt(m.phaseTick);
      big = c > 0 ? String(c) : m.structure === 'tug' ? 'TUG OF WAR' : `ROUND ${m.round}`;
      jp = c > 0 ? KANJI_NUM[c] ?? '' : m.structure === 'tug' ? '綱引き' : `第${KANJI_NUM[m.round] ?? m.round}戦`;
      if (c === 0) small = '礼  —  bow';
    } else if (m.phase === 'fight' && m.phaseTick < 45 && (m.structure === 'duel' || m.round <= 1)) { big = 'BEGIN'; jp = '始め'; }
    else if (m.phase === 'outcome' && m.timeScale === 1 && m.phaseTick < 150) { const dbl = m.lastResult.startsWith('DOUBLE'); big = dbl ? 'DOUBLE KILL' : 'CUT DOWN'; jp = dbl ? '相討ち' : '斬'; small = m.lastResult; }   // after the kill cam's callout
    else if (m.phase === 'over') {
      const wi = m.matchWinner;
      big = wi >= 0 ? `${m.memberName(wi)} WINS` : 'DRAW'; jp = '勝利'; small = 'attack: rematch · Esc: menu';
    }
    const key = jp + big + small;
    if (key !== this.lastKey) {
      // Logo style: chunky red Japanese behind, white English over it.
      this.banner.innerHTML = big || jp ? `${jp ? `<span class="jp">${jp}</span>` : ''}<span class="en">${big}</span>` : '';
      this.sub.textContent = small;
      this.banner.parentElement!.style.opacity = big || small ? '1' : '0';
      this.lastKey = key;
    }
  }
}

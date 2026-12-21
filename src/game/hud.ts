import { HUMAN_BODY } from '../sim/body';
import type { Fighter } from '../sim/fighter';
import type { Zone } from '../sim/types';
import type { Match, Side } from './match';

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

function initials(s: Side): string {
  return s.look.name.split(/\s+/).filter((w) => !/^the$/i.test(w)).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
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
      <div class="card left"></div><div class="card right"></div>
      <div class="banner"><div class="big"></div><div class="small"></div></div>
      <div class="flash"></div>`;
    parent.appendChild(this.root);
    this.cards = [...this.root.querySelectorAll<HTMLElement>('.card')];
    this.banner = this.root.querySelector('.banner .big')!;
    this.sub = this.root.querySelector('.banner .small')!;
    this.flash = this.root.querySelector('.flash')!;
  }

  set visible(on: boolean) { this.root.style.display = on ? '' : 'none'; }

  /** White screen flash for big moments (kills, perfect defense). */
  pop(strength = 0.6): void {
    this.flash.style.transition = 'none';
    this.flash.style.opacity = String(strength);
    requestAnimationFrame(() => { this.flash.style.transition = 'opacity 260ms ease-out'; this.flash.style.opacity = '0'; });
  }

  update(m: Match, extraSub = ''): void {
    m.sides.forEach((s, i) => {
      const f = m.world.fighters[i]!;
      const pips = m.firstTo > 9
        ? `<span>${s.wins} wins</span>`                       // endless (bot vs bot) matches
        : Array.from({ length: m.firstTo }, (_, k) => `<span class="pip${k < s.wins ? ' on' : ''}"></span>`).join('');
      const costume = s.look.costumes[0]!;
      const accent = s.costume > 0 ? '#4a5a7a' : Object.values(costume.colors)[0] ?? '#888';
      const html = `
        <div class="portrait" style="background:${accent}">${initials(s)}</div>
        <div class="meta">
          <div class="pname">${s.name}</div>
          <div class="cname">${s.look.name.replace(/^The /, '')} · ${costume.name}${s.costume > 0 ? ' (alt)' : ''}</div>
          <div class="pips">${pips}</div>
          ${f.disarmed ? '<div class="status">DISARMED</div>' : ''}
        </div>
        ${doll(f)}`;
      if (this.cards[i]!.dataset.html !== html) { this.cards[i]!.innerHTML = html; this.cards[i]!.dataset.html = html; }
    });

    let big = '', small = extraSub;
    if (m.phase === 'intro') { big = m.phaseTick < 60 ? `ROUND ${m.round}` : 'BEGIN'; }
    else if (m.phase === 'outcome') { big = m.lastResult.startsWith('DOUBLE') ? 'DOUBLE KILL' : 'CUT DOWN'; small = m.lastResult; }
    else if (m.phase === 'over') {
      const w = m.sides[0].wins > m.sides[1].wins ? m.sides[0] : m.sides[1];
      big = `${w.name} WINS`; small = 'attack: rematch · Esc: menu';
    }
    const key = big + small;
    if (key !== this.lastKey) {
      this.banner.textContent = big;
      this.sub.textContent = small;
      this.banner.parentElement!.style.opacity = big || small ? '1' : '0';
      this.lastKey = key;
    }
  }
}

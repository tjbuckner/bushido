import { Party } from '../net/party';
import { newRoomCode, normalizeCode } from '../net/link';
import type { Hole } from './physics';
import { Round, type GolfMsg } from './round';
import { GOLFERS, golferLook } from './golfer';

/**
 * Online mini-golf: the lobby (create / join a room, start), the scoreboard, the scorecard between
 * holes, and the party glue. Rooms come from src/net/party.ts in the 'golf' namespace; golf's own
 * messages ride in party 'app' messages (round.ts). The host moves everyone on to the next hole.
 */

export type ShotMsg = Extract<GolfMsg, { t: 'shot' }>;
export interface GolfHooks {
  holes: Hole[];
  startHole(k: number): void;
  ghostShot(id: string, m: ShotMsg): void;
  /** Someone left: drop their ghost. */
  gone(id: string): void;
  name(): string;
  look(): string;
  solo(): void;
  /** The fighter choice changed (localStorage 'chanbara.look'). */
  lookChanged(): void;
}

const NAME_KEY = 'chanbara.name';
const BETWEEN_HOLES_MS = 4500, FINAL_CARD_MS = 9000;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class GolfOnline {
  party: Party | null = null;
  round: Round;
  /** Strokes so far on this hole, per member (from their shots), for the scoreboard. */
  live = new Map<string, number>();
  private status = '';
  private advanceTimer = 0;
  private cardUntil = 0;
  autoStart = 0;   // dev: the host starts once this many are in (?players=N)

  constructor(private hooks: GolfHooks, private el = { lobby: byId('lobby'), board: byId('board'), card: byId('card') }) {
    this.round = new Round(hooks.holes.length);
    this.renderLobby();
  }

  get active(): boolean { return !!this.party && this.round.playing; }
  get me(): string { return this.party?.me ?? ''; }
  ids(): string[] { return this.party?.members.map((m) => m.id) ?? []; }
  nameOf(id: string): string { return this.party?.member(id)?.name ?? id; }

  // ---- rooms ----

  async host(code = newRoomCode()): Promise<void> {
    this.status = 'Creating a room…'; this.renderLobby();
    try { this.wire(await Party.host(code, { name: this.hooks.name(), look: this.hooks.look() }, 'golf')); this.status = ''; }
    catch (e) { this.status = (e as Error).message; }
    this.renderLobby();
  }

  async join(raw: string): Promise<void> {
    const code = normalizeCode(raw);
    if (code.length !== 4) { this.status = 'Room codes are 4 letters.'; this.renderLobby(); return; }
    this.status = `Joining ${code}…`; this.renderLobby();
    try { this.wire(await Party.join(code, { name: this.hooks.name(), look: this.hooks.look() }, 'golf')); this.status = ''; }
    catch (e) { this.status = (e as Error).message; }
    this.renderLobby();
  }

  leave(why = ''): void {
    this.party?.close();
    this.party = null;
    this.round = new Round(this.hooks.holes.length);
    clearTimeout(this.advanceTimer);
    this.status = why;
    this.el.board.style.display = 'none';
    this.el.card.style.display = 'none';
    this.renderLobby(true);
  }

  private wire(p: Party): void {
    this.party = p;
    p.onClose = (why) => { if (this.party === p) this.leave(why); };
    p.onChange = () => {
      // Host: whoever just joined gets the state; whoever left may have been the one everyone was waiting for.
      if (p.isHost) {
        if (this.round.playing) p.sendApp({ t: 'sync', hole: this.round.hole, card: this.round.card, playing: true } satisfies GolfMsg);
        this.checkHoleOver();
        if (this.autoStart && !this.round.playing && p.members.length >= this.autoStart) { this.autoStart = 0; this.start(); }
      }
      for (const id of [...this.live.keys()]) if (!p.member(id)) { this.live.delete(id); this.hooks.gone(id); }
      this.render();
    };
    p.onMessage = (w, from) => {
      if (w.k === 'roster' || w.k === 'chat') { this.render(); return; }
      if (w.k !== 'app') return;
      this.receive(w.d as GolfMsg, w.from ?? from);
    };
  }

  private receive(m: GolfMsg, from: string): void {
    const wasPlaying = this.round.playing, wasHole = this.round.hole;
    const what = this.round.apply(m, from);
    if (what === 'start') { this.live.clear(); this.hooks.startHole(0); this.hideCard(); }
    else if (what === 'hole') { this.live.clear(); this.hooks.startHole(this.round.hole); this.hideCard(); }
    else if (what === 'over') { this.showCard(true); }
    else if (what === 'sync' && this.round.playing && (!wasPlaying || wasHole !== this.round.hole)) this.hooks.startHole(this.round.hole);
    else if (what === 'shot' && m.t === 'shot') { this.live.set(from, m.n); if (from !== this.me) this.hooks.ghostShot(from, m); }
    else if (what === 'done') {
      if (this.round.allDone(this.ids())) this.showCard(false);
      if (this.party?.isHost) this.checkHoleOver();
    }
    this.render();
  }

  /** Host: everyone here has finished: show the card, then on to the next hole (or the end). */
  private checkHoleOver(): void {
    const p = this.party;
    if (!p?.isHost || !this.round.allDone(this.ids()) || this.advanceTimer) return;
    const hole = this.round.hole;
    this.advanceTimer = window.setTimeout(() => {
      this.advanceTimer = 0;
      if (this.party === p && this.round.hole === hole && this.round.playing) p.sendApp({ t: 'hole', hole: hole + 1 } satisfies GolfMsg);
    }, BETWEEN_HOLES_MS);
  }

  start(): void { if (this.party?.isHost) this.party.sendApp({ t: 'start' } satisfies GolfMsg); }
  shot(m: ShotMsg): void { this.party?.sendApp(m); }
  done(hole: number, strokes: number): void { this.party?.sendApp({ t: 'done', hole, strokes } satisfies GolfMsg); }
  /** Who we're waiting for on this hole. */
  waitingFor(): string[] { return this.ids().filter((id) => this.round.row(id)[this.round.hole] === null).map((id) => this.nameOf(id)); }

  // ---- screens ----

  render(): void { this.renderLobby(); this.renderBoard(); }

  private renderLobby(show?: boolean): void {
    const L = this.el.lobby, p = this.party;
    if (show !== undefined) L.style.display = show ? 'block' : 'none';
    if (p && (this.round.playing || this.cardUntil > performance.now())) { L.style.display = 'none'; return; }   // in a round, or the scorecard is up
    if (L.style.display === 'none' && !p) return;
    if (p) L.style.display = 'block';
    const typing = document.activeElement instanceof HTMLInputElement && L.contains(document.activeElement);
    if (typing) return;   // don't wipe what's being typed
    if (!p) {
      L.innerHTML = `<h1>侍ゴルフ <small>SAMURAI MINI-GOLF</small></h1>
        <label>Your name <input id="g-name" maxlength="12" value="${esc(localStorage.getItem(NAME_KEY) ?? '')}" placeholder="Player"></label>
        <button id="g-look">◀ ${esc(golferLook(localStorage.getItem('chanbara.look')).name)} ▶</button>
        <button id="g-solo">PLAY SOLO</button>
        <button id="g-host">CREATE ROOM</button>
        <div class="row"><input id="g-code" maxlength="4" placeholder="CODE"><button id="g-join">JOIN</button></div>
        <p class="status">${esc(this.status)}</p>
        <p class="note">Everyone putts at the same time; other players' balls show as ghosts. 6 holes, lowest total wins.</p>`;
      const name = byId('g-name') as HTMLInputElement;
      name.onchange = () => { const v = name.value.trim().slice(0, 12); if (v) localStorage.setItem(NAME_KEY, v); else localStorage.removeItem(NAME_KEY); };
      byId('g-solo').onclick = () => { L.style.display = 'none'; this.hooks.solo(); };
      byId('g-look').onclick = () => {
        const i = GOLFERS.indexOf(golferLook(localStorage.getItem('chanbara.look')));
        localStorage.setItem('chanbara.look', GOLFERS[(i + 1) % GOLFERS.length]!.id);
        this.hooks.lookChanged(); this.renderLobby();
      };
      byId('g-host').onclick = () => { void this.host(); };
      const code = byId('g-code') as HTMLInputElement;
      code.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') void this.join(code.value); };
      byId('g-join').onclick = () => { void this.join(code.value); };
      for (const i of [name, code]) i.addEventListener('keydown', (e) => e.stopPropagation());
      return;
    }
    const over = !this.round.playing && Object.keys(this.round.card).length > 0;
    L.innerHTML = `<h1>侍ゴルフ <small>ROOM</small></h1>
      <div class="code">${esc(p.code)}</div>
      <ul class="members">${p.members.map((m) => `<li>${esc(m.name)}${m.id === p.me ? ' (you)' : ''}${m.id === 'H' ? ' ★' : ''}</li>`).join('')}</ul>
      ${p.isHost ? `<button id="g-start">${over ? 'PLAY AGAIN' : 'START ROUND'}</button>` : `<p class="note">Waiting for the host to start…</p>`}
      <button id="g-invite">COPY INVITE LINK</button>
      <button id="g-leave">LEAVE</button>
      <p class="status">${esc(this.status)}</p>`;
    if (p.isHost) byId('g-start').onclick = () => this.start();
    byId('g-invite').onclick = () => { void navigator.clipboard?.writeText(this.invite()); };
    byId('g-leave').onclick = () => this.leave();
  }

  invite(): string { return `${location.origin}${location.pathname}?room=${this.party?.code ?? ''}`; }

  /** The scoreboard in the corner: everyone's total against par, and this hole (✓ = holed out). */
  private renderBoard(): void {
    const B = this.el.board;
    if (!this.active) { B.style.display = 'none'; return; }
    B.style.display = 'block';
    const pars = this.hooks.holes.map((h) => h.par);
    const rows = this.ids().map((id) => {
      const done = this.round.row(id)[this.round.hole];
      const tp = this.round.toPar(id, pars);
      return `<tr${id === this.me ? ' class="me"' : ''}><td>${esc(this.nameOf(id))}</td><td>${tp === 0 ? 'E' : tp > 0 ? `+${tp}` : tp}</td><td>${done !== null ? `✓ ${done}` : this.live.get(id) ?? 0}</td></tr>`;
    });
    B.innerHTML = `<table><tr><th>HOLE ${this.round.hole + 1}</th><th>±</th><th>NOW</th></tr>${rows.join('')}</table>`;
  }

  /** The scorecard: after each hole for a few seconds, and at the end with the standings. */
  showCard(final: boolean): void {
    const C = this.el.card, holes = this.hooks.holes, ids = this.ids();
    const head = holes.map((h, i) => `<th>${i + 1}</th>`).join('');
    const pars = holes.map((h) => `<td>${h.par}</td>`).join('');
    const st = this.round.standings(ids);
    const rows = st.map((s) => `<tr${s.id === this.me ? ' class="me"' : ''}><td>${final ? `${s.place}. ` : ''}${esc(this.nameOf(s.id))}</td>${this.round.row(s.id).map((v) => `<td>${v ?? '·'}</td>`).join('')}<td><b>${s.total}</b></td></tr>`).join('');
    const top = st.filter((s) => s.place === 1).map((s) => esc(this.nameOf(s.id)));
    const title = final ? (top.length === 1 ? `${top[0]} WINS · 優勝` : top.length ? `${top.join(' & ')} TIE · 引分` : 'ROUND OVER') : `HOLE ${this.round.hole + 1} · ${esc(holes[this.round.hole]?.name ?? '')}`;
    C.innerHTML = `<h2>${title}</h2><table><tr><th></th>${head}<th>TOT</th></tr><tr class="par"><td>PAR</td>${pars}<td>${holes.reduce((s, h) => s + h.par, 0)}</td></tr>${rows}</table>
      ${final ? `<p class="note">${this.party?.isHost ? 'Back to the room to play again.' : 'The host can start another round.'}</p>` : '<p class="note">Next hole in a moment…</p>'}`;
    C.style.display = 'block';
    this.cardUntil = performance.now() + (final ? FINAL_CARD_MS : BETWEEN_HOLES_MS);
    if (final) window.setTimeout(() => { if (!this.round.playing && this.party) { this.hideCard(); this.renderLobby(true); } }, FINAL_CARD_MS);
  }
  hideCard(): void { this.el.card.style.display = 'none'; this.cardUntil = 0; }
}

function byId(id: string): HTMLElement { return document.getElementById(id)!; }

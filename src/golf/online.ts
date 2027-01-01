import { roundAwards, scrollHtml } from './scroll';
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
  /** My result on the current hole, if I've finished it (re-sent after a host hand-over). */
  myDone(): number | null;
  say(text: string, secs: number): void;
  /** How many times this player splashed this round (for the awards). */
  splashes?(id: string): number;
}

const NAME_KEY = 'chanbara.name';
const BETWEEN_HOLES_MS = 4500, FINAL_CARD_MS = 9000;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Player colours, in join order (red first: the film look keeps it; the rest still differ in brightness). */
export const PLAYER_COLOURS = ['#d0101a', '#6fa0ff', '#7ccf6a', '#f0c64e', '#e07ab8', '#9be0e0', '#c0a0ff', '#f0f0f0'];

export class GolfOnline {
  party: Party | null = null;
  round: Round;
  /** Strokes so far on this hole, per member (from their shots), for the scoreboard. */
  live = new Map<string, number>();
  private status = '';
  private advanceTimer = 0;
  private cardUntil = 0;
  autoStart = 0;   // dev: the host starts once this many are in (?players=N)
  /** After a host hand-over: the old scorecard by player name, until each player is back under a new id. */
  private carried = new Map<string, (number | null)[]>();
  migrating = false;

  constructor(private hooks: GolfHooks, private el = { lobby: byId('lobby'), board: byId('board'), card: byId('card') }) {
    this.round = new Round(hooks.holes.length);
    this.renderLobby();
  }

  get active(): boolean { return !!this.party && this.round.playing; }
  get me(): string { return this.party?.me ?? ''; }
  ids(): string[] { return this.party?.members.map((m) => m.id) ?? []; }
  nameOf(id: string): string { return this.party?.member(id)?.name ?? id; }
  /** Each player's colour: by their place in the member list, which every screen shares (ball ring, tag, sidebar). */
  colourOf(id: string): string { const i = this.ids().indexOf(id); return PLAYER_COLOURS[(i < 0 ? 0 : i) % PLAYER_COLOURS.length]!; }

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
    this.migrating = false;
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
    p.onClose = (why) => {
      if (this.party !== p) return;
      // The host vanished (closed the tab, lost the connection): carry on in the same room under a new host.
      if (!p.isHost && why === 'The host closed the room.' && p.members.length > 1) { void this.migrate(p); return; }
      this.leave(why);
    };
    p.onChange = () => {
      // Host: whoever just joined gets the state; whoever left may have been the one everyone was waiting for.
      if (p.isHost) {
        // Back after a hand-over: their old scores, merged into whatever row their new id already has.
        for (const m of p.members) {
          const row = this.carried.get(m.name);
          if (!row || m.id === p.me) continue;
          const cur = this.round.row(m.id);
          row.forEach((v, i) => { if (cur[i] === null || cur[i] === undefined) cur[i] = v; });
          this.carried.delete(m.name);
        }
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

  /**
   * Host hand-over. Party ids are handed out by the host, so they change: the scorecard is carried by
   * name. The guest who joined first becomes the host of the same code (the old host's peer id frees up
   * a moment after it disconnects); the others rejoin it and re-send their result for this hole.
   */
  private async migrate(old: Party): Promise<void> {
    this.migrating = true;
    const code = old.code, me = old.me, myName = this.hooks.name();
    const guests = old.members.filter((m) => m.id !== 'H').sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    const heir = guests[0]?.id === me;
    this.carried = new Map(old.members.map((m) => [m.name, this.round.row(m.id)] as const));
    for (const m of old.members) if (m.id !== me) this.hooks.gone(m.id);
    this.live.clear();
    this.party = null;
    old.close(true);
    this.hooks.say(heir ? 'The host left · you are the host now…' : 'The host left · reconnecting…', 4);
    const card = this.round.card, hole = this.round.hole, playing = this.round.playing;
    const deadline = performance.now() + 30000;
    for (let attempt = 0; performance.now() < deadline && this.migrating; attempt++) {
      await new Promise((r) => setTimeout(r, heir ? 1200 : 2500 + attempt * 500));
      try {
        const p = heir ? await Party.host(code, { name: myName, look: this.hooks.look() }, 'golf') : await Party.join(code, { name: myName, look: this.hooks.look() }, 'golf');
        if (!this.migrating) { p.close(true); return; }
        this.migrating = false;
        this.round.card = {};
        if (heir) { this.round.card.H = this.carried.get(myName) ?? card[me] ?? []; this.carried.delete(myName); this.round.hole = hole; this.round.playing = playing; }
        this.wire(p);
        // Back in: re-send my result for this hole (the new host may never have heard it).
        window.setTimeout(() => { const n = this.hooks.myDone(); if (n !== null && this.party === p) this.done(this.round.hole, n); }, heir ? 0 : 800);
        if (heir) this.checkHoleOver();
        this.render();
        return;
      } catch { /* the old id isn't free yet, or the new host isn't up yet: try again */ }
    }
    this.migrating = false;
    this.leave('The host left and the room could not be kept going.');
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
        <p class="note">Everyone putts at the same time; other players' balls show as ghosts. ${this.hooks.holes.length} holes, lowest total wins.</p>`;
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

  /** The standings down the side: place, each player's colour, name, total against par, and this hole (✓ = holed out). */
  private renderBoard(): void {
    const B = this.el.board;
    if (!this.active) { B.style.display = 'none'; return; }
    B.style.display = 'block';
    const pars = this.hooks.holes.map((h) => h.par);
    const st = this.ids().map((id) => ({ id, tp: this.round.toPar(id, pars) })).sort((a, b) => a.tp - b.tp);
    const rows = st.map(({ id, tp }, i) => {
      const done = this.round.row(id)[this.round.hole], place = `${st.findIndex((s) => s.tp === tp) + 1}`;   // ties share a place
      const c = this.colourOf(id);
      return `<li${id === this.me ? ' class="me"' : ''} style="border-left-color:${c}"><span class="pl">${place}</span><span class="sw" style="background:${c}"></span><span class="nm">${esc(this.nameOf(id))}</span>`
        + `<span class="tp">${tp === 0 ? 'E' : tp > 0 ? `+${tp}` : tp}</span><span class="now">${done !== null ? `✓${done}` : `${this.live.get(id) ?? 0}`}</span></li>`;
    });
    B.innerHTML = `<div class="bh">STANDINGS · 順位</div><ol>${rows.join('')}</ol>`;
  }

  /** The scorecard: after each hole for a few seconds, and at the end with the standings. */
  showCard(final: boolean): void {
    const C = this.el.card, holes = this.hooks.holes, ids = this.ids();
    const st = this.round.standings(ids);
    const top = st.filter((s) => s.place === 1).map((s) => esc(this.nameOf(s.id)));
    const title = final ? (top.length === 1 ? `${top[0]} WINS` : top.length ? `${top.join(' & ')} TIE` : 'ROUND OVER') : `HOLE ${this.round.hole + 1} · ${esc(holes[this.round.hole]?.name ?? '')}`;
    C.innerHTML = scrollHtml({
      awards: final ? roundAwards(st.map((s) => ({ name: this.nameOf(s.id), scores: this.round.row(s.id), splashes: this.hooks.splashes?.(s.id) })), holes.map((h) => h.par)) : undefined,
      title, jp: final ? (top.length > 1 ? '引分' : '決着') : holes[this.round.hole]?.jp, pars: holes.map((h) => h.par), justPlayed: this.round.hole, winner: final && top.length === 1,
      rows: st.map((s) => ({ name: this.nameOf(s.id), colour: this.colourOf(s.id), me: s.id === this.me, scores: this.round.row(s.id), total: s.total, place: final ? s.place : undefined })),
      note: final ? (this.party?.isHost ? 'Back to the room to play again.' : 'The host can start another round.') : 'Next hole in a moment…',
    });
    C.style.display = 'block';
    this.cardUntil = performance.now() + (final ? FINAL_CARD_MS : BETWEEN_HOLES_MS);
    if (final) window.setTimeout(() => { if (!this.round.playing && this.party) { this.hideCard(); this.renderLobby(true); } }, FINAL_CARD_MS);
  }
  hideCard(): void { this.el.card.style.display = 'none'; this.cardUntil = 0; }
}

function byId(id: string): HTMLElement { return document.getElementById(id)!; }

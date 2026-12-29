import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { NetMsg } from './rollback';
import { BUILD_ID, iceConfig, peerId, type StartSettings } from './link';
import { bracketChampion, nextBracketPair, type Bracket } from './bracket';

/**
 * The party: a Halo-style room of up to 8 friends that stays together across matches and modes.
 * A star around the host (WebRTC via PeerJS; the room code is the host's peer id): every guest
 * connects to the host only. In a match:
 * - the fighters (2 for a duel, 4 for 2v2, 3-4 for a free-for-all) run rollback (rollback.ts) with
 *   their 'net' messages relayed by the host to the other fighters (or straight to it when the host fights);
 * - the host taps those messages, joins the input streams frame by frame (FeedBuilder) and
 *   streams the confirmed frames to everyone else, who watch by replaying them (spectate.ts).
 * Rollback only involves the fighters, so spectators cost them nothing.
 * Late joiners get the whole feed so far and fast-forward to the live frame.
 */

export const MAX_PARTY = 8;

export interface Member { id: string; name: string; look: string }

/** Who fights at once: a 1v1 duel, 2v2 (the first two in the line against the next two), up to 4 for themselves,
 *  or a knockout tournament of 1v1 matches (bracket.ts). */
export type MatchKind = 'duel' | 'teams' | 'ffa' | 'bracket';

/** What the host decides and everyone shows in the lobby (rides along with every roster). */
export interface LobbyState {
  format: 'winner' | 'rotate';        // winner stays on (loser to the back) / everyone rotates (both to the back)
  firstTo: number;
  kind?: MatchKind;                   // missing = duel
  queue: string[];                    // member ids in fighting order; the first few fight next (matchSize)
  fighters: string[] | null;          // the match in progress, by slot (= side; in 2v2, slot i is on team i % 2)
  teams?: boolean;                    // the match in progress is 2v2
  bracket?: Bracket | null;           // the tournament (kind 'bracket'): kept after it ends, to show the champion
  table: Record<string, { w: number; l: number; kills: number; deaths: number }>;
  last: MatchResult | null;           // the previous match: the lobby's scoreboard
  games: number;                      // matches played this session
}

export interface MatchResult {
  ids: string[]; names: string[]; wins: number[];   // fighters by slot (2v2: team i % 2)
  winner: string | null;              // member id (2v2: the winning team's first member), null = abandoned / draw
  winners?: string[];                 // everyone who won (2v2: both members)
  teams?: boolean;
  rounds: number;
  /** Per-fighter totals for the scoreboard and accolades. */
  stats: FighterTally[];
  accolades: { title: string; jp: string; who: string; why: string }[];
}
export interface FighterTally { kills: number; deaths?: number; perfects: number; evades: number; catches: number; throws: number; dishonour: number; fastest: number }

export type PartyMsg =
  | { k: 'hello'; name: string; look: string; v: string }                     // guest -> host on connect
  | { k: 'welcome'; you: string }                                              // host -> new guest
  | { k: 'roster'; members: Member[]; lobby: LobbyState }                     // host -> all, on any change
  | { k: 'pick'; look?: string; name?: string }                               // guest -> host: my character / name
  | { k: 'chat'; text: string; from?: string }                                // guest -> host (from filled in) -> all
  | { k: 'net'; m: NetMsg }                                                    // fighter <-> host (relayed to the other fighter)
  | { k: 'start'; s: StartSettings; fighters: string[]; names: string[]; looks: string[]; feed: number[] }   // host -> all
  | { k: 'feed'; start: number; ins: number[] }                               // host -> spectators: confirmed frames' inputs, flattened
  | { k: 'end' }                                                               // host -> all: back to the lobby
  | { k: 'call'; ids: string[]; secs: number | null }                         // host -> all: "get ready", these two are up next (secs: auto-start)
  | { k: 'app'; d: unknown; from?: string }                                   // another game's own message (golf): guest -> host (from filled in) -> all
  | { k: 'ping'; t: number } | { k: 'pong'; t: number }
  | { k: 'bye'; why?: string };

/** How many fight in the next match: a duel 2; 2v2 needs 4 (with 3 in the room it becomes a free-for-all); free-for-all up to 4;
 *  a tournament 2 (a finished one makes way for a new draw). */
export function matchSize(l: LobbyState): number {
  const n = l.queue.length, kind = l.kind ?? 'duel';
  if (n < 2) return 0;
  if (kind === 'bracket') return tournamentLive(l) ? (nextBracketPair(l.bracket!) ? 2 : 0) : 2;
  return kind === 'duel' ? 2 : kind === 'teams' ? (n >= 4 ? 4 : Math.min(n, 3)) : Math.min(n, 4);
}
/** A tournament is under way (drawn, no champion yet). */
export const tournamentLive = (l: LobbyState): boolean => (l.kind ?? 'duel') === 'bracket' && !!l.bracket && bracketChampion(l.bracket) === undefined;
/** Who fights next, by slot (2v2: team = slot % 2). Empty when a new tournament still has to be drawn (hostStart draws it). */
export function nextFighters(l: LobbyState): string[] {
  const n = matchSize(l);
  if (n < 2) return [];
  if ((l.kind ?? 'duel') === 'bracket') return tournamentLive(l) ? [...nextBracketPair(l.bracket!)!.ids] : [];
  const q = l.queue.slice(0, n);
  return nextIsTeams(l) ? [q[0]!, q[2]!, q[1]!, q[3]!] : q;
}
/** Is the next match 2v2? */
export const nextIsTeams = (l: LobbyState): boolean => (l.kind ?? 'duel') === 'teams' && matchSize(l) === 4;

/**
 * Joins the fighters' input streams. Each 'in' message carries one fighter's packed inputs from
 * `start`; a frame is confirmed once every fighter's is known. Keeps everything since the match began, for late joiners.
 */
export class FeedBuilder {
  readonly all: number[] = [];                  // flattened [slot0, slot1, ...] per confirmed frame
  private got: Map<number, number>[];
  constructor(readonly slots = 2) { this.got = Array.from({ length: slots }, () => new Map<number, number>()); }
  add(slot: number, m: NetMsg): void {
    if (m.t !== 'in') return;
    const map = this.got[slot];
    if (!map) return;
    m.inputs.forEach((v, k) => { const f = m.start + k; if (f >= this.all.length / this.slots && !map.has(f)) map.set(f, v); });
  }
  /** Newly confirmed frames since the last call (start frame + flattened inputs), or null. */
  take(): { start: number; ins: number[] } | null {
    const start = this.all.length / this.slots, ins: number[] = [];
    for (let f = start; this.got.every((g) => g.has(f)); f++) {
      for (const g of this.got) { ins.push(g.get(f)!); g.delete(f); }
    }
    if (!ins.length) return null;
    this.all.push(...ins);
    return { start, ins };
  }
}

interface Conn { id: string; conn: DataConnection; rtt: number; lastHeard: number }
const SILENT_MS = 10000;

export class Party {
  /** My member id: 'H' for the host, 'G1'.. for guests (given by the host's welcome). */
  me = '';
  members: Member[] = [];
  lobby: LobbyState = { format: 'winner', firstTo: 3, queue: [], fighters: null, table: {}, last: null, games: 0 };
  /** Host only: the match being relayed, and the feed it builds for spectators. */
  feed: FeedBuilder | null = null;
  /** Everything a member receives (after the host's own routing), plus the id it came from. */
  onMessage: (w: PartyMsg, from: string) => void = () => {};
  /** Host: a guest joined or left (the roster is already updated and sent). Guest: the host went away. */
  onChange: () => void = () => {};
  onClose: (why: string) => void = () => {};
  private conns = new Map<string, Conn>();
  private nextGuest = 1;
  private pingTimer = 0;
  private closed = false;

  private constructor(private peer: Peer, readonly role: 'host' | 'guest', readonly code: string) {
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1000); });
    // Ping everyone each second. A connection silent for SILENT_MS is gone: a crashed or killed browser
    // doesn't always close its data channel, and nothing else would notice. (Pings are answered from the
    // message handler, which isn't throttled in background tabs, so a hidden tab still answers.)
    this.pingTimer = window.setInterval(() => {
      const now = performance.now();
      for (const c of [...this.conns.values()]) {
        if (now - c.lastHeard > SILENT_MS) { this.lost(c.id); continue; }
        this.sendConn(c, { k: 'ping', t: now });
      }
    }, 1000);
  }

  get isHost(): boolean { return this.role === 'host'; }
  /** Round-trip time to the host (guests) or the slowest guest (host), ms. */
  get rtt(): number { let r = 0; for (const c of this.conns.values()) r = Math.max(r, c.rtt); return r; }
  /** When anything last arrived from `id` (guests: the host). */
  lastHeard(id?: string): number {
    const c = id ? this.conns.get(id) : this.conns.values().next().value;
    return c ? c.lastHeard : performance.now();
  }
  member(id: string): Member | undefined { return this.members.find((m) => m.id === id); }

  /** Create a room. Resolves once the room exists. */
  static async host(code: string, me: { name: string; look: string }, game = 'chanbara'): Promise<Party> {
    const config = await iceConfig();
    const peer = new Peer(peerId(code, game), config ? { config } : {});
    return new Promise((resolve, reject) => {
      const p = new Party(peer, 'host', code);
      p.me = 'H';
      p.members = [{ id: 'H', name: me.name, look: me.look }];
      p.lobby.queue = ['H'];
      p.lobby.table.H = { w: 0, l: 0, kills: 0, deaths: 0 };
      peer.on('open', () => resolve(p));
      peer.on('error', (e) => reject(new Error(e.type === 'unavailable-id' ? 'That room code is taken, try again.' : `Network error: ${e.type}`)));
      peer.on('connection', (conn) => {
        conn.on('open', () => {
          if (p.members.length >= MAX_PARTY) { conn.send({ k: 'bye', why: `The room is full (${MAX_PARTY} players).` }); setTimeout(() => conn.close(), 200); return; }
          const id = `G${p.nextGuest++}`;
          p.attach(id, conn);
        });
      });
    });
  }

  /** Join a room. Resolves once connected (the host's welcome and roster follow). */
  static async join(code: string, me: { name: string; look: string }, game = 'chanbara'): Promise<Party> {
    const config = await iceConfig();
    const peer = new Peer(config ? { config } : {});
    return new Promise((resolve, reject) => {
      const p = new Party(peer, 'guest', code);
      const fail = (msg: string) => { reject(new Error(msg)); peer.destroy(); };
      const timer = setTimeout(() => fail('Could not reach that room. Check the code, or the host may have left.'), 12000);
      peer.on('error', (e) => { clearTimeout(timer); fail(e.type === 'peer-unavailable' ? `No room called ${code}.` : `Network error: ${e.type}`); });
      peer.on('open', () => {
        const conn = peer.connect(peerId(code, game), { reliable: true, serialization: 'json' });
        p.attach('H', conn);
        conn.on('open', () => { clearTimeout(timer); p.toHost({ k: 'hello', name: me.name, look: me.look, v: BUILD_ID }); resolve(p); });
      });
    });
  }

  private attach(id: string, conn: DataConnection): void {
    const c: Conn = { id, conn, rtt: 0, lastHeard: performance.now() };
    this.conns.set(id, c);
    conn.on('data', (d) => {
      const w = d as PartyMsg;
      c.lastHeard = performance.now();
      if (w.k === 'ping') this.sendConn(c, { k: 'pong', t: w.t });
      else if (w.k === 'pong') c.rtt = c.rtt ? c.rtt * 0.8 + (performance.now() - w.t) * 0.2 : performance.now() - w.t;
      else if (this.isHost) this.hostReceive(c, w);
      else this.guestReceive(w);
    });
    const gone = () => this.lost(id);
    conn.on('close', gone);
    conn.on('error', gone);
  }

  private lost(id: string): void {
    if (!this.conns.has(id) || this.closed) return;
    this.conns.delete(id);
    if (!this.isHost) { this.onClose('The host closed the room.'); return; }
    const was = this.member(id);
    this.members = this.members.filter((m) => m.id !== id);
    this.lobby.queue = this.lobby.queue.filter((q) => q !== id);
    if (was) this.broadcast({ k: 'chat', from: '', text: `${was.name} left.` });
    this.sendRoster();
    this.onChange();
  }

  // ---- host side ----

  private hostReceive(c: Conn, w: PartyMsg): void {
    if (w.k === 'hello') {
      if (w.v !== BUILD_ID) { this.sendConn(c, { k: 'bye', why: 'You and the host are on different versions of the game: both refresh the page.' }); setTimeout(() => c.conn.close(), 300); return; }
      this.members.push({ id: c.id, name: cleanName(w.name, c.id), look: w.look });
      this.lobby.queue.push(c.id);
      this.lobby.table[c.id] ??= { w: 0, l: 0, kills: 0, deaths: 0 };
      this.sendConn(c, { k: 'welcome', you: c.id });
      this.sendRoster();
      this.broadcast({ k: 'chat', from: '', text: `${cleanName(w.name, c.id)} joined.` });
      this.onChange();
      return;
    }
    if (w.k === 'pick') {
      const m = this.member(c.id);
      if (m) { if (w.look) m.look = w.look; if (w.name) m.name = cleanName(w.name, c.id); this.sendRoster(); this.onChange(); }
      return;
    }
    if (w.k === 'chat') {
      const msg: PartyMsg = { k: 'chat', from: this.member(c.id)?.name ?? c.id, text: String(w.text).slice(0, 160) };
      this.broadcast(msg);
      return;
    }
    if (w.k === 'net') { this.relayNet(c.id, w.m); return; }
    if (w.k === 'app') { this.broadcast({ k: 'app', d: w.d, from: c.id }); return; }
    if (w.k === 'bye') { this.lost(c.id); c.conn.close(); }
  }

  /** A fighter's rollback message: tap it for the feed, then pass it to the other fighters. */
  relayNet(from: string, m: NetMsg): void {
    const f = this.lobby.fighters;
    if (!f) return;
    const slot = f.indexOf(from);
    if (slot < 0 || m.s !== slot) return;
    this.feed?.add(slot, m);
    for (const to of f) {
      if (to === from) continue;
      if (to === this.me) this.onMessage({ k: 'net', m }, from);
      else this.sendTo(to, { k: 'net', m });
    }
    this.pumpFeed();
  }

  /** Send newly confirmed frames to everyone who isn't fighting (the host's own spectating included). */
  pumpFeed(): void {
    const f = this.lobby.fighters, next = this.feed?.take();
    if (!f || !next) return;
    const msg: PartyMsg = { k: 'feed', start: next.start, ins: next.ins };
    for (const c of this.conns.values()) if (!f.includes(c.id)) this.sendConn(c, msg);
    if (!f.includes(this.me)) this.onMessage(msg, this.me);
  }

  sendRoster(): void { this.broadcast({ k: 'roster', members: this.members, lobby: this.lobby }); }

  /** Host: to every guest, and to myself (so host and guests handle the same messages). */
  broadcast(w: PartyMsg): void {
    for (const c of this.conns.values()) this.sendConn(c, w);
    this.onMessage(w, this.me);
  }

  sendTo(id: string, w: PartyMsg): void {
    if (id === this.me) { this.onMessage(w, this.me); return; }
    const c = this.conns.get(id);
    if (c) this.sendConn(c, w);
  }

  // ---- guest side ----

  private guestReceive(w: PartyMsg): void {
    if (w.k === 'welcome') { this.me = w.you; return; }
    if (w.k === 'roster') { this.members = w.members; this.lobby = w.lobby; }
    if (w.k === 'bye') { this.onClose(w.why ?? 'The host closed the room.'); this.close(true); return; }
    this.onMessage(w, 'H');
  }

  toHost(w: PartyMsg): void { const c = this.conns.get('H'); if (c) this.sendConn(c, w); }

  // ---- both ----

  /** My rollback message to the other fighters. */
  sendNet(m: NetMsg): void {
    if (this.isHost) this.relayNet(this.me, m);
    else this.toHost({ k: 'net', m });
  }

  /** Another game's message to everyone in the room (the sender included, as with chat). */
  sendApp(d: unknown): void {
    if (this.isHost) this.broadcast({ k: 'app', d, from: this.me });
    else this.toHost({ k: 'app', d });
  }

  say(text: string): void {
    if (this.isHost) this.broadcast({ k: 'chat', from: this.member(this.me)?.name ?? 'HOST', text: text.slice(0, 160) });
    else this.toHost({ k: 'chat', text });
  }

  /** My character or name changed. */
  pick(p: { look?: string; name?: string }): void {
    if (this.isHost) { const m = this.member(this.me); if (m) { if (p.look) m.look = p.look; if (p.name) m.name = cleanName(p.name, 'H'); } this.sendRoster(); }
    else this.toHost({ k: 'pick', ...p });
  }

  /** Console helper (__netRoute): is the link to the host (or the first guest) direct or through TURN? */
  async detectRoute(): Promise<string> {
    const c = this.conns.values().next().value as Conn | undefined;
    if (!c) return 'no connections';
    try {
      const stats = await c.conn.peerConnection.getStats();
      let pairLocal = '';
      stats.forEach((s: { type: string; state?: string; nominated?: boolean; selected?: boolean; localCandidateId?: string }) => {
        if (s.type === 'candidate-pair' && s.state === 'succeeded' && (s.nominated || s.selected) && s.localCandidateId) pairLocal = s.localCandidateId;
      });
      const local = pairLocal ? (stats.get(pairLocal) as { candidateType?: string } | undefined) : undefined;
      return local?.candidateType === 'relay' ? 'relay' : local?.candidateType ? 'direct' : '?';
    } catch { return '?'; }
  }

  private sendConn(c: Conn, w: PartyMsg): void { if (c.conn.open) c.conn.send(w); }

  close(silent = false): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pingTimer);
    if (!silent) for (const c of this.conns.values()) this.sendConn(c, { k: 'bye', why: this.isHost ? 'The host closed the room.' : undefined });
    setTimeout(() => this.peer.destroy(), 150);
  }
}

export function cleanName(s: string, fallback: string): string {
  const n = String(s ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 12);
  return n || fallback;
}

/**
 * Who fights next, from the queue (host). Winner stays on: the winners keep the front (a 2v2 team
 * stays together), the losers go to the back. Rotate: everyone who fought goes to the back.
 * A queue of two is always the same pair.
 */
export function advanceQueue(l: LobbyState, winners: readonly string[]): void {
  const f = l.fighters;
  if (!f) return;
  const rest = l.queue.filter((q) => !f.includes(q));
  const present = (id: string) => l.queue.includes(id);
  const w = f.filter((x) => winners.includes(x) && present(x)), lo = f.filter((x) => !winners.includes(x) && present(x));
  if (l.format === 'winner' && w.length) l.queue = [...w, ...rest, ...lo];
  else l.queue = [...rest, ...f.filter(present)];
}

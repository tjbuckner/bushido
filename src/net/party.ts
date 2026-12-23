import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { NetMsg } from './rollback';
import { BUILD_ID, iceConfig, peerId, type StartSettings } from './link';

/**
 * The party: a Halo-style room of up to 8 friends that stays together across matches and modes.
 * A star around the host (WebRTC via PeerJS; the room code is the host's peer id): every guest
 * connects to the host only. In a match:
 * - the two fighters run rollback (rollback.ts) with their 'net' messages relayed by the host
 *   (or straight to it when the host is one of them);
 * - the host taps those messages, joins the two input streams frame by frame (FeedBuilder) and
 *   streams the confirmed pairs to everyone else, who watch by replaying them (spectate.ts).
 * Rollback only ever involves two players, so spectators cost the fighters nothing.
 * Late joiners get the whole feed so far and fast-forward to the live frame.
 */

export const MAX_PARTY = 8;

export interface Member { id: string; name: string; look: string }

/** What the host decides and everyone shows in the lobby (rides along with every roster). */
export interface LobbyState {
  format: 'winner' | 'rotate';        // winner stays on (loser to the back) / everyone rotates (both to the back)
  firstTo: number;
  queue: string[];                    // member ids in fighting order; the first two fight next
  fighters: [string, string] | null;  // the match in progress
  table: Record<string, { w: number; l: number; kills: number; deaths: number }>;
  last: MatchResult | null;           // the previous match: the lobby's scoreboard
  games: number;                      // matches played this session
}

export interface MatchResult {
  ids: [string, string]; names: [string, string]; wins: [number, number];
  winner: string | null;              // member id, null = abandoned / draw
  rounds: number;
  /** Per-fighter totals for the scoreboard and accolades. */
  stats: [FighterTally, FighterTally];
  accolades: { title: string; jp: string; who: string; why: string }[];
}
export interface FighterTally { kills: number; perfects: number; evades: number; catches: number; throws: number; dishonour: number; fastest: number }

export type PartyMsg =
  | { k: 'hello'; name: string; look: string; v: string }                     // guest -> host on connect
  | { k: 'welcome'; you: string }                                              // host -> new guest
  | { k: 'roster'; members: Member[]; lobby: LobbyState }                     // host -> all, on any change
  | { k: 'pick'; look?: string; name?: string }                               // guest -> host: my character / name
  | { k: 'chat'; text: string; from?: string }                                // guest -> host (from filled in) -> all
  | { k: 'net'; m: NetMsg }                                                    // fighter <-> host (relayed to the other fighter)
  | { k: 'start'; s: StartSettings; fighters: [string, string]; names: [string, string]; looks: [string, string]; feed: number[] }   // host -> all
  | { k: 'feed'; start: number; ins: number[] }                               // host -> spectators: confirmed input pairs, flattened
  | { k: 'end' }                                                               // host -> all: back to the lobby
  | { k: 'call'; ids: string[]; secs: number | null }                         // host -> all: "get ready", these two are up next (secs: auto-start)
  | { k: 'ping'; t: number } | { k: 'pong'; t: number }
  | { k: 'bye'; why?: string };

/**
 * Joins the two fighters' input streams. Each 'in' message carries one fighter's packed inputs from
 * `start`; a frame is confirmed once both are known. Keeps everything since the match began, for late joiners.
 */
export class FeedBuilder {
  readonly all: number[] = [];                  // flattened [slot0, slot1] per confirmed frame
  private got: [Map<number, number>, Map<number, number>] = [new Map(), new Map()];
  add(slot: 0 | 1, m: NetMsg): void {
    if (m.t !== 'in') return;
    const map = this.got[slot];
    m.inputs.forEach((v, k) => { const f = m.start + k; if (f >= this.all.length / 2 && !map.has(f)) map.set(f, v); });
  }
  /** Newly confirmed pairs since the last call (start frame + flattened inputs), or null. */
  take(): { start: number; ins: number[] } | null {
    const start = this.all.length / 2, ins: number[] = [];
    for (let f = start; this.got[0].has(f) && this.got[1].has(f); f++) {
      ins.push(this.got[0].get(f)!, this.got[1].get(f)!);
      this.got[0].delete(f); this.got[1].delete(f);
    }
    if (!ins.length) return null;
    this.all.push(...ins);
    return { start, ins };
  }
}

interface Conn { id: string; conn: DataConnection; rtt: number; lastHeard: number }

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
    this.pingTimer = window.setInterval(() => { for (const c of this.conns.values()) this.sendConn(c, { k: 'ping', t: performance.now() }); }, 1000);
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
  static async host(code: string, me: { name: string; look: string }): Promise<Party> {
    const config = await iceConfig();
    const peer = new Peer(peerId(code), config ? { config } : {});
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
  static async join(code: string, me: { name: string; look: string }): Promise<Party> {
    const config = await iceConfig();
    const peer = new Peer(config ? { config } : {});
    return new Promise((resolve, reject) => {
      const p = new Party(peer, 'guest', code);
      const fail = (msg: string) => { reject(new Error(msg)); peer.destroy(); };
      const timer = setTimeout(() => fail('Could not reach that room. Check the code, or the host may have left.'), 12000);
      peer.on('error', (e) => { clearTimeout(timer); fail(e.type === 'peer-unavailable' ? `No room called ${code}.` : `Network error: ${e.type}`); });
      peer.on('open', () => {
        const conn = peer.connect(peerId(code), { reliable: true, serialization: 'json' });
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
    if (w.k === 'bye') { this.lost(c.id); c.conn.close(); }
  }

  /** A fighter's rollback message: tap it for the feed, then pass it to the other fighter. */
  relayNet(from: string, m: NetMsg): void {
    const f = this.lobby.fighters;
    if (!f) return;
    const slot = f.indexOf(from);
    if (slot < 0) return;
    this.feed?.add(slot as 0 | 1, m);
    const to = f[1 - slot]!;
    if (to === this.me) this.onMessage({ k: 'net', m }, from);
    else this.sendTo(to, { k: 'net', m });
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

  /** My rollback message to the other fighter. */
  sendNet(m: NetMsg): void {
    if (this.isHost) this.relayNet(this.me, m);
    else this.toHost({ k: 'net', m });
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
 * Who fights next, from the queue (host). Winner stays on: the winner keeps the front, the loser
 * goes to the back. Rotate: both go to the back. A queue of two is always the same pair.
 */
export function advanceQueue(l: LobbyState, winner: string | null): void {
  const f = l.fighters;
  if (!f) return;
  const rest = l.queue.filter((q) => !f.includes(q));
  const present = (id: string) => l.queue.includes(id);
  const w = winner && present(winner) ? winner : null, lo = f.find((x) => x !== winner && present(x)) ?? null;
  if (l.format === 'winner' && w) l.queue = [w, ...rest, ...(lo ? [lo] : [])];
  else l.queue = [...rest, ...f.filter(present)];
}

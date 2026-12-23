import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { Structure } from '../game/match';
import type { Ruleset } from '../sim/rules';
import type { NetMsg } from './rollback';

/**
 * Peer-to-peer connection between two browsers (WebRTC via PeerJS). PeerJS's free public server
 * only introduces the two browsers to each other; after that, game data flows directly between
 * them. A room code is just the host's peer id, so there's no server of our own to run.
 * (If some networks can't connect directly, the fix is a TURN relay: docs/online-relay.md.)
 */

/**
 * ICE servers: by default PeerJS's own (STUN only: direct connections). If the build sets
 * VITE_ICE_URL (a Cloudflare Worker that returns short-lived TURN credentials, docs/online-relay.md),
 * fetch them so players behind strict NATs can connect through a relay. Any failure falls back to the defaults.
 */
async function iceConfig(): Promise<{ iceServers: RTCIceServer[] } | undefined> {
  const url = import.meta.env?.VITE_ICE_URL as string | undefined;
  if (!url) return undefined;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
    const j = (await r.json()) as { iceServers?: RTCIceServer[] };
    if (!j.iceServers?.length) return undefined;
    return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...j.iceServers] };
  } catch { return undefined; }
}
const newPeer = async (id?: string) => { const config = await iceConfig(); return id ? new Peer(id, config ? { config } : {}) : new Peer(config ? { config } : {}); };

/** No vowels (no accidental words) and no look-alikes. */
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const newRoomCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
const peerId = (code: string) => `chanbara-clash-room-${code}`;

export interface StartSettings { seed: number; stage: string; rules: Ruleset; costumes: [number, number]; firstTo: number; structure?: Structure; teamSize?: number; queue?: number }

export type Wire =
  | { k: 'net'; m: NetMsg }
  | { k: 'hello'; name: string; costume: number; v?: string }   // v = build id (both sides send one)
  | { k: 'start'; s: StartSettings }
  | { k: 'chat'; text: string }                  // lobby chat
  | { k: 'ping'; t: number }
  | { k: 'pong'; t: number }
  | { k: 'bye' };

export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';   // 'dev' under tsx tests

export class Link {
  rtt = 0;
  /** How the connection runs once it's up: 'direct' (host/srflx/prflx candidates) or 'relay' (through TURN). */
  route: 'direct' | 'relay' | '?' = '?';
  /** performance.now() when anything last arrived from the other player (pings come every second). */
  lastHeard = performance.now();
  onMessage: (w: Wire) => void = () => {};
  onClose: () => void = () => {};
  private conn: DataConnection | null = null;
  private pingTimer = 0;

  private constructor(private peer: Peer, readonly role: 'host' | 'guest', readonly code: string) {
    // Losing the PeerJS signalling server doesn't break an open game (data flows directly), but the
    // host can't take new joiners without it: reconnect quietly.
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 1000); });
  }

  /** Create a room and wait for someone to join. Resolves once the room exists (not when joined). */
  static async host(code: string, onJoined: (l: Link) => void): Promise<Link> {
    const peer = await newPeer(peerId(code));
    return new Promise((resolve, reject) => {
      const link = new Link(peer, 'host', code);
      peer.on('open', () => resolve(link));
      peer.on('error', (e) => reject(new Error(e.type === 'unavailable-id' ? 'That room code is taken, try again.' : `Network error: ${e.type}`)));
      peer.on('connection', (conn) => {
        if (link.conn) { conn.close(); return; }          // room is full
        link.attach(conn);
        conn.on('open', () => onJoined(link));
      });
    });
  }

  /** Join an existing room. Resolves once connected. */
  static async join(code: string): Promise<Link> {
    const peer = await newPeer();
    return new Promise((resolve, reject) => {
      const link = new Link(peer, 'guest', code);
      const fail = (msg: string) => { reject(new Error(msg)); peer.destroy(); };
      const timer = setTimeout(() => fail('Could not reach that room. Check the code, or the host may have left.'), 12000);
      peer.on('error', (e) => { clearTimeout(timer); fail(e.type === 'peer-unavailable' ? `No room called ${code}.` : `Network error: ${e.type}`); });
      peer.on('open', () => {
        const conn = peer.connect(peerId(code), { reliable: true, serialization: 'json' });
        link.attach(conn);
        conn.on('open', () => { clearTimeout(timer); resolve(link); });
      });
    });
  }

  private attach(conn: DataConnection): void {
    this.conn = conn;
    conn.on('data', (d) => {
      const w = d as Wire;
      this.lastHeard = performance.now();
      if (w.k === 'ping') this.send({ k: 'pong', t: w.t });
      else if (w.k === 'pong') this.rtt = this.rtt ? this.rtt * 0.8 + (performance.now() - w.t) * 0.2 : performance.now() - w.t;
      else this.onMessage(w);
    });
    conn.on('close', () => this.onClose());
    conn.on('error', () => this.onClose());
    this.pingTimer = window.setInterval(() => this.send({ k: 'ping', t: performance.now() }), 1000);
  }

  /**
   * Read the selected ICE candidate pair: tells us whether anyone actually needs a TURN relay.
   * On demand only (console: __netRoute()): reading stats automatically mid-match upset frame pacing in tests.
   */
  async detectRoute(): Promise<string> {
    const conn = this.conn;
    if (!conn) return this.route;
    try {
      const stats = await conn.peerConnection.getStats();
      let pairLocal = '';
      stats.forEach((s: { type: string; state?: string; nominated?: boolean; selected?: boolean; localCandidateId?: string }) => {
        if (s.type === 'candidate-pair' && s.state === 'succeeded' && (s.nominated || s.selected) && s.localCandidateId) pairLocal = s.localCandidateId;
      });
      const local = pairLocal ? (stats.get(pairLocal) as { candidateType?: string } | undefined) : undefined;
      if (local?.candidateType) this.route = local.candidateType === 'relay' ? 'relay' : 'direct';
      console.info(`[net] connection route: ${this.route} (${local?.candidateType ?? 'unknown'})`);
    } catch { /* stats unavailable */ }
    return this.route;
  }

  send(w: Wire): void { if (this.conn?.open) this.conn.send(w); }

  close(): void {
    clearInterval(this.pingTimer);
    this.send({ k: 'bye' });
    setTimeout(() => this.peer.destroy(), 100);
  }
}

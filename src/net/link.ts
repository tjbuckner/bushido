import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { Structure } from '../game/match';
import type { Ruleset } from '../sim/rules';
import type { NetMsg } from './rollback';

/**
 * Peer-to-peer connection between two browsers (WebRTC via PeerJS). PeerJS's free public server
 * only introduces the two browsers to each other; after that, game data flows directly between
 * them. A room code is just the host's peer id, so there's no server of our own to run.
 * (If some networks can't connect directly, the fix is a TURN relay; see CLAUDE.md.)
 */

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
  static host(code: string, onJoined: (l: Link) => void): Promise<Link> {
    return new Promise((resolve, reject) => {
      const peer = new Peer(peerId(code));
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
  static join(code: string): Promise<Link> {
    return new Promise((resolve, reject) => {
      const peer = new Peer();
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

  send(w: Wire): void { if (this.conn?.open) this.conn.send(w); }

  close(): void {
    clearInterval(this.pingTimer);
    this.send({ k: 'bye' });
    setTimeout(() => this.peer.destroy(), 100);
  }
}

import type { Structure } from '../game/match';
import type { Ruleset } from '../sim/rules';

/**
 * Shared online bits: room codes, ICE (TURN) config, match start settings, build id. The connection
 * itself is the party (party.ts). PeerJS's free public server only introduces the browsers to each
 * other; after that, game data flows directly between them. A room code is just the host's peer id,
 * so there's no server of our own to run. (Networks that can't connect directly need a TURN relay:
 * docs/online-relay.md.)
 */

/**
 * ICE servers: by default PeerJS's own (STUN only: direct connections). If the build sets
 * VITE_ICE_URL (a Cloudflare Worker that returns short-lived TURN credentials, docs/online-relay.md),
 * fetch them so players behind strict NATs can connect through a relay. Any failure falls back to the defaults.
 */
export async function iceConfig(): Promise<{ iceServers: RTCIceServer[] } | undefined> {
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

/** No vowels (no accidental words) and no look-alikes. */
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const newRoomCode = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
/** The PeerJS id behind a room code. Each game has its own namespace, so a golf code never finds a duel room. */
export const peerId = (code: string, game = 'chanbara') => (game === 'chanbara' ? `chanbara-clash-room-${code}` : `chanbara-${game}-room-${code}`);

export interface StartSettings { seed: number; stage: string; variant?: 'normal' | 'sil'; rules: Ruleset; costumes: number[]; firstTo: number; structure?: Structure; teamSize?: number; queue?: number; teams?: boolean }

export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';   // 'dev' under tsx tests

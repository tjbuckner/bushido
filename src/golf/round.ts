import type { Vec2 } from './physics';

/**
 * An online round of mini-golf. Everyone plays the same hole at the same time; each screen runs
 * every shot itself (the physics is exact, so a ghost ball ends where its owner's did). The host
 * moves everyone on once all present players have holed out (or picked up).
 * Pure state + messages, so tests can drive it without a network.
 */

export const MAX_STROKES = 8;   // pick up after this many (a lost ball doesn't hold everyone up)

export type GolfMsg =
  | { t: 'start' }                                                                              // host: a new round from hole 1
  | { t: 'shot'; hole: number; n: number; from: Vec2; dir: Vec2; power: number; tick: number }   // a player putts (n: their stroke count after it)
  | { t: 'done'; hole: number; strokes: number }                                                // holed out (or picked up)
  | { t: 'hole'; hole: number }                                                                 // host: everyone to this hole (>= holes: the round is over)
  | { t: 'sync'; hole: number; card: Card; playing: boolean };                                  // host: the state, for someone who just joined

/** Strokes per hole per member id (null = not finished yet). */
export type Card = Record<string, (number | null)[]>;

export class Round {
  hole = 0;
  playing = false;
  card: Card = {};
  constructor(readonly holes: number) {}

  row(id: string): (number | null)[] { return (this.card[id] ??= Array<number | null>(this.holes).fill(null)); }

  /** Apply a message from member `from`. Returns what the page should do about it. */
  apply(m: GolfMsg, from: string): 'start' | 'hole' | 'over' | 'done' | 'shot' | 'sync' | null {
    if (m.t === 'start') { this.card = {}; this.hole = 0; this.playing = true; return 'start'; }
    if (m.t === 'hole') { if (m.hole >= this.holes) { this.playing = false; return 'over'; } this.hole = m.hole; return 'hole'; }
    if (m.t === 'sync') { this.card = m.card; this.hole = m.hole; this.playing = m.playing; return 'sync'; }
    if (m.t === 'done') { if (m.hole >= 0 && m.hole < this.holes) this.row(from)[m.hole] = Math.min(MAX_STROKES, m.strokes); return 'done'; }
    if (m.t === 'shot') return m.hole === this.hole ? 'shot' : null;
    return null;
  }

  /** Has everyone here finished the current hole? */
  allDone(ids: readonly string[]): boolean { return this.playing && ids.length > 0 && ids.every((id) => this.row(id)[this.hole] !== null); }

  total(id: string): number { return this.row(id).reduce<number>((s, v) => s + (v ?? 0), 0); }
  /** Over or under par so far, counting only the holes this player finished. */
  toPar(id: string, pars: readonly number[]): number { return this.row(id).reduce<number>((s, v, i) => (v === null ? s : s + v - (pars[i] ?? 0)), 0); }
  /** Standings: lowest total first (ties share a place). */
  standings(ids: readonly string[]): { id: string; total: number; place: number }[] {
    const rows = ids.map((id) => ({ id, total: this.total(id), place: 0 })).sort((a, b) => a.total - b.total);
    rows.forEach((r, i) => { r.place = i > 0 && rows[i - 1]!.total === r.total ? rows[i - 1]!.place : i + 1; });
    return rows;
  }
}

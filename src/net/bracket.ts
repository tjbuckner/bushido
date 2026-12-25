/**
 * The party's knockout tournament (lobby Fighters: Tournament). Pure data, so the host can send it
 * with every roster and tests can run it without a network.
 *
 * Everyone in the room when it starts is drawn by lot into a bracket whose size is the next power
 * of two; the empty places are byes, given to the top of the draw so two byes never meet. Each pair
 * plays one 1v1 match (whatever the lobby's Match is: the draw makes it a quick-draw tournament);
 * the winner goes through. Someone who leaves loses their next match by walkover.
 *
 * rounds[0] is the draw (null = a bye). rounds[r + 1][k] is the winner of pair k (places 2k and
 * 2k + 1) of round r: '' = not played yet, null = nobody (both places empty).
 */
export interface Bracket { rounds: (string | null)[][] }

/** Seed positions for a bracket of `size` (a power of two): 1 v size, and the top two seeds only meet in the final. */
function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) { const n = order.length * 2; order = order.flatMap((s) => [s, n + 1 - s]); }
  return order;
}

/** Draw a new tournament for these members (rand: the host's Math.random; lobby code, not the sim). */
export function newBracket(ids: readonly string[], rand: () => number = Math.random): Bracket {
  const lot = [...ids];
  for (let i = lot.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [lot[i], lot[j]] = [lot[j]!, lot[i]!]; }
  let size = 2;
  while (size < lot.length) size *= 2;
  const rounds: (string | null)[][] = [seedOrder(size).map((s) => lot[s - 1] ?? null)];
  for (let n = size / 2; n >= 1; n /= 2) rounds.push(Array<string | null>(n).fill(''));
  return { rounds };
}

/** Fill in byes and walkovers (anyone `present` says has left counts as an empty place). Returns whether anything changed. */
export function settleBracket(b: Bracket, present: (id: string) => boolean): boolean {
  let changed = false;
  for (let r = 0; r + 1 < b.rounds.length; r++) {
    const here = b.rounds[r]!, next = b.rounds[r + 1]!;
    for (let k = 0; k < next.length; k++) {
      if (next[k] !== '') continue;
      const a = here[2 * k], c = here[2 * k + 1];
      if (a === '' || c === '' || a === undefined || c === undefined) continue;   // waiting on an earlier match
      const ia = a !== null && present(a) ? a : null, ic = c !== null && present(c) ? c : null;
      if (ia && ic) continue;                                                        // a real match: play it
      next[k] = ia ?? ic;
      changed = true;
    }
  }
  return changed;
}

/** The next match to play (both fighters known and present), as [left, right], or null. */
export function nextBracketPair(b: Bracket): { ids: [string, string]; round: number } | null {
  for (let r = 0; r + 1 < b.rounds.length; r++) {
    const here = b.rounds[r]!, next = b.rounds[r + 1]!;
    for (let k = 0; k < next.length; k++) {
      const a = here[2 * k], c = here[2 * k + 1];
      if (next[k] === '' && a && c) return { ids: [a, c], round: r };
    }
  }
  return null;
}

/** The winner of the tournament: a member id, null (nobody left), or undefined while it's still being played. */
export function bracketChampion(b: Bracket): string | null | undefined {
  const last = b.rounds[b.rounds.length - 1]?.[0];
  return last === '' || last === undefined ? undefined : last;
}

/** Record the result of the match between `ids`. Returns false if they weren't the next pair to play. */
export function recordBracket(b: Bracket, ids: readonly string[], winner: string): boolean {
  const p = nextBracketPair(b);
  if (!p || !ids.includes(p.ids[0]) || !ids.includes(p.ids[1]) || !p.ids.includes(winner)) return false;
  const next = b.rounds[p.round + 1]!, here = b.rounds[p.round]!;
  const k = next.findIndex((w, i) => w === '' && here[2 * i] === p.ids[0] && here[2 * i + 1] === p.ids[1]);
  if (k < 0) return false;
  next[k] = winner;
  return true;
}

/** "Final", "Semi-final", "Quarter-final", else "Round N" (round: 0-based, rounds of matches = rounds.length - 1). */
export function roundName(b: Bracket, round: number): string {
  const fromEnd = b.rounds.length - 2 - round;
  return fromEnd === 0 ? 'Final' : fromEnd === 1 ? 'Semi-final' : fromEnd === 2 ? 'Quarter-final' : `Round ${round + 1}`;
}

/** Is this member still in it (not knocked out)? */
export function stillIn(b: Bracket, id: string): boolean {
  if (!b.rounds[0]!.includes(id)) return false;
  for (let r = 0; r + 1 < b.rounds.length; r++) {
    const k = b.rounds[r]!.indexOf(id);
    if (k < 0) return false;
    const w = b.rounds[r + 1]![k >> 1];
    if (w === '') return true;
    if (w !== id) return false;
  }
  return true;   // the champion
}

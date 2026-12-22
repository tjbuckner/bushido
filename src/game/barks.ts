/**
 * Victory lines: a subtitle (film style) while the round's winner speaks during the victory pose.
 * Short barks on about a third of round wins, a longer line on every match win. Picked from the
 * match's seed and round, so replays and both online players see the same line.
 * DRAFT text: waiting on the owner's approval. Lines marked GRS are principles from Musashi's
 * Go Rin no Sho (The Book of Five Rings), paraphrased; the rest are originals.
 */
export interface Barks { round: string[]; match: string[] }

export const BARKS: Record<string, Barks> = {
  musashi: {
    round: [
      'Too slow.',
      'Your stance asked a question. My blade answered.',
      'Do nothing that is of no use.',                         // GRS: the nine principles
      'You blinked.',
      'Perceive what the eye cannot see.',                     // GRS: the nine principles
      'Next.',
    ],
    match: [
      'Today is victory over yourself of yesterday.',          // GRS: Water
      'From one thing, know ten thousand things.',             // GRS
      'See far things as if near, and near things as if far.', // GRS: Water (the gaze)
      'Sixty duels. You were not the hardest.',                // he claimed over sixty duels unbeaten
      'Pay attention even to trifles. You did not.',           // GRS principle, with a jab
      'The Way is in training. Go and train.',                 // GRS: "the Way is in training"
    ],
  },
};

/** The line for this win, or null (most round wins are silent). Deterministic. */
export function pickBark(lookId: string, seed: number, round: number, matchWin: boolean): string | null {
  const b = BARKS[lookId];
  if (!b) return null;
  const h = (Math.imul(seed + 1, 2654435761) ^ Math.imul(round + 7, 40503)) >>> 0;
  if (matchWin) return b.match[h % b.match.length] ?? null;
  if (h % 3 !== 0) return null;
  return b.round[(h >>> 3) % b.round.length] ?? null;
}

/** How long a line stays up (and the mouth moves), seconds. */
export const barkSecs = (text: string) => Math.min(3.4, 1.1 + text.length * 0.045);

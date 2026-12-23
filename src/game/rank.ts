import type { RoundLog } from './match';

/**
 * The victory title on the results screen, after BB2's "Victorious! Excellent Accomplishment" card with
 * a kanji rank: one title for how the match was won, picked from the round log. Most specific first.
 */
export interface Rank { kanji: string; name: string; why: string }

export function rankOf(log: readonly RoundLog[], winner: number, structure: string): Rank | null {
  if (winner < 0) return null;
  const won = log.filter((r) => r.winner === winner);
  const lost = log.filter((r) => r.winner >= 0 && r.winner !== winner);
  if (!won.length) return null;
  // The bushido code outranks everything: one dishonourable kill and that's your title.
  const shame = won.find((r) => r.dishonour === winner);
  if (shame) return { kanji: '卑怯', name: 'DISHONOURED', why: shame.why === 'downed' ? 'Cut down an enemy who was on the ground.' : shame.why === 'blinded' ? 'Cut down an enemy with dirt in their eyes.' : 'Attacked during the bow.' };
  const secs = won.reduce((a, r) => a + r.ticks, 0) / won.length / 60;
  const sum = (k: 'perfects' | 'evades' | 'blocks' | 'throwKills' | 'catches') => log.reduce((a, r) => a + r[k], 0);
  const oneCut = won.every((r) => Object.values(r.hits).reduce((a, n) => a + (n ?? 0), 0) <= 1);
  const heads = won.filter((r) => r.how === 'head').length;
  if (!lost.length && oneCut && won.length >= 2) return { kanji: '一刀', name: 'ONE CUT EACH', why: 'Every round ended with the first cut that landed.' };
  if (!lost.length && structure !== 'tug') return { kanji: '無傷', name: 'UNTOUCHED', why: 'Not a single round lost.' };
  if (sum('throwKills') >= 1) return { kanji: '飛刃', name: 'FLYING BLADE', why: 'Won a round with a thrown blade.' };
  if (heads >= Math.max(2, won.length / 2)) return { kanji: '首狩', name: 'HEAD HUNTER', why: `${heads} kills to the head.` };
  if (sum('evades') >= 3) return { kanji: '見切', name: 'FORESIGHT', why: `${sum('evades')} perfect dodges.` };
  if (sum('perfects') + sum('blocks') >= Math.max(4, log.length * 2)) return { kanji: '鉄壁', name: 'IRON WALL', why: 'Guarded and parried everything.' };
  if (secs < 5) return { kanji: '疾風', name: 'GALE', why: `Rounds won in ${secs.toFixed(1)} s on average.` };
  if (lost.length && won.length - lost.length === 1) return { kanji: '辛勝', name: 'HARD WON', why: 'Won by a single round.' };
  return { kanji: '勝利', name: 'VICTORY', why: 'A clean, honest win.' };
}

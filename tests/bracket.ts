// The party tournament: byes, walkovers, a champion for every room size.
import { newBracket, settleBracket, nextBracketPair, bracketChampion, recordBracket, roundName, stillIn } from '../src/net/bracket';

let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails++; };
const rng = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Every room size from 2 to 8: play it out (the left fighter always wins) and count matches.
for (let n = 2; n <= 8; n++) {
  const ids = Array.from({ length: n }, (_, i) => `P${i}`);
  const b = newBracket(ids, rng(n));
  settleBracket(b, () => true);
  const draw = b.rounds[0]!;
  let byeVsBye = false;
  for (let k = 0; k < draw.length; k += 2) if (draw[k] === null && draw[k + 1] === null) byeVsBye = true;
  let matches = 0, guard = 0;
  for (let p = nextBracketPair(b); p && guard < 20; p = nextBracketPair(b), guard++) {
    if (!recordBracket(b, p.ids, p.ids[0])) break;
    settleBracket(b, () => true);
    matches++;
  }
  const champ = bracketChampion(b);
  check(!byeVsBye && draw.filter(Boolean).length === n && matches === n - 1 && typeof champ === 'string' && stillIn(b, champ),
    `${n} players: everyone drawn, no bye meets a bye, ${n - 1} matches, one champion (${matches} played, champion ${champ})`);
}

// Names of rounds for 8.
{
  const b = newBracket(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], rng(1));
  check(roundName(b, 0) === 'Quarter-final' && roundName(b, 1) === 'Semi-final' && roundName(b, 2) === 'Final', 'round names: quarter-final, semi-final, final');
}

// Someone leaves: their opponent goes through by walkover; a stale result is refused.
{
  const b = newBracket(['a', 'b', 'c', 'd'], rng(3));
  const first = nextBracketPair(b)!;
  const gone = first.ids[1];
  settleBracket(b, (id) => id !== gone);
  check(stillIn(b, first.ids[0]) && !stillIn(b, gone) && nextBracketPair(b)?.ids.join() !== first.ids.join(), 'a fighter who leaves loses by walkover');
  check(!recordBracket(b, first.ids, first.ids[0]), 'a result for a pair that is no longer up is refused');
  for (let p = nextBracketPair(b); p; p = nextBracketPair(b)) { recordBracket(b, p.ids, p.ids[0]); settleBracket(b, (id) => id !== gone); }
  check(typeof bracketChampion(b) === 'string', 'the tournament still finishes after a walkover');
  const c = newBracket(['a', 'b'], rng(4));
  settleBracket(c, () => false);
  check(bracketChampion(c) === null, 'everyone gone: no champion');
}

// The same draw for the same luck; different luck shuffles it.
{
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  check(JSON.stringify(newBracket(ids, rng(7))) === JSON.stringify(newBracket(ids, rng(7))), 'same luck, same draw');
  const draws = new Set([1, 2, 3, 4, 5, 6].map((s) => newBracket(ids, rng(s * 999)).rounds[0]!.join()));
  check(draws.size > 1, 'the draw is shuffled');
}

if (fails) { console.log(`${fails} FAILED`); process.exit(1); }
console.log('bracket: all passed');

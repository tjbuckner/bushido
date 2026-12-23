// Referee as teacher (src/game/teach.ts): events map to the right technique for the right player,
// and each is explained only the first few times.
import { TEACH, Teacher, taught } from '../src/game/teach';
import type { SimEvent } from '../src/sim/combat';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const at = { x: 0, y: 1, z: 0 };
const pd: SimEvent = { type: 'clash', a: 0, b: 1, perfect: true, by: 1, at };
check(taught(pd, 0) === 'perfectDefense' && taught(pd, 1) === null, 'Perfect Defense is explained to the one it was done to');
check(taught({ type: 'evade', attacker: 0, defender: 1, at }, 0) === 'perfectDodge', 'a perfect dodge is explained to the frozen attacker');
check(taught({ type: 'hit', attacker: 1, defender: 0, zone: 'armL', clean: true, fatal: false, at }, 0, 'recovery') === 'punish', 'a hit during your recovery = PUNISH');
check(taught({ type: 'hit', attacker: 1, defender: 0, zone: 'torso', clean: true, fatal: true, at }, 0, 'recovery') === null, 'kills are not explained (the round is over)');
check(taught({ type: 'hit', attacker: 1, defender: 0, zone: 'armL', clean: true, fatal: false, at }, 0, 'idle') === null, 'a plain hit is not a technique');
const store = new Map<string, string>();
const t = new Teacher({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } });
let shown = 0;
for (let i = 0; i < 5; i++) if (t.saw('perfectDodge', 0, i * 10)) shown++;
check(shown === Teacher.TIMES, `explained ${Teacher.TIMES} times, then quiet (${shown})`);
check(new Teacher({ getItem: (k) => store.get(k) ?? null, setItem: () => {} }).saw('perfectDodge', 0, 0) === false, 'the count persists');
t.saw('shove', 0, 100);
check(t.line(0, 101)?.includes(TEACH.shove.name) === true && t.line(0, 105) === null && t.line(1, 101) === null, 'the line shows for ~4 s, only for that player');
process.exit(failed ? 1 : 0);

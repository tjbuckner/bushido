/**
 * Replays reproduce matches exactly: a scripted "human" (a bot driving slot 0, with analog stick
 * values) plays a bot; the recording is played back into a fresh Match and must match the world
 * hash on every tick, and the round log at the end.
 */
import { Bot } from '../src/bot/bot';
import { Match, type Side } from '../src/game/match';
import { ReplayPlayer, ReplayRecorder } from '../src/game/replay';
import { chapters, firstEvent } from '../src/game/howto';
import { MUSASHI, ROSTER } from '../src/render/characters';
import { DEFAULT_RULES } from '../src/sim/rules';
import { hashWorld } from '../src/sim/snapshot';

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed++; };
const lookOf = (id: string) => ROSTER.find((l) => l.id === id) ?? MUSASHI;

for (const structure of ['duel', 'tug'] as const) {
  const sides: [Side, Side] = [
    { name: 'P1', look: MUSASHI, costume: 0, control: { kind: 'human', slot: 0 }, wins: 0 },
    { name: 'CPU', look: MUSASHI, costume: 1, control: { kind: 'bot', level: 7 }, wins: 0 },
  ];
  const seed = 4242;
  const m = new Match(sides, 3, seed, DEFAULT_RULES, structure);
  const rec = new ReplayRecorder(m, seed);
  const pilot = new Bot(0, 6, 99);
  const hashes: number[] = [];
  for (let t = 0; t < 9000 && m.phase !== 'over'; t++) {
    const i = pilot.think(m.world);
    const human = [{ ...i, moveX: i.moveX * 0.73 }, { ...i, moveX: 0 }];   // analog values on the stick
    m.step(human);
    rec.record(human, m);
    hashes.push(hashWorld(m.world));
  }
  const json = JSON.parse(JSON.stringify(rec.data));   // survives a save/load
  const p = new ReplayPlayer(json, lookOf);
  let firstBad = -1;
  while (!p.done) { p.step(); if (firstBad < 0 && hashWorld(p.match.world) !== hashes[p.tick - 1]) firstBad = p.tick; }
  check(firstBad < 0, `${structure}: replay matches every tick (${rec.ticks} ticks, ${rec.data.analog.length} analog entries${firstBad >= 0 ? `, first mismatch at ${firstBad}` : ''})`);
  check(p.drift < 0, `${structure}: no drift against the recorded checkpoints`);
  check(JSON.stringify(p.match.log) === JSON.stringify(m.log) && m.log.length > 0, `${structure}: same round log (${m.log.length} rounds)`);
  const kb = JSON.stringify(rec.data).length / 1024;
  check(kb < 400, `${structure}: recording is small (${kb.toFixed(0)} KB)`);
}
// The How to Play video's big moments still happen on the real sim (timings are searched, so a
// frame-data change that breaks one shows up here).
for (const ch of chapters()) if (ch.slow) check(firstEvent(ch, ch.slow) >= 0, `how to play: '${ch.title}' shows its moment`);
process.exit(failed ? 1 : 0);

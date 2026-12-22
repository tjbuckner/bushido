// Rollback netcode under a nasty simulated network: two peers, latency with jitter, packet loss,
// random button mashing. Both must end bit-identical to each other and to an offline replay.
import { seededRng } from '../src/bot/bot';
import { Match } from '../src/game/match';
import type { MatchSnapshot, Side } from '../src/game/match';
import type { NetMsg, RollbackGame } from '../src/net/rollback';
import { RollbackSession, packIntent, unpackIntent } from '../src/net/rollback';
import { MUSASHI } from '../src/render/characters';
import { ReplayPlayer, ReplayRecorder } from '../src/game/replay';
import { hashWorld } from '../src/sim/snapshot';
import type { Intent } from '../src/sim/types';
import { NO_INTENT } from '../src/sim/types';

let failures = 0;
function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}

const newMatch = () => {
  const human = (slot: number): Side => ({ name: `P${slot + 1}`, look: MUSASHI, costume: slot, control: { kind: 'human', slot }, wins: 0 });
  return new Match([human(0), human(1)], 99, 7);
};
const fullHash = (m: Match) => `${hashWorld(m.world)}|${m.phase}|${m.phaseTick}|${m.round}|${m.sides.map((s) => s.wins).join('-')}`;

/** Match wrapped for rollback, recording the inputs it finally used for each frame. */
class Game implements RollbackGame<{ m: MatchSnapshot; f: number }> {
  m = newMatch();
  frame = 0;
  readonly used: number[][] = [];
  save() { return { m: this.m.snapshot(), f: this.frame }; }
  load(s: { m: MatchSnapshot; f: number }) { this.m.restore(s.m); this.frame = s.f; }
  step(inputs: Intent[]) { this.used[this.frame] = inputs.map(packIntent); this.m.step(inputs); this.frame++; }
  hash() { return hashWorld(this.m.world); }
}

function run(latency: number, jitter: number, loss: number, seed: number) {
  const rng = seededRng(seed);
  const games = [new Game(), new Game()];
  const inbox: { at: number; to: number; msg: NetMsg }[] = [];
  let now = 0;
  const mkSend = (from: number) => (msg: NetMsg) => {
    if (rng() < loss) return;
    inbox.push({ at: now + latency + Math.floor(rng() * (jitter + 1)), to: 1 - from, msg: JSON.parse(JSON.stringify(msg)) });
  };
  const peers = [0, 1].map((s) => new RollbackSession(games[s]!, s as 0 | 1, mkSend(s), 2, 10));
  // Each peer records a replay from confirmed frames only, as the game does online.
  const recs = [0, 1].map(() => new ReplayRecorder(newMatch(), 7));
  const order = [true, true];
  peers.forEach((p, i) => { let next = 0; p.onConfirmed = (f, ins) => { if (f !== next++) order[i] = false; recs[i]!.recordPacked(ins); }; });
  const mash = (p: number): Intent => {
    const r = seededRng(seed * 31 + p * 7 + Math.floor(now / 7))();   // change input every 7 ticks
    return unpackIntent(Math.floor(r * 256));
  };
  const deliver = () => {
    for (let i = inbox.length - 1; i >= 0; i--) {
      const m = inbox[i]!;
      if (m.at <= now) { inbox.splice(i, 1); peers[m.to]!.receive(m.msg); }
    }
  };
  // Phase 1: mash buttons for 40 seconds of game time.
  for (; now < 2400; now++) { deliver(); peers.forEach((p, i) => p.tick(mash(i))); }
  // Phase 2: hands off, perfect network, until both reach frame T and have all of each other's inputs.
  const T = Math.max(peers[0]!.frame, peers[1]!.frame) + 30;
  latency = 0; jitter = 0; loss = 0;
  for (let k = 0; k < 4000 && peers.some((p) => p.frame < T || inbox.length); k++, now++) {
    deliver();
    peers.forEach((p) => { if (p.frame < T) p.tick(NO_INTENT); });
  }
  for (let k = 0; k < 50; k++, now++) { deliver(); peers.forEach((p) => p.receive({ t: 'in', start: 0, inputs: [], frame: p.frame, ack: -1, adv: 0 })); }

  // Offline reference: replay the inputs peer 0 ended up using.
  const ref = newMatch();
  for (let f = 0; f < T; f++) ref.step((games[0]!.used[f] ?? [0, 0]).map(unpackIntent));
  return { peers, games, ref, T, recs, order };
}

for (const [name, lat, jit, loss] of [['LAN', 1, 1, 0], ['cross-country', 5, 3, 0.05], ['bad wifi', 8, 6, 0.15]] as const) {
  const { peers, games, ref, T, recs, order } = run(lat, jit, loss, 42);
  const [a, b] = games as [Game, Game];
  const s = peers[0]!.stats, s1 = peers[1]!.stats;
  console.log(`${name.padEnd(14)} frames ${T}  rollbacks ${s.rollbacks}/${s1.rollbacks}  deepest ${Math.max(s.maxRollbackSeen, s1.maxRollbackSeen)}f  stalls ${s.stalls}/${s1.stalls}  rounds played ${a.m.round}`);
  check(`${name}: both peers reached frame ${T}`, a.frame === T && b.frame === T);
  check(`${name}: peers identical`, fullHash(a.m) === fullHash(b.m));
  check(`${name}: identical to an offline replay`, fullHash(a.m) === fullHash(ref));
  check(`${name}: no desync reported`, s.desync === null && s1.desync === null);
  for (const [i, rec] of recs.entries()) {
    const p = new ReplayPlayer(rec.data, () => MUSASHI);
    while (p.tick < T && !p.done) p.step();
    check(`${name}: peer ${i}'s replay (confirmed frames, in order) matches the live match`, order[i]! && p.tick === T && fullHash(p.match) === fullHash(a.m));
  }
  check(`${name}: round logs intact after rollbacks`, [a, b].every((g) => g.m.log.every((r) => r && typeof r.winner === 'number')));
}

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

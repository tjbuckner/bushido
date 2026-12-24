// Rollback netcode under a nasty simulated network: 2-4 peers (1v1, 2v2, free-for-all), latency with jitter, packet loss,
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

/** A match for n human players; teams = 2v2 (n = 4), otherwise a 1v1 or a free-for-all. */
const newMatch = (n = 2, teams = false) => {
  const human = (slot: number): Side => ({ name: `P${slot + 1}`, look: MUSASHI, costume: slot % 2, control: { kind: 'human', slot }, wins: 0 });
  return new Match(Array.from({ length: n }, (_, i) => human(i)), 99, 7, undefined, 'duel', 'dojo', 1, 0, teams);
};
const fullHash = (m: Match) => `${hashWorld(m.world)}|${m.phase}|${m.phaseTick}|${m.round}|${m.sides.map((s) => s.wins).join('-')}`;

/** Match wrapped for rollback, recording the inputs it finally used for each frame. */
class Game implements RollbackGame<{ m: MatchSnapshot; f: number }> {
  m: Match;
  frame = 0;
  readonly used: number[][] = [];
  constructor(n: number, teams: boolean) { this.m = newMatch(n, teams); }
  save() { return { m: this.m.snapshot(), f: this.frame }; }
  load(s: { m: MatchSnapshot; f: number }) { this.m.restore(s.m); this.frame = s.f; }
  step(inputs: Intent[]) { this.used[this.frame] = inputs.map(packIntent); this.m.step(inputs); this.frame++; }
  hash() { return hashWorld(this.m.world); }
}

function run(n: number, teams: boolean, latency: number, jitter: number, loss: number, seed: number) {
  const rng = seededRng(seed);
  const slots = Array.from({ length: n }, (_, i) => i);
  const games = slots.map(() => new Game(n, teams));
  const inbox: { at: number; to: number; msg: NetMsg }[] = [];
  let now = 0;
  // Every message goes to every other player (the party host relays them), each copy with its own luck.
  const mkSend = (from: number) => (msg: NetMsg) => {
    for (const to of slots) {
      if (to === from || rng() < loss) continue;
      inbox.push({ at: now + latency + Math.floor(rng() * (jitter + 1)), to, msg: JSON.parse(JSON.stringify(msg)) });
    }
  };
  const peers = slots.map((s) => new RollbackSession(games[s]!, s, mkSend(s), 2, 10, undefined, n));
  // Each peer records a replay from confirmed frames only, as the game does online.
  const recs = slots.map(() => new ReplayRecorder(newMatch(n, teams), 7, n));
  const order = slots.map(() => true);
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
  // Phase 2: hands off, perfect network, until all reach frame T and have all of each other's inputs.
  const T = Math.max(...peers.map((p) => p.frame)) + 30;
  latency = 0; jitter = 0; loss = 0;
  for (let k = 0; k < 4000 && peers.some((p) => p.frame < T || inbox.length); k++, now++) {
    deliver();
    peers.forEach((p) => { if (p.frame < T) p.tick(NO_INTENT); });
  }
  for (let k = 0; k < 50; k++, now++) { deliver(); peers.forEach((p, i) => p.receive({ t: 'in', s: (i + 1) % n, start: 0, inputs: [], frame: p.frame, acks: [], advs: [] })); }

  // Offline reference: replay the inputs peer 0 ended up using.
  const ref = newMatch(n, teams);
  for (let f = 0; f < T; f++) ref.step((games[0]!.used[f] ?? slots.map(() => 0)).map(unpackIntent));
  return { peers, games, ref, T, recs, order };
}

const NETS = [['LAN', 1, 1, 0], ['cross-country', 5, 3, 0.05], ['bad wifi', 8, 6, 0.15]] as const;
const SETUPS = [['1v1', 2, false], ['2v2', 4, true], ['free-for-all 3', 3, false]] as const;
for (const [setup, n, teams] of SETUPS) for (const [net, lat, jit, loss] of NETS) {
  if (n > 2 && net === 'LAN') continue;            // the 1v1 covers the easy network; 3-4 players get the hard ones
  const name = `${setup} ${net}`;
  const { peers, games, ref, T, recs, order } = run(n, teams, lat, jit, loss, 42);
  const a = games[0]!;
  const st = peers.map((p) => p.stats);
  console.log(`${name.padEnd(28)} frames ${T}  rollbacks ${st.map((s) => s.rollbacks).join('/')}  deepest ${Math.max(...st.map((s) => s.maxRollbackSeen))}f  stalls ${st.map((s) => s.stalls).join('/')}  rounds played ${a.m.round}`);
  check(`${name}: every peer reached frame ${T}`, games.every((g) => g.frame === T));
  check(`${name}: peers identical`, games.every((g) => fullHash(g.m) === fullHash(a.m)));
  check(`${name}: identical to an offline replay`, fullHash(a.m) === fullHash(ref));
  check(`${name}: no desync reported`, st.every((s) => s.desync === null));
  for (const [i, rec] of recs.entries()) {
    const p = new ReplayPlayer(rec.data, () => MUSASHI);
    while (p.tick < T && !p.done) p.step();
    check(`${name}: peer ${i}'s replay (confirmed frames, in order) matches the live match`, order[i]! && p.tick === T && fullHash(p.match) === fullHash(a.m));
  }
  check(`${name}: round logs intact after rollbacks`, games.every((g) => g.m.log.every((r) => r && typeof r.winner === 'number')));
  if (teams) check(`${name}: teammates share their wins`, a.m.sides[0]!.wins === a.m.sides[2]!.wins && a.m.sides[1]!.wins === a.m.sides[3]!.wins);
}

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

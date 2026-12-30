/**
 * Online mini-golf with real browsers over PeerJS: N players (bots putt for them) play the whole
 * course in one room. Checks everyone finished with the same scorecard, and that every ghost ball
 * ended exactly where its owner's ball did (the physics is replayed on each screen).
 *   npx tsx scripts/golf-e2e.ts [players=3] [maxSeconds=420] [baseUrl]   (dev server or vite preview; GPU=1 for the real GPU)
 *   MISS=1: the bots miss like people (aim ±2.5°, power ±6%) and putt off the beat, so balls spread out.
 *   IDLE_LAST=1: the last player never putts (the shot clock must pick them up every hole).
 *   KILL_HOST=40: close the host's browser 40 s in; the others must carry on under a new host and finish.
 */
import puppeteer, { type Page } from 'puppeteer-core';

const N = Math.max(2, Math.min(6, Number(process.argv[2] ?? 3)));
const MAX_S = Number(process.argv[3] ?? 420);
const BASE = (process.argv[4] ?? 'http://localhost:5173/') + 'golf/';
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const code = Array.from({ length: 4 }, () => 'BCDFGHJKLMNPQRSTVWXZ'[Math.floor(Math.random() * 20)]).join('');
const args = process.env.GPU ? ['--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
// One browser per player: background tabs in one browser don't get animation frames, so their game wouldn't run.
const browsers = await Promise.all(Array.from({ length: N }, () => puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args })));
type Snap = { shots: { id: string; hole: number; n: number; x: number; z: number; state: string }[]; online: { me: string; playing: boolean; hole: number; card: Record<string, (number | null)[]>; members: string[] } };
try {
  const pages: Page[] = [];
  for (let i = 0; i < N; i++) {
    const p = await browsers[i]!.newPage();
    await p.setViewport({ width: 800, height: 450 });
    p.on('pageerror', (e) => console.log(`page ${i} error:`, (e as Error).message));
    p.on('console', (m) => { if (m.type() === 'error') console.log(`console ${i}:`, m.text().slice(0, 200)); });
    await p.evaluateOnNewDocument((n) => localStorage.setItem('chanbara.name', n), i === 0 ? 'Hosty' : `Guest${i}`);
    pages.push(p);
  }
  await pages[0]!.goto(`${BASE}?host=${code}&players=${N}&bot=1${process.env.MISS ? '&miss=1' : ''}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await sleep(4);
  for (let i = 1; i < N; i++) { await pages[i]!.goto(`${BASE}?room=${code}${process.env.IDLE_LAST && i === N - 1 ? '' : '&bot=1'}${process.env.MISS ? '&miss=1' : ''}`, { waitUntil: 'domcontentloaded', timeout: 120000 }); await sleep(2); }
  console.log(`room ${code}: ${N} players, up to ${MAX_S}s…`);
  const read = (p: Page) => p.evaluate(() => { const g = (globalThis as any).__golf; return { shots: g.shots, online: g.online } as Snap; });
  const KILL = Number(process.env.KILL_HOST ?? 0);
  let killed = false;
  let snaps: Snap[] = [], started = false, midShots = 0;
  const t0 = Date.now();
  for (;;) {
    await sleep(5);
    snaps = await Promise.all(pages.map(read));
    const h = snaps[0]!.online;
    if (h.playing) started = true;
    const holesDone = Math.min(...snaps.map((s) => Object.values(s.online.card)[0]?.filter((v) => v !== null).length ?? 0));
    process.stdout.write(`\r${Math.round((Date.now() - t0) / 1000)}s: hole ${h.hole + 1}, playing ${h.playing}, holes finished ${holesDone}   `);
    if (midShots < 4 && Date.now() - t0 > 12000 + midShots * 9000) await pages[1]!.screenshot({ path: `logs/golf-e2e-mid${midShots++}.png` });   // ghosts mid-round
    if (KILL && !killed && Date.now() - t0 > KILL * 1000) { killed = true; console.log(`\nclosing the host's browser`); await browsers[0]!.close(); browsers.shift(); pages.shift(); continue; }
    if (process.env.DEBUG) console.log('\n', snaps.map((x) => JSON.stringify({ me: x.online.me, m: x.online.members, hole: x.online.hole, playing: x.online.playing })).join(' | '));
    if (started && !h.playing) break;
    if (Date.now() - t0 > MAX_S * 1000) break;
  }
  console.log('');
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `logs/golf-e2e-${i}.png` });
  const cards = snaps.map((s) => JSON.stringify(s.online.card));
  const host = snaps[0]!.online;
  const full = Object.values(host.card).length >= pages.length && Object.values(host.card).every((r) => r.every((v) => v !== null));
  console.log('card', JSON.stringify(host.card));
  // Ghost check: for each player's own shot ends, every other page's ghost of them ended at the same spot.
  let compared = 0, mismatched = 0;
  for (const own of snaps) {
    const me = own.online.me;
    for (const e of own.shots.filter((s) => s.id === me)) {
      for (const other of snaps) {
        if (other === own) continue;
        const g = other.shots.find((s) => s.id === me && s.hole === e.hole && s.n === e.n);
        if (!g) continue;
        compared++;
        if (g.x !== e.x || g.z !== e.z || g.state !== e.state) { mismatched++; if (mismatched <= 5) console.log('mismatch', JSON.stringify(e), JSON.stringify(g)); }
      }
    }
  }
  const checks: [string, boolean][] = [
    ['the round started and finished', started && !host.playing],
    [`all ${pages.length} players finished every hole`, full],
    ['every screen has the same scorecard', cards.every((c) => c === cards[0])],
    [`ghost balls ended exactly where their owners' did (${compared} shot ends compared)`, compared >= pages.length * 3 && mismatched === 0],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;
} finally {
  for (const b of browsers) await b.close();
}

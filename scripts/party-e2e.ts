/**
 * End-to-end party test in real browsers (PeerJS, real WebRTC): N fighters (bots play for them), and
 * one more guest joins late and watches. Checks the watcher caught up, everyone's recordings of the
 * match agree input for input, nobody desynced, and (with time) that the match ends back in the
 * lobby and the next fighters are called.
 *   npx tsx scripts/party-e2e.ts [seconds] [baseUrl] [fighters] [kind]     (dev server or vite preview)
 *   e.g. 2v2: npx tsx scripts/party-e2e.ts 60 http://localhost:5173/ 4 teams   (free-for-all: 3 ffa; GPU=1 for the real GPU)
 */
import puppeteer from 'puppeteer-core';
import type { Page } from 'puppeteer-core';

const SECONDS = Number(process.argv[2] ?? 30);
const BASE = process.argv[3] ?? 'http://localhost:5173/';
const FIGHTERS = Math.max(2, Math.min(4, Number(process.argv[4] ?? 2)));
const KIND = process.argv[5] ?? '';
const SLOTS = KIND === 'bracket' ? 2 : FIGHTERS;                    // a tournament is 1v1 matches
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const code = Array.from({ length: 4 }, () => 'BCDFGHJKLMNPQRSTVWXZ'[Math.floor(Math.random() * 20)]).join('');
const launch = () => puppeteer.launch({
  executablePath: CHROME, headless: true,
  // GPU=1: the real GPU (five software-rendered browsers starve one PC: joins time out).
  args: [...(process.env.GPU ? ['--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const browsers = await Promise.all(Array.from({ length: FIGHTERS + 1 }, launch));
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const GO = { waitUntil: 'domcontentloaded', timeout: 120000 } as const;   // software-rendered browsers already fighting slow page loads down
try {
  const pages: Page[] = [];
  for (const b of browsers) {
    const p = await b.newPage();
    await p.setViewport({ width: 960, height: 540 });
    p.on('pageerror', (e) => console.log('page error:', (e as Error).message));
    p.on('console', (m) => { if (m.type() === 'error' || /online|peer|room/i.test(m.text())) console.log(`console ${pages.indexOf(p)}:`, m.text().slice(0, 200)); });
    pages.push(p);
  }
  const host = pages[0]!, watcher = pages[FIGHTERS]!;
  await host.evaluateOnNewDocument(() => { if (!location.search.includes('room=')) localStorage.setItem('chanbara.name', 'Hosty'); });
  await host.goto(`${BASE}?host=${code}&netbot=7&first=1&players=${FIGHTERS}${KIND ? `&kind=${KIND}` : ''}${process.env.HOSTQ ?? ''}`, GO);   // HOSTQ="&iai=1": extra host params
  await sleep(4);
  for (let i = 1; i < FIGHTERS; i++) { await pages[i]!.goto(`${BASE}?room=${code}&netbot=7`, GO); await sleep(2); }
  await sleep(10);                                                  // the match is under way before the watcher arrives
  await watcher.goto(`${BASE}?room=${code}&netbot=7`, GO);
  console.log(`room ${code}: ${FIGHTERS} fighters${KIND ? ` (${KIND})` : ''}, running ${SECONDS}s…`);

  const read = (p: Page) => p.evaluate(() => {
    const c = (globalThis as any).__chanbara;
    return { party: c?.party ?? null, rec: (c?.recorder?.data?.inputs ?? []) as number[], slots: (c?.recorder?.data?.slots ?? 2) as number,
      sides: (c?.match?.sides?.length ?? 0) as number, teams: !!c?.match?.teams, menu: (document.getElementById('menu') as HTMLElement).style.display !== 'none',
      lobby: document.querySelector('#menu .next-up')?.textContent ?? '' };
  });
  // Recordings are cleared back in the lobby, so compare them from the last moment everyone was in the same match.
  let rs = await Promise.all(pages.map(read)), during: typeof rs | null = null;
  const sameMatch = (x: typeof rs) => x.every((r) => r.party?.net && r.rec.length > 0) && new Set(x.map((r) => JSON.stringify(r.party?.lobby?.fighters))).size === 1;
  for (const until = Date.now() + SECONDS * 1000; Date.now() < until;) {
    await sleep(2);
    rs = await Promise.all(pages.map(read));
    if (sameMatch(rs)) during = rs;
  }
  const end = rs;
  if (during) rs = during;
  rs.forEach((r, i) => console.log(i === 0 ? 'host' : i === FIGHTERS ? 'watcher' : `g${i}`, JSON.stringify({ me: r.party?.me, net: r.party?.net, queue: r.party?.lobby?.queue, fighters: r.party?.lobby?.fighters, games: r.party?.lobby?.games, sides: r.sides, teams: r.teams, last: r.party?.lobby?.last && { names: r.party.lobby.last.names, wins: r.party.lobby.last.wins, winners: r.party.lobby.last.winners, acc: r.party.lobby.last.accolades }, rec: r.rec.length / r.slots, menu: r.menu, lobby: r.lobby })));
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `logs/party-${i}.png` });
  const h = rs[0]!, w = rs[FIGHTERS]!, fighters = rs.slice(0, FIGHTERS);
  const he = end[0]!;
  const prefix = (x: number[], y: number[]) => { const n = Math.min(x.length, y.length); return n > 0 && x.slice(0, n).every((v, k) => v === y[k]); };
  const checks: [string, boolean][] = [
    [`${FIGHTERS + 1} members in the party`, he.party?.members?.length === FIGHTERS + 1],
    ['the recordings were compared during a match everyone was in', !!during],
    ['no desync', fighters.every((r) => !r.party?.net?.desync)],
    [`every recording has ${SLOTS} input slots`, rs.every((r) => r.slots === SLOTS)],
    ...(KIND === 'teams' ? [['the match is 2v2', fighters.every((r) => r.teams || r.party?.lobby?.last?.teams)] as [string, boolean]] : []),
    ['every fighter\'s recording agrees with the host\'s', fighters.every((r) => prefix(h.rec, r.rec))],
    [`the late watcher caught up and agrees (${w.rec.length / w.slots} frames)`, prefix(h.rec, w.rec)],
    ...(SECONDS >= 90 ? [['a match ended, the party stayed, and the next fighters were called or started', (he.party?.lobby?.games ?? 0) >= 1 && he.party?.members?.length === FIGHTERS + 1 && !!he.party?.lobby?.last] as [string, boolean]] : []),
    // Between matches everyone is back in the lobby (not dumped on the main menu).
    ...(!he.party?.lobby?.fighters ? [[`between matches everyone sees the lobby (${end.map((r) => JSON.stringify(r.lobby.slice(0, 40))).join(', ')})`, end.every((r) => r.lobby !== '')] as [string, boolean]] : []),
    // Tournament: everyone who was there at the draw is in it (the late watcher isn't), and with time it's won.
    ...(KIND === 'bracket' ? [['the tournament drew every fighter and not the late watcher', (() => { const d = (he.party?.lobby?.bracket?.rounds?.[0] ?? []) as (string | null)[]; return d.filter(Boolean).length === FIGHTERS && !d.includes(w.party?.me); })()] as [string, boolean]] : []),
    ...(KIND === 'bracket' && SECONDS >= 90 ? [[`the tournament has a champion after ${FIGHTERS - 1} matches (champion ${JSON.stringify(he.party?.lobby?.bracket?.rounds?.at(-1)?.[0])}, games ${he.party?.lobby?.games})`,
      typeof he.party?.lobby?.bracket?.rounds?.at(-1)?.[0] === 'string' && he.party.lobby.bracket.rounds.at(-1)[0] !== '' && (he.party?.lobby?.games ?? 0) >= FIGHTERS - 1] as [string, boolean]] : []),
  ];
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;
} finally {
  for (const b of browsers) await b.close();
}

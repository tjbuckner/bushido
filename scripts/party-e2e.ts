/**
 * End-to-end party test in real browsers (PeerJS, real WebRTC): a host and a guest fight (bots play
 * for them), a second guest joins late and watches. Checks the watcher caught up, everyone's
 * recordings of the match agree input for input, nobody desynced, and (with time) that the match
 * ends back in the lobby and the next pair is called.
 *   npx tsx scripts/party-e2e.ts [seconds] [baseUrl]     (dev server or vite preview)
 */
import puppeteer from 'puppeteer-core';
import type { Page } from 'puppeteer-core';

const SECONDS = Number(process.argv[2] ?? 30);
const BASE = process.argv[3] ?? 'http://localhost:5173/';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const code = Array.from({ length: 4 }, () => 'BCDFGHJKLMNPQRSTVWXZ'[Math.floor(Math.random() * 20)]).join('');
const launch = () => puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const browsers = [await launch(), await launch(), await launch()];
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
try {
  const pages: Page[] = [];
  for (const b of browsers) {
    const p = await b.newPage();
    await p.setViewport({ width: 960, height: 540 });
    p.on('pageerror', (e) => console.log('page error:', (e as Error).message));
    pages.push(p);
  }
  const [host, g1, g2] = pages as [Page, Page, Page];
  await host.evaluateOnNewDocument(() => { if (!location.search.includes('room=')) localStorage.setItem('chanbara.name', 'Hosty'); });
  await host.goto(`${BASE}?host=${code}&netbot=7&first=1`);
  await sleep(4);
  await g1.goto(`${BASE}?room=${code}&netbot=7`);
  await sleep(10);                                                  // the match is under way before the watcher arrives
  await g2.goto(`${BASE}?room=${code}&netbot=7`);
  console.log(`room ${code}: running ${SECONDS}s…`);
  await sleep(SECONDS);

  const read = (p: Page) => p.evaluate(() => {
    const c = (globalThis as any).__chanbara;
    return { party: c?.party ?? null, rec: (c?.recorder?.data?.inputs ?? []) as number[], menu: (document.getElementById('menu') as HTMLElement).style.display !== 'none',
      lobby: document.querySelector('#menu .next-up')?.textContent ?? '' };
  });
  const [h, a, w] = await Promise.all([read(host), read(g1), read(g2)]);
  for (const [n, r] of [['host', h], ['g1', a], ['g2', w]] as const) console.log(n, JSON.stringify({ me: r.party?.me, net: r.party?.net, queue: r.party?.lobby?.queue, fighters: r.party?.lobby?.fighters, games: r.party?.lobby?.games, last: r.party?.lobby?.last && { wins: r.party.lobby.last.wins, acc: r.party.lobby.last.accolades }, rec: r.rec.length / 2, menu: r.menu, lobby: r.lobby }));
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `logs/party-${i}.png` });
  const prefix = (x: number[], y: number[]) => { const n = Math.min(x.length, y.length); return n > 0 && x.slice(0, n).every((v, k) => v === y[k]); };
  const checks: [string, boolean][] = [
    ['three members in the party', h.party?.members?.length === 3],
    ['no desync', !h.party?.net?.desync && !a.party?.net?.desync],
    ['host and fighter recordings agree', prefix(h.rec, a.rec)],
    [`the late watcher caught up and agrees (${w.rec.length / 2} frames)`, (SECONDS >= 90 || w.rec.length > 600) && prefix(h.rec, w.rec)],
    ...(SECONDS >= 90 ? [['a match ended, the party stayed, and the next pair was called or started', (h.party?.lobby?.games ?? 0) >= 1 && h.party?.members?.length === 3 && !!h.party?.lobby?.last] as [string, boolean]] : []),
  ];
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;
} finally {
  for (const b of browsers) await b.close();
}

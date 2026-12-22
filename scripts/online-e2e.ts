/**
 * End-to-end online test in real browsers: a host page and a guest page connect through PeerJS
 * (real WebRTC, real signalling server), bots play both sides for a while, and we check that both
 * keep advancing together with no desync.
 *   npx vite preview --port 4175   (in another terminal)
 *   npx tsx scripts/online-e2e.ts [seconds] [baseUrl]
 */
import puppeteer from 'puppeteer-core';
import type { Page } from 'puppeteer-core';

const SECONDS = Number(process.argv[2] ?? 30);
const BASE = process.argv[3] ?? 'http://localhost:4175/';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const code = Array.from({ length: 4 }, () => 'BCDFGHJKLMNPQRSTVWXZ'[Math.floor(Math.random() * 20)]).join('');

// Two separate browsers, so each page is a foreground tab (background tabs stop rendering).
const launch = () => puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const browsers = [await launch(), await launch()];
try {
  const host = await browsers[0]!.newPage();
  const guest = await browsers[1]!.newPage();
  for (const p of [host, guest]) {
    await p.setViewport({ width: 960, height: 540 });
    p.on('pageerror', (e) => console.log('page error:', (e as Error).message));
  }
  await host.goto(`${BASE}?host=${code}&netbot=7`);
  await new Promise((r) => setTimeout(r, 4000));                 // let the room register
  await guest.goto(`${BASE}?room=${code}&netbot=7`);
  console.log(`room ${code}: playing for ${SECONDS}s…`);
  await new Promise((r) => setTimeout(r, SECONDS * 1000));

  const read = (p: Page) => p.evaluate(() => ({
    stats: document.querySelector('#debug .stats')?.textContent ?? '',
    cards: [...document.querySelectorAll('.card')].map((c) => (c as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
    menu: (document.getElementById('menu') as HTMLElement).style.display !== 'none',
  }));
  const [h, g] = await Promise.all([read(host), read(guest)]);   // read both at the same moment
  console.log('host :', JSON.stringify(h));
  console.log('guest:', JSON.stringify(g));
  await host.screenshot({ path: 'logs/online-host.png' });
  await guest.screenshot({ path: 'logs/online-guest.png' });

  // Each side records the replay from confirmed frames: the two recordings must agree input for input.
  const recOf = (p: Page) => p.evaluate(() => ((globalThis as any).__chanbara?.recorder?.data?.inputs ?? []) as number[]);
  const rh = await recOf(host), rg = await recOf(guest);
  const common = Math.min(rh.length, rg.length);
  const recSame = common > 0 && rh.slice(0, common).every((v, k) => v === rg[k]);
  const frame = (s: string) => Number(/frame (\d+)/.exec(s)?.[1] ?? 0);
  const fh = frame(h.stats), fg = frame(g.stats);
  const checks: [string, boolean][] = [
    ['both sides in the match (not the menu)', !h.menu && !g.menu],
    [`both advanced (host ${fh}, guest ${fg} frames)`, fh > SECONDS * 20 && fg > SECONDS * 20],
    ['frames within 15 of each other', Math.abs(fh - fg) <= 15],
    ['no desync reported', !/DESYNC/.test(h.stats + g.stats)],
    [`online replays recorded on both sides agree (${rh.length / 2} / ${rg.length / 2} frames)`, recSame && common / 2 > SECONDS * 15],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;
} finally {
  for (const b of browsers) await b.close();
}

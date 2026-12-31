/**
 * Screenshots of mini-golf holes from a few fixed views (dev server on :5173, real GPU): the tee view, a wide
 * view from the side, and close up at a point you pick. Writes logs/golf-shots/h<N>-<view>-<look>.png.
 *   npx tsx scripts/golf-shots.ts [holes=1,...,9] [look=game] [focusX,focusZ]
 */
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const holes = (process.argv[2] ?? '1,2,3,4,5,6,7,8,9').split(','), look = process.argv[3] ?? 'game';
const focus = process.argv[4]?.split(',').map(Number);
const OUT = 'logs/golf-shots'; mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage(); await page.setViewport({ width: 960, height: 540 });
page.on('pageerror', (e) => console.log('page error:', String(e)));
for (const k of holes) {
  await page.goto(`http://localhost:5173/golf/?hole=${k}&look=${look}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (globalThis as any).__golf?.counts, { timeout: 60000, polling: 500 }); await sleep(4);
  const tee = await page.evaluate(() => (globalThis as any).__golf.view);
  const [fx, fz] = focus ?? [0, 4];
  const views: [string, object][] = [['tee', tee], ['side', { ...tee, x: fx, z: fz, y: 0, radius: 6, beta: 1.15, alpha: tee.alpha + 1.2 }], ['close', { ...tee, x: fx, z: fz, y: 0.15, radius: 2.2, beta: 1.2, alpha: tee.alpha + 0.7 }]];
  for (const [n, v] of views) { await page.evaluate((c) => (globalThis as any).__golf.hold(c), v); await sleep(0.6); await page.screenshot({ path: `${OUT}/h${k}-${n}-${look}.png` }); }
  console.log(`hole ${k}: ${OUT}/h${k}-*-${look}.png`);
}
await browser.close();

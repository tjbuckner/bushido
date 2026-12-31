/**
 * Screenshots hole files that aren't in the course yet (design mockups): each is loaded as the editor's draft
 * (golf/?draft=1) and shot from the tee, from straight above and low from the side (for hills), side by side in logs/golf-mockups/<name>.png.
 * Needs the dev server on :5173 (real GPU Chrome). Difficulty: npx tsx scripts/golf-stats.ts 40 file=<a.json,b.json>
 *   npx tsx scripts/golf-mockups.ts <dir or files...> [look=game]
 */
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { fromFile, type HoleFile } from '../src/golf/holefile';
import { holeBounds } from '../src/golf/plan';

const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const look = process.argv.find((a) => a.startsWith('look='))?.slice(5) ?? 'game';
const files = process.argv.slice(2).filter((a) => !a.includes('=')).flatMap((a) => statSync(a).isDirectory() ? readdirSync(a).filter((f) => f.endsWith('.json')).map((f) => join(a, f)) : [a]);
if (!files.length) { console.log('usage: npx tsx scripts/golf-mockups.ts <dir or files...> [look=game]'); process.exit(1); }
const OUT = 'logs/golf-mockups'; mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage(); await page.setViewport({ width: 960, height: 540 });
page.on('pageerror', (e) => console.log('page error:', String(e)));
await page.goto('http://localhost:5173/golf/?hole=1', { waitUntil: 'domcontentloaded' });   // for localStorage on this origin
for (const f of files) {
  const text = readFileSync(f, 'utf8'), file = JSON.parse(text) as HoleFile, bb = holeBounds(fromFile(file));
  await page.evaluate((t) => localStorage.setItem('chanbara.golf.draft', t), text);
  await page.goto(`http://localhost:5173/golf/?draft=1&look=${look}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (globalThis as any).__golf?.counts, { timeout: 60000, polling: 500 }); await sleep(4);
  const tee = await page.evaluate(() => (globalThis as any).__golf.view);
  const shots: string[] = [];
  const along = Math.max(bb.z1 - bb.z0, (bb.x1 - bb.x0) * 0.6);
  const mid = { x: (bb.x0 + bb.x1) / 2, y: 0, z: (bb.z0 + bb.z1) / 2 };
  const views = [tee, { ...tee, ...mid, beta: 0.12, radius: along * 1.25 }, { ...tee, ...mid, beta: 1.1, radius: along * 0.85, alpha: tee.alpha + 1.0 }];   // tee, above, low from the side (hills)
  for (const v of views) { await page.evaluate((c) => (globalThis as any).__golf.hold(c), v); await sleep(0.8); shots.push((await page.screenshot({ encoding: 'base64' })) as string); }
  const name = basename(f, '.json'), sheet = await browser.newPage(); await sheet.setViewport({ width: 1920, height: 400 });
  await sheet.setContent(`<body style="margin:0;background:#111;color:#ddd;font:15px sans-serif"><div style="padding:6px 10px">${name}: ${file.name} (par ${file.par}): ${file.note ?? ''}</div><div style="display:flex">${shots.map((s) => `<img src="data:image/png;base64,${s}" style="width:640px;height:360px">`).join('')}</div></body>`);
  await sheet.screenshot({ path: `${OUT}/${name}.png` }); await sheet.close();
  console.log(`${name}: ${OUT}/${name}.png`);
}
await browser.close();

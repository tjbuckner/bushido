/**
 * Walks every menu screen with real key presses and screenshots each to logs/menus/<n>-<screen>.png.
 * Use it to check the flow still works and to compare looks during the UI pass.
 *   npx tsx scripts/menu-tour.ts [url]   (default http://localhost:5173/?dev=1, needs the dev server)
 */
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const url = process.argv[2] ?? 'http://localhost:5173/?dev=1';   // dev=1: every screen, the hidden ones too
mkdirSync('logs/menus', { recursive: true });
const b = await puppeteer.launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1100,620'],
});
const p = await b.newPage();
await p.setViewport({ width: 1100, height: 620 });
const errors: string[] = [];
p.on('console', (m) => { if (m.text().startsWith('DBG')) console.log(m.text()); });
p.on('pageerror', (e) => errors.push((e as Error).message));
await p.goto(url, { waitUntil: 'networkidle0' });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const screen = () => p.evaluate(() => document.querySelector('#menu .screen')?.className.match(/screen-(\S+)/)?.[1] ?? '(none)');
let n = 0;
const shot = async (expect: string) => {
  await wait(400);
  const s = await screen();
  const ok = s === expect;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${expect.padEnd(10)} (showing ${s})`);
  if (!ok) process.exitCode = 1;
  await p.screenshot({ path: `logs/menus/${String(++n).padStart(2, '0')}-${expect}.png` });
};
const key = async (code: string, times = 1) => { for (let i = 0; i < times; i++) { await p.keyboard.press(code as never); await wait(80); } };

await wait(2500); await shot('title');
await key('Enter'); await shot('main');
await key('Enter'); await shot('setup');                       // VS CPU
await key('ArrowRight'); await key('ArrowDown'); await key('ArrowRight');   // tug of war, next stage
await shot('setup');
await key('Escape'); await shot('main');
await key('ArrowDown', 3); await key('Enter'); await shot('online');
await key('Escape'); await key('ArrowDown'); await key('Enter'); await shot('training');   // LEARN TO PLAY
await key('ArrowDown', 3); await key('Enter'); await shot('basics');
await key('Escape'); await key('Escape'); await key('ArrowDown'); await key('Enter'); await shot('options');
await key('ArrowDown', 3); await key('Enter'); await shot('crt');
await key('Escape'); await key('ArrowDown', 9); await key('Enter'); await shot('rules');
await key('ArrowDown', 5); await key('Enter'); await shot('rules-adv'); await key('Escape');   // Advanced…
await key('Escape'); await key('ArrowUp'); await key('Enter'); await shot('controls');   // Key list…
await key('Escape'); await key('Escape'); await key('ArrowDown'); await key('Enter'); await shot('extras');
await key('Escape'); await key('ArrowUp', 6); await key('Enter');
await key('ArrowDown', 3); await key('Enter'); await shot('party');
await key('Escape'); await key('ArrowDown', 2); await key('Enter'); await shot('select');
await key('Enter'); await key('Enter'); await shot('select');   // picked both: READY TO FIGHT
await key('Enter'); await shot('vs');
await wait(2600); await shot('(none)');                         // the fight
await key('Escape'); await shot('pause');
await key('Enter'); await shot('(none)');
console.log(errors.length ? `PAGE ERRORS:\n${errors.join('\n')}` : 'no page errors');
if (errors.length) process.exitCode = 1;
await b.close();

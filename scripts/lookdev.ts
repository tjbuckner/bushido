/**
 * Look-dev contact sheet for one character: rebuild the Blender model, render it from standard
 * angles (plus the in-game PS1 view) and lay those out next to the reference images, as one PNG.
 *   npm run lookdev -- musashi            (rebuild model + sheet)
 *   npm run lookdev -- musashi --no-build (sheet only)
 * Output: logs/lookdev/<id>/sheet.png (+ the individual shots). References: reference/<id>/*.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build, preview } from 'vite';

const id = process.argv[2] ?? 'musashi';
const skipBuild = process.argv.includes('--no-build');
const out = resolve('logs', 'lookdev', id);
mkdirSync(out, { recursive: true });

if (!skipBuild) {
  const r = spawnSync(`npx tsx scripts/models.ts ${id}`, { stdio: 'inherit', shell: true });
  if (r.status) process.exit(r.status);
}
await build({ logLevel: 'error' });
const server = await preview({ preview: { port: 4190, strictPort: true }, logLevel: 'error' });

const VIEWS: [string, string][] = [
  ['face', 'alpha=0&beta=1.5&radius=0.85&ty=1.62&ps1=0&crt=0'],
  ['front', 'alpha=0&beta=1.45&radius=2.6&ty=1.0&ps1=0&crt=0'],
  ['three-quarter', 'alpha=-0.75&beta=1.42&radius=2.5&ty=0.95&ps1=0&crt=0'],
  ['side', 'radius=2.6&ty=1.0&ps1=0&crt=0'],
  ['back', 'alpha=2.6&beta=1.45&radius=2.3&ty=1.0&ps1=0&crt=0'],
  ['in-game (PS1)', 'radius=3.6&ty=1.05'],
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const shots: string[] = [];
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 800, height: 600 });
  for (const [name, q] of VIEWS) {
    await page.goto(`http://localhost:4190/characters.html?c=${id}&ui=0&${q}`);
    await new Promise((r) => setTimeout(r, 5000));
    const file = join(out, `${name.replace(/[^a-z0-9-]/gi, '_')}.png`);
    await page.screenshot({ path: file as `${string}.png` });
    shots.push(file);
  }

  // Contact sheet: our renders on the left, references on the right.
  const refDir = resolve('reference', id);
  // Target art first: ps1-* (the PS1-style turnaround we match 1:1), then concept-*, then the rest.
  const rank = (f: string) => (f.startsWith('ps1-') ? 0 : f.startsWith('concept-') ? 1 : 2);
  const refs = existsSync(refDir)
    ? readdirSync(refDir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).slice(0, 6).map((f) => join(refDir, f))
    : [];
  const img = (f: string, label: string) => `<figure><img src="${pathToFileURL(f).href}"><figcaption>${label}</figcaption></figure>`;
  writeFileSync(join(out, 'sheet.html'), `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:#111;color:#ddd;font:13px monospace;display:grid;grid-template-columns:2fr 1fr;gap:10px;padding:10px}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px} .refs{display:grid;grid-template-columns:1fr 1fr;gap:6px;align-content:start}
    figure{margin:0} img{width:100%;display:block;background:#000;object-fit:contain;max-height:300px} figcaption{padding:2px 0}
    h2{grid-column:1/-1;margin:0;font-size:15px}</style>
    <h2>${id} · ${new Date().toLocaleString()}</h2>
    <div class="grid">${shots.map((f, i) => img(f, VIEWS[i]![0])).join('')}</div>
    <div class="refs">${refs.map((f) => img(f, f.split(/[\\/]/).pop()!)).join('') || 'no references in reference/' + id}</div>`);
  const sheet = await browser.newPage();
  await sheet.setViewport({ width: 1800, height: 1000 });
  await sheet.goto(pathToFileURL(join(out, 'sheet.html')).href);
  await new Promise((r) => setTimeout(r, 800));
  await sheet.screenshot({ path: join(out, 'sheet.png') as `${string}.png`, fullPage: true });
  console.log(`sheet: ${join(out, 'sheet.png')}`);
} finally {
  await browser.close();
  await new Promise<void>((r) => server.httpServer.close(() => r()));
}

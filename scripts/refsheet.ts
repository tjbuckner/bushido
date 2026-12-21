// Contact sheet of every image in a reference folder, numbered, as one PNG (dev helper).
//   npx tsx scripts/refsheet.ts reference/musashi logs/refsheet.png
import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const dir = resolve(process.argv[2] ?? 'reference/musashi');
const out = resolve(process.argv[3] ?? 'logs/refsheet.png');
const files = readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort();
const html = `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;background:#111;color:#eee;font:12px monospace;display:grid;grid-template-columns:repeat(6,1fr);gap:6px;padding:6px}
  figure{margin:0} img{width:100%;height:190px;object-fit:contain;background:#000;display:block}
  figcaption{padding:2px;word-break:break-all} b{color:#f0c64e;font-size:16px}</style>
  ${files.map((f, i) => `<figure><img src="${pathToFileURL(join(dir, f)).href}"><figcaption><b>${i + 1}</b> ${f}</figcaption></figure>`).join('')}`;
const page = join(resolve('logs'), 'refsheet.html');
writeFileSync(page, html);
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const p = await b.newPage();
await p.setViewport({ width: 1600, height: 900 });
await p.goto(pathToFileURL(page).href);
await new Promise((r) => setTimeout(r, 1500));
await p.screenshot({ path: out as `${string}.png`, fullPage: true });
await b.close();
console.log(files.map((f, i) => `${i + 1}\t${f}`).join('\n'));

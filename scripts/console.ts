// Open a page in headless Chrome and print its console output (dev helper).
//   npx tsx scripts/console.ts <url> [seconds] [screenshot.png] [width] [height]
import puppeteer from 'puppeteer-core';

const url = process.argv[2]!;
const secs = Number(process.argv[3] ?? 6);
const shot = process.argv[4];
const b = await puppeteer.launch({
  executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const p = await b.newPage();
await p.setViewport({ width: Number(process.argv[5] ?? 1100), height: Number(process.argv[6] ?? 620) });
p.on('console', (m) => console.log(m.text()));
p.on('pageerror', (e) => console.log('PAGE ERROR', (e as Error).message, process.env.STACK ? '\n' + (e as Error).stack : ''));
await p.goto(url);
await new Promise((r) => setTimeout(r, secs * 1000));
if (shot) await p.screenshot({ path: shot });
await b.close();

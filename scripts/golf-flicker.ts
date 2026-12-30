/**
 * Flicker finder for the mini-golf page: pins the camera at four views per hole (tee, wide, side, back), nudges it
 * a hair five times and marks (magenta) pixels that change more than once. Thin lines under a pixel wide and
 * see-through pieces swapping order show up as streaks; the golfer, water wheel, leaves and snow move anyway.
 *   npx tsx scripts/golf-flicker.ts <outDir> [holes=1,...,9]   (dev server on :5173; real GPU)
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const OUT = process.argv[2]!; const holes = (process.argv[3] ?? '1,2,3,4,5,6,7,8,9').split(',');
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage(); await page.setViewport({ width: 960, height: 540 });
const diffPage = await browser.newPage();
const shot = async () => (await page.screenshot({ encoding: 'base64' })) as string;
for (const k of holes) {
  await page.bringToFront();
  await page.goto(`http://localhost:5173/golf/?hole=${k}&look=game`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (globalThis as any).__golf?.counts, { timeout: 60000, polling: 500 }); await sleep(3);
  const tee = await page.evaluate(() => (globalThis as any).__golf.view);
  const views = [['tee', tee], ['wide', { ...tee, radius: 7, beta: 1.0 }], ['side', { ...tee, radius: 6, beta: 1.15, alpha: tee.alpha + 1.4 }], ['back', { ...tee, radius: 6, beta: 0.9, alpha: tee.alpha + 3.1 }]] as const;
  for (const [name, v] of views) {
    const frames: string[] = [];
    for (let i = 0; i < 5; i++) { await page.evaluate((c) => (globalThis as any).__golf.hold(c), { ...v, alpha: v.alpha + i * 0.0004, beta: v.beta + i * 0.0002 }); await sleep(0.15); frames.push(await shot()); }
    await diffPage.bringToFront();
    const res = await diffPage.evaluate(async (shots: string[]) => {
      const imgs = await Promise.all(shots.map((s) => new Promise<HTMLImageElement>((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s; })));
      const w = imgs[0]!.width, h = imgs[0]!.height; const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!;
      const data = imgs.map((im) => { g.drawImage(im, 0, 0); return g.getImageData(0, 0, w, h).data; });
      const out = g.createImageData(w, h); let flips = 0;
      for (let p = 0; p < w * h; p++) {
        let n = 0; for (let i = 1; i < data.length; i++) { const a = data[i - 1]!, b = data[i]!; if (Math.abs(a[p*4]! - b[p*4]!) + Math.abs(a[p*4+1]! - b[p*4+1]!) + Math.abs(a[p*4+2]! - b[p*4+2]!) > 40) n++; }
        const base = data[0]!; out.data[p*4] = n >= 2 ? 255 : base[p*4]! * 0.4; out.data[p*4+1] = n >= 2 ? 0 : base[p*4+1]! * 0.4; out.data[p*4+2] = n >= 2 ? 255 : base[p*4+2]! * 0.4; out.data[p*4+3] = 255; if (n >= 2) flips++;
      }
      g.putImageData(out, 0, 0); return { url: c.toDataURL('image/png').slice(22), flips };
    }, frames);
    fs.writeFileSync(`${OUT}/h${k}-${name}.png`, Buffer.from(frames[0]!, 'base64'));
    fs.writeFileSync(`${OUT}/h${k}-${name}-diff.png`, Buffer.from(res.url, 'base64'));
    console.log(`hole ${k} ${name}: ${res.flips}`);
    await page.bringToFront();
  }
}
await browser.close();

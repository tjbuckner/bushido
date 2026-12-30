/**
 * Leak check for the mini-golf page: builds every hole several times over (solo, a bot putting) and checks
 * the scene's object counts and the JS heap come back to the same level each lap of the course.
 *   npx tsx scripts/golf-leaks.ts [laps=3] [baseUrl]   (dev server; GPU=1 for the real GPU)
 */
import puppeteer from 'puppeteer-core';

const LAPS = Number(process.argv[2] ?? 3);
const BASE = (process.argv[3] ?? 'http://localhost:5173/') + 'golf/';
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const args = process.env.GPU ? ['--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 800, height: 450 });
  page.on('pageerror', (e) => console.log('page error:', (e as Error).message));
  await page.goto(`${BASE}?hole=1&bot=1`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => (globalThis as any).__golf?.counts, { timeout: 60000 });
  const cdp = await page.createCDPSession();
  const sample = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const c = await page.evaluate(() => (globalThis as any).__golf.counts as Record<string, number>);
    const heap = (await page.metrics()).JSHeapUsedSize ?? 0;
    return { ...c, heapMB: +(heap / 1048576).toFixed(1) };
  };
  // Let the bot play a few shots on each hole (splashes, critters, the golfer), then move on.
  const laps: Record<string, number>[] = [];
  for (let lap = 0; lap <= LAPS; lap++) {
    for (let k = 0; k < 9; k++) {
      await sleep(lap === 0 ? 1.5 : 0.6);
      await page.evaluate(() => (globalThis as any).__golf.next());
    }
    await sleep(1);
    const s = await sample();
    laps.push(s);
    console.log(`lap ${lap}:`, JSON.stringify(s));
  }
  // Lap 0 warms caches (shaders, shared materials); later laps must not keep growing.
  const first = laps[1]!, last = laps[laps.length - 1]!;
  const grew = Object.keys(first).filter((k) => k !== 'heapMB' && last[k]! > first[k]!);
  const heapGrowth = last.heapMB! - first.heapMB!;
  console.log(grew.length ? `FAIL  counts grew between laps: ${grew.map((k) => `${k} ${first[k]}→${last[k]}`).join(', ')}` : 'PASS  scene object counts are flat lap to lap');
  console.log(heapGrowth > 8 ? `FAIL  heap grew ${heapGrowth.toFixed(1)} MB over ${LAPS - 1} laps` : `PASS  heap steady (${heapGrowth >= 0 ? '+' : ''}${heapGrowth.toFixed(1)} MB over ${LAPS - 1} laps)`);
  process.exitCode = grew.length || heapGrowth > 8 ? 1 : 0;
} finally {
  await browser.close();
}

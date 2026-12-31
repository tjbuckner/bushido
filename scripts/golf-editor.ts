/**
 * The hole editor end to end (golf/edit.html, dev server on :5173): load a hole, drag ground about, draw walls,
 * place and delete a post, paint a hill and a ramp, undo, save (the file is put back afterwards), play it in the preview, run the checks.
 *   npx tsx scripts/golf-editor.ts [hole=9] [shotsDir]
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const N = Number(process.argv[2] ?? 9), SHOTS = process.argv[3];
const FILE = `src/golf/course/${N}.json`, before = readFileSync(FILE, 'utf8');
// Every course file as it was: adding / moving / removing holes rewrites them, so they're all put back at the end.
const COURSE_FILES = ['index.ts', ...Array.from({ length: 9 }, (_, i) => `${i + 1}.json`)].map((f) => 'src/golf/course/' + f);
const backup = new Map(COURSE_FILES.map((f) => [f, readFileSync(f, 'utf8')]));
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
let fails = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails++; };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1500, height: 850 });
  page.on('pageerror', (e) => { console.log('page error:', (e as Error).message); fails++; });
  page.on('dialog', (d) => void d.accept());
  await page.goto(`http://localhost:5173/golf/edit.html?hole=${N}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { localStorage.removeItem('chanbara.golf.edit'); localStorage.removeItem('chanbara.golf.brush'); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (globalThis as any).__edit?.hole?.walls?.length, { timeout: 30000, polling: 200 });
  const ed = <T>(f: string) => page.evaluate(`(globalThis.__edit.${f})`) as Promise<T>;
  const box = (await (await page.$('#cv'))!.boundingBox())!;
  const at = async (x: number, z: number) => { const p = await page.evaluate((x, z) => (globalThis as any).__edit.px(x, z), x, z) as { x: number; y: number }; return { x: box.x + p.x, y: box.y + p.y }; };
  const dragW = async (a: [number, number], b: [number, number]) => { const p = await at(...a), q = await at(...b); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 }); await page.mouse.move(q.x, q.y, { steps: 4 }); await page.mouse.up(); };
  const clickW = async (x: number, z: number) => { const p = await at(x, z); await page.mouse.click(p.x, p.y); };
  check(!(await ed<boolean>('dirty')) && (await ed<string[]>('problems()')).length === 0, 'loads clean, no problems');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-load.png` });

  // Drag the first zone by its middle 0.5 m along x.
  const z0 = (await ed<{ zones: { x0: number; x1: number; z0: number; z1: number }[] }>('hole')).zones;
  const area = (z: { x0: number; x1: number; z0: number; z1: number }) => Math.abs((z.x1 - z.x0) * (z.z1 - z.z0));
  const target = z0.reduce((best, z, i) => (area(z) < area(z0[best]!) ? i : best), 0);   // the smallest zone
  const zz = z0[target]!, mx = zz.x0 + (zz.x1 - zz.x0) * 0.3, mz = (zz.z0 + zz.z1) / 2;   // off-centre: a bridge may cross the middle
  await dragW([mx, mz], [mx + 0.5, mz]);
  const moved = (await ed<{ zones: { x0: number }[] }>('hole')).zones[target]!.x0;
  check(Math.abs(moved - (zz.x0 + 0.5)) < 0.051, `dragging ground moves it (x0 ${zz.x0} → ${moved})`);
  check(await ed<boolean>('dirty'), 'the change shows as unsaved');

  // Undo puts it back.
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  check(Math.abs((await ed<{ zones: { x0: number }[] }>('hole')).zones[target]!.x0 - zz.x0) < 1e-6, 'Ctrl+Z undoes it');

  // A post: place, then delete.
  const posts0 = (await ed<{ posts: unknown[] }>('hole')).posts.length;
  await page.keyboard.press('p'); await clickW(hole0().x, hole0().z);
  check((await ed<{ posts: unknown[] }>('hole')).posts.length === posts0 + 1, 'the post tool places a post');
  await page.keyboard.press('Delete');
  check((await ed<{ posts: unknown[] }>('hole')).posts.length === posts0, 'Delete removes it');

  // Several at once: two posts, Shift+click both, drag one and both move; copy, paste, delete the pasted pair.
  const P0 = hole0();
  await page.keyboard.press('p'); await clickW(P0.x, P0.z); await clickW(P0.x + 0.3, P0.z);
  await page.keyboard.press('v'); await page.keyboard.press('Escape');
  const n0 = (await ed<{ posts: unknown[] }>('hole')).posts.length;
  await page.keyboard.down('Shift'); await clickW(P0.x, P0.z); await clickW(P0.x + 0.3, P0.z); await page.keyboard.up('Shift');
  check((await ed<unknown[]>('selected')).length === 2, 'Shift+click selects two posts');
  await dragW([P0.x, P0.z], [P0.x, P0.z + 0.5]);
  const ps = (await ed<{ posts: { at: { x: number; z: number } }[] }>('hole')).posts.slice(-2);
  check(ps.every((p) => Math.abs(p.at.z - P0.z - 0.5) < 0.051), `dragging one moves both (z ${ps.map((p) => p.at.z.toFixed(2)).join(', ')})`);
  await page.keyboard.down('Control'); await page.keyboard.press('c'); await page.keyboard.up('Control');
  const m = await at(P0.x, P0.z + 1.5); await page.mouse.move(m.x, m.y);
  await page.keyboard.down('Control'); await page.keyboard.press('v'); await page.keyboard.up('Control');
  check((await ed<{ posts: unknown[] }>('hole')).posts.length === n0 + 2 && (await ed<unknown[]>('selected')).length === 2, 'Ctrl+C, Ctrl+V pastes a copy of both (selected)');
  await page.keyboard.press('Delete');
  check((await ed<{ posts: unknown[] }>('hole')).posts.length === n0, 'Delete removes the selected pair');
  // New hazards: a tunnel (drag from the mouth to the exit), a one-way flap (Gate tool, kind flap; Flip turns it round), a taiko drum.
  type V = { x: number; z: number };
  type HZ = { tunnels?: { a: V; b: V }[]; gates?: { name?: string; wall: { a: V; b: V } }[]; posts: { kind?: string; r: number }[] };
  await page.keyboard.press('Escape'); await page.keyboard.press('u'); await dragW([P0.x, P0.z], [P0.x, P0.z + 1]);
  const tn = (await ed<HZ>('hole')).tunnels;
  check(tn?.length === 1 && Math.abs(tn[0]!.b.z - tn[0]!.a.z - 1) < 0.051, 'the Tunnel tool drags out a tunnel, mouth to exit');
  await page.keyboard.press('Delete');
  check(!(await ed<HZ>('hole')).tunnels, 'Delete removes the tunnel');
  await page.keyboard.press('h'); await (await page.$$('#toolopts select'))[0]!.select('flap');
  await dragW([P0.x - 0.3, P0.z + 0.5], [P0.x + 0.3, P0.z + 0.5]);
  const fl = (await ed<HZ>('hole')).gates?.at(-1);
  check(fl?.name === 'flap' && fl.wall.a.x < fl.wall.b.x, 'the Gate tool makes a one-way flap');
  await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#props button')].find((b) => b.textContent?.startsWith('Flip'))!.click());
  const fl2 = (await ed<HZ>('hole')).gates?.at(-1);
  check(!!fl2 && fl2.wall.a.x > fl2.wall.b.x, 'Flip turns the flap round');
  await page.keyboard.press('Delete');
  await page.keyboard.press('p'); await (await page.$$('#toolopts select'))[0]!.select('drum'); await clickW(P0.x, P0.z + 0.5);
  const dp = (await ed<HZ>('hole')).posts.at(-1);
  check(dp?.kind === 'drum' && dp.r === 0.14, 'the Post tool places a taiko drum');
  await page.keyboard.press('Delete');
  // Walls: an open wall is flagged; closing the loop clears it.
  await page.keyboard.press('w');
  await clickW(-0.5, 1.0); await clickW(0.5, 1.0);
  await page.keyboard.press('Escape');
  check((await ed<string[]>('problems()')).some((p) => p.includes('open wall end')), 'an unclosed wall is flagged as a gap');
  await page.keyboard.press('w');
  await clickW(0.5, 1.0); await clickW(0.5, 1.5); await clickW(-0.5, 1.5); await clickW(-0.5, 1.0);
  const prob = await ed<string[]>('problems()');
  check(!prob.some((p) => p.includes('open wall end')), `closing the loop clears it (${prob.join('; ') || 'no problems'})`);
  // Hills: a dab of the Raise brush makes a bump; undo takes the whole stroke back; a Ramp up to 30 cm.
  const hadHills = !!(await ed<{ terrain?: unknown }>('hole')).terrain;
  const hx = hole0().x - 0.3, hz = hole0().z + 1.5, h0 = await ed<number>(`height(${hx}, ${hz})`);
  await page.keyboard.press('r');
  await dragW([hx - 0.2, hz], [hx + 0.2, hz]);
  const h1 = await ed<number>(`height(${hx}, ${hz})`);
  check(h1 > h0 + 0.01, `the Raise brush lifts the ground (${(h0 * 100).toFixed(1)} → ${(h1 * 100).toFixed(1)} cm)`);
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  check(Math.abs((await ed<number>(`height(${hx}, ${hz})`)) - h0) < 1e-9 && !!(await ed<{ terrain?: unknown }>('hole')).terrain === hadHills, 'Ctrl+Z undoes the whole stroke');
  await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#toolopts .modes button')].find((b) => b.textContent === 'Ramp')!.click());
  const hIn = (await page.$$('#toolopts input[type=number]')).at(-1)!;
  await hIn.evaluate((el, v) => { (el as HTMLInputElement).value = v; el.dispatchEvent(new Event('change')); }, String(Math.round(h0 * 100) + 30));
  await dragW([hx, hz - 0.75], [hx, hz + 0.75]);
  const top = await ed<number>(`height(${hx}, ${hz + 0.75})`), mid = await ed<number>(`height(${hx}, ${hz})`);
  check(Math.abs(top - h0 - 0.3) < 0.02 && Math.abs(mid - h0 - 0.15) < 0.03, `a Ramp rises evenly to the height set (middle +${((mid - h0) * 100).toFixed(1)}, top +${((top - h0) * 100).toFixed(1)} cm)`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-edited.png` });
  // Back to the file as loaded (Revert), then a real save of a small change, put back afterwards.
  await page.click('#revert');
  await sleep(0.5);
  check(!(await ed<boolean>('dirty')), 'Revert drops the changes');
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await clickW(hole0().cupX, hole0().cupZ);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.down('Control'); await page.keyboard.press('s'); await page.keyboard.up('Control');
  await sleep(1);
  const after = readFileSync(FILE, 'utf8');
  const cupWas = JSON.parse(before).cup.x as number, cupNow = JSON.parse(after).cup.x as number;
  check(after !== before && !(await ed<boolean>('dirty')), 'Ctrl+S writes the hole file');
  check(Math.abs(cupNow - (cupWas - 0.05)) < 1e-6, `← nudges the selected cup 5 cm (x ${cupWas} → ${cupNow})`);
  writeFileSync(FILE, before);

  // Play: the preview runs the draft.
  await page.click('#play');
  await sleep(6);
  const frame = page.frames().find((f) => f.url().includes('draft=1'));
  const name = frame ? await frame.evaluate(() => document.querySelector('#hud .nm')?.textContent ?? '') : '';
  check(!!frame && name.length > 0, `Play opens the hole in the preview (${name.trim()})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-play.png` });

  // Run checks (the worker).
  await page.click('#check');
  await page.waitForFunction(() => document.getElementById('checks')!.textContent!.includes('Done'), { timeout: 240000, polling: 500 });
  const res = await page.$eval('#checks', (e) => e.textContent ?? '');
  check(res.includes('No tee shot leaves') && res.includes('can make par'), `Run checks finishes: ${res.replace(/\s+/g, ' ').trim()}`);
  const cv = await ed<{ ends: unknown[]; paths: unknown[] } | null>('checks');
  check(!!cv && cv.ends.length > 1000 && cv.paths.length >= 1, `the map shows where tee shots stopped (${cv?.ends.length}) and the bot's route (${cv?.paths.length} shots)`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-checks.png` });

  // The course: + New hole, Save adds it as hole 10; Move earlier swaps it with 9; Remove takes it out again.
  await page.select('#slot', 'new');
  await sleep(0.5);
  await page.click('#save'); await sleep(1);
  await page.waitForFunction(() => (globalThis as any).__edit?.hole?.name === 'Hole 10', { timeout: 30000, polling: 200 });   // the new file reloads the page
  await sleep(1);
  check(existsSync('src/golf/course/10.json') && readFileSync('src/golf/course/index.ts', 'utf8').includes("import h10 from './10.json'"), '+ New hole and Save add hole 10 to the course');
  await page.click('#moveUp'); await sleep(1.5);
  check(JSON.parse(readFileSync('src/golf/course/9.json', 'utf8')).name === 'Hole 10' && JSON.parse(readFileSync('src/golf/course/10.json', 'utf8')).name === JSON.parse(backup.get('src/golf/course/9.json')!).name, 'Move earlier swaps it with hole 9');
  await page.click('#remove'); await sleep(1.5);
  check(!existsSync('src/golf/course/10.json') && readFileSync('src/golf/course/9.json', 'utf8') === backup.get('src/golf/course/9.json') && readFileSync('src/golf/course/index.ts', 'utf8') === backup.get('src/golf/course/index.ts'), 'Remove takes it out (the course is back as it was)');
} finally {
  for (const [f, text] of backup) if (readFileSync(f, 'utf8') !== text) writeFileSync(f, text);
  if (existsSync('src/golf/course/10.json')) rmSync('src/golf/course/10.json');
  await browser.close();
}
function hole0() { const h = JSON.parse(before) as { tee: { x: number; z: number }; cup: { x: number; z: number } }; return { x: h.tee.x + 0.3, z: h.tee.z + 0.5, cupX: h.cup.x, cupZ: h.cup.z }; }
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exitCode = fails ? 1 : 0;

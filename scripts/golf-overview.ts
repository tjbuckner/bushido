/**
 * Course overview sheets, for design reviews (people, or another AI): each course hole seen straight from above, with
 * numbered markers on everything that matters and a key beside it (name, par, what the hole is going for, bot difficulty).
 * Writes logs/golf-overview/hole-N.png and course.png (all nine, small). Needs the dev server on :5173 (real GPU Chrome).
 *   npx tsx scripts/golf-overview.ts [holes=1,...,9] [stats=logs/course-stats.txt]
 * stats: the output of `npx tsx scripts/golf-stats.ts 60` saved to a file (adds the bot's average to each sheet).
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { COURSE } from '../src/golf/holes';
import { holeBounds } from '../src/golf/plan';
import { terrainAt, type Hole, type Vec2 } from '../src/golf/physics';

const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
const arg = (k: string) => process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
const holes = (process.argv[2] && !process.argv[2].includes('=') ? process.argv[2] : '1,2,3,4,5,6,7,8,9').split(',').map(Number);
const statsFile = arg('stats') ?? 'logs/course-stats.txt';
const OUT = 'logs/golf-overview'; mkdirSync(OUT, { recursive: true });

// Bot averages from a saved golf-stats run: lines like " 6 Water wheel   3   2.57  -0.43 ...".
const botAvg = new Map<string, string>();
if (existsSync(statsFile)) for (const l of readFileSync(statsFile, 'utf8').split('\n')) {
  const m = l.match(/^\s*\d+\s+(.+?)\s{2,}(\d)\s+([\d.]+)\s+([+-][\d.]+)\s+(\d+)/);
  if (m) botAvg.set(m[1]!.trim(), `${m[3]} (${m[4]} vs par), ${m[5]}% hole-in-ones`);
}

const BLOCK_NAME: Record<string, string> = { wall: 'Castle wall', mill: 'Mill house', snowbank: 'Snowbank', boat: 'Beached boat', stone: 'Memorial stone' };
interface Mark { at: Vec2; label: string }
const mid = (a: Vec2, b: Vec2): Vec2 => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
/** Everything on a hole worth pointing at, in words a designer would use. */
function marks(h: Hole): Mark[] {
  const out: Mark[] = [{ at: h.tee, label: 'Tee (start)' }, { at: h.cup, label: 'Cup (the hole)' }];
  for (const z of h.zones) {
    const at = z.pts ? { x: z.pts.reduce((s, p) => s + p.x, 0) / z.pts.length, z: z.pts.reduce((s, p) => s + p.z, 0) / z.pts.length } : { x: (z.x0 + z.x1) / 2, z: (z.z0 + z.z1) / 2 };
    const name = z.name ? `${z.name[0]!.toUpperCase()}${z.name.slice(1)}` : '';
    let what = '';
    if (z.water && z.tide) what = `water while the tide is in (+1 stroke), sand you can putt across while it's out; a ball can't stop on it (the tide comes back over it). Tide cycle ${(z.tide.period / 240).toFixed(0)} s`;
    else if (z.water) what = 'water: +1 stroke, dropped where it went in';
    else if (z.slope) what = 'current: pushes the ball along its arrows';
    else if (z.friction !== undefined && z.friction > 1) what = `slow ground (${z.friction}x friction)`;
    else if (z.friction !== undefined && z.friction < 1) what = `fast ground (${z.friction}x friction)`;
    else if (!z.colour) continue;
    else what = 'decorative ground';
    out.push({ at, label: name ? `${name}: ${what}` : what[0]!.toUpperCase() + what.slice(1) });
  }
  for (const b of h.bridges ?? []) {
    const kind = b.fromAbove ? 'trough (starts high, runs downhill; only reachable from the bucket wheel)' : `${b.style} bridge${b.rails ? ' with rails' : ', no rails (can roll off)'}`;
    out.push({ at: mid(b.a, b.b), label: `${kind[0]!.toUpperCase()}${kind.slice(1)}${b.gap ? ', broken in the middle (fall through the gap)' : ''}, ${Math.round(b.height * 100)} cm high` });
  }
  for (const g of h.gates ?? []) out.push({ at: mid(g.wall.a, g.wall.b), label: g.name === 'flap' ? 'One-way flap gate (lets the ball through one way only)' : g.name === 'door' ? 'Sliding door (opens and shuts on a timer)' : 'Water wheel paddles (block the way on a timer)' });
  for (const t of h.tunnels ?? []) {
    if (t.bucket) out.push({ at: t.a, label: `Bucket water wheel: catches the ball only while a bucket is down (${Math.round((t.bucket.open / t.bucket.period) * 100)}% of the time), lifts it and tips it out at the top` });
    else { out.push({ at: t.a, label: 'Tunnel mouth' }); out.push({ at: t.b, label: 'Tunnel exit' }); }
  }
  const drums = h.posts.filter((p) => p.kind === 'drum');
  for (const p of drums) out.push({ at: p.at, label: 'Taiko drum bumper (kicks the ball off faster)' });
  const kinds = new Map<string, Vec2>();
  for (const p of h.posts) if (p.kind !== 'drum' && !kinds.has(p.kind ?? 'bamboo')) kinds.set(p.kind ?? 'bamboo', p.at);
  const postName: Record<string, string> = { bamboo: 'Bamboo stalks', pillar: 'Pillars', lantern: 'Stone lantern', rock: 'Rocks', torii: 'Torii gate posts' };
  for (const [k, at] of kinds) out.push({ at, label: `${postName[k] ?? k} (solid; ${h.posts.filter((p) => (p.kind ?? 'bamboo') === k).length} on this hole)` });
  for (const k of h.blocks ?? []) out.push({ at: { x: (k.x0 + k.x1) / 2, z: (k.z0 + k.z1) / 2 }, label: `${k.kind ? BLOCK_NAME[k.kind] : 'Solid block'} (solid, ${Math.round((k.x1 - k.x0) * 100)} x ${Math.round((k.z1 - k.z0) * 100)} cm, ${Math.round(k.height * 100)} cm tall)` });
  if (h.terrain) {
    // Point at the steepest playable spot (walls and drops into water have steeper edges that don't matter).
    let best = { g: 0, at: h.tee };
    const bb = holeBounds(h);
    for (let x = bb.x0; x <= bb.x1; x += 0.2) for (let z = bb.z0; z <= bb.z1; z += 0.2) { const t = terrainAt(h.terrain, x, z), g = Math.sqrt(t.gx * t.gx + t.gz * t.gz); if (g > best.g && g < 0.2 && !h.zones.some((zn) => zn.water && zn.x0 - 0.3 < x && x < zn.x1 + 0.3 && zn.z0 - 0.3 < z && z < zn.z1 + 0.3)) best = { g, at: { x, z } }; }
    if (best.g > 0.015) out.push({ at: best.at, label: `Real slope (steepest here, ${(best.g * 100).toFixed(0)}%): the drifting arrows point downhill` });
  }
  return out;
}

const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage(); const W = 760, H = 1040; await page.setViewport({ width: W, height: H });
page.on('pageerror', (e) => console.log('page error:', String(e)));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const smalls: string[] = [];
for (const n of holes) {
  const h = COURSE[n - 1]!, bb = holeBounds(h);
  await page.goto(`http://localhost:5173/golf/?hole=${n}&look=game`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (globalThis as any).__golf?.counts, { timeout: 60000, polling: 500 }); await sleep(4);
  await page.addStyleTag({ content: '#hud,#help,#bar,#touch,#tags,#msg,#callout,#board,#card,#lobby{display:none!important}' });
  // Straight down, +z (away from the tee) up the screen; fit the hole's bounds with a margin.
  const c = { x: (bb.x0 + bb.x1) / 2, y: 0, z: (bb.z0 + bb.z1) / 2, alpha: -Math.PI / 2, beta: 0.02, radius: Math.max(bb.z1 - bb.z0, (bb.x1 - bb.x0) * (H / W)) * 1.35 };
  for (let i = 0; i < 3; i++) {
    await page.evaluate((v) => (globalThis as any).__golf.hold(v), c); await sleep(0.5);
    const [a, b] = await page.evaluate((x0, z0, x1, z1) => [(globalThis as any).__golf.project(x0, z0), (globalThis as any).__golf.project(x1, z1)], bb.x0, bb.z0, bb.x1, bb.z1);
    const need = Math.max(Math.abs(b.x - a.x) / (W - 90), Math.abs(b.y - a.y) / (H - 90));
    c.radius *= need;
  }
  await page.evaluate((v) => (globalThis as any).__golf.hold(v), c); await sleep(1);
  const ms = marks(h);
  const pts = await page.evaluate((list) => list.map((p: Vec2) => (globalThis as any).__golf.project(p.x, p.z)), ms.map((m) => m.at)) as { x: number; y: number }[];
  const shot = (await page.screenshot({ encoding: 'base64' })) as string;
  // Nudge markers that would sit on top of each other.
  for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) { const a = pts[i]!, b = pts[j]!; if (Math.abs(a.x - b.x) < 28 && Math.abs(a.y - b.y) < 28) { a.x = b.x + 30; } }
  const tag = (i: number) => (i === 0 ? 'T' : i === 1 ? 'C' : String(i - 1));
  const svg = pts.map((p, i) => `<g><circle cx="${p.x}" cy="${p.y}" r="13" fill="${i < 2 ? '#d0101a' : '#f4ecd8'}" stroke="#111" stroke-width="2"/><text x="${p.x}" y="${p.y + 5}" text-anchor="middle" fill="${i < 2 ? '#fff' : '#111'}" style="font:bold 14px sans-serif">${tag(i)}</text></g>`).join('');
  const bot = botAvg.get(h.name);
  const html = `<body style="margin:0;background:#15120f;color:#eee;font:16px/1.4 sans-serif;display:flex">
    <div style="position:relative;width:${W}px;height:${H}px"><img src="data:image/png;base64,${shot}" style="width:${W}px;height:${H}px;display:block"><svg width="${W}" height="${H}" style="position:absolute;left:0;top:0">${svg}</svg>
      <div style="position:absolute;left:10px;bottom:8px;font-size:13px;color:#ddd;background:#000a;padding:3px 7px">Seen from straight above. The tee is at the bottom; you putt up the screen.</div></div>
    <div style="width:640px;padding:22px 26px;box-sizing:border-box">
      <div style="font-size:30px;font-weight:bold">Hole ${n}: ${esc(h.name)} <span style="color:#e04a3a">${h.jp}</span></div>
      <div style="font-size:20px;margin:4px 0 14px">Par ${h.par}${bot ? ` · bot average ${bot}` : ''}</div>
      <div style="color:#f0d9a8;margin-bottom:8px;font-weight:bold">What we're going for</div>
      <div style="margin-bottom:18px">${esc((h as Hole & { note?: string }).note ?? '')}</div>
      <div style="color:#f0d9a8;margin-bottom:8px;font-weight:bold">Key</div>
      ${ms.map((m, i) => `<div style="display:flex;gap:10px;margin-bottom:7px"><span style="flex:none;width:26px;height:26px;border-radius:13px;background:${i < 2 ? '#d0101a' : '#f4ecd8'};color:${i < 2 ? '#fff' : '#111'};font-weight:bold;text-align:center;line-height:26px">${tag(i)}</span><span>${esc(m.label)}</span></div>`).join('')}
      <div style="margin-top:16px;color:#b8ae9c;font-size:14px">Checkered green (or the hole's floor colour) is normal ground. Blue is water. Dark rails are walls the ball bounces off. Small white arrows drifting on the ground mark slopes (downhill).</div>
    </div></body>`;
  const sheet = await browser.newPage(); await sheet.setViewport({ width: W + 640, height: H });
  await sheet.setContent(html); await sleep(0.3);
  await sheet.screenshot({ path: `${OUT}/hole-${n}.png` });
  smalls.push(`<div style="text-align:center"><img src="data:image/png;base64,${shot}" style="width:250px;height:342px;display:block"><div>${n}. ${esc(h.name)} (par ${h.par})</div></div>`);
  await sheet.close();
  console.log(`hole ${n}: ${OUT}/hole-${n}.png (${ms.length} marks)`);
}
const all = await browser.newPage(); await all.setViewport({ width: 1300, height: 760 });
await all.setContent(`<body style="margin:0;padding:10px;background:#15120f;color:#eee;font:15px sans-serif;display:flex;flex-wrap:wrap;gap:8px">${smalls.join('')}</body>`);
await all.screenshot({ path: `${OUT}/course.png`, fullPage: true });
await browser.close();
console.log(`course: ${OUT}/course.png`);

/**
 * Every stage (normal + silhouette) at the opening of a bout, HUD hidden, in the B&W film look and the
 * colour look, plus a contact sheet per look. For reviewing stages side by side, and later the stage
 * select's thumbnails.
 *
 *   npx tsx scripts/stage-shots.ts [baseUrl=http://localhost:5173/] [stage ids...]
 *
 * Writes logs/stages/<stage>-<normal|sil>-<film|game>.png and logs/stages/sheet-<film|game>.png.
 * Uses the real GPU (not swiftshader), so it doesn't load the CPU for minutes.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const base = process.argv[2] ?? 'http://localhost:5173/';
const only = process.argv.slice(3);
const STAGES = [['dojo', 'Dojo'], ['bamboo', 'Bamboo Grove'], ['snow', 'Snow Bridge'], ['grass', 'Windswept Hill'], ['dusk', 'Sunset Field'], ['rain', 'Rain Village']]
  .filter(([id]) => !only.length || only.includes(id!));
const LOOKS = ['film', 'game'];
const out = resolve('logs/stages'); mkdirSync(out, { recursive: true });

const b = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required'],
});
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 720 });
// Clean frames: no HUD, menus, prompts or dev panels.
await p.evaluateOnNewDocument(() => {
  addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style');
    s.textContent = '.hud,#menu,.killsub,.ui-float,#debug,.prompts,.pw-focus,.pw-back,button{display:none!important}';
    document.head.appendChild(s);
  });
});
for (const look of LOOKS) for (const [id] of STAGES) for (const v of ['normal', 'sil']) {
  // A fixed seed and a bot that stands still for the opening: the same framing every run.
  await p.goto(`${base}?mode=bot&a=1&stage=${id}&sil=${v === 'sil' ? 1 : 0}&look=${look}&crt=0&seed=7`, { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 2600));
  await p.screenshot({ path: `${out}/${id}-${v}-${look}.png` });
  console.log(`${id}-${v}-${look}`);
}
// Contact sheets: rows = stages, columns = normal | silhouette.
for (const look of LOOKS) {
  const img = (f: string) => `data:image/png;base64,${readFileSync(`${out}/${f}.png`).toString('base64')}`;
  const rows = STAGES.map(([id, name]) => `<div class="n">${name}</div><img src="${img(`${id}-normal-${look}`)}"><img src="${img(`${id}-sil-${look}`)}">`).join('');
  await p.setContent(`<style>body{margin:0;background:#111;color:#eee;font:600 22px system-ui}
    .g{display:grid;grid-template-columns:150px 640px 640px;gap:8px;padding:12px;align-items:center}.g img{width:640px;display:block}
    .h{color:#aaa;font-size:18px}</style><div class="g"><div></div><div class="h">Normal</div><div class="h">Silhouette</div>${rows}</div>`);
  await p.setViewport({ width: 1460, height: 60 + STAGES.length * 368 });
  await p.screenshot({ path: `${out}/sheet-${look}.png`, fullPage: true });
  await p.setViewport({ width: 1280, height: 720 });
}
await b.close();

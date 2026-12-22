/**
 * experiment.html: run the rule variants (src/experiment/core.ts) as bot-vs-bot rounds in a worker
 * and compare them with the current default. Same numbers as `npm run experiment`.
 */
import { DEFAULT_RULES } from '../sim/rules';
import { MATCHUPS, VARIANTS, type Summary } from './core';

type Metric = { key: keyof Summary; label: string; pct?: boolean; tip: string };
const METRICS: Metric[] = [
  { key: 'avgSecs', label: 'round s', tip: 'average round length, seconds' },
  { key: 'headKills', label: 'head kills', pct: true, tip: 'share of decided rounds ended by a head cut' },
  { key: 'armCuts', label: 'arm cuts', tip: 'arm cuts per round' },
  { key: 'disarmRounds', label: 'disarms', pct: true, tip: 'rounds with a disarm' },
  { key: 'clashes', label: 'clashes', tip: 'blade-on-blade per round' },
  { key: 'perfects', label: 'perfect def', tip: 'Perfect Defenses per round' },
  { key: 'blocks', label: 'blocks', tip: 'guard blocks per round' },
  { key: 'evades', label: 'perf dodges', tip: 'perfect dodges per round' },
  { key: 'catches', label: 'catches', tip: 'catches per round' },
  { key: 'doubleKills', label: 'double kills', pct: true, tip: 'rounds where both died' },
  { key: 'timeouts', label: 'timeouts', pct: true, tip: 'rounds with no kill in 45 s' },
  { key: 'skill95', label: 'L9 > L5', pct: true, tip: 'L9 beats L5 (skill should show)' },
  { key: 'skill73', label: 'L7 > L3', pct: true, tip: 'L7 beats L3' },
];

const app = document.getElementById('app')!;
const names = Object.keys(VARIANTS);
const results = new Map<string, Summary>();
const progress = new Map<string, string>();
let picked = new Set(names), rounds = 50, worker: Worker | null = null;

const fmt = (m: Metric, v: number) => (m.pct ? `${Math.round(v * 100)}%` : v.toFixed(2));
/** How different from the default, in standard errors (shares) or relative change (rates). */
function delta(m: Metric, v: number, base: number, n: number): number {
  if (m.pct) { const p = (v + base) / 2, se = Math.sqrt(Math.max(p * (1 - p), 0.01) * 2 / Math.max(1, n)); return (v - base) / se / 2; }
  return base > 0.02 ? (v - base) / base / 0.25 : 0;   // a 25% change counts as one step
}

function diffRules(name: string): string {
  const r = VARIANTS[name]!;
  const d = (Object.keys(r) as (keyof typeof r)[]).filter((k) => r[k] !== DEFAULT_RULES[k]).map((k) => `${k} = ${String(r[k])}`);
  return d.length ? d.join(', ') : 'the shipped rules';
}

function render(): void {
  const base = results.get('current default');
  app.innerHTML = `
  <div id="controls">
    <label>rounds per matchup <select id="rounds">${[20, 50, 100, 200].map((n) => `<option ${n === rounds ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <button id="run">${worker ? 'running…' : 'run'}</button>
    <span class="note">matchups ${MATCHUPS.map(([a, b]) => `L${a} v L${b}`).join(', ')} · ${picked.size} variants × ${MATCHUPS.length} × ${rounds} rounds</span>
  </div>
  <table><tr><th></th><th class="l">variant</th>${METRICS.map((m) => `<th title="${m.tip}">${m.label}</th>`).join('')}</tr>
  ${names.map((name) => {
    const s = results.get(name);
    const cells = METRICS.map((m) => {
      if (!s) return `<td class="dim">${progress.get(name) && m === METRICS[0] ? progress.get(name) : ''}</td>`;
      const v = s[m.key] as number;
      const z = base && name !== 'current default' ? Math.max(-3, Math.min(3, delta(m, v, base[m.key] as number, s.rounds))) : 0;
      const a = Math.min(0.75, Math.abs(z) * 0.25);
      const bg = Math.abs(z) < 1 ? '' : z > 0 ? `background: rgba(60,150,80,${a})` : `background: rgba(208,16,26,${a})`;
      return `<td style="${bg}">${fmt(m, v)}</td>`;
    }).join('');
    return `<tr><td><input type="checkbox" data-n="${name}" ${picked.has(name) ? 'checked' : ''}></td><td class="l" title="${diffRules(name)}"><b>${name}</b><div class="rules">${diffRules(name)}</div></td>${cells}</tr>`;
  }).join('')}
  </table>
  <p class="note">Each variant changes the shipped rules (<code>DEFAULT_RULES</code>) as noted. Shaded cells differ from the current default:
  green = higher, red = lower (shares: beyond ~2 standard errors; rates: 25%+ change). Higher isn't better; it shows what a rule moves.
  Variants live in <code>src/experiment/core.ts</code>; <code>npm run experiment</code> prints the same numbers and writes CSVs.</p>`;
  (document.getElementById('rounds') as HTMLSelectElement).onchange = (e) => { rounds = Number((e.target as HTMLSelectElement).value); render(); };
  (document.getElementById('run') as HTMLButtonElement).onclick = run;
  for (const cb of app.querySelectorAll<HTMLInputElement>('input[data-n]')) cb.onchange = () => { if (cb.checked) picked.add(cb.dataset.n!); else picked.delete(cb.dataset.n!); render(); };
}

function run(): void {
  if (worker) return;
  results.clear(); progress.clear();
  const list = names.filter((n) => picked.has(n) || n === 'current default');
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const d = e.data;
    if (d.type === 'progress') progress.set(d.name, `${d.done}/${d.of}…`);
    if (d.type === 'result') results.set(d.name, d.summary);
    if (d.type === 'done') { worker?.terminate(); worker = null; }
    render();
  };
  worker.postMessage({ variants: list, rounds });
  render();
}

if (new URLSearchParams(location.search).get('run') === '1') run(); else render();

/** frames.html: frame data, reach and a matchup grid for every move, computed live from the sim. */
import { KATANA } from '../sim/data/katana';
import { DEFAULT_RULES } from '../sim/rules';
import type { MoveDef, Stance } from '../sim/types';
import { exchange, moveTable, type Outcome } from './table';

const W = KATANA, moves = W.moves;
const q = new URLSearchParams(location.search);
const state = { gap: Number(q.get('gap') ?? 2), delay: Number(q.get('delay') ?? 0), sel: [0, 2] as [number, number] };
const app = document.getElementById('app')!;
const label = (m: MoveDef) => `${m.stance} ${m.kind === 'normal' ? '△' : '□'} ${m.name ?? m.id}<span class="j">${m.kanji ?? ''}</span>`;
const short = (m: MoveDef) => `${m.stance} ${m.name ?? m.id}`;
const cls = (o: Outcome) => (o.winner === 0 ? 'w0' : o.winner === 1 ? 'w1' : 'wn');

function moveSection(): string {
  const rows = moveTable(W);
  const max = Math.max(...rows.map((r) => r.total));
  const px = 300 / max;
  return `<h2>Moves</h2>
  <p class="note">Startup = frames before the blade can cut; active = frames it can; recovery = frames you are open afterwards.
  Clash from = first frame the blade can meet another (startup − parry window ${DEFAULT_RULES.parryWindow}). A held cut waits on the charge frame.
  Reach = furthest blade tip over the active frames, plus the lunge and a body radius (what the bots use).</p>
  <table><tr><th class="l">move</th><th>startup</th><th>active</th><th>recovery</th><th>total</th><th>clash from</th><th>charge at</th><th>lunge m</th><th>reach m</th><th class="l">timeline</th></tr>
  ${rows.map((r) => `<tr><td class="l k">${label(r.move)}</td><td>${r.move.startup}</td><td>${r.move.active}</td><td>${r.move.recovery}</td><td>${r.total}</td>
    <td>${r.clashFrom}</td><td>${r.chargeAt}</td><td>${r.move.lunge.toFixed(2)}</td><td>${r.reach.toFixed(2)}</td>
    <td class="l"><div class="bar"><i class="s" style="width:${r.move.startup * px}px"></i><i class="a" style="width:${r.move.active * px}px"></i><i class="r" style="width:${r.move.recovery * px}px"></i></div></td></tr>`).join('')}
  </table>`;
}

function gridSection(): string {
  const cells = moves.map((a) => moves.map((b) => exchange(W, a, b, state.gap, state.delay)));
  return `<h2>Matchups</h2>
  <p class="note">Row (you, on the left) presses on frame 0; column (them) presses ${state.delay === 0 ? 'on the same frame' : state.delay > 0 ? `${state.delay} frames later` : `${-state.delay} frames earlier`},
  ${state.gap.toFixed(1)} m apart, each already in the move's stance. Green = row wins, red = column wins, grey = even or whiff. Click a cell for its timing sweep.</p>
  <div id="controls">
    <label>distance <select id="gap">${[1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6].map((g) => `<option ${g === state.gap ? 'selected' : ''}>${g.toFixed(1)}</option>`).join('')}</select> m</label>
    <label>column presses <input id="delay" type="range" min="-12" max="12" value="${state.delay}"> <b>${state.delay > 0 ? '+' : ''}${state.delay}</b> frames</label>
  </div>
  <table class="grid"><tr><th class="l">you ↓ / them →</th>${moves.map((b) => `<th>${short(b)}</th>`).join('')}</tr>
  ${cells.map((row, i) => `<tr><th class="l">${short(moves[i]!)}</th>${row.map((o, j) =>
    `<td class="${cls(o)}${state.sel[0] === i && state.sel[1] === j ? ' sel' : ''}" data-i="${i}" data-j="${j}" title="frame ${o.tick}">${o.how}</td>`).join('')}</tr>`).join('')}
  </table>`;
}

function sweepSection(): string {
  const [a, b] = [moves[state.sel[0]]!, moves[state.sel[1]]!];
  const delays = Array.from({ length: 25 }, (_, k) => k - 12);
  const strip = (gap: number) => `<div class="strip"><div style="width:60px;text-align:right">${gap.toFixed(1)} m</div>${delays.map((d) => {
    const o = exchange(W, a, b, gap, d);
    return `<div class="${cls(o)}" title="${o.how}">${o.winner === 0 ? 'you' : o.winner === 1 ? 'them' : '·'}</div>`;
  }).join('')}</div>`;
  return `<h2>Timing sweep: ${short(a)} vs ${short(b)}</h2>
  <p class="note">Who wins as the column's press moves from 12 frames early (left) to 12 frames late (right), at each distance. Hover for how.</p>
  <div class="strip"><div style="width:60px"></div>${delays.map((d) => `<div>${d > 0 ? '+' : ''}${d}</div>`).join('')}</div>
  ${[1.4, 1.8, 2.2, 2.6].map(strip).join('')}`;
}

function guardSection(): string {
  const stances: Stance[] = ['high', 'mid', 'low'];
  return `<h2>Against a standing guard</h2>
  <p class="note">Each cut against a fighter standing still in each stance, ${state.gap.toFixed(1)} m apart.</p>
  <table class="grid"><tr><th class="l">cut ↓ / guard →</th>${stances.map((s) => `<th>${s}</th>`).join('')}</tr>
  ${moves.map((a) => `<tr><th class="l">${short(a)}</th>${stances.map((s) => { const o = exchange(W, a, null, state.gap, 0, s); return `<td class="${cls(o)}">${o.how}</td>`; }).join('')}</tr>`).join('')}
  </table>`;
}

function render(): void {
  app.innerHTML = moveSection() + gridSection() + sweepSection() + guardSection();
  (document.getElementById('gap') as HTMLSelectElement).onchange = (e) => { state.gap = Number((e.target as HTMLSelectElement).value); render(); };
  (document.getElementById('delay') as HTMLInputElement).onchange = (e) => { state.delay = Number((e.target as HTMLInputElement).value); render(); };
  for (const td of app.querySelectorAll<HTMLElement>('td[data-i]')) td.onclick = () => { state.sel = [Number(td.dataset.i), Number(td.dataset.j)]; render(); };
}
render();

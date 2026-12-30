/**
 * The scorecard as a paper scroll (HTML, presentation only): ink numbers, and a red seal stamped on every
 * score under par, the shape telling which (round 一 = hole in one, double-ruled 鷲 = eagle or better, square
 * 鳥 = birdie). The hole just played stamps in with a thunk; the winner gets a big 優勝 seal. Red is the one
 * colour the film look keeps, so the stamps are the card's only colour besides each player's swatch.
 */
export interface ScrollRow { name: string; colour: string; me: boolean; scores: (number | null)[]; total: number; place?: number }
export interface ScrollCard { title: string; pars: number[]; rows: ScrollRow[]; note: string; justPlayed?: number; winner?: boolean }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Which seal a score gets (null: none, just ink). */
export function seal(strokes: number, par: number): { cls: string; kanji: string; name: string } | null {
  if (strokes === 1) return { cls: 'ace', kanji: '一', name: 'HOLE IN ONE' };
  if (strokes - par <= -2) return { cls: 'eagle', kanji: '鷲', name: 'EAGLE' };
  if (strokes - par === -1) return { cls: 'birdie', kanji: '鳥', name: 'BIRDIE' };
  return null;
}

export function scrollHtml(c: ScrollCard): string {
  const head = c.pars.map((_, i) => `<th>${i + 1}</th>`).join('');
  const pars = c.pars.map((p) => `<td>${p}</td>`).join('');
  const rows = c.rows.map((r, ri) => {
    const cells = r.scores.map((v, hi) => {
      if (v === null) return '<td class="empty">·</td>';
      const s = seal(v, c.pars[hi] ?? 3);
      if (!s) return `<td${v > (c.pars[hi] ?? 3) ? ' class="over"' : ''}>${v}</td>`;
      // A hand-stamped look: each seal a little crooked, the same every time it's drawn.
      const tilt = (((hi * 7 + ri * 3) % 5) - 2) * 5;
      return `<td><span class="seal ${s.cls}${hi === c.justPlayed ? ' new' : ''}" style="--tilt:${tilt}deg" title="${s.name}">${v}</span></td>`;
    }).join('');
    return `<tr${r.me ? ' class="me"' : ''}><td class="nm"><span class="sw" style="background:${r.colour}"></span>${r.place ? `${r.place}. ` : ''}${esc(r.name)}</td>${cells}<td class="tot">${r.total}</td></tr>`;
  }).join('');
  return `<div class="scroll">${c.winner ? '<span class="winseal">優勝</span>' : ''}<h2>${c.title}</h2>
    <table><tr><th></th>${head}<th>計</th></tr><tr class="par"><td class="nm">PAR</td>${pars}<td class="tot">${c.pars.reduce((s, p) => s + p, 0)}</td></tr>${rows}</table>
    <p class="legend"><span class="seal ace">一</span> hole in one <span class="seal eagle">鷲</span> eagle <span class="seal birdie">鳥</span> birdie</p>
    <p class="note">${c.note}</p></div>`;
}

/**
 * The scorecard as a paper scroll (HTML, presentation only): ink numbers, and a red seal stamped on every
 * score under par, the shape telling which (round 一 = hole in one, double-ruled 鷲 = eagle or better, square
 * 鳥 = birdie). The hole just played stamps in with a thunk; the winner gets a big 優勝 seal. Red is the one
 * colour the film look keeps, so the stamps are the card's only colour besides each player's swatch.
 */
export interface ScrollRow { name: string; colour: string; me: boolean; scores: (number | null)[]; total: number; place?: number }
export interface ScrollCard { title: string; /** Big brush kanji above the title (the hole's Japanese name). */ jp?: string; pars: number[]; rows: ScrollRow[]; note: string; justPlayed?: number; winner?: boolean }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Which seal a score gets (null: none, just ink). */
export function seal(strokes: number, par: number): { cls: string; kanji: string; name: string } | null {
  if (strokes === 1) return { cls: 'ace', kanji: '一', name: 'HOLE IN ONE' };
  if (strokes - par <= -2) return { cls: 'eagle', kanji: '鷲', name: 'EAGLE' };
  if (strokes - par === -1) return { cls: 'birdie', kanji: '鳥', name: 'BIRDIE' };
  return null;
}

const toPar = (scores: (number | null)[], pars: number[]): string => {
  let d = 0, any = false;
  scores.forEach((v, i) => { if (v !== null) { d += v - (pars[i] ?? 3); any = true; } });
  return !any ? '' : d === 0 ? 'E' : d > 0 ? `+${d}` : `${d}`;
};
const KANJI_PLACE = ['', '一', '二', '三', '四', '五', '六', '七', '八'];

export function scrollHtml(c: ScrollCard): string {
  const jp = (i: number) => (i === c.justPlayed ? ' class="now"' : '');
  const head = c.pars.map((_, i) => `<th${jp(i)}>${i + 1}</th>`).join('');
  const pars = c.pars.map((p, i) => `<td${jp(i)}>${p}</td>`).join('');
  const rows = c.rows.map((r, ri) => {
    const cells = r.scores.map((v, hi) => {
      const now = hi === c.justPlayed ? ' now' : '';
      if (v === null) return `<td class="empty${now}">·</td>`;
      const par = c.pars[hi] ?? 3, s = seal(v, par);
      if (!s) return `<td class="${v - par >= 2 ? 'dbl' : v > par ? 'over' : ''}${now}">${v}</td>`;
      // A hand-stamped look: each seal a little crooked, the same every time it's drawn.
      const tilt = (((hi * 7 + ri * 3) % 5) - 2) * 5;
      return `<td class="${now}"><span class="seal ${s.cls}${hi === c.justPlayed ? ' new' : ''}" style="--tilt:${tilt}deg" title="${s.name}">${v}</span></td>`;
    }).join('');
    const place = r.place ? `<span class="pl p${r.place}">${KANJI_PLACE[r.place] ?? r.place}</span>` : '';
    const tp = toPar(r.scores, c.pars);
    return `<tr class="${r.me ? 'me' : ''}${r.place === 1 ? ' first' : ''}" style="--d:${0.25 + ri * 0.08}s"><td class="nm">${place}<span class="sw" style="background:${r.colour}"></span>${esc(r.name)}</td>${cells}`
      + `<td class="tot">${r.total}</td><td class="tp${tp.startsWith('-') ? ' under' : ''}">${tp}</td></tr>`;
  }).join('');
  return `<div class="scroll"><div class="paper">${c.winner ? '<span class="winseal">優勝</span>' : ''}
    <h2>${c.jp ? `<span class="jp">${esc(c.jp)}</span>` : ''}<span class="en">${c.title}</span></h2>
    <table><tr><th></th>${head}<th class="tot">計</th><th class="tp">±</th></tr><tr class="par"><td class="nm">PAR</td>${pars}<td class="tot">${c.pars.reduce((s, p) => s + p, 0)}</td><td class="tp"></td></tr>${rows}</table>
    <div class="foot"><p class="note">${c.note}</p><p class="legend"><span class="seal ace">一</span>hole in one <span class="seal eagle">鷲</span>eagle <span class="seal birdie">鳥</span>birdie</p></div></div></div>`;
}

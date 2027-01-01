/**
 * The scorecard as a paper scroll (HTML, presentation only): ink numbers, and a red seal stamped on every
 * score under par, the shape telling which (round 一 = hole in one, double-ruled 鷲 = eagle or better, square
 * 鳥 = birdie). The hole just played stamps in with a thunk; the winner gets a big 優勝 seal. Red is the one
 * colour the film look keeps, so the stamps are the card's only colour besides each player's swatch.
 */
export interface ScrollRow { name: string; colour: string; me: boolean; scores: (number | null)[]; total: number; place?: number }
/** An end-of-round award: a seal, a title, who won it (ties share it) and why. */
export interface Award { kanji: string; title: string; who: string[]; why: string }
export interface ScrollCard { awards?: Award[]; title: string; /** Big brush kanji above the title (the hole's Japanese name). */ jp?: string; pars: number[]; rows: ScrollRow[]; note: string; justPlayed?: number; winner?: boolean }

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

/**
 * Awards for the final card, so everyone has something to take home besides the winner: from the card (the same on
 * every screen) plus splashes counted from the replays. Each goes to whoever has the most (ties share), and only when
 * it means something (someone actually aced, splashed, blew up a hole). At most `max`, funniest first.
 */
export function roundAwards(rows: { name: string; scores: (number | null)[]; splashes?: number }[], pars: number[], max = 4): Award[] {
  if (rows.length < 2) return [];
  const par = (i: number) => pars[i] ?? 3;
  const per = rows.map((r) => {
    const played = r.scores.map((v, i) => (v === null ? null : v - par(i)));
    const d = played.filter((v): v is number => v !== null);
    return {
      name: r.name,
      aces: r.scores.filter((v) => v === 1).length,
      birdies: d.filter((v) => v < 0).length,
      over: d.filter((v) => v > 0).length,
      worst: d.length ? Math.max(...d) : 0,
      back: played.slice(Math.max(0, pars.length - 4)).reduce<number>((s, v) => s + (v ?? 0), 0),
      splashes: r.splashes ?? 0,
    };
  });
  type P = (typeof per)[number];
  const best = (f: (p: P) => number, most: boolean, ok: (v: number) => boolean) => {
    const vs = per.map(f), v = most ? Math.max(...vs) : Math.min(...vs);
    if (!ok(v) || vs.every((x) => x === v)) return null;   // nobody earned it, or everyone did
    return { v, who: per.filter((p) => f(p) === v).map((p) => p.name) };
  };
  const out: Award[] = [];
  const add = (r: { v: number; who: string[] } | null, kanji: string, title: string, why: (v: number) => string) => { if (r) out.push({ kanji, title, who: r.who, why: why(r.v) }); };
  add(best((p) => p.aces, true, (v) => v > 0), '一', 'Sharpshooter', (v) => `${v} hole${v > 1 ? 's' : ''} in one`);
  add(best((p) => p.splashes, true, (v) => v > 0), '鯉', 'Koi feeder', (v) => `${v} splash${v > 1 ? 'es' : ''}`);
  add(best((p) => p.birdies, true, (v) => v > 0), '鳥', 'Birdwatcher', (v) => `${v} under par`);
  add(best((p) => p.worst, true, (v) => v >= 2), '無念', 'Rough hole', (v) => `+${v} on one hole`);
  add(best((p) => p.back, false, () => true), '挽回', 'Strong finish', (v) => `${v === 0 ? 'E' : v > 0 ? `+${v}` : v} on the last ${Math.min(4, pars.length)}`);
  add(best((p) => p.over, false, () => true), '不動', 'Unshakeable', (v) => `${v} over par`);
  return out.slice(0, max);
}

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
    ${c.awards?.length ? `<div class="awards">${c.awards.map((a) => `<div class="award"><span class="aseal">${a.kanji}</span><b>${a.title}</b><span class="who">${a.who.map(esc).join(' & ')}</span><small>${a.why}</small></div>`).join('')}</div>` : ''}
    <div class="foot"><p class="note">${c.note}</p><p class="legend"><span class="seal ace">一</span>hole in one <span class="seal eagle">鷲</span>eagle <span class="seal birdie">鳥</span>birdie</p></div></div></div>`;
}

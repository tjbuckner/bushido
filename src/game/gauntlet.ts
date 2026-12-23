/**
 * Gauntlet (vs CPU): five opponents in a row, one round each, one life, after the run of mooks in BB2's
 * story mode. Each fight is on a new stage with a stronger bot, introduced by an ink-map stage card
 * (BB2's "Next Battle Stage"). Offline only and run from main.ts: each fight is an ordinary match.
 */
export const GAUNTLET = [
  { name: 'BANDIT', jp: '野盗', level: 2, stage: 'bamboo' },
  { name: 'RONIN', jp: '浪人', level: 4, stage: 'rain' },
  { name: 'NINJA', jp: '忍', level: 6, stage: 'snow', look: 'ninja' },        // look: fought as that character (else your P2 pick)
  { name: 'YOJIMBO', jp: '用心棒', level: 8, stage: 'grass', look: 'yojimbo' },
  { name: 'KENSEI', jp: '剣聖', level: 9, stage: 'beach' },   // sword saint: the last duel on Ganryū's beach
] as const;

const STAGE_JP: Record<string, string> = { dojo: '道場', bamboo: '竹林', snow: '雪の橋', grass: '夕暮れの野', dusk: '夕暮れの野', rain: '雨の村', beach: '巌流島' };
const COUNT_JP = ['第一戦', '第二戦', '第三戦', '第四戦', '最終戦'];

let card: HTMLDivElement | null = null;
/** Shows the stage card for fight k (0-based) for `ms`, then calls done. */
export function stageCard(k: number, stageName: string, ms: number, done: () => void): void {
  const f = GAUNTLET[k];
  if (!f) { done(); return; }
  if (!card) {
    card = document.createElement('div');
    card.className = 'gcard';
    document.body.appendChild(card);
    const st = document.createElement('style');
    st.textContent = `
      .gcard { position: fixed; z-index: 8; left: var(--fx); top: var(--fy); width: var(--fw); height: var(--fh); display: none; place-items: center; background: #0b0a09; pointer-events: none; }
      .gcard .gc-in { zoom: var(--mz, 1); width: 760px; display: grid; grid-template-columns: 300px 1fr; gap: 28px; align-items: center; padding: 30px 34px;
        background: #d8c9a2 linear-gradient(135deg, rgba(255,255,255,.18), rgba(0,0,0,.12)); border: 3px solid #2a1f14; box-shadow: 0 0 0 6px #0b0a09, 0 0 0 8px #6b5a3a; color: #1d150d; }
      .gcard .gc-map { position: relative; height: 200px; border: 2px solid #3a2c1c; background: repeating-linear-gradient(170deg, transparent 0 22px, rgba(40,28,16,.18) 22px 24px), #cdbd94; overflow: hidden; }
      .gcard .gc-map i { position: absolute; width: 12px; height: 12px; margin: -6px; border-radius: 50%; background: #5a4a34; }
      .gcard .gc-map i.on { background: #c0161e; box-shadow: 0 0 0 4px rgba(192,22,30,.35); animation: gcblink .6s steps(2) infinite; }
      .gcard .gc-map i.done { background: #2a1f14; }
      .gcard .gc-map svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
      .gcard .gc-k { font: 18px 'Dela Gothic One', sans-serif; letter-spacing: .3em; color: #c0161e; }
      .gcard .gc-stage { font: 900 54px/1.1 'Yu Mincho', 'MS Mincho', serif; margin: 6px 0 2px; }
      .gcard .gc-en { font: 16px 'Dela Gothic One', sans-serif; letter-spacing: .25em; color: #5a4a34; }
      .gcard .gc-foe { margin-top: 18px; font: 15px 'Trebuchet MS', sans-serif; letter-spacing: .12em; }
      .gcard .gc-foe b { font: 900 26px 'Yu Mincho', serif; color: #c0161e; margin-right: 10px; vertical-align: -3px; }
      @keyframes gcblink { 50% { opacity: .3; } }
      html.mono .gcard { filter: url(#keep-red); }
      html.ps1 .gcard .gc-map, html.ps1 .gcard .gc-stage { filter: url(#pixelate); }`;
    document.head.appendChild(st);
  }
  // A path across the map through the five fights; the current one blinks.
  const pts = [[14, 78], [32, 40], [52, 66], [72, 30], [88, 58]];
  const dots = pts.map(([x, y], i) => `<i class="${i === k ? 'on' : i < k ? 'done' : ''}" style="left:${x}%;top:${y}%"></i>`).join('');
  const path = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${pts.map(([x, y]) => `${x},${y}`).join(' ')}" fill="none" stroke="#5a4a34" stroke-width="1" stroke-dasharray="3 2"/></svg>`;
  card.innerHTML = `<div class="gc-in"><div class="gc-map">${path}${dots}</div><div>
    <div class="gc-k">${COUNT_JP[k] ?? ''} · ${k + 1} / ${GAUNTLET.length}</div>
    <div class="gc-stage">${STAGE_JP[f.stage] ?? stageName}</div><div class="gc-en">${stageName.toUpperCase()}</div>
    <div class="gc-foe"><b>${f.jp}</b>${f.name} · LEVEL ${f.level}</div></div></div>`;
  card.style.display = 'grid';
  window.setTimeout(() => { done(); window.setTimeout(() => { if (card) card.style.display = 'none'; }, 120); }, ms);
}

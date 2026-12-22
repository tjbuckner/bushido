import { callParts, jaVoices, loadVoice, saveVoice, speakParts, stopVoice, VOICE_DEFAULTS, type CallStyle, type VoiceSettings } from '../render/voice';
import { killLine } from '../game/killcam';

/** voice.html: tune the spoken kill call (render/voice.ts) by ear. */
let s: VoiceSettings = loadVoice();
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const SPOTS: { en: string; jp: string; romaji: string; sever?: 'head' | 'arm' }[] = [
  { en: 'crown of the head', jp: '面', romaji: 'men' }, { en: 'face', jp: '顔', romaji: 'kao' }, { en: 'throat', jp: '喉', romaji: 'nodo' },
  { en: 'chest', jp: '胸', romaji: 'mune' }, { en: 'ribs', jp: '胴', romaji: 'dō' }, { en: 'belly', jp: '腹', romaji: 'hara' },
  { en: 'side', jp: '胴', romaji: 'dō' }, { en: 'back', jp: '背', romaji: 'se' },
  { en: 'left upper arm', jp: '腕', romaji: 'ude' }, { en: 'right forearm', jp: '前腕', romaji: 'zenwan' }, { en: 'right wrist', jp: '小手', romaji: 'kote' },
  { en: 'left thigh', jp: '腿', romaji: 'momo' }, { en: 'right knee', jp: '膝', romaji: 'hiza' }, { en: 'left shin', jp: '脛', romaji: 'sune' },
  { en: 'neck', jp: '首', romaji: 'kubi', sever: 'head' }, { en: 'right forearm', jp: '前腕', romaji: 'zenwan', sever: 'arm' },
];
const MOVES: { name: string; kanji: string }[] = [
  { name: 'Diagonal', kanji: '袈裟' }, { name: 'Overhead', kanji: '唐竹' }, { name: 'Slash', kanji: '横薙ぎ' },
  { name: 'Thrust', kanji: '突き' }, { name: 'Low sweep', kanji: '薙ぎ払い' }, { name: 'Rising cut', kanji: '切り上げ' },
];
const PHRASES = ['しょうぶあり！', 'いっぽん！', 'それまで！', 'はじめ！', 'みごと！', 'ざん！', 'まいった…', 'きれ！', 'いざ、じんじょうに、しょうぶ！', 'ひきわけ！', 'だいにせん！', 'かち！'];

function sliders(): void {
  for (const k of ['rate', 'pitch', 'volume', 'gap', 'delay'] as const) {
    const el = $<HTMLInputElement>(k), out = $<HTMLOutputElement>(`${k}-o`);
    el.value = String(s[k]);
    const show = (): void => { out.textContent = k === 'gap' || k === 'delay' ? `${s[k]} ms` : s[k].toFixed(2); };
    show();
    el.oninput = () => { s[k] = Number(el.value); show(); saveVoice(s); };
  }
  $<HTMLSelectElement>('style').value = s.style;
  $<HTMLInputElement>('enabled').checked = s.enabled;
}
$<HTMLSelectElement>('style').onchange = (e) => { s.style = (e.target as HTMLSelectElement).value as CallStyle; saveVoice(s); };
$<HTMLInputElement>('enabled').onchange = (e) => { s.enabled = (e.target as HTMLInputElement).checked; saveVoice(s); };
$('reset').onclick = () => { s = { ...VOICE_DEFAULTS, enabled: s.enabled }; saveVoice(s); sliders(); fillVoices(); };
$('copy').onclick = () => { void navigator.clipboard.writeText(JSON.stringify(s)); $('copy').textContent = 'Copied'; setTimeout(() => { $('copy').textContent = 'Copy settings'; }, 1200); };

function fillVoices(): void {
  const sel = $<HTMLSelectElement>('voice');
  const list = $<HTMLInputElement>('all').checked ? speechSynthesis.getVoices() : jaVoices();
  sel.innerHTML = `<option value="">(first Japanese voice)</option>` + list.map((v) => `<option value="${v.name}">${v.name} · ${v.lang}${v.localService ? '' : ' · online'}</option>`).join('');
  sel.value = list.some((v) => v.name === s.voice) ? s.voice : '';
  $('warn').textContent = typeof speechSynthesis === 'undefined' ? 'This browser has no speech synthesis.'
    : jaVoices().length ? '' : 'No Japanese voice found on this machine. Windows: Settings → Time & language → Speech → Add voices → Japanese. (Chrome may list an online "Google 日本語" voice.)';
}
$<HTMLSelectElement>('voice').onchange = (e) => { s.voice = (e.target as HTMLSelectElement).value; saveVoice(s); };
$<HTMLInputElement>('all').onchange = fillVoices;
if (typeof speechSynthesis !== 'undefined') speechSynthesis.onvoiceschanged = fillVoices;

const moveSel = $<HTMLSelectElement>('move');
moveSel.innerHTML = MOVES.map((m, i) => `<option value="${i}">${m.name} ${m.kanji}</option>`).join('');

function kill(spot: (typeof SPOTS)[number]): void {
  const move = MOVES[Number(moveSel.value)]!;
  const clean = $<HTMLInputElement>('clean').checked, riposte = $<HTMLInputElement>('riposte').checked, thrown = $<HTMLInputElement>('thrown').checked;
  const { line, tag } = killLine({ spot, clean, riposte, move, thrown: thrown ? 'Wakizashi' : undefined, sever: spot.sever });
  $('sub').innerHTML = `<b>${spot.sever === 'head' ? '首' : spot.jp}</b>${line}<small>${tag}</small>`;
  const parts = callParts({ romaji: spot.romaji, move: move.name, clean, riposte, thrown, sever: spot.sever }, s.style);
  $('sub').innerHTML += `<small>voice: ${parts.join(' … ')}</small>`;
  speakParts(parts, s);
}
$('spots').innerHTML = SPOTS.map((p, i) => `<button data-i="${i}">${p.jp} ${p.en}<small>${p.romaji}${p.sever ? ` · severed ${p.sever}` : ''}</small></button>`).join('');
$('spots').onclick = (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) kill(SPOTS[Number(b.dataset.i)]!); };
$('random').onclick = () => { moveSel.value = String(Math.floor(Math.random() * MOVES.length)); kill(SPOTS[Math.floor(Math.random() * SPOTS.length)]!); };
$('stop').onclick = stopVoice;
$('say').onclick = () => speakParts($<HTMLInputElement>('free').value.split('|').map((t) => t.trim()).filter(Boolean), s);
$('phrases').innerHTML = PHRASES.map((p) => `<button>${p}</button>`).join('');
$('phrases').onclick = (e) => { const b = (e.target as HTMLElement).closest('button'); if (b) speakParts([b.textContent ?? ''], s); };

sliders();
fillVoices();

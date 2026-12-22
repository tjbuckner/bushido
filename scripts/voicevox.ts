/**
 * Generate the voice clips with a local VOICEVOX engine (free Japanese TTS; open the VOICEVOX app,
 * it serves http://127.0.0.1:50021). Writes public/voice/<voice>/<n>.wav and public/voice/index.json
 * (voices, lines by category, text -> file), plus logs/voice/terms.txt with each voice's terms
 * (VOICEVOX voices need a "VOICEVOX:<name>" credit).
 *
 *   npx tsx scripts/voicevox.ts            all voices
 *   npx tsx scripts/voicevox.ts ryusei     one voice
 *
 * Every part the kill call can say (render/voice.ts callParts) is generated, so the game can build a
 * call from clips; the barks below are whole lines for match events.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { callParts, type CallInput, type CallStyle } from '../src/render/voice';

const ENGINE = 'http://127.0.0.1:50021';

/** Candidate voices. id: folder name. style: VOICEVOX style id. Tweak: audio_query overrides. */
export const VOICES = [
  { id: 'ryusei', name: '青山龍星', style: 13, label: 'Aoyama Ryūsei · deep, calm', tweak: { speedScale: 0.95, intonationScale: 1.2 } },
  { id: 'ryusei-hot', name: '青山龍星（熱血）', style: 81, label: 'Aoyama Ryūsei · hot-blooded', tweak: { intonationScale: 1.3 } },
  { id: 'kenzaki', name: '剣崎雌雄', style: 21, label: 'Kenzaki Mesuo · low, stern', tweak: { intonationScale: 1.25 } },
  { id: 'sorin', name: '麒ヶ島宗麟', style: 53, label: 'Kigashima Sōrin · old lord', tweak: { speedScale: 0.92 } },
  { id: 'takehiro', name: '玄野武宏', style: 11, label: 'Kurono Takehiro · young, clear', tweak: { intonationScale: 1.3 } },
  { id: 'jii', name: 'ちび式じい', style: 42, label: 'Chibishiki Jii · old man (Kurosawa?)', tweak: {} },
] as const;

/** Whole-line barks, by when they'd play. [kana to speak, kanji for display, English]. */
export const BARKS: Record<string, [string, string, string][]> = {
  start: [
    ['いざ、じんじょうに、しょうぶ！', 'いざ、尋常に勝負！', 'Now — a fair fight!'],
    ['かまえ！', '構え！', 'On guard!'],
    ['はじめ！', '始め！', 'Begin!'],
    ['だいいっせん！', '第一戦！', 'Round one!'],
    ['だいにせん！', '第二戦！', 'Round two!'],
    ['だいさんせん！', '第三戦！', 'Round three!'],
    ['さいごの、いっせん！', '最後の一戦！', 'The final round!'],
  ],
  end: [
    ['しょうぶあり！', '勝負あり！', 'The match is decided!'],
    ['それまで！', 'それまで！', 'That is enough! (stop)'],
    ['あいうち！', '相討ち！', 'Mutual kill!'],
    ['ひきわけ！', '引き分け！', 'A draw!'],
    ['じかんぎれ！', '時間切れ！', 'Time is up!'],
    ['いっぽんがち！', '一本勝ち！', 'Won by a clean blow!'],
    ['みごと！', '見事！', 'Splendid!'],
    ['ぶしの、なさけ…', '武士の情け…', 'A warrior\'s mercy…'],
  ],
  events: [
    ['あさい！', '浅い！', 'Too shallow! (glancing)'],
    ['かえしわざ！', '返し技！', 'Counter technique! (riposte)'],
    ['みきり！', '見切り！', 'Read it! (perfect defense)'],
    ['しんけん、しらはどり！', '真剣白刃取り！', 'Bare-hand blade catch!'],
    ['かたなを、おとした！', '刀を落とした！', 'Dropped the sword! (disarm)'],
    ['なげ！', '投げ！', 'Throw!'],
    ['じょうがい！', '場外！', 'Out of bounds! (ring out)'],
    ['くびが、とんだ！', '首が飛んだ！', 'The head flew!'],
    ['うでが、とんだ！', '腕が飛んだ！', 'The arm flew!'],
    ['すすめ！', '進め！', 'Advance! (tug of war)'],
    ['いま！', '今！', 'Now! (the draw)'],
    ['はやい！', '速い！', 'Fast! (quick draw)'],
    ['はやまったな。', '早まったな。', 'Too hasty. (false start)'],
  ],
  kurosawa: [
    ['カット！', 'カット！', 'Cut!'],
    ['よし！もういっかい！', 'よし！もう一回！', 'Good! Once more!'],
    ['ちがう、ちがう！', '違う、違う！', 'No, no!'],
    ['すばらしい。', '素晴らしい。', 'Wonderful.'],
    ['あめを、もっとふらせろ！', '雨をもっと降らせろ！', 'More rain!'],
    ['ちが、たりない！', '血が足りない！', 'Not enough blood!'],
    ['それだ。それが、えいがだ。', 'それだ。それが映画だ。', 'That\'s it. That is cinema.'],
  ],
};

/** Every part callParts can produce, over all styles and inputs. */
function callTexts(): string[] {
  const romaji = ['men', 'kao', 'nodo', 'se', 'dō', 'mune', 'hara', 'ude', 'kote', 'zenwan', 'momo', 'hiza', 'sune', 'kubi'];
  const moves = ['Diagonal', 'Overhead', 'Slash', 'Thrust', 'Low sweep', 'Rising cut', undefined];
  const styles: CallStyle[] = ['referee', 'phrase', 'narrator', 'shout'];
  const out = new Set<string>();
  for (const st of styles) for (const r of romaji) for (const move of moves) for (const clean of [true, false])
    for (const extra of [{}, { riposte: true }, { thrown: true }, { sever: 'head' as const }, { sever: 'arm' as const }]) {
      const c: CallInput = { romaji: r, move, clean, ...extra };
      for (const p of callParts(c, st)) out.add(p);
    }
  return [...out];
}

async function synth(text: string, style: number, tweak: Record<string, number>): Promise<Buffer> {
  const q = await fetch(`${ENGINE}/audio_query?speaker=${style}&text=${encodeURIComponent(text)}`, { method: 'POST' });
  if (!q.ok) throw new Error(`audio_query ${q.status}: ${text}`);
  const query = { ...(await q.json()) as Record<string, unknown>, prePhonemeLength: 0.05, postPhonemeLength: 0.12, ...tweak };
  const r = await fetch(`${ENGINE}/synthesis?speaker=${style}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query) });
  if (!r.ok) throw new Error(`synthesis ${r.status}: ${text}`);
  return Buffer.from(await r.arrayBuffer());
}

async function main(): Promise<void> {
  const only = process.argv[2];
  try { await fetch(`${ENGINE}/version`); } catch { console.error('VOICEVOX engine not reachable at', ENGINE, '- open the VOICEVOX app first.'); process.exit(1); }
  const lines: { text: string; jp: string; en: string; cat: string }[] = [];
  for (const [cat, list] of Object.entries(BARKS)) for (const [text, jp, en] of list) lines.push({ text, jp, en, cat });
  for (const text of callTexts()) if (!lines.some((l) => l.text === text)) lines.push({ text, jp: text, en: '', cat: 'call' });
  const files: Record<string, string> = {};
  lines.forEach((l, i) => { files[l.text] = `${i}.wav`; });

  const speakers = await (await fetch(`${ENGINE}/speakers`)).json() as { name: string; speaker_uuid: string; styles: { id: number }[] }[];
  const terms: string[] = [];
  const root = resolve(import.meta.dirname, '../public/voice');
  for (const v of VOICES) {
    if (only && v.id !== only) continue;
    const dir = resolve(root, v.id);
    mkdirSync(dir, { recursive: true });
    for (const [i, l] of lines.entries()) writeFileSync(resolve(dir, `${i}.wav`), await synth(l.text, v.style, v.tweak));
    const sp = speakers.find((s) => s.styles.some((st) => st.id === v.style));
    if (sp) {
      const info = await (await fetch(`${ENGINE}/speaker_info?speaker_uuid=${sp.speaker_uuid}`)).json() as { policy: string };
      terms.push(`=== ${v.id}: ${sp.name} (credit: VOICEVOX:${sp.name}) ===\n${info.policy}\n`);
    }
    console.log(`${v.id}: ${lines.length} clips`);
  }
  writeFileSync(resolve(root, 'index.json'), JSON.stringify({ voices: VOICES.map(({ id, name, label }) => ({ id, name, label })), lines, files }, null, 1));
  mkdirSync(resolve(import.meta.dirname, '../logs/voice'), { recursive: true });
  if (terms.length) writeFileSync(resolve(import.meta.dirname, '../logs/voice/terms.txt'), terms.join('\n'));
}
void main();

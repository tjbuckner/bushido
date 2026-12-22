/**
 * A Japanese voice calling the killing blow, using the browser's own speech synthesis (free, no
 * files). How it sounds depends on the machine's installed Japanese voices (Windows: Haruka / Ayumi /
 * Nanami; Mac: Kyoko / Otoya), so the settings (voice, speed, pitch, style) live in localStorage and
 * are tuned on voice.html. Presentation only. Off unless enabled there or with &voice=1.
 */

export type CallStyle = 'referee' | 'phrase' | 'narrator' | 'shout';

export interface VoiceSettings {
  enabled: boolean;
  voice: string;          // SpeechSynthesisVoice.name ('' = the first Japanese voice)
  rate: number;           // 0.5 .. 2
  pitch: number;          // 0 .. 2
  volume: number;         // 0 .. 1
  style: CallStyle;
  gap: number;            // ms of silence between the parts of a call ("突き" … "喉あり")
  delay: number;          // ms after the blow before the call starts
}

export const VOICE_DEFAULTS: VoiceSettings = { enabled: false, voice: '', rate: 0.9, pitch: 0.8, volume: 1, style: 'referee', gap: 220, delay: 450 };
const KEY = 'chanbara.voice';

export function loadVoice(): VoiceSettings {
  try { return { ...VOICE_DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<VoiceSettings>) }; } catch { return { ...VOICE_DEFAULTS }; }
}
export function saveVoice(s: VoiceSettings): void { localStorage.setItem(KEY, JSON.stringify(s)); }

/** Kana for each spot (by its romaji tag in killcam.ts), so the synthesiser can't misread the kanji. */
const SPOT_KANA: Record<string, string> = {
  men: 'めん', kao: 'かお', nodo: 'のど', se: 'せなか', 'dō': 'どう', mune: 'むね', hara: 'はら',
  ude: 'うで', kote: 'こて', zenwan: 'ぜんわん', momo: 'もも', hiza: 'ひざ', sune: 'すね', kubi: 'くび', kiri: 'きり',
};
/** Kendo's scoring targets: these get "<target> あり!" in the referee style; the rest get "一本!". */
const KENDO: Record<string, string> = { men: 'めん', kao: 'めん', kote: 'こて', 'dō': 'どう', nodo: 'つき', kubi: 'めん' };
/** The cuts, by move name in the weapon data. */
const MOVE_KANA: Record<string, string> = {
  Diagonal: 'けさぎり', Overhead: 'からたけわり', Slash: 'よこなぎ', Thrust: 'つき', 'Low sweep': 'なぎはらい', 'Rising cut': 'きりあげ',
};

export interface CallInput { romaji: string; move?: string; clean: boolean; riposte?: boolean; thrown?: boolean; sever?: 'head' | 'arm' }

/** The call as a list of parts (spoken with `gap` ms between them). */
export function callParts(c: CallInput, style: CallStyle): string[] {
  const spot = SPOT_KANA[c.romaji] ?? 'いっぽん';
  const move = c.riposte ? 'かえしわざ' : c.thrown ? 'なげ' : c.move ? MOVE_KANA[c.move] : undefined;
  switch (style) {
    case 'referee': {
      if (c.sever === 'head') return ['くび', 'いっぽん！'];
      const k = KENDO[c.romaji];
      return k ? [`${k}あり！`] : c.clean ? ['いっぽん！'] : ['あり！'];
    }
    case 'phrase': return [move ?? 'いち', c.sever === 'head' ? 'くび！' : `${spot}！`];
    case 'narrator': {
      const how = c.clean ? '' : 'かすめて、';
      const tail = c.sever === 'head' ? 'くびが、おちた。' : c.sever === 'arm' ? 'うでが、とんだ。' : 'きった。';
      return move ? [`${move}。`, `${how}${spot}を、${tail}`] : [`${how}${spot}を、${tail}`];
    }
    case 'shout': return [c.sever ? 'ざん！' : c.clean ? 'みごと！' : 'ぐっ…'];
  }
}

export function jaVoices(): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === 'undefined') return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ja'));
}

let timers: number[] = [];
/** Speak parts in order, `gap` ms apart. Cancels anything already speaking. */
export function speakParts(parts: string[], s: VoiceSettings, startDelay = 0): void {
  if (typeof speechSynthesis === 'undefined') return;
  stopVoice();
  const all = speechSynthesis.getVoices();
  const voice = all.find((v) => v.name === s.voice) ?? jaVoices()[0];
  let i = 0;
  const next = (): void => {
    const text = parts[i++];
    if (text === undefined) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice?.lang ?? 'ja-JP';
    if (voice) u.voice = voice;
    u.rate = s.rate; u.pitch = s.pitch; u.volume = s.volume;
    u.onend = () => { if (i < parts.length) timers.push(window.setTimeout(next, s.gap)); };
    speechSynthesis.speak(u);
  };
  timers.push(window.setTimeout(next, startDelay));
}

export function stopVoice(): void {
  timers.forEach((t) => clearTimeout(t)); timers = [];
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

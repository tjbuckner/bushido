/**
 * The Japanese voice: the kill call and match barks. Clips pre-generated with VOICEVOX
 * (scripts/voicevox.ts -> public/voice/<voice>/, index.json maps text -> file) play through Web Audio
 * with optional effects; anything without a clip falls back to the browser's own speech synthesis,
 * which depends on the machine's installed Japanese voices. Settings live in localStorage, tuned on
 * voice.html. Presentation only. Off unless enabled there or with &voice=1.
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
  clipVoice: string;      // VOICEVOX clip folder for the referee ('' = browser voice only)
  kuroVoice: string;      // clip folder for the Kurosawa cameo
  tape: number;           // clip playback rate (tape-style: faster = higher)
  fx: Fx;
  barks: boolean;         // match barks (start, end, events, Kurosawa), not just the kill call
  chatter: Chatter;       // how often the barks speak
}

/** quiet: the kill call, round start and match end only. normal: plus events now and then.
 *  chatty: every event, plus the extras (見事 on clean kills, 武士の情け, 速い…). */
export type Chatter = 'quiet' | 'normal' | 'chatty';

export type Fx = 'none' | 'hall' | 'echo' | 'distant' | 'film';

export const VOICE_DEFAULTS: VoiceSettings = { enabled: true, voice: '', rate: 0.9, pitch: 0.8, volume: 0.85, style: 'referee', gap: 220, delay: 450,
  clipVoice: 'kenzaki', kuroVoice: 'jii', tape: 1, fx: 'hall', barks: true, chatter: 'normal' };
/** Settings saved before a field existed get its default (see loadVoice); bump to reset a field for everyone. */
const KEY = 'chanbara.voice';

export function loadVoice(): VoiceSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<VoiceSettings>;
    if (saved.chatter === undefined) { delete saved.enabled; delete saved.volume; }   // saved before the voice was on by default
    return { ...VOICE_DEFAULTS, ...saved };
  } catch { return { ...VOICE_DEFAULTS }; }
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

// ---- clips ----
export interface ClipIndex { voices: { id: string; name: string; label: string }[]; lines: { text: string; jp: string; en: string; cat: string }[]; files: Record<string, string> }
let index: ClipIndex | null = null, indexP: Promise<ClipIndex | null> | null = null;
export function clipIndex(): Promise<ClipIndex | null> {
  indexP ??= fetch(`${base()}voice/index.json`).then((r) => (r.ok ? r.json() as Promise<ClipIndex> : null)).catch(() => null).then((j) => (index = j));
  return indexP;
}
if (typeof window !== "undefined") void clipIndex();
function base(): string { return (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/"; }

let ctx: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
function audio(): AudioContext { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return ctx; }
function clip(voice: string, text: string): Promise<AudioBuffer | null> {
  const file = index?.files[text];
  if (!file || !voice) return Promise.resolve(null);
  const key = `${voice}/${file}`;
  let p = buffers.get(key);
  if (!p) {
    p = fetch(`${base()}voice/${key}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? audio().decodeAudioData(b) : null)).catch(() => null);
    buffers.set(key, p);
  }
  return p;
}
/** A decaying noise burst as a reverb impulse. Made once per shape: building one is ~290k Math.pow calls,
 *  and it used to happen on every voice line (~8% of all CPU time in a fight on a slow machine). */
const impulses = new Map<string, AudioBuffer>();
function impulse(c: AudioContext, secs: number, decay: number): AudioBuffer {
  const key = `${secs}/${decay}/${c.sampleRate}`;
  const hit = impulses.get(key);
  if (hit) return hit;
  const n = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
  impulses.set(key, b);
  return b;
}
let filmCurve: Float32Array<ArrayBuffer> | null = null;
/** The effect chain's input node for an effect: a per-line volume into one shared chain per effect. The chains
 *  used to be built per line, and giving a ConvolverNode its impulse makes the browser prepare the whole
 *  2-3 s impulse there and then (a few ms on the main thread, every voice line). */
const shared = new Map<string, AudioNode>();
function chain(c: AudioContext, fx: Fx, volume: number): AudioNode {
  const v = c.createGain(); v.gain.value = volume;
  let input = shared.get(fx);
  if (!input || input.context !== c) { input = buildChain(c, fx); shared.set(fx, input); }
  v.connect(input);
  return v;
}
function buildChain(c: AudioContext, fx: Fx): AudioNode {
  const out = c.createGain(); out.connect(c.destination);
  if (fx === 'none') return out;
  const input = c.createGain();
  if (fx === 'film') {                    // old optical soundtrack: narrow band, a little grit
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    const sh = c.createWaveShaper();
    if (!filmCurve) { filmCurve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; filmCurve[i] = Math.tanh(x * 2.2); } }
    sh.curve = filmCurve;
    input.connect(hp).connect(lp).connect(sh).connect(out);
    return input;
  }
  const dry = c.createGain(), wet = c.createGain();
  input.connect(dry).connect(out);
  if (fx === 'echo') {                    // a valley: repeats
    const d = c.createDelay(1); d.delayTime.value = 0.3; const fb = c.createGain(); fb.gain.value = 0.38;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    input.connect(d); d.connect(lp).connect(fb).connect(d); lp.connect(wet); wet.gain.value = 0.7;
  } else {
    const conv = c.createConvolver(); conv.buffer = impulse(c, fx === 'distant' ? 3 : 2.2, fx === 'distant' ? 2.2 : 3);
    input.connect(conv).connect(wet);
    wet.gain.value = fx === 'distant' ? 0.9 : 0.35;
    if (fx === 'distant') { dry.gain.value = 0.35; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; dry.disconnect(); input.disconnect(); input.connect(lp); lp.connect(dry); lp.connect(conv); }
  }
  wet.connect(out);
  return input;
}
let sources: AudioBufferSourceNode[] = [];
/** Play clips in order with `gap` ms between; false if any part has no clip (caller falls back). */
async function playClips(parts: string[], voice: string, s: VoiceSettings, startDelay: number, token: number, gain: number): Promise<boolean> {
  if (!index || !voice || parts.some((p) => !index!.files[p])) return false;
  const bufs = await Promise.all(parts.map((p) => clip(voice, p)));
  if (bufs.some((b) => !b) || token !== playToken) return !bufs.some((b) => !b);
  const c = audio(), input = chain(c, s.fx, s.volume * gain);
  let t = c.currentTime + startDelay / 1000;
  for (const b of bufs as AudioBuffer[]) {
    const src = c.createBufferSource(); src.buffer = b; src.playbackRate.value = s.tape; src.connect(input); src.start(t);
    sources.push(src);
    t += b.duration / s.tape + s.gap / 1000;
  }
  return true;
}
let playToken = 0;

/** Say these parts: clips in `voice` if they all exist, else the browser voice. */
export function say(parts: string[], s: VoiceSettings, startDelay = 0, voice = s.clipVoice, opts: { clipsOnly?: boolean; gain?: number } = {}): void {
  stopVoice();
  const token = ++playToken, gain = opts.gain ?? 1;
  void clipIndex().then(() => playClips(parts, voice, s, startDelay, token, gain)).then((ok) => {
    // In game, no clip = silence (the browser voice varies too much between machines), unless it was picked on purpose.
    if (!ok && token === playToken && (!opts.clipsOnly || !voice)) speakParts(parts, { ...s, volume: s.volume * gain }, startDelay, true);
  });
}

let timers: number[] = [];
/** Speak parts in order with the browser voice, `gap` ms apart. Cancels anything already speaking. */
export function speakParts(parts: string[], s: VoiceSettings, startDelay = 0, keep = false): void {
  if (typeof speechSynthesis === 'undefined') return;
  if (!keep) stopVoice();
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
  sources.forEach((x) => { try { x.stop(); } catch { /* not started */ } }); sources = [];
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

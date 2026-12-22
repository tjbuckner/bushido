/**
 * Sound effects. Files live in public/sfx/ (git-ignored: the library's licence forbids
 * redistributing the raw files, and this repo is public). When a cue's files are missing (the public
 * site), a synthesised stand-in from synth.ts plays instead.
 * Sources: 効果音ラボ (soundeffect-lab.info), free incl. commercial use, no credit required.
 */

type Cue = 'swing' | 'cut' | 'kill' | 'clash' | 'block' | 'draw' | 'sheathe' | 'parry' | 'wind' | 'clap';

const FILES: Record<Cue, string[]> = {
  swing: ['katana-gesture1', 'katana-gesture2', 'sword-gesture1'],
  cut: ['katana-slash1', 'katana-slash2', 'katana-slash3'],
  kill: ['katana-slash4', 'katana-slash5'],
  clash: ['sword-clash1', 'sword-clash2', 'sword-clash4'],
  block: ['sword-clash2'],
  parry: ['sword-clash3'],
  draw: ['sword-drawn1'],
  sheathe: ['sword-storage1'],
  wind: ['wind1'],
  clap: ['clapper1'],          // the director cameo: a clapperboard (none bundled yet: the synth clack plays)
};

import { synthCues } from './synth';

let ctx: AudioContext | null = null;
let synth: Record<string, AudioBuffer[]> = {};
const buffers = new Map<string, AudioBuffer | null>();
let master: GainNode | null = null;
const SOUND_KEY = 'chanbara.sound';
const savedSound = (() => { try { return JSON.parse(localStorage.getItem(SOUND_KEY) ?? 'null') as { volume?: number; muted?: boolean } | null; } catch { return null; } })();
/** Master volume and mute, saved between visits. */
export const SOUND = { volume: savedSound?.volume ?? 0.7, muted: savedSound?.muted ?? false };
const applyGain = () => { if (master) master.gain.value = SOUND.muted ? 0 : SOUND.volume; };
const saveSound = () => { try { localStorage.setItem(SOUND_KEY, JSON.stringify(SOUND)); } catch { /* private mode */ } };

export function setVolume(v: number): void {
  SOUND.volume = v;
  if (v > 0) SOUND.muted = false;
  applyGain(); saveSound();
}
export function setMuted(m: boolean): void {
  SOUND.muted = m;
  applyGain(); saveSound();
}

/** Browsers only allow audio after a user gesture; call this from the first key/click/pad press. */
export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = SOUND.muted ? 0 : SOUND.volume;
    master.connect(ctx.destination);
    synth = synthCues(ctx);
    for (const names of Object.values(FILES)) for (const n of names) void load(n);
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

async function load(name: string): Promise<AudioBuffer | null> {
  if (buffers.has(name)) return buffers.get(name)!;
  buffers.set(name, null);
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}sfx/${name}.mp3`);
    if (!res.ok) return null;
    const buf = await ctx!.decodeAudioData(await res.arrayBuffer());
    buffers.set(name, buf);
    return buf;
  } catch { return null; }
}

/** Play a cue: a random variant, slight pitch variation so repeats don't sound canned. */
export function play(cue: Cue, opts: { volume?: number; rate?: number; loop?: boolean } = {}): AudioBufferSourceNode | null {
  if (!ctx || !master) return null;
  const names = FILES[cue];
  const real = names.map((n) => buffers.get(n)).filter((b): b is AudioBuffer => !!b);
  const pool = real.length ? real : synth[cue] ?? [];
  const buf = pool[Math.floor(Math.random() * pool.length)];
  if (!buf) return null;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = (opts.rate ?? 1) * (0.94 + Math.random() * 0.12);
  src.loop = !!opts.loop;
  const g = ctx.createGain();
  g.gain.value = opts.volume ?? 1;
  src.connect(g).connect(master);
  src.start();
  return src;
}

/**
 * Sound effects. Files live in public/sfx/ (git-ignored: the library's licence forbids
 * redistributing the raw files, and this repo is public). Missing files are silently skipped, so
 * the deployed site simply has no sound until we host it privately.
 * Sources: 効果音ラボ (soundeffect-lab.info), free incl. commercial use, no credit required.
 */

type Cue = 'swing' | 'cut' | 'kill' | 'clash' | 'block' | 'draw' | 'sheathe' | 'parry' | 'wind';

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
};

let ctx: AudioContext | null = null;
const buffers = new Map<string, AudioBuffer | null>();
let master: GainNode | null = null;
export const SOUND = { volume: 0.7 };

/** Browsers only allow audio after a user gesture; call this from the first key/click/pad press. */
export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = SOUND.volume;
    master.connect(ctx.destination);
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
  const buf = buffers.get(names[Math.floor(Math.random() * names.length)]!);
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

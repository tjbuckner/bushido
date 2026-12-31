/**
 * Mini-golf sounds, synthesised with Web Audio (no files, so the deployed site has them too):
 * the putt's knock, wooden rail bonks, the cup's rattle and plonk, a splash, and hyōshigi (wooden
 * clappers) at the start of a hole. Uses the duel game's saved volume / mute ('chanbara.sound').
 * Presentation only.
 */

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noise: AudioBuffer | null = null;

const saved = (() => { try { return JSON.parse(localStorage.getItem('chanbara.sound') ?? 'null') as { volume?: number; muted?: boolean } | null; } catch { return null; } })();
const VOLUME = saved?.muted ? 0 : saved?.volume ?? 0.7;

/** Browsers only start audio after a click or key press. */
export function unlockSfx(): void {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume(); return; }
  try { ctx = new AudioContext(); } catch { return; }
  out = ctx.createGain(); out.gain.value = VOLUME * 0.8; out.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlockSfx, { passive: true });

/** A decaying sine (pitch may glide from f0 to f1). */
function tone(f0: number, f1: number, dur: number, vol: number, at = 0, type: OscillatorType = 'sine'): void {
  if (!ctx || !out || vol <= 0) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
}
/** Filtered noise with a quick attack and a decay. */
function hiss(freq: number, q: number, dur: number, vol: number, at = 0, type: BiquadFilterType = 'bandpass'): void {
  if (!ctx || !out || !noise || vol <= 0) return;
  const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}

export const sfx = {
  /** The blade taps the ball (power 0..1). */
  putt(power: number, vol = 1): void {
    const v = (0.25 + power * 0.75) * vol;
    hiss(2600, 3, 0.03, 0.5 * v); tone(900, 500, 0.05, 0.35 * v, 0, 'triangle'); tone(190, 120, 0.08, 0.3 * v);
  },
  /** Off a wooden rail (speed in m/s; louder when harder). */
  wall(speed: number, vol = 1): void {
    const v = Math.min(1, speed / 3) * vol;
    tone(520 + Math.random() * 60, 380, 0.09, 0.4 * v, 0, 'triangle'); tone(1300, 900, 0.03, 0.12 * v); hiss(1800, 6, 0.04, 0.2 * v);
  },
  /** Into the cup: a rattle round the rim, then the hollow drop. */
  cup(vol = 1): void {
    for (let i = 0; i < 3; i++) hiss(3200 - i * 400, 8, 0.025, 0.3 * vol * (1 - i * 0.2), i * 0.05);
    tone(320, 190, 0.22, 0.45 * vol, 0.17); tone(640, 380, 0.12, 0.12 * vol, 0.17, 'triangle');
  },
  /** A lip-out: a falling "ohhh" (two voices), and a dull knock off the rim. */
  aww(vol = 1): void { tone(560, 330, 0.7, 0.14 * vol, 0.08, 'triangle'); tone(700, 410, 0.65, 0.07 * vol, 0.1, 'triangle'); tone(140, 90, 0.1, 0.25 * vol); },
  splash(vol = 1): void { hiss(900, 0.7, 0.45, 0.55 * vol, 0, 'lowpass'); hiss(2400, 1.5, 0.25, 0.25 * vol, 0.03); tone(260, 90, 0.18, 0.2 * vol); },
  /** A frog that's had a ball land in its pond: ribbit. */
  croak(vol = 1): void { for (const at of [0, 0.16]) { tone(210, 150, 0.09, 0.3 * vol, at, 'square'); tone(420, 300, 0.07, 0.08 * vol, at); } },
  /** Hyōshigi: two sharp wooden clacks, the start of a hole. */
  clappers(vol = 1): void {
    for (const at of [0, 0.32]) { tone(1900, 1700, 0.06, 0.35 * vol, at, 'square'); hiss(3500, 4, 0.05, 0.4 * vol, at); tone(800, 700, 0.1, 0.25 * vol, at, 'triangle'); }
  },
  /** Off a taiko drum bumper: don! (a deep boom and the slap of the hide). */
  drum(vol = 1): void { tone(130, 62, 0.45, 0.6 * vol); tone(260, 150, 0.12, 0.18 * vol, 0, 'triangle'); hiss(420, 1, 0.14, 0.35 * vol, 0, 'lowpass'); },
  /** Down a tunnel: a hollow clonk, then a rumble underground. */
  tunnel(vol = 1): void { tone(300, 140, 0.18, 0.3 * vol, 0, 'triangle'); hiss(200, 1.2, 0.9, 0.2 * vol, 0.06, 'lowpass'); },
  /** Out of the tunnel's pipe: a little pop. */
  pop(vol = 1): void { tone(280, 560, 0.08, 0.25 * vol, 0, 'triangle'); hiss(1400, 2, 0.05, 0.15 * vol); },
  /** Holed at par or better: a bright little chime. */
  chime(vol = 1): void { [784, 988, 1319].forEach((f, i) => tone(f, f, 0.5, 0.18 * vol, 0.35 + i * 0.09, 'triangle')); },
};

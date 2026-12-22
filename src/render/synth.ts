/**
 * Synthesised stand-ins for every sound cue, built sample by sample when audio unlocks. They play
 * only when the real recordings (public/sfx, not redistributable) are missing, which is the case on
 * the public site. Nothing here is a recording, so it is ours to ship. PS1-ish: short, crunchy, mono.
 */

type Gen = (t: number, i: number) => number;

function render(ctx: BaseAudioContext, seconds: number, gen: Gen): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.floor(seconds * sr);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < n; i++) { d[i] = gen(i / sr, i); peak = Math.max(peak, Math.abs(d[i]!)); }
  if (peak > 0) for (let i = 0; i < n; i++) d[i] = (d[i]! / peak) * 0.9;
  const fade = Math.min(n, Math.floor(sr * 0.01));               // no click at the end
  for (let i = 0; i < fade; i++) d[n - 1 - i]! *= i / fade;
  return buf;
}

/** A resonant band-pass on white noise whose centre can move: whooshes, wind, scrapes. */
function noiseBand(sr: number, centre: (t: number) => number, q: number) {
  let lo = 0, band = 0;
  return (t: number) => {
    const f = 2 * Math.sin((Math.PI * Math.min(centre(t), sr / 6)) / sr);
    const hi = Math.random() * 2 - 1 - lo - band / q;
    band += f * hi; lo += f * band;
    return band;
  };
}

/** Struck metal: inharmonic partials, each decaying at its own rate, plus a noisy strike. */
function metal(partials: [number, number, number][], strike: number): Gen {
  return (t) => {
    let s = 0;
    for (const [hz, amp, decay] of partials) s += amp * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t * decay);
    return s + (Math.random() * 2 - 1) * strike * Math.exp(-t * 60);
  };
}

export function synthCues(ctx: BaseAudioContext): Record<string, AudioBuffer[]> {
  const sr = ctx.sampleRate;
  const whoosh = (from: number, to: number, len: number) => {
    const nb = noiseBand(sr, (t) => from + (to - from) * (t / len), 3);
    return render(ctx, len, (t) => nb(t) * Math.sin(Math.PI * Math.min(1, t / len)) ** 2);
  };
  const clang = (base: number, len: number, bright: number) => render(ctx, len, metal([
    [base, 1, 7], [base * 2.76, 0.7 * bright, 9], [base * 5.4, 0.5 * bright, 14], [base * 8.93, 0.3 * bright, 20], [base * 1.51, 0.4, 11],
  ], 0.8));
  const cut = (len: number, thump: number) => {
    const nb = noiseBand(sr, (t) => 2600 - t * 9000, 1.2);
    return render(ctx, len, (t) => nb(t) * Math.exp(-t * 22) + thump * Math.sin(2 * Math.PI * (110 - t * 150) * t) * Math.exp(-t * 14));
  };
  const shing = () => {
    const nb = noiseBand(sr, (t) => 5000 + t * 6000, 6);
    return render(ctx, 0.4, (t) => 0.5 * nb(t) * Math.exp(-t * 10) + metal([[2350, 0.5, 9], [3710, 0.4, 12], [5230, 0.3, 16]], 0)(t, 0) * Math.min(1, t * 80));
  };
  // Hard wood on wood (a clapperboard / kabuki clappers): a crack of band-passed noise and a short,
  // dry body resonance. No metal ring.
  const clack = () => {
    const nb = noiseBand(sr, () => 1900, 2.5);
    return render(ctx, 0.28, (t) => nb(t) * Math.exp(-t * 70) + metal([[820, 0.9, 38], [1370, 0.6, 52], [2450, 0.35, 70]], 0)(t, 0));
  };
  const windNb = noiseBand(sr, (t) => 380 + 160 * Math.sin(t * 0.9) + 60 * Math.sin(t * 2.3), 2);
  return {
    swing: [whoosh(500, 2200, 0.2), whoosh(700, 2600, 0.17)],
    cut: [cut(0.22, 0.5), cut(0.2, 0.4)],
    kill: [cut(0.45, 1)],
    clash: [clang(520, 0.7, 1), clang(610, 0.6, 0.9)],
    block: [clang(430, 0.45, 0.6)],
    parry: [clang(700, 1.4, 1.3)],
    draw: [shing()],
    sheathe: [render(ctx, 0.25, (t) => (Math.random() * 2 - 1) * Math.exp(-t * 90) + (t > 0.12 ? metal([[900, 1, 40]], 0.6)(t - 0.12, 0) : 0))],
    clap: [clack()],
    wind: [render(ctx, 6, (t) => windNb(t) * (0.6 + 0.4 * Math.sin(t * Math.PI / 3) ** 2))],
  };
}

/**
 * CRT screen simulation as stacked CSS layers over the whole page, so the HUD and menus sit under
 * the glass too (a WebGL shader would only reach the 3D canvas). Each layer is its own fixed
 * element on the root stacking context so the aperture grille can multiply with what's beneath.
 *
 *  glass     backdrop-filter: blur (beam spread / colour bleed), saturation, contrast, brightness
 *  grille    vertical RGB stripes (Trinitron aperture grille), multiplied
 *  scan      dark gaps between the ~240 visible lines, sized to the window
 *  shape     vignette; a Trinitron is a cylinder, so it darkens more at the sides than top/bottom
 *  wires     the two faint horizontal damper wires every Trinitron has
 *  flicker   a slight brightness shimmer
 *
 * Settings are saved in localStorage. Presentation only.
 */

export interface CrtSettings {
  scanlines: number;     // 0..1 darkness of the gaps between lines
  lines: number;         // visible lines (240 for PS1)
  grille: number;        // 0..1 strength of the RGB stripes
  pitch: number;         // px per RGB triad
  blur: number;          // px of beam spread
  saturation: number;    // 1 = unchanged
  contrast: number;
  brightness: number;
  vignette: number;      // 0..1
  curve: number;         // 0..1: sideways (cylindrical) vs. round (spherical) vignette and corner rounding
  wires: boolean;
  flicker: number;       // 0..1
}

export const CRT_PRESETS: Record<string, CrtSettings> = {
  'Trinitron (PS1 era)': { scanlines: 0.24, lines: 240, grille: 0.16, pitch: 3, blur: 0.3, saturation: 1.12, contrast: 1.04, brightness: 1.2, vignette: 0.22, curve: 0.25, wires: true, flicker: 0 },
  'Broadcast monitor (PVM)': { scanlines: 0.6, lines: 240, grille: 0.22, pitch: 2, blur: 0.15, saturation: 1.08, contrast: 1.12, brightness: 1.1, vignette: 0.2, curve: 0.1, wires: true, flicker: 0 },
  'Old shadow-mask TV': { scanlines: 0.2, lines: 240, grille: 0.3, pitch: 4, blur: 0.8, saturation: 1.25, contrast: 1.02, brightness: 1.2, vignette: 0.45, curve: 0.8, wires: false, flicker: 0.2 },
  'Light (just scanlines)': { scanlines: 0.25, lines: 240, grille: 0, pitch: 3, blur: 0, saturation: 1, contrast: 1, brightness: 1.03, vignette: 0.3, curve: 0.5, wires: false, flicker: 0 },
};
export const DEFAULT_PRESET = 'Trinitron (PS1 era)';

const KEY = 'chanbara.crt';

export class CrtScreen {
  settings: CrtSettings;
  preset: string;
  private layers: Record<'glass' | 'grille' | 'scan' | 'shape' | 'wires', HTMLDivElement>;
  private on = true;

  constructor(parent: HTMLElement = document.body) {
    const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as { preset: string; settings: CrtSettings } | null; } catch { return null; } })();
    this.preset = saved?.preset ?? DEFAULT_PRESET;
    const named = CRT_PRESETS[this.preset];
    this.settings = named ? { ...named } : { ...CRT_PRESETS[DEFAULT_PRESET]!, ...(saved?.settings ?? {}) };
    const mk = (name: string, z: number) => {
      const el = document.createElement('div');
      el.className = `crt crt-${name}`;
      Object.assign(el.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: String(z) });
      parent.appendChild(el);
      return el;
    };
    this.layers = { glass: mk('glass', 20), grille: mk('grille', 21), scan: mk('scan', 22), shape: mk('shape', 23), wires: mk('wires', 24) };
    if (!document.getElementById('crt-style')) {
      const st = document.createElement('style');
      st.id = 'crt-style';
      st.textContent = '@keyframes crtflicker { from { opacity: 0.3 } to { opacity: 1 } }';
      document.head.appendChild(st);
    }
    window.addEventListener('resize', () => this.apply());
    this.apply();
  }

  get enabled(): boolean { return this.on; }
  set enabled(on: boolean) { this.on = on; this.apply(); }

  usePreset(name: string): void {
    const p = CRT_PRESETS[name];
    if (!p) return;
    this.preset = name;
    this.settings = { ...p };
    this.apply();
  }
  /** Change one setting (marks the preset as Custom). */
  set<K extends keyof CrtSettings>(k: K, v: CrtSettings[K]): void {
    this.settings = { ...this.settings, [k]: v };
    this.preset = 'Custom';
    this.apply();
  }

  apply(): void {
    const s = this.settings, L = this.layers;
    try { localStorage.setItem(KEY, JSON.stringify({ preset: this.preset, settings: s })); } catch { /* private mode */ }
    for (const el of Object.values(L)) el.style.display = this.on ? '' : 'none';
    if (!this.on) return;

    L.glass.style.backdropFilter = `blur(${s.blur}px) saturate(${s.saturation}) contrast(${s.contrast}) brightness(${s.brightness})`;
    L.glass.style.animation = s.flicker > 0 ? 'crtflicker 0.11s ease-in-out infinite alternate' : 'none';
    L.glass.style.background = s.flicker > 0 ? `rgba(255,255,255,${0.015 * s.flicker})` : 'none';

    // Aperture grille: R, G, B columns; mixed toward white by (1 - strength), multiplied.
    const g = s.grille, c = (on: boolean) => Math.round(255 * (on ? 1 : 1 - 0.55 * g));
    const third = s.pitch / 3;
    L.grille.style.mixBlendMode = 'multiply';
    L.grille.style.background = g <= 0 ? 'none' : `repeating-linear-gradient(to right,
      rgb(${c(true)},${c(false)},${c(false)}) 0 ${third}px,
      rgb(${c(false)},${c(true)},${c(false)}) ${third}px ${2 * third}px,
      rgb(${c(false)},${c(false)},${c(true)}) ${2 * third}px ${s.pitch}px)`;

    // Scanlines: the gap is ~40% of each line's height.
    const dpr = window.devicePixelRatio || 1;
    const period = Math.max(2, Math.round((window.innerHeight * dpr) / s.lines)) / dpr;   // whole device pixels: fractional spacing shimmers
    L.scan.style.background = s.scanlines <= 0 ? 'none'
      : `repeating-linear-gradient(to bottom, transparent 0 ${period - 1 / dpr}px, rgba(0,0,0,${s.scanlines}) ${period - 1 / dpr}px ${period}px)`;

    // Tube shape: cylinder (Trinitron) = darker sides; sphere = round vignette and rounder corners.
    const v = s.vignette, round = s.curve;
    L.shape.style.background = `
      radial-gradient(ellipse ${100 + (1 - round) * 160}% ${100 + round * 10}% at center, transparent ${55 + (1 - round) * 10}%, rgba(0,0,0,${0.75 * v}) 100%),
      linear-gradient(to right, rgba(0,0,0,${0.35 * v * (1 - round)}) 0, transparent 9%, transparent 91%, rgba(0,0,0,${0.35 * v * (1 - round)}) 100%)`;
    L.shape.style.boxShadow = `inset 0 0 ${20 + 60 * round}px ${4 + 10 * round}px rgba(0,0,0,${0.5 * v})`;
    L.shape.style.borderRadius = `${round * 28}px / ${round * 40}px`;

    // Damper wires at about a third and two thirds of the height.
    L.wires.style.background = !s.wires ? 'none'
      : 'linear-gradient(to bottom, transparent calc(33% - 1px), rgba(0,0,0,0.16) calc(33% - 1px) 33%, transparent 33% calc(67% - 1px), rgba(0,0,0,0.16) calc(67% - 1px) 67%, transparent 67%)';
  }
}

/**
 * The Kurosawa wipe: the next shot slides in behind a hard, straight edge moving across the frame at
 * constant speed, while the old shot is still on screen ahead of it. Every scene change in the game
 * uses it (new rounds, demo bouts; tug-of-war screens later).
 *
 * How: the game canvas is copied into a frame buffer after every render (cheap at PS1 resolution).
 * A wipe shows that copy over the canvas, lets the caller swap the scene underneath, then clips the
 * copy away behind the moving edge. Presentation only: never touches the sim.
 */

export class Wipe {
  private last: HTMLCanvasElement = document.createElement('canvas');
  private active: { el: HTMLCanvasElement; t: number; dur: number; dir: 1 | -1; slant: number } | null = null;

  constructor(private src: HTMLCanvasElement, private parent: HTMLElement = document.body) {}

  /** Call right after each render so a wipe can start from the frame on screen. */
  capture(): void {
    const { width, height } = this.src;
    if (!width || !height) return;
    if (this.last.width !== width || this.last.height !== height) { this.last.width = width; this.last.height = height; }
    this.last.getContext('2d')!.drawImage(this.src, 0, 0);
  }

  /** Cover the screen with the current frame, run `swap` (change scene), then wipe to the new one. */
  start(swap: () => void, { dur = 0.75, dir = Math.random() < 0.5 ? 1 : -1, slant = 0 }: { dur?: number; dir?: 1 | -1; slant?: number } = {}): void {
    this.active?.el.remove();
    const el = document.createElement('canvas');
    el.width = this.last.width; el.height = this.last.height;
    el.getContext('2d')!.drawImage(this.last, 0, 0);
    const r = this.src.getBoundingClientRect();
    Object.assign(el.style, {
      position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
      imageRendering: 'pixelated', pointerEvents: 'none', zIndex: '1',
    });
    this.parent.appendChild(el);
    this.active = { el, t: 0, dur, dir, slant };
    swap();
    this.update(0);
  }

  get running(): boolean { return this.active !== null; }

  /** Advance the edge; call once per frame with real time (not slowed by the kill cam). */
  update(dt: number): void {
    const a = this.active;
    if (!a) return;
    a.t += dt;
    const u = Math.min(1, a.t / a.dur);          // constant speed, like an optical printer wipe
    // The old frame stays only ahead of the edge. slant tilts the edge (percent of width).
    const e = -a.slant + u * (100 + a.slant * 2);
    const top = e + a.slant / 2, bottom = e - a.slant / 2;
    a.el.style.clipPath = a.dir === 1
      ? `polygon(${top}% 0, 100% 0, 100% 100%, ${bottom}% 100%)`
      : `polygon(0 0, ${100 - top}% 0, ${100 - bottom}% 100%, 0 100%)`;
    if (u >= 1) { a.el.remove(); this.active = null; }
  }
}

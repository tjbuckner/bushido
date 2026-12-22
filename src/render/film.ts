/**
 * Film grain over the 3D scene (presentation only): a small tile of random noise, regenerated a
 * dozen times a second and blended over the page (under the CRT glass and the HUD), plus a faint
 * frame-to-frame exposure flicker. Pairs with the black-and-white mode for the Kurosawa look.
 */
export class FilmGrain {
  private el: HTMLDivElement;
  private tiles: string[] = [];
  private on = false;
  private timer = 0;

  strength: number;
  constructor(parent: HTMLElement = document.body, strength = 0.16) {
    this.strength = strength;
    this.el = document.createElement('div');
    Object.assign(this.el.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '3', mixBlendMode: 'overlay',
      backgroundSize: '192px 192px', imageRendering: 'pixelated', display: 'none' });
    parent.appendChild(this.el);
  }

  /** A few pre-made noise tiles, cycled (cheaper than drawing noise every frame); made on first use. */
  private makeTiles(): void {
    for (let k = 0; k < 6; k++) {
      const c = document.createElement('canvas');
      c.width = c.height = 96;
      const g = c.getContext('2d')!;
      const img = g.createImageData(96, 96);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 128 + (Math.random() + Math.random() + Math.random() - 1.5) * 150;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      this.tiles.push(c.toDataURL());
    }
  }

  get enabled(): boolean { return this.on; }
  set enabled(v: boolean) {
    this.on = v;
    this.el.style.display = v ? '' : 'none';
    clearInterval(this.timer);
    if (v && !this.tiles.length) this.makeTiles();
    if (v) this.timer = window.setInterval(() => this.frame(), 80);
  }

  private frame(): void {
    const t = this.tiles[Math.floor(Math.random() * this.tiles.length)]!;
    this.el.style.backgroundImage = `url(${t})`;
    this.el.style.backgroundPosition = `${Math.floor(Math.random() * 96)}px ${Math.floor(Math.random() * 96)}px`;
    this.el.style.opacity = String(this.strength * (0.85 + Math.random() * 0.3));
  }
}

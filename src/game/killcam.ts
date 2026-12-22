import type { Zone } from '../sim/types';

/**
 * The killing-blow callout: during the kill cam's slow motion a label pops up beside the wound,
 * naming where it landed and the cut that did it, with a leader line to the exact spot.
 * Presentation only (an HTML overlay; main.ts projects the 3D hit point to the screen each frame).
 */

const ZONE: Record<Zone, { en: string; jp: string }> = {
  head: { en: 'HEAD', jp: '面' },
  torso: { en: 'BODY', jp: '胴' },
  armL: { en: 'LEFT ARM', jp: '左腕' },
  armR: { en: 'RIGHT ARM', jp: '右腕' },
  legL: { en: 'LEFT LEG', jp: '左脚' },
  legR: { en: 'RIGHT LEG', jp: '右脚' },
};

export interface KillInfo {
  zone: Zone;
  clean: boolean;
  move?: { name?: string; kanji?: string };
  riposte: boolean;        // the kill came from a critical catch
}

export class KillCallout {
  private root: HTMLDivElement;
  private line: SVGLineElement;
  private dot: SVGCircleElement;
  private label: HTMLDivElement;
  private shown = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'killcall';
    Object.assign(this.root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '5', display: 'none' });
    this.root.innerHTML = `
      <svg style="position:absolute;inset:0;width:100%;height:100%;overflow:visible">
        <line stroke="#f4ecd8" stroke-width="2" />
        <circle r="7" fill="none" stroke="#c8202a" stroke-width="3" />
      </svg>
      <div class="kc-label"></div>
      <style>
        .killcall .kc-label { position: absolute; transform: translate(-50%, -100%); padding: 6px 12px 7px; white-space: nowrap;
          background: #f4ecd8; color: #15110c; font: bold 22px/1.05 'Trebuchet MS', sans-serif; letter-spacing: 2px;
          border-left: 6px solid #c8202a; box-shadow: 3px 3px 0 #000; animation: kcpop 220ms cubic-bezier(.2,1.6,.4,1); }
        .killcall .kc-label small { display: block; font-size: 12px; letter-spacing: 1px; color: #6a5a44; }
        .killcall .kc-label b { color: #c8202a; margin-right: 8px; font-family: serif; }
        @keyframes kcpop { from { transform: translate(-50%, -100%) scale(0.3); opacity: 0 } to { transform: translate(-50%, -100%) scale(1); opacity: 1 } }
      </style>`;
    parent.appendChild(this.root);
    this.line = this.root.querySelector('line')!;
    this.dot = this.root.querySelector('circle')!;
    this.label = this.root.querySelector('.kc-label')!;
  }

  show(k: KillInfo): void {
    const z = ZONE[k.zone];
    const how = k.riposte ? 'RIPOSTE' : k.clean ? 'CLEAN CUT' : 'CUT';
    const move = k.move?.name ? ` · ${k.move.name}${k.move.kanji ? ` ${k.move.kanji}` : ''}` : '';
    this.label.innerHTML = `<b>${z.jp}</b>${z.en}<small>${how}${move}</small>`;
    // Restart the pop animation.
    this.label.style.animation = 'none'; void this.label.offsetWidth; this.label.style.animation = '';
    this.root.style.display = '';
    this.shown = true;
  }

  /** Place it: (x, y) is the wound on screen in CSS px; the label sits up and toward screen centre. */
  update(x: number, y: number, alpha: number): void {
    if (!this.shown) return;
    const w = window.innerWidth;
    const side = x > w / 2 ? -1 : 1;
    const lx = x + side * Math.min(220, w * 0.18), ly = Math.max(90, y - 120);
    this.line.setAttribute('x1', String(x)); this.line.setAttribute('y1', String(y));
    this.line.setAttribute('x2', String(lx)); this.line.setAttribute('y2', String(ly));
    this.dot.setAttribute('cx', String(x)); this.dot.setAttribute('cy', String(y));
    this.label.style.left = `${lx}px`; this.label.style.top = `${ly}px`;
    this.root.style.opacity = String(alpha);
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.style.display = 'none';
  }
}

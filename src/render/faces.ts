/**
 * Animated faces, PS1 style: the head's texture swaps between painted expressions (no facial rig).
 *
 * Each expression is painted at load time over the model's own face texels (the face corner of the
 * atlas), using colours sampled from that face, so the swap never flickers in skin tone or lighting.
 * Musashi's face is a wrapped half face mirrored onto both sides (x = 0 is the centre line), so
 * every expression is symmetric. Presentation only: the renderer picks a face from the world state.
 */
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

export const EXPRESSIONS = ['neutral', 'blink', 'talkA', 'talkO', 'yell', 'grimace', 'shock', 'dead'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** Where the face's features are, in atlas pixels. Rects are [x0, y0, x1, y1), x0 = centre line. */
export interface FaceSpec {
  region: [number, number, number, number];   // the area expressions may repaint
  eye: [number, number, number, number];      // one eye (whites + iris)
  iris: number;                               // iris centre x
  brow: [number, number, number, number];     // the inner end of the brow (knits down when angry)
  mouth: [number, number, number, number];    // the closed mouth line, from the centre line out
  skin: [number, number];                     // a plain skin texel
  shade: [number, number];                    // a shaded skin texel (lids, inside lips)
  /** Painting to erase from every face (e.g. a second eye the side-view projection left): rects
   *  filled by blending each column from the row above to the row below. */
  erase?: [number, number, number, number][];
}

type RGB = [number, number, number];
const css = ([r, g, b]: RGB) => `rgb(${r},${g},${b})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i]! + (b[i]! - a[i]!) * t)) as RGB;

interface Sheet { img: HTMLImageElement; patches: Map<Expression, ImageData> }
const sheets = new Map<string, Promise<Sheet>>();

/** Paint every expression for one atlas (cached per URL). */
export function faceSheet(url: string, spec: FaceSpec): Promise<Sheet> {
  let p = sheets.get(url);
  if (!p) {
    p = (async () => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const px = (x: number, y: number): RGB => { const d = g.getImageData(x, y, 1, 1).data; return [d[0]!, d[1]!, d[2]!]; };
      // Palette from the face itself.
      const skin = px(...spec.skin), shade = px(...spec.shade);
      let dark: RGB = [255, 255, 255], white: RGB = [0, 0, 0];
      const lum = (c: RGB) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
      for (let y = spec.eye[1]; y < spec.eye[3]; y++) for (let x = spec.eye[0]; x < spec.eye[2]; x++) {
        const c = px(x, y);
        if (lum(c) < lum(dark)) dark = c;
        if (lum(c) > lum(white)) white = c;
      }
      for (let y = spec.brow[1]; y < spec.brow[3]; y++) for (let x = spec.brow[0]; x < spec.brow[2]; x++) { const c = px(x, y); if (lum(c) < lum(dark)) dark = c; }
      const mouthDark = mix(dark, [90, 20, 20], 0.35);
      const teeth = mix(white, [255, 250, 235], 0.3);
      const [rx, ry, rx1, ry1] = spec.region;
      for (const [x0, y0, x1, y1] of spec.erase ?? []) {
        for (let x = x0; x < x1; x++) {
          const a = px(x, y0 - 1), b = px(x, y1);
          for (let y = y0; y < y1; y++) { g.fillStyle = css(mix(a, b, (y - y0 + 1) / (y1 - y0 + 1))); g.fillRect(x, y, 1, 1); }
        }
      }
      const base = g.getImageData(rx, ry, rx1 - rx, ry1 - ry);
      const patches = new Map<Expression, ImageData>();
      const [ex0, ey0, ex1, ey1] = spec.eye, [mx0, my0, mx1, my1] = spec.mouth, [bx0, by0, bx1, by1] = spec.brow;
      const ew = ex1 - ex0, eh = ey1 - ey0, mw = mx1 - mx0, mcy = Math.round((my0 + my1) / 2);
      const rect = (col: RGB, x: number, y: number, w: number, h: number) => { g.fillStyle = css(col); g.fillRect(x, y, w, h); };
      // Erase a feature by copying the skin just outside it, column by column (a flat fill shows as a patch).
      const basePx = (x: number, y: number): RGB => { const k = ((y - ry) * (rx1 - rx) + (x - rx)) * 4; return [base.data[k]!, base.data[k + 1]!, base.data[k + 2]!]; };
      const inpaint = (x0: number, y0: number, x1: number, y1: number, fromY: number, toY = fromY) => {
        for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) {
          const t = y1 - 1 > y0 ? (y - y0) / (y1 - 1 - y0) : 0;
          rect(mix(basePx(x, fromY), basePx(x, toY), t), x, y, 1, 1);
        }
      };
      const paint = {
        closed: () => { inpaint(ex0, ey0, ex1, ey1, ey0 - 1, ey1); rect(dark, ex0 + 2, ey0 + Math.floor(eh / 2), ew - 4, 1); },
        squint: () => { inpaint(ex0, ey0, ex1, ey0 + Math.ceil(eh / 2), ey0 - 1, ey0 - 1); rect(dark, ex0 + 2, ey0 + Math.ceil(eh / 2), ew - 4, 1); },
        wide: () => {
          const w = mix(white, skin, 0.25);
          rect(w, ex0 + 3, ey0, ew - 6, eh - 1);
          rect(w, ex0 + 5, ey0 - 1, ew - 10, 1);
          rect(dark, spec.iris - 1, ey0 + 1, 3, 3);
          rect(dark, ex0 + 3, ey0 - 1, 2, 1); rect(dark, ex0 + 5, ey0 - 2, ew - 10, 1); rect(dark, ex1 - 5, ey0 - 1, 2, 1);
        },
        knit: () => { rect(dark, bx0 + 2, by0 + 1, bx1 - bx0 - 2, by1 - by0 - 1); rect(mix(dark, shade, 0.5), bx0 + 1, by1, Math.ceil((bx1 - bx0) / 2), 1); },
        mouth: (w: number, top: number, bottom: number, teethRows = 0) => {
          inpaint(mx0, my0, mx1 + 2, my1, my0 - 1, my1);                              // erase the closed line
          for (let y = mcy - top; y <= mcy + bottom; y++) {
            const edge = Math.min(y - (mcy - top), mcy + bottom - y);                 // round the corners
            rect(mouthDark, mx0, y, Math.max(1, w - (edge === 0 ? 2 : 0)), 1);
          }
          if (teethRows) rect(teeth, mx0, mcy - top + 1, w - 2, teethRows);
          rect(shade, mx0, mcy + bottom + 1, Math.max(1, w - 2), 1);                    // lower lip shadow
        },
      };
      for (const e of EXPRESSIONS) {
        g.putImageData(base, rx, ry);
        switch (e) {
          case 'blink': paint.closed(); break;
          case 'talkA': paint.mouth(mw - 3, 1, 1); break;
          case 'talkO': paint.mouth(Math.ceil(mw / 2), 2, 2); break;
          case 'yell': paint.knit(); paint.squint(); paint.mouth(mw, 3, 4, 1); break;
          case 'grimace':
            paint.knit(); paint.squint(); paint.mouth(mw + 2, 2, 2, 3);
            rect(shade, mx0 + 4, mcy - 1, 1, 3); rect(shade, mx0 + 8, mcy - 1, 1, 3);   // gaps between clenched teeth
            break;
          case 'shock': paint.wide(); paint.mouth(Math.ceil(mw / 2), 2, 2); break;
          case 'dead': paint.closed(); paint.mouth(Math.ceil(mw / 2) + 1, 1, 3); break;
          case 'neutral': break;
        }
        patches.set(e, g.getImageData(rx, ry, rx1 - rx, ry1 - ry));
      }
      return { img, patches };
    })();
    sheets.set(url, p);
  }
  return p;
}

/** One fighter's face: its own copy of the atlas that expressions are painted into. */
export class Face {
  readonly texture: DynamicTexture;
  private current: Expression = 'neutral';
  private sheet: Sheet | null = null;

  constructor(scene: Scene, url: string, private readonly spec: FaceSpec, onReady: (t: DynamicTexture) => void) {
    this.texture = new DynamicTexture(`face-${url}`, { width: 256, height: 256 }, scene, false, Texture.NEAREST_SAMPLINGMODE);
    void faceSheet(url, spec).then((s) => {
      this.sheet = s;
      const ctx = this.texture.getContext();
      this.texture.scaleTo(s.img.width, s.img.height);
      ctx.drawImage(s.img, 0, 0);
      (ctx as CanvasRenderingContext2D).putImageData(s.patches.get(this.current)!, spec.region[0], spec.region[1]);   // cleaned-up face
      this.texture.update(false);
      onReady(this.texture);
    });
  }

  set(e: Expression): void {
    if (e === this.current || !this.sheet) return;
    this.current = e;
    const patch = this.sheet.patches.get(e);
    if (!patch) return;
    (this.texture.getContext() as CanvasRenderingContext2D).putImageData(patch, this.spec.region[0], this.spec.region[1]);
    this.texture.update(false);
  }
  get expression(): Expression { return this.current; }
}

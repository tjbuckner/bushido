import type { Fighter } from '../sim/fighter';
import { bodyParts } from '../sim/combat';
import type { Vec3, Zone } from '../sim/types';

/**
 * The killing blow as a film subtitle: black letterbox bars fade in for the kill cam, and one line
 * in the bottom bar says where the blow landed and what did it ("A thrust through the chest."). It
 * stays up through every replay take, until the next round. Presentation only (HTML overlay).
 *
 * The spot is narrower than the sim's six zones: worked out from where along the body part's hit
 * capsule the blade landed, and from which side (crown / face / throat, chest / ribs / belly / side /
 * back, upper arm / forearm / wrist, thigh / knee / shin), named after kendo's targets where there is one.
 */

export interface Spot { en: string; jp: string; romaji: string }

const S = (en: string, jp: string, romaji: string): Spot => ({ en, jp, romaji });

/** Narrow a zone to a spot from the hit point and the victim's capsules at the moment of the blow. */
export function killSpot(def: Fighter, zone: Zone, at: Vec3): Spot {
  const side = zone.endsWith('L') ? 'left ' : zone.endsWith('R') ? 'right ' : '';
  const parts = bodyParts(def).filter((p) => p.zone === zone);
  // The capsule nearest the hit, and how far along it (0 = first end, 1 = second).
  let best = parts[0], bestD = Infinity, bestT = 0, idx = 0;
  parts.forEach((p, k) => {
    const { a, b } = p.cap, ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const len2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((at.x - a.x) * ab.x + (at.y - a.y) * ab.y + (at.z - a.z) * ab.z) / len2)) : 0;
    const q = { x: a.x + ab.x * t - at.x, y: a.y + ab.y * t - at.y, z: a.z + ab.z * t - at.z };
    const d = q.x * q.x + q.y * q.y + q.z * q.z;
    if (d < bestD) { best = p; bestD = d; bestT = t; idx = k; }
  });
  if (!best) return S(zone, '斬', 'kiri');
  const c = best.cap;
  const fwd = (at.x - (c.a.x + c.b.x) / 2) * def.facing;          // + in front of the body's line, - behind
  switch (zone) {
    case 'head': {
      const dy = at.y - c.a.y;
      if (dy < -0.07) return S('throat', '喉', 'nodo');
      if (dy > 0.06) return S('crown of the head', '面', 'men');
      return fwd > 0.02 ? S('face', '顔', 'kao') : S('head', '面', 'men');
    }
    case 'torso':
      if (fwd < -0.1) return S('back', '背', 'se');
      if (Math.abs(at.z - (c.a.z + c.b.z) / 2) > 0.13) return S('side', '胴', 'dō');
      return bestT > 0.66 ? S('chest', '胸', 'mune') : bestT > 0.3 ? S('ribs', '胴', 'dō') : S('belly', '腹', 'hara');
    case 'armL': case 'armR':
      if (idx === 0) return S(`${side}upper arm`, '腕', 'ude');
      return bestT > 0.72 ? S(`${side}wrist`, '小手', 'kote') : S(`${side}forearm`, '前腕', 'zenwan');
    case 'legL': case 'legR':
      if (idx === 0) return bestT > 0.8 ? S(`${side}knee`, '膝', 'hiza') : S(`${side}thigh`, '腿', 'momo');
      return bestT < 0.18 ? S(`${side}knee`, '膝', 'hiza') : S(`${side}shin`, '脛', 'sune');
  }
}

export interface KillInfo {
  spot: Spot;
  clean: boolean;
  move?: { name?: string; kanji?: string };
  riposte: boolean;        // the kill came from a critical catch
  thrown?: string;         // name of the thrown blade, for a throw kill
  sever?: 'head' | 'arm';  // the blow took the head or a forearm off (render/sever.ts)
}

/** How each cut reads in a sentence, by the move's name in the weapon data. */
const VERB: Record<string, (x: string, adj: string) => string> = {
  Thrust: (x, a) => `A ${a}thrust through the ${x}.`,
  Overhead: (x, a) => `A ${a}cut down through the ${x}.`,
  Diagonal: (x, a) => `A ${a}diagonal cut across the ${x}.`,
  Slash: (x, a) => `A ${a}sweeping cut across the ${x}.`,
  'Low sweep': (x, a) => `A ${a}low sweep through the ${x}.`,
  'Rising cut': (x, a) => `A ${a}rising cut up through the ${x}.`,
};

export function killLine(k: KillInfo): { line: string; tag: string } {
  const x = k.spot.en, adj = k.clean ? '' : 'glancing ';
  const line = k.riposte ? `Caught and turned: a riposte through the ${x}.`
    : k.thrown ? `A thrown ${k.thrown.toLowerCase()} in the ${x}.`
    : (k.move?.name && VERB[k.move.name]?.(x, adj)) || `Cut down: the ${x}.`;
  const how = k.riposte ? 'RIPOSTE' : k.clean ? 'CLEAN' : 'GLANCING';
  const move = k.thrown ? 'THROWN' : k.move?.name ? `${k.move.name.toUpperCase()}${k.move.kanji ? ` ${k.move.kanji}` : ''}` : '';
  if (k.sever === 'head') return { line: `${line} The head comes off.`, tag: ['KUBI', how, move].filter(Boolean).join(' · ') };
  if (k.sever === 'arm') return { line: `${line} The forearm goes with it.`, tag: [k.spot.romaji.toUpperCase(), 'SEVERED', how, move].filter(Boolean).join(' · ') };
  return { line, tag: [k.spot.romaji.toUpperCase(), how, move].filter(Boolean).join(' · ') };
}

export class KillSubtitle {
  private root: HTMLDivElement;
  private text: HTMLDivElement;
  private on = false;
  private key = '';

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'killsub';
    this.root.innerHTML = `<div class="ks-bar top"></div><div class="ks-bar bottom"><div class="ks-text"></div></div>
      <style>
        .killsub { position: fixed; inset: 0; pointer-events: none; z-index: 4; opacity: 0; transition: opacity 180ms linear; }
        .killsub.on { opacity: 1; }
        .hud .card { transition: opacity 300ms; }
        html.killsub-on .hud .card { opacity: 0; }   /* the top bar takes the name cards' place */
        /* Sized in the 1280 x 720 page (the layer is zoomed to the frame); the bottom bar grows upward to fit two lines. */
        .killsub .ks-bar { position: absolute; left: 0; right: 0; height: 79px; background: #000; }
        .killsub .ks-bar.bottom { height: auto; min-height: 79px; padding: 6px 40px; box-sizing: border-box; }
        .killsub .ks-bar.top { top: 0; }
        .killsub .ks-bar.bottom { bottom: 0; display: flex; align-items: center; justify-content: center; }
        .killsub .ks-text { text-align: center; color: #f4ecd8; font: 26px/1.25 Georgia, 'Times New Roman', serif; letter-spacing: .5px; }
        .killsub .ks-text b { color: #e8383f; font: 900 30px 'Yu Mincho', 'MS Mincho', serif; margin-right: 14px; vertical-align: -2px; }
        .killsub .ks-text small { display: block; margin-top: 3px; font: bold 12px 'Trebuchet MS', sans-serif; letter-spacing: 3px; color: #b8ac94; }
      </style>`;
    parent.appendChild(this.root);
    this.text = this.root.querySelector('.ks-text')!;
  }

  /** Set the line for this kill (shown by `show`). */
  set(k: KillInfo): void {
    const { line, tag } = killLine(k);
    const html = `<b>${k.sever === 'head' ? '首' : k.spot.jp}</b>${line}<small>${tag}</small>`;
    if (html !== this.key) { this.text.innerHTML = html; this.key = html; }
  }

  show(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.root.classList.toggle('on', on);
    document.documentElement.classList.toggle('killsub-on', on);
  }
}

import type { Zone } from '../sim/types';
import type { P, Phase, V } from './ragdoll';

/**
 * Death variety (presentation only). A clean ragdoll throw for heavy blows; everything else plays a
 * scripted death on the ragdoll's strings (ragdoll.ts Phase) before the body is cut loose:
 *  - knees:   stagger, drop to the knees, a beat, fall on the face (the default). With `noto` (the
 *             killer has a katana) they stay kneeling, upright and silent, until the killer's blade
 *             clicks home in its scabbard; only then does the wound open and the body fall (the chanbara trope)
 *  - throat:  head/neck cuts: the free hand goes to the throat, then the knees
 *  - gut:     horizontal body cuts: fold over the wound, slump sideways
 *  - stumble: cut from behind: pitch forward a step and fall on the face
 *  - plant:   sometimes: kneel, drive the sword into the floor and die there, upright
 *  - still:   ripostes (and now and then a clean kill): both stand frozen, then the loser falls
 *  - ragdoll: overheads and running hits throw the body
 * The choice uses only things both online players see the same way (zone, move, riposte, tick).
 */
export type DeathKind = 'ragdoll' | 'knees' | 'throat' | 'gut' | 'stumble' | 'plant' | 'still';

export interface DeathInfo {
  zone: Zone;
  moveId?: string;      // the killing move
  fromBehind: boolean;  // the blow landed on the victim's back
  riposte: boolean;     // a critical catch
  running: boolean;     // the attacker was charging in
  armed: boolean;       // the victim still holds a sword
  tick: number;         // the world tick of the blow (variation without Math.random)
}

export function chooseDeath(d: DeathInfo): DeathKind {
  const heavy = d.running || !!d.moveId?.endsWith('high.reverse');
  if (d.riposte) return 'still';
  if (heavy) return 'ragdoll';
  if (d.fromBehind) return 'stumble';
  if (d.zone === 'head') return 'throat';
  const roll = d.tick % 5;
  if (d.zone === 'torso' && d.moveId?.endsWith('mid.normal')) return roll === 0 ? 'still' : 'gut';
  if (d.armed && roll === 1) return 'plant';
  if (roll === 2) return 'still';
  return 'knees';
}

const add = (a: V, x: number, y: number, z: number): V => ({ x: a.x + x, y: a.y + y, z: a.z + z });
const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Body measurements from the pose at the moment of death. */
function measure(p: Record<P, V>) {
  return {
    thigh: dist(p.hipL, p.kneeL), shin: dist(p.kneeL, p.footL), spine: dist(p.hips, p.neck), neck: dist(p.neck, p.head),
    upper: dist(p.shoulderR, p.elbowR), fore: dist(p.elbowR, p.handR),
    sw: Math.abs(p.shoulderR.x - p.shoulderL.x) / 2, hw: Math.abs(p.hipR.x - p.hipL.x) / 2,
    shoulderDrop: p.neck.y - (p.shoulderL.y + p.shoulderR.y) / 2, hipDrop: p.hips.y - (p.hipL.y + p.hipR.y) / 2,
  };
}

/** Kneeling, upper body leaning forward by `lean` radians, arms hanging. */
function kneel(p: Record<P, V>, lean: number, droop = 0.7): Record<P, V> {
  const m = measure(p), z = p.hips.z, kz = z + 0.12;
  const sx = Math.sign(p.hipR.x - p.hipL.x) || 1;     // which side is right in this pose
  const knee = (s: number) => ({ x: s * m.hw * 1.25, y: 0.07, z: kz });
  const foot = (s: number) => ({ x: s * m.hw * 1.3, y: 0.06, z: kz - m.shin * 0.95 });
  const hip = (s: number) => ({ x: s * m.hw, y: 0.07 + m.thigh * 0.96, z: kz - m.thigh * 0.28 });
  const hips = { x: 0, y: hip(1).y + m.hipDrop, z: hip(1).z };
  const neck = add(hips, 0, m.spine * Math.cos(lean), m.spine * Math.sin(lean));
  const head = add(neck, 0, m.neck * Math.cos(droop), m.neck * Math.sin(droop));
  const sh = (s: number) => add(neck, s * m.sw, -m.shoulderDrop, 0);
  const el = (s: number) => add(sh(s), s * 0.03, -m.upper * 0.95, 0.06);
  const ha = (s: number) => add(el(s), 0, -m.fore * 0.9, 0.12);
  return {
    hips, neck, head,
    shoulderL: sh(-sx), elbowL: el(-sx), handL: ha(-sx), shoulderR: sh(sx), elbowR: el(sx), handR: ha(sx),
    hipL: hip(-sx), kneeL: knee(-sx), footL: foot(-sx), hipR: hip(sx), kneeR: knee(sx), footR: foot(sx),
  };
}

/** Reel away from the blow (`back` = +-1 along local z): upper body most, feet stay planted. */
function stagger(p: Record<P, V>, back: number): Partial<Record<P, V>> {
  const t: Partial<Record<P, V>> = {};
  const upper: P[] = ['neck', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR'];
  for (const k of upper) t[k] = add(p[k], 0, -0.03, back * 0.16);
  t.head = add(p.head, 0, -0.02, back * 0.24);
  t.hips = add(p.hips, 0, -0.05, back * 0.08);
  t.footL = p.footL; t.footR = p.footR;
  return t;
}

/** The free (left) hand clutching the throat. */
function clutch(p: Partial<Record<P, V>>, base: Record<P, V>): Partial<Record<P, V>> {
  const neck = p.neck ?? base.neck, sh = p.shoulderL ?? base.shoulderL;
  return { ...p, handL: add(neck, 0.02, -0.04, 0.09), elbowL: add(sh, 0.04, -0.16, 0.2) };
}

const UPPER: P[] = ['neck', 'head', 'shoulderL', 'shoulderR'];
// The arms go with the upper body: left behind on the floor, they ended up trailing behind the back
// once the body fell past them (the owner saw it on the kneeling deaths).
const FALLING: P[] = [...UPPER, 'elbowL', 'elbowR', 'handL', 'handR'];
const fall = (v: number): Phase['push'] => ({ pts: FALLING, v: { x: 0, y: 0, z: v * 1.15 } });
/** After the face-first fall starts, the hips go forward over the knees so the legs lay out instead of staying folded. */
const LAYOUT: Phase = { dur: 0.7, k: 0.035, targets: (p) => ({
  hips: { x: p.hips.x, y: 0.13, z: p.hips.z + 0.28 }, hipL: { x: p.hipL.x, y: 0.1, z: p.hipL.z + 0.28 }, hipR: { x: p.hipR.x, y: 0.1, z: p.hipR.z + 0.28 } }) };

/** Knees, held for the killer's noto (see the header). */
function notoKnees(back: number): Phase[] {
  return [
    { dur: 0.3, k: 0.09, targets: (p) => stagger(p, back) },
    { dur: 0.45, k: 0.08, targets: (p) => kneel(p, 0.1, 0.35) },                  // down onto the knees, still upright
    { dur: 0.15, until: 'noto', k: 0.1, targets: (p) => kneel(p, 0.06, 0.45) },    // frozen, head a little bowed: waiting for the click
    { dur: 0.45, k: 0.12, event: 'spray', targets: (p) => kneel(p, 0.2, 0.9) },     // the wound opens
    { dur: 0.8, k: 0.15, targets: (p) => kneel(p, 0.45, 1.1) },
    { dur: 0.25, push: fall(0.8) },
    LAYOUT,
  ];
}

export function deathScript(kind: DeathKind, back: number, noto = false): Phase[] {
  switch (kind) {
    case 'ragdoll': return [];
    case 'knees': if (noto) return notoKnees(back);
      return [
      { dur: 0.3, k: 0.09, targets: (p) => stagger(p, back) },
      { dur: 0.35, k: 0.1, event: 'spray', targets: (p) => kneel(p, 0.25) },
      { dur: 0.9, k: 0.15, targets: (p) => kneel(p, 0.45, 1.1) },
      { dur: 0.25, push: fall(0.8) },
      LAYOUT,
    ];
    case 'throat': return [
      { dur: 0.45, k: 0.1, targets: (p) => clutch(stagger(p, back), p) },
      { dur: 0.4, k: 0.1, event: 'spray', targets: (p) => clutch(kneel(p, 0.2), p) },
      { dur: 0.7, k: 0.15, targets: (p) => clutch(kneel(p, 0.4, 1.2), p) },
      { dur: 0.25, push: fall(0.7) },
      LAYOUT,
    ];
    case 'gut': return [
      { dur: 0.4, k: 0.1, event: 'spray', targets: (p) => {
        const m = measure(p), hips = add(p.hips, 0, -0.14, back * 0.06), neck = add(hips, 0, m.spine * 0.62, m.spine * 0.78);
        const sx = Math.sign(p.hipR.x - p.hipL.x) || 1;
        return { hips, neck, head: add(neck, 0, m.neck * 0.25, m.neck * 0.95),
          shoulderL: add(neck, -sx * m.sw, -m.shoulderDrop, 0), shoulderR: add(neck, sx * m.sw, -m.shoulderDrop, 0),
          handL: add(hips, -sx * 0.05, 0.16, 0.2), handR: add(hips, sx * 0.07, 0.2, 0.22),
          kneeL: add(p.kneeL, 0, -0.06, 0.12), kneeR: add(p.kneeR, 0, -0.06, 0.12), footL: p.footL, footR: p.footR };
      } },
      { dur: 0.7, k: 0.08, targets: (p) => ({ hips: add(p.hips, 0, -0.1, 0), neck: add(p.neck, 0, -0.12, 0.04), head: add(p.head, 0, -0.14, 0.04), handL: p.handL, handR: p.handR, footL: p.footL, footR: p.footR }) },
      { dur: 0, push: { pts: UPPER, v: { x: 0.9, y: 0, z: 0.25 } } },
    ];
    case 'stumble': return [
      { dur: 0.32, k: 0.1, event: 'spray', targets: (p) => ({
        neck: add(p.neck, 0, -0.1, 0.34), head: add(p.head, 0, -0.14, 0.5), shoulderL: add(p.shoulderL, 0, -0.1, 0.32), shoulderR: add(p.shoulderR, 0, -0.1, 0.32),
        hips: add(p.hips, 0, -0.04, 0.12), footR: add(p.footR, 0, 0.04, 0.36), footL: p.footL }) },
      { dur: 0.3, push: fall(1.4) },
      LAYOUT,
    ];
    case 'plant': return [
      { dur: 0.3, k: 0.09, targets: (p) => stagger(p, back) },
      { dur: 0.5, k: 0.1, event: 'spray', dir: { x: 0, y: -1, z: 0.12 }, targets: (p) => planted(kneel(p, 0.3)) },
      { dur: Infinity, k: 0.12, dir: { x: 0, y: -1, z: 0.12 }, targets: (p) => planted(kneel(p, 0.5, 1.3)) },
    ];
    case 'still': return [
      { dur: 0.75, k: 0.3, targets: (p) => ({ ...p }) },
      { dur: 0.3, k: 0.12, event: 'spray', targets: (p) => kneel(p, 0.2) },
      { dur: 0.35, k: 0.15, targets: (p) => kneel(p, 0.45, 1.1) },
      { dur: 0.25, push: fall(0.7) },
      LAYOUT,
    ];
  }
}

/** Both hands on the hilt, the blade driven into the floor in front of the knees. */
function planted(t: Record<P, V>): Record<P, V> {
  const handR = { x: t.hips.x + 0.02, y: 0.58, z: t.hips.z + 0.5 };
  const sx = Math.sign(t.hipR.x - t.hipL.x) || 1;
  return { ...t, handR, handL: add(handR, -sx * 0.02, 0.09, -0.02),
    elbowR: add(t.shoulderR, sx * 0.08, -0.2, 0.16), elbowL: add(t.shoulderL, -sx * 0.08, -0.18, 0.16) };
}

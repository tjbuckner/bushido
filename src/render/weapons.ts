import type { WeaponLook } from './puppet';
import { KATANA } from '../sim/data/katana';
import { NINJATO } from '../sim/data/ninjato';
import { v3 } from '../sim/types';

// Weapon models. Each is built along the 'weapon' bone: origin = right hand, +y = toward the
// tip/business end, so the grip extends into -y. Guard poses are fighter-local hand position +
// pointing direction per stance. Sizes in metres. Colours are placeholders for the art pass.

const STEEL = '#c9ced6', IRON = '#2c2c30', WRAP = '#1f2433', WOOD = '#6e4a2a', BRASS = '#b08d3c';

export const KATANA_LOOK: WeaponLook = {
  id: 'katana', name: 'Katana', twoHanded: KATANA.twoHanded, offHand: KATANA.offHand,
  guard: KATANA.guard, // the sim weapon is the source of truth
  build(d) {
    d.box('weapon', [0.03, 0.27, 0.035], [0, -0.12, 0], WRAP);            // tsuka (handle)
    d.cyl('weapon', 0.012, 0.085, 0.085, [0, 0.03, 0], IRON, 8);          // tsuba (guard)
    d.box('weapon', [0.016, 0.03, 0.036], [0, 0.05, 0], BRASS);           // habaki (collar)
    d.box('weapon', [0.022, 0.71, 0.038], [0, 0.42, 0], STEEL);           // blade (thicker than real, so it reads at 240p)
    d.box('weapon', [0.022, 0.06, 0.026], [0, 0.79, 0.006], STEEL, [0.35, 0, 0]); // kissaki (tip)
  },
};

/** The ninja's straight short sword (the Blender model carries its own; this is the primitive fallback). */
export const NINJATO_LOOK: WeaponLook = {
  id: 'ninjato', name: 'Ninjatō', twoHanded: NINJATO.twoHanded, offHand: NINJATO.offHand,
  guard: NINJATO.guard,
  build(d) {
    d.box('weapon', [0.03, 0.24, 0.035], [0, -0.11, 0], WRAP);
    d.box('weapon', [0.085, 0.014, 0.085], [0, 0.026, 0], IRON);          // square tsuba
    d.box('weapon', [0.022, NINJATO.bladeLength, 0.036], [0, 0.05 + NINJATO.bladeLength / 2, 0], STEEL);
  },
};

export const NAGINATA_LOOK: WeaponLook = {
  id: 'naginata', name: 'Naginata', twoHanded: true, offHand: 0.5,
  guard: {
    high: { hand: v3(0.1, 1.35, 0.18), dir: v3(0, 0.9, 0.45) },
    mid:  { hand: v3(0.08, 1.05, 0.3), dir: v3(0, 0.2, 1) },
    low:  { hand: v3(0.1, 0.95, 0.3), dir: v3(0, -0.35, 1) },
  },
  build(d) {
    d.cyl('weapon', 1.7, 0.04, 0.04, [0, -0.2, 0], '#2a1714', 6);       // lacquered shaft
    d.cyl('weapon', 0.05, 0.05, 0.05, [0, 0.66, 0], BRASS, 6);            // collar
    d.box('weapon', [0.022, 0.5, 0.06], [0, 0.93, 0.01], STEEL, [0.08, 0, 0]); // curved blade
    d.cyl('weapon', 0.06, 0.045, 0.045, [0, -1.05, 0], IRON, 6);          // butt cap
  },
};

export const KANABO_LOOK: WeaponLook = {
  id: 'kanabo', name: 'Kanabō', twoHanded: true, offHand: 0.15,
  guard: {
    high: { hand: v3(0.16, 1.4, 0.06), dir: v3(0.1, 0.5, -0.85) },  // resting on the shoulder
    mid:  { hand: v3(0.08, 1.05, 0.3), dir: v3(0, 0.75, 0.65) },
    low:  { hand: v3(0.12, 0.86, 0.28), dir: v3(0, -0.5, 1) },      // dragging the head forward
  },
  build(d) {
    d.cyl('weapon', 0.32, 0.045, 0.045, [0, -0.12, 0], '#7a1f1f', 6);     // wrapped handle
    d.cyl('weapon', 0.95, 0.14, 0.07, [0, 0.5, 0], IRON, 8);              // octagonal iron club
    for (let i = 0; i < 5; i++) {                                         // studs
      const y = 0.25 + i * 0.16, r = 0.04 + i * 0.012;
      d.box('weapon', [0.03, 0.03, 0.03], [r, y, 0], '#55555c');
      d.box('weapon', [0.03, 0.03, 0.03], [-r, y + 0.08, 0], '#55555c');
      d.box('weapon', [0.03, 0.03, 0.03], [0, y + 0.04, r], '#55555c');
    }
  },
};

export const REVOLVER_LOOK: WeaponLook = {
  id: 'revolver', name: 'Revolver', twoHanded: false, offHand: 0,
  guard: {
    high: { hand: v3(0.2, 1.42, 0.45), dir: v3(0, 0, 1) },          // aimed at head height
    mid:  { hand: v3(0.2, 1.08, 0.32), dir: v3(0, 0, 1) },          // fired from the hip
    low:  { hand: v3(0.24, 0.98, 0.12), dir: v3(0, -1, 0.15) },     // pointed at the ground
  },
  build(d) {
    d.cyl('weapon', 0.2, 0.022, 0.022, [0, 0.11, 0.03], IRON, 6);         // barrel
    d.cyl('weapon', 0.06, 0.05, 0.05, [0, 0.02, 0.03], '#4a4a50', 6);     // cylinder
    d.box('weapon', [0.03, 0.05, 0.1], [0, -0.03, -0.02], WOOD, [-0.5, 0, 0]); // grip
  },
};

export const CANE_SWORD_LOOK: WeaponLook = {
  id: 'cane', name: 'Cane sword', twoHanded: false, offHand: 0,
  guard: {
    high: { hand: v3(0.15, 1.3, 0.14), dir: v3(0.1, -0.3, -0.95) }, // reverse grip, blade along the arm
    mid:  { hand: v3(0.18, 1.05, 0.16), dir: v3(0, -0.55, -0.85) },
    low:  { hand: v3(0.2, 0.95, 0.3), dir: v3(0, -1, 0.25) },       // tapping the ground like a cane
  },
  build(d) {
    d.cyl('weapon', 0.2, 0.032, 0.032, [0, -0.07, 0], '#8b6a43', 6);      // handle
    d.cyl('weapon', 0.7, 0.026, 0.022, [0, 0.38, 0], '#a7855a', 6);       // "cane" (the scabbard)
  },
};

/** Kashima Yuki (Lady Snowblood): a straight blade hidden in a parasol's handle. The canopy is in her left hand. */
export const PARASOL_SWORD_LOOK: WeaponLook = {
  id: 'parasol', name: 'Parasol sword', twoHanded: false, offHand: 0,
  guard: {
    high: { hand: v3(0.12, 1.55, 0.25), dir: v3(0, 0.3, 1) },
    mid:  { hand: v3(0.15, 1.12, 0.35), dir: v3(0, 0.15, 1) },
    low:  { hand: v3(0.18, 0.95, 0.3), dir: v3(0.1, -0.45, 1) },
  },
  offGuard: {                                                   // parasol held out as a shield
    high: v3(-0.12, 1.45, 0.32),
    mid:  v3(-0.15, 1.25, 0.34),
    low:  v3(-0.18, 1.05, 0.32),
  },
  build(d) {
    d.cyl('weapon', 0.2, 0.03, 0.03, [0, -0.07, 0], '#a8834f', 6);        // bamboo handle
    d.box('weapon', [0.018, 0.58, 0.03], [0, 0.32, 0], STEEL);            // straight blade
  },
};

/** Washizu Taketoki: a tall asymmetric yumi, gripped a third of the way up. Arrows are drawn in the left hand. */
export const YUMI_LOOK: WeaponLook = {
  id: 'yumi', name: 'Yumi (longbow)', twoHanded: false, offHand: 0,
  guard: {
    high: { hand: v3(0.12, 1.42, 0.38), dir: v3(0, 1, 0.12) },
    mid:  { hand: v3(0.14, 1.15, 0.38), dir: v3(0, 1, 0.05) },
    low:  { hand: v3(0.16, 0.95, 0.3), dir: v3(0.1, 1, 0.45) },
  },
  offGuard: { high: v3(-0.02, 1.42, 0.2), mid: v3(-0.04, 1.2, 0.22), low: v3(-0.06, 1.0, 0.2) },
  build(d) {
    const BOW = '#2a1c14';
    // Upper limb (long) and lower limb (short), each bent slightly forward like a drawn yumi.
    d.box('weapon', [0.025, 0.55, 0.03], [0, 0.3, 0.03], BOW, [0.1, 0, 0]);
    d.box('weapon', [0.025, 0.5, 0.03], [0, 0.82, 0.07], BOW, [-0.05, 0, 0]);
    d.box('weapon', [0.025, 0.42, 0.03], [0, 1.27, 0.03], BOW, [-0.25, 0, 0]);
    d.box('weapon', [0.025, 0.4, 0.03], [0, -0.22, 0.03], BOW, [-0.15, 0, 0]);
    d.box('weapon', [0.025, 0.3, 0.03], [0, -0.55, 0.0], BOW, [0.3, 0, 0]);
    d.box('weapon', [0.035, 0.1, 0.04], [0, 0, 0.02], '#c9b48a');                // grip wrap
    d.box('weapon', [0.005, 2.1, 0.005], [0, 0.38, -0.07], '#d8d2c0');          // string
  },
};

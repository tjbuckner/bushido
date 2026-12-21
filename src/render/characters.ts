import type { CharacterLook, Costume, Dresser } from './puppet';
import { LIMB } from '../sim/skeleton';
import { CANE_SWORD_LOOK, KANABO_LOOK, KATANA_LOOK, NAGINATA_LOOK, REVOLVER_LOOK } from './weapons';

// Candidate roster, first pass. Historical figures are fair game; film characters get original
// names and are archetype homages (no actor likenesses). All shapes are primitive placeholders.
// Every character has 2-3 costumes so mirror matches stay readable.

interface BodyColors {
  skin: string; top: string; sleeve: string; forearm?: string; hand?: string;
  legs: string; shin?: string; feet: string; sash?: string;
}

/** The common body: torso, neck, head with eyes, arms with sleeves, legs, feet. */
function body(d: Dresser, c: BodyColors, opts: { bigSleeves?: boolean; closedEyes?: boolean; tallFeet?: boolean; hakama?: boolean } = {}): void {
  d.box('torso', [0.34, 0.4, 0.21], [0, 0.32, 0], c.top);
  d.box('torso', [0.3, 0.16, 0.19], [0, 0.07, 0], c.top);
  if (c.sash) d.box('torso', [0.33, 0.07, 0.22], [0, 0.07, 0], c.sash);
  d.cyl('torso', 0.08, 0.075, 0.085, [0, 0.56, 0], c.skin, 5);
  d.ball('head', [0.19, 0.23, 0.21], [0, 0.0, 0.01], c.skin);
  if (opts.closedEyes) {
    for (const x of [-0.045, 0.045]) d.box('head', [0.045, 0.006, 0.01], [x, 0.01, 0.105], '#3a2a22');
  } else {
    for (const x of [-0.042, 0.042]) d.box('head', [0.032, 0.014, 0.01], [x, 0.015, 0.104], '#111111');
  }
  d.box('head', [0.03, 0.045, 0.03], [0, -0.015, 0.11], c.skin);                 // nose
  for (const s of ['L', 'R'] as const) {
    d.limb(`upperArm${s}`, LIMB.upperArm, 0.1, 0.085, c.sleeve);
    if (opts.bigSleeves) d.box(`upperArm${s}`, [0.17, 0.26, 0.13], [0, 0.15, -0.01], c.sleeve);
    d.limb(`foreArm${s}`, LIMB.foreArm, 0.08, 0.065, c.forearm ?? c.skin);
    d.box(`foreArm${s}`, [0.055, 0.08, 0.07], [0, LIMB.foreArm + 0.02, 0], c.hand ?? c.skin);
    if (opts.hakama) {
      // Split, flared trouser legs that follow the knees (a stiff skirt lets legs poke through).
      d.limb(`thigh${s}`, LIMB.thigh, 0.21, 0.25, c.legs, 6);
      d.limb(`shin${s}`, LIMB.shin, 0.26, 0.33, c.legs, 6);
    } else {
      d.limb(`thigh${s}`, LIMB.thigh, 0.14, 0.11, c.legs);
      d.limb(`shin${s}`, LIMB.shin, 0.105, 0.08, c.shin ?? c.legs);
    }
    d.box(`foot${s}`, [0.09, opts.tallFeet ? 0.09 : 0.05, 0.21], [0, -0.04, 0.05], c.feet);
  }
}

/** Skirt / robe hanging from the hips. */
function skirt(d: Dresser, color: string, length: number, top = 0.38, bottom = 0.6): void {
  d.cyl('pelvis', length, top, bottom, [0, -length / 2 + 0.03, 0], color, 6);
}

const WRAP_DARK = '#1f2433';
const col = (c: Costume, k: string) => c.colors[k] ?? '#ff00ff';

// The head bone sits at the head's centre (see skeleton.ts), so head parts are offset from there.

export const MUSASHI: CharacterLook = {
  id: 'musashi', name: 'Miyamoto Musashi', title: 'The Wandering Sword Saint',
  blurb: 'Unkempt, unbeaten ronin. The all-rounder: balanced reach and speed, the best parry ' +
    'timing, and a short sword at his hip he can throw without losing his katana.',
  scale: 1.0, weapon: KATANA_LOOK,
  costumes: [
    { name: 'Wanderer', colors: { top: '#6b5a45', legs: '#45444c', sash: '#2a221c', feet: '#8a7550', hair: '#17130f' }, flags: { hakama: true } },
    { name: 'The Bodyguard', colors: { top: '#56606b', legs: '#56606b', sash: '#262626', feet: '#7d6a48', hair: '#1c1a18', crest: '#e8e2d0' }, flags: { robe: true, crest: true } },
    { name: 'The Wild Farmer', colors: { top: '#a39070', legs: '#c4936a', sash: '#6d5a3a', feet: '#7d6a48', hair: '#120f0c', band: '#c8b27a' }, flags: { bareLegs: true, band: true } },
  ],
  dress(d, c) {
    const f = c.flags ?? {};
    const hair = col(c, 'hair'), skin = '#c4936a';
    body(d, { skin, top: col(c, 'top'), sleeve: col(c, 'top'), legs: f.bareLegs ? skin : col(c, 'legs'), shin: f.robe ? skin : undefined, feet: col(c, 'feet'), sash: col(c, 'sash') },
      { bigSleeves: !f.bareLegs, hakama: !!f.hakama });
    if (f.hakama) skirt(d, col(c, 'legs'), 0.3, 0.38, 0.5);
    if (f.robe) skirt(d, col(c, 'top'), 0.62, 0.38, 0.52);                        // knee-length kimono, no hakama
    if (f.bareLegs) skirt(d, col(c, 'top'), 0.3, 0.37, 0.46);                     // ragged short kimono
    if (f.crest) for (const z of [0.108, -0.108]) d.box('torso', [0.06, 0.06, 0.005], [0.1, 0.42, z], col(c, 'crest'));
    d.ball('head', [0.24, 0.17, 0.25], [0, 0.08, -0.02], hair, 2);                // wild hair
    d.ball('head', [0.22, 0.14, 0.12], [0, 0.0, -0.09], hair, 2);                 // back of head
    d.cyl('head', 0.1, 0.035, 0.05, [0, 0.18, -0.06], hair, 5, [-0.7, 0, 0]);    // loose topknot
    d.box('head', [0.15, 0.06, 0.05], [0, -0.085, 0.085], '#4d3b2c');            // stubble
    for (const x of [-0.045, 0.045]) d.box('head', [0.05, 0.016, 0.02], [x, 0.04, 0.1], hair, [0, 0, x > 0 ? -0.25 : 0.25]); // scowl
    if (f.band) d.cyl('head', 0.03, 0.225, 0.225, [0, 0.06, 0.005], col(c, 'band'), 7);        // rope headband
    d.box('pelvis', [0.035, 0.75, 0.04], [-0.22, 0.02, 0.02], '#1a1a1a', [1.25, 0, 0.2]);    // katana scabbard
    d.box('pelvis', [0.032, 0.5, 0.036], [-0.2, 0.06, 0.08], '#2b1d14', [1.15, 0, 0.15]);    // wakizashi
    d.box('pelvis', [0.03, 0.12, 0.035], [-0.2, 0.08, 0.34], WRAP_DARK, [1.15, 0, 0.15]);    // its handle
  },
};

export const TOMOE: CharacterLook = {
  id: 'tomoe', name: 'Tomoe Gozen', title: 'The Warrior of Kiso',
  blurb: 'Armoured onna-musha with a naginata. Longest reach in the roster and sweeping low ' +
    'cuts; the whole game is keeping you at the end of her blade, because up close she\'s exposed.',
  scale: 0.97, weapon: NAGINATA_LOOK,
  costumes: [
    { name: 'Crimson', colors: { armor: '#8c1c1c', trim: '#c9a144', cloth: '#d9d2c3' } },
    { name: 'Indigo', colors: { armor: '#23305a', trim: '#b8b8c0', cloth: '#3b3b44' } },
  ],
  dress(d, c) {
    const red = col(c, 'armor'), gold = col(c, 'trim'), cloth = col(c, 'cloth'), hair = '#121014';
    body(d, { skin: '#d8a982', top: red, sleeve: cloth, forearm: '#2a2a2e', hand: '#2a2a2e', legs: cloth, feet: '#3a2a1e' }, { hakama: true });
    skirt(d, cloth, 0.3, 0.36, 0.48);
    d.box('torso', [0.38, 0.36, 0.25], [0, 0.32, 0], red);                       // dō (breastplate)
    d.box('torso', [0.39, 0.025, 0.26], [0, 0.2, 0], gold);                      // trim
    d.box('torso', [0.39, 0.025, 0.26], [0, 0.42, 0], gold);
    // kusazuri (armoured skirt plates): two in front, one behind, one each side
    d.box('pelvis', [0.17, 0.22, 0.03], [-0.1, -0.12, 0.13], red, [-0.15, 0, 0]);
    d.box('pelvis', [0.17, 0.22, 0.03], [0.1, -0.12, 0.13], red, [-0.15, 0, 0]);
    d.box('pelvis', [0.2, 0.22, 0.03], [0, -0.12, -0.13], red, [0.15, 0, 0]);
    d.box('pelvis', [0.17, 0.22, 0.03], [-0.2, -0.12, 0], red, [0, Math.PI / 2, 0]);
    d.box('pelvis', [0.17, 0.22, 0.03], [0.2, -0.12, 0], red, [0, Math.PI / 2, 0]);
    for (const s of ['L', 'R'] as const) d.box(`upperArm${s}`, [0.15, 0.2, 0.05], [s === 'L' ? -0.06 : 0.06, 0.16, 0], red, [0, 1.57, 0]); // sode
    d.box('head', [0.2, 0.42, 0.07], [0, -0.15, -0.11], hair);                   // long hair down the back
    d.ball('head', [0.21, 0.13, 0.22], [0, 0.09, -0.01], hair, 2);
    d.cyl('head', 0.035, 0.215, 0.215, [0, 0.065, 0.005], '#efece4', 8);         // hachimaki headband
    d.box('head', [0.04, 0.16, 0.012], [0.03, 0.0, -0.12], '#efece4', [0.3, 0, 0.2]); // its tails
  },
};

export const BENKEI: CharacterLook = {
  id: 'benkei', name: 'Musashibō Benkei', title: 'The Warrior Monk',
  blurb: 'Giant sōhei who took a sword from 999 duellists. Slow, unparryable iron club, and ' +
    'legend says he died standing: once per round he survives a killing blow for one last swing.',
  scale: 1.13, weapon: KANABO_LOOK,
  costumes: [
    { name: 'Mountain Monk', colors: { robe: '#1c1b21', cowl: '#e6e1d5', kesa: '#9a5b22' } },
    { name: 'Temple Guard', colors: { robe: '#4a2f1f', cowl: '#2a2a30', kesa: '#c9a144' } },
  ],
  dress(d, c) {
    const robe = col(c, 'robe'), cowl = col(c, 'cowl');
    body(d, { skin: '#b5835b', top: robe, sleeve: robe, legs: robe, shin: '#d6d0c2', feet: '#5a4128', sash: '#3a3236' }, { bigSleeves: true, tallFeet: true, hakama: true });
    skirt(d, robe, 0.4, 0.42, 0.56);
    d.box('torso', [0.09, 0.5, 0.23], [0.06, 0.3, 0.005], col(c, 'kesa'), [0, 0, 0.55]); // kesa (stole)
    d.ball('head', [0.27, 0.3, 0.26], [0, 0.0, -0.035], cowl, 3);                 // cowl
    d.box('head', [0.24, 0.05, 0.08], [0, 0.075, 0.075], cowl);                   // cowl brow
    d.box('head', [0.13, 0.07, 0.05], [0, -0.085, 0.09], '#2b1f17');             // beard
    for (const x of [-0.045, 0.045]) d.box('head', [0.055, 0.022, 0.02], [x, 0.035, 0.1], '#1a1410'); // heavy brows
    for (let i = 0; i < 9; i++) {                                                 // prayer beads
      const a = (i / 8) * Math.PI;
      d.ball('torso', [0.05, 0.05, 0.05], [Math.cos(a) * 0.16, 0.5 - Math.sin(a) * 0.17, 0.12], '#5a3b24', 2);
    }
  },
};

export const WANDERER: CharacterLook = {
  id: 'wanderer', name: 'The Blind Wanderer', title: 'Name TBD',
  blurb: 'A blind masseur with a cane that is secretly a sword. His player sees the fight only ' +
    'through sound; in exchange he has the fastest draw in the game and a counter stance that ' +
    'catches anything that enters his reach.',
  scale: 0.95, weapon: CANE_SWORD_LOOK,
  costumes: [
    { name: 'Road-worn', colors: { robe: '#4b586a', wrap: '#d4cdb9' } },
    { name: 'Gambler\'s Den', colors: { robe: '#6a3d34', wrap: '#2c2c2c' } },
  ],
  dress(d, c) {
    const robe = col(c, 'robe');
    body(d, { skin: '#c49871', top: robe, sleeve: robe, legs: robe, shin: col(c, 'wrap'), feet: '#9c8a5c', sash: '#262626' }, { closedEyes: true });
    skirt(d, robe, 0.42, 0.37, 0.48);
    d.ball('head', [0.195, 0.12, 0.215], [0, 0.075, 0.005], '#a88160', 2);       // shaved scalp
  },
};

export const OUTLAW: CharacterLook = {
  id: 'outlaw', name: 'The Outlaw', title: 'Name TBD',
  blurb: 'A gunslinger a long way from home. Six bullets per round and no reload, each one ' +
    'parryable; when the gun is empty he throws it and fights with a knife.',
  scale: 1.0, weapon: REVOLVER_LOOK,
  costumes: [
    { name: 'Dust', colors: { coat: '#8a6b47', hat: '#4e3a29', scarf: '#9e2a2b', pants: '#3b4a63' } },
    { name: 'Midnight', colors: { coat: '#2a2a2e', hat: '#151515', scarf: '#c9c2b0', pants: '#4a3a2a' } },
  ],
  dress(d, c) {
    const coat = col(c, 'coat'), hat = col(c, 'hat');
    body(d, { skin: '#d0a07b', top: '#d8c9a8', sleeve: coat, forearm: coat, hand: '#5a3d26', legs: col(c, 'pants'), feet: '#3a2a1e' }, {});
    d.box('torso', [0.36, 0.42, 0.23], [0, 0.31, -0.005], coat);                   // duster
    d.box('torso', [0.12, 0.38, 0.02], [0, 0.31, 0.11], '#d8c9a8');                // open shirt front
    d.cyl('pelvis', 0.62, 0.4, 0.52, [0, -0.26, -0.02], coat, 6);                   // coat tails
    for (const s of ['L', 'R'] as const) d.box(`shin${s}`, [0.12, 0.24, 0.12], [0, 0.12, 0], '#3a2a1e'); // boots
    d.box('torso', [0.2, 0.07, 0.19], [0, 0.5, 0.02], col(c, 'scarf'));            // bandana
    d.cyl('head', 0.02, 0.5, 0.5, [0, 0.105, 0.01], hat, 10);                      // hat brim
    d.cyl('head', 0.13, 0.19, 0.23, [0, 0.17, 0], hat, 8);                         // crown
    d.box('head', [0.15, 0.06, 0.05], [0, -0.085, 0.085], '#6d5038');              // stubble
    d.box('pelvis', [0.08, 0.17, 0.05], [0.22, -0.06, 0], '#5a3d26');              // holster
  },
};

export const ROSTER: CharacterLook[] = [MUSASHI, TOMOE, BENKEI, WANDERER, OUTLAW];

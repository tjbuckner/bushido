import type { CharacterLook, Costume, Dresser } from './puppet';
import { LIMB } from '../sim/skeleton';
import { CANE_SWORD_LOOK, KANABO_LOOK, KATANA_LOOK, NAGINATA_LOOK, NINJATO_LOOK, PARASOL_SWORD_LOOK, REVOLVER_LOOK, YUMI_LOOK } from './weapons';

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
  models: { 0: 'models/musashi-0.glb', 1: 'models/musashi-1.glb' },   // 1: Wild Youth, player 2 in mirror matches
  // Measured on the built atlas (logs/facepx.ts luminance map): a wrapped half face, x 0 = centre line.
  faces: { 0: { region: [0, 36, 64, 112], eye: [12, 55, 32, 61], iris: 20, brow: [0, 52, 13, 56], mouth: [0, 94, 12, 99], skin: [20, 72], shade: [4, 101],
    erase: [[35, 48, 46, 57]], painted: [0, 26, 106, 118] } },   // the side view's eye, which doubled the front one in profile
  // (costume 1 shares the face corner: see facesFor below)
  // Headband tails, from the knot at the back of the head (head-local, x0.86 head scale).
  ribbons: { 0: [-1, 1].map((s) => ({ bone: 'head' as const, anchor: [s * 0.012, 0.066, -0.116] as [number, number, number], color: '#e6e0d2', length: 0.28, width: 0.05, side: s })) },
  costumes: [
    { name: 'Duelist', colors: { top: '#6b5a45', legs: '#45444c', sash: '#2a221c', feet: '#8a7550', hair: '#17130f' }, flags: { hakama: true } },
    { name: 'Wild Youth', colors: { top: '#4e4237', legs: '#4e4237', sash: '#161514', feet: '#8a7550', hair: '#141110' }, flags: { robe: true } },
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

// Homage to Kurosawa's nameless ronin (Yojimbo, Sanjuro). Built model: art/blender/characters.py yojimbo.
export const YOJIMBO: CharacterLook = {
  id: 'yojimbo', name: 'Sanjūrō', title: 'The Bodyguard',
  blurb: 'A nameless ronin who sells his sword to both sides and lets them ruin each other. ' +
    'Katana and short sword like Musashi; he fights from the scabbard and draws when it counts.',
  scale: 1.0, weapon: KATANA_LOOK,
  models: { 0: 'models/yojimbo-0.glb', 1: 'models/yojimbo-1.glb' },   // 1: navy kimono, player 2 in mirror matches
  // Measured on the built atlas (npx tsx logs/facepx.ts yojimbo-0): the projected front face ends near x 36.
  // Brows slant down to the nose (rows 42-47), the eye sits at rows 49-55, the mouth under the moustache.
  faces: { 0: { region: [0, 36, 40, 116], eye: [8, 49, 26, 55], iris: 19, brow: [0, 44, 15, 48], mouth: [0, 83, 19, 87], skin: [6, 66], shade: [5, 90],
    painted: [0, 36, 38, 116] } },
  costumes: [
    { name: 'Charcoal', colors: { top: '#2b2d33', legs: '#8e948a', sash: '#1c1d22', feet: '#a87b56', hair: '#141110', crest: '#e4dfd2' }, flags: { hakama: true, crest: true } },
    { name: 'Navy', colors: { top: '#262c3e', legs: '#8e948a', sash: '#1c1d22', feet: '#a87b56', hair: '#141110', crest: '#e4dfd2' }, flags: { hakama: true, crest: true } },
  ],
  dress: (d, c) => MUSASHI.dress(d, c),
};

// Homage to Fūma Kotarō, leader of the Fūma ninja (historical caricature). Built model: art/blender/characters.py ninja.
// Masked: no painted face to animate (expressions stay off).
export const NINJA: CharacterLook = {
  id: 'ninja', name: 'Fūma Kotarō', title: 'The Wind Demon of Sagami',
  blurb: 'Leader of the Fūma shinobi. A short straight blade: less reach than a katana, but every cut ' +
    'comes out faster and he is quick on his feet. Kunai at the hip, thrown first.',
  scale: 0.98, weapon: NINJATO_LOOK,
  models: { 0: 'models/ninja-0.glb', 1: 'models/ninja-1.glb' },   // 1: ash grey, player 2 in mirror matches
  costumes: [
    { name: 'Shadow', colors: { top: '#262830', legs: '#262830', sash: '#7a1a1c', feet: '#18181c', hair: '#1b1c22' }, flags: {} },
    { name: 'Ash', colors: { top: '#5d5f64', legs: '#5d5f64', sash: '#2c3a66', feet: '#2a2a2e', hair: '#46484e' }, flags: {} },
  ],
  dress(d, c) {
    body(d, { skin: col(c, 'hair'), top: col(c, 'top'), sleeve: col(c, 'top'), legs: col(c, 'legs'), feet: col(c, 'feet'), sash: col(c, 'sash') }, { bigSleeves: false, hakama: false });
    d.ball('head', [0.23, 0.24, 0.25], [0, 0.03, -0.01], col(c, 'hair'), 2);                // hood
    d.box('head', [0.16, 0.035, 0.03], [0, 0.03, 0.11], '#b07e42');                          // eye slit
    d.box('torso', [0.035, 0.6, 0.04], [0, 0.35, -0.16], '#141414', [0, 0, 0.9]);           // scabbard on the back
  },
};

export const TOMOE: CharacterLook = {
  id: 'tomoe', name: 'Tomoe Gozen', title: 'The Warrior of Kiso',
  blurb: 'Armoured onna-musha with a naginata. Longest reach in the roster and sweeping low ' +
    'cuts; the whole game is keeping you at the end of her blade, because up close she\'s exposed.',
  scale: 0.97, weapon: NAGINATA_LOOK,
  costumes: [
    { name: 'Crimson', colors: { armor: '#8c1c1c', trim: '#c9a144', cloth: '#d9d2c3' } },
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
  id: 'wanderer', name: 'Zatoichi', title: 'The Blind Swordsman',
  blurb: 'A blind masseur with a cane that is secretly a sword. His player sees the fight only ' +
    'through sound; in exchange he has the fastest draw in the game and a counter stance that ' +
    'catches anything that enters his reach.',
  scale: 0.95, weapon: CANE_SWORD_LOOK,
  costumes: [
    { name: 'Road-worn', colors: { robe: '#4b586a', wrap: '#d4cdb9' } },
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

/** A family crest (mon): a ring, simple enough to read at 240p. */
function crest(d: Dresser, at: [number, number, number], color: string): void {
  d.cyl('torso', 0.005, 0.07, 0.07, at, color, 10, [Math.PI / 2, 0, 0]);
}

export const EXILE: CharacterLook = {
  id: 'exile', name: 'Ogami Ittō', title: 'Lone Wolf, with his son Daigorō in a cart of weapons',
  blurb: 'A disgraced executioner on the road with his son. Slow while pushing the cart, but he can ' +
    'park it and draw a different weapon from it mid-round (spear, short blade...), and the boy ' +
    'tosses things at enemies on a cooldown.',
  scale: 1.02, weapon: KATANA_LOOK,
  costumes: [
    { name: 'Road Hat', colors: { top: '#2f3a34', legs: '#2b2b2b', mon: '#d6cfb8', hat: '#c4a868', cart: '#4a3424' }, flags: { kasa: true } },
  ],
  dress(d, c) {
    const f = c.flags ?? {};
    const hair = '#141210', top = col(c, 'top');
    body(d, { skin: '#c39268', top, sleeve: top, legs: col(c, 'legs'), feet: '#8a7550', sash: '#56505a' }, { bigSleeves: true, hakama: true });
    skirt(d, col(c, 'legs'), 0.3, 0.38, 0.5);
    crest(d, [0.09, 0.42, 0.108], col(c, 'mon'));
    crest(d, [0, 0.4, -0.108], col(c, 'mon'));
    d.ball('head', [0.21, 0.13, 0.23], [0, 0.07, -0.02], hair, 2);                // tied-back hair
    d.cyl('head', 0.09, 0.04, 0.04, [0, 0.12, -0.12], hair, 5, [1.1, 0, 0]);      // topknot
    for (const x of [-0.045, 0.045]) d.box('head', [0.05, 0.014, 0.02], [x, 0.04, 0.1], hair);   // level brows
    if (f.kasa) d.cyl('head', 0.14, 0.04, 0.6, [0, 0.13, 0], col(c, 'hat'), 10);  // straw travelling hat
    // The cart, parked behind him: a wooden box on two big wheels, the boy inside, a spear in the rack.
    const cart = col(c, 'cart');
    d.box('root', [0.5, 0.42, 0.7], [-0.55, 0.62, -0.75], cart);
    d.box('root', [0.52, 0.04, 0.72], [-0.55, 0.85, -0.75], '#2e2018');
    for (const x of [-0.82, -0.28]) d.cyl('root', 0.05, 0.62, 0.62, [x, 0.31, -0.78], '#2e2018', 10, [0, 0, Math.PI / 2]);
    for (const x of [-0.72, -0.38]) d.box('root', [0.03, 0.03, 0.5], [x, 0.95, -0.22], '#2e2018', [-0.6, 0, 0]);   // handles
    d.ball('root', [0.15, 0.16, 0.15], [-0.55, 1.0, -0.8], '#c9986c');               // the boy
    d.ball('root', [0.15, 0.08, 0.15], [-0.55, 1.07, -0.82], '#141210', 2);
    d.box('root', [0.2, 0.18, 0.14], [-0.55, 0.9, -0.8], '#8a2f2a');
    d.cyl('root', 1.5, 0.025, 0.025, [-0.35, 1.1, -0.95], '#3a2a1e', 6, [0.25, 0, 0]);   // spear in the rack
    d.box('root', [0.015, 0.2, 0.04], [-0.35, 1.85, -0.77], '#c9ced6', [0.25, 0, 0]);
  },
};

export const SNOW: CharacterLook = {
  id: 'snow', name: 'Kashima Yuki', title: 'Lady Snowblood · born in prison to take revenge',
  blurb: 'Pale, calm and fast. Her parasol hides a straight blade: the open canopy in her left ' +
    'hand blocks thrown weapons and bullets, and she can snap it shut to stab with both.',
  scale: 0.94, weapon: PARASOL_SWORD_LOOK,
  costumes: [
    { name: 'Winter White', colors: { kimono: '#dedad2', obi: '#2b2633', collar: '#9e1b25', canopy: '#a3202b', rib: '#e8e2d0' } },
  ],
  dress(d, c) {
    const kimono = col(c, 'kimono'), hair = '#0f0d10';
    body(d, { skin: '#e2c2a6', top: kimono, sleeve: kimono, legs: kimono, feet: '#2a2026', sash: col(c, 'obi') }, { bigSleeves: true });
    skirt(d, kimono, 0.86, 0.34, 0.42);                                              // long, narrow kimono
    d.box('torso', [0.36, 0.14, 0.23], [0, 0.12, 0], col(c, 'obi'));                // wide obi
    d.box('torso', [0.12, 0.2, 0.02], [0, 0.44, 0.108], col(c, 'collar'));
    d.ball('head', [0.2, 0.14, 0.22], [0, 0.08, -0.01], hair, 2);
    d.ball('head', [0.14, 0.12, 0.12], [0, 0.12, -0.13], hair, 2);                   // bun
    d.box('head', [0.2, 0.012, 0.012], [0, 0.14, -0.13], '#c9a144', [0, 0, 0.3]);   // hairpin
    // Parasol in the left hand: shaft, then a canopy opening away from her like a shield.
    d.cyl('foreArmL', 0.5, 0.02, 0.02, [0, LIMB.foreArm + 0.2, 0], '#a8834f', 6);
    d.cyl('foreArmL', 0.26, 0.04, 0.95, [0, LIMB.foreArm + 0.36, 0], col(c, 'canopy'), 12);
    d.cyl('foreArmL', 0.02, 0.96, 0.96, [0, LIMB.foreArm + 0.24, 0], col(c, 'rib'), 12);
  },
};

export const WARLORD: CharacterLook = {
  id: 'warlord', name: 'Washizu Taketoki', title: 'Lord of Spider\'s Web Castle · undone by prophecy',
  blurb: 'Armoured lord with a longbow. Deadly at range and slow up close; he has to keep you ' +
    'out of reach. His second costume wears the arrows of his own archers.',
  scale: 1.06, weapon: YUMI_LOOK,
  costumes: [
    { name: 'Black Lacquer', colors: { armor: '#1e1d22', lace: '#6b1d24', trim: '#b08d3c', under: '#3a3530' } },
  ],
  dress(d, c) {
    const f = c.flags ?? {};
    const armor = col(c, 'armor'), lace = col(c, 'lace'), trim = col(c, 'trim');
    body(d, { skin: '#b9875f', top: armor, sleeve: col(c, 'under'), forearm: armor, hand: '#3a2a20', legs: col(c, 'under'), feet: '#2a1c14' }, { hakama: true });
    skirt(d, col(c, 'under'), 0.3, 0.4, 0.52);
    d.box('torso', [0.4, 0.4, 0.26], [0, 0.31, 0], armor);                         // dō
    for (const y of [0.18, 0.27, 0.36, 0.45]) d.box('torso', [0.41, 0.02, 0.27], [0, y, 0], lace);   // lacing rows
    for (const [x, z] of [[-0.11, 0.14], [0.11, 0.14], [0, -0.14]] as const) d.box('pelvis', [0.2, 0.26, 0.03], [x, -0.14, z], armor); // tassets
    for (const s of ['L', 'R'] as const) d.box(`upperArm${s}`, [0.18, 0.22, 0.05], [s === 'L' ? -0.07 : 0.07, 0.15, 0], armor, [0, 1.57, 0]);
    d.box('head', [0.15, 0.08, 0.05], [0, -0.075, 0.085], '#1a1410');               // beard
    for (const x of [-0.045, 0.045]) d.box('head', [0.06, 0.025, 0.02], [x, 0.04, 0.1], '#1a1410', [0, 0, x > 0 ? -0.3 : 0.3]); // fierce brows
    d.ball('head', [0.25, 0.16, 0.26], [0, 0.1, -0.01], armor, 3);                  // kabuto bowl
    d.cyl('head', 0.12, 0.26, 0.4, [0, 0.0, -0.04], armor, 8);                      // neck guard
    d.box('head', [0.03, 0.22, 0.015], [-0.07, 0.24, 0.12], trim, [0, 0, 0.45]);    // crest horns
    d.box('head', [0.03, 0.22, 0.015], [0.07, 0.24, 0.12], trim, [0, 0, -0.45]);
    d.box('torso', [0.14, 0.42, 0.1], [0.08, 0.38, -0.16], '#3a2a1e', [0, 0, -0.2]); // quiver
    for (const x of [0.04, 0.08, 0.12]) d.box('torso', [0.012, 0.25, 0.012], [x, 0.66, -0.16], '#d8d2c0', [0, 0, -0.2]);
    if (f.arrows) {                                                                 // the famous ending
      for (const [y, z, rx, ry] of [[0.3, 0.13, 1.2, 0.3], [0.42, 0.13, 1.4, -0.4], [0.2, 0.13, 1.0, 0.1], [0.35, -0.13, -1.3, 0.2], [0.5, 0.13, 1.6, 0.6]] as const) {
        d.box('torso', [0.012, 0.6, 0.012], [0, y, z + Math.sign(z) * 0.2], '#d8d2c0', [rx, ry, 0]);
      }
    }
  },
};

/** The starting five, then the bench. */
export const STARTERS: CharacterLook[] = [MUSASHI, EXILE, SNOW, WARLORD, OUTLAW];
export const ROSTER: CharacterLook[] = [...STARTERS, YOJIMBO, NINJA, TOMOE, BENKEI, WANDERER];


import { KATANA } from '../src/sim/data/katana';
import { FISTS } from '../src/sim/data/fists';
import { CATCH } from '../src/sim/rules';
import { createDuel, createWorld, stepWorld } from '../src/sim/world';
import type { World } from '../src/sim/world';
import { NO_INTENT } from '../src/sim/types';
import type { Intent, MoveDef } from '../src/sim/types';
import { DEFAULT_RULES, DODGE_FRAMES } from '../src/sim/rules';
import { bodyParts } from '../src/sim/combat';
import { hashWorld } from '../src/sim/snapshot';
import { STAGE_HAZARDS } from '../src/sim/data/stages';
import { fallerAt, gustAt } from '../src/sim/hazards';

let failures = 0;
export function check(name: string, ok: boolean): void {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
}

const press = (m: MoveDef): Intent =>
  ({ ...NO_INTENT, attackNormal: m.kind === 'normal', attackReverse: m.kind === 'reverse' });

function outcome(w: World, i: number): string {
  const f = w.fighters[i]!;
  if (f.state.t === 'dead') return 'KILL';
  return (Object.entries(f.wounds).find(([, v]) => v > 0) ?? [])[0] ?? '-';
}

/**
 * Fighter `atk` swings `move` at a standing defender `d` metres away.
 * dir = +1: attacker on the left facing right; -1: mirrored. defDodge: defender dodges on tick 0.
 */
function sweep(move: MoveDef, d: number, atk: 0 | 1, dir: 1 | -1, defDodge = false): string {
  const def = 1 - atk;
  const w = createDuel(KATANA, KATANA);
  w.fighters[atk]!.pos.x = 0;
  w.fighters[def]!.pos.x = d * dir;
  w.fighters[atk]!.stance = move.stance;
  for (let t = 0; t < 90; t++) {
    const intents: Intent[] = [NO_INTENT, NO_INTENT];
    if (t === 0) intents[atk] = press(move);
    if (t === 0 && defDodge) intents[def] = { ...NO_INTENT, dodge: true };
    stepWorld(w, intents);
  }
  return outcome(w, def);
}

// 1) Sweep: for each move and spacing, does a swing land, and where?
const DISTS = Array.from({ length: 11 }, (_, i) => (7 + i) / 10); // 0.7 .. 1.7
console.log('move                   dist:outcome');
let indexSym = true, mirrorSym = true;
for (const move of KATANA.moves) {
  const row = DISTS.map((d) => {
    const r = sweep(move, d, 0, 1);
    if (sweep(move, d, 1, 1) !== r) indexSym = false;
    if (sweep(move, d, 0, -1) !== r) mirrorSym = false;
    return `${d.toFixed(1)}:${r}`;
  });
  console.log(move.id.padEnd(22), row.join('  '));
}
check('same result whichever fighter index attacks', indexSym);
check('same result facing left or right', mirrorSym);

// 2) Dodge: same sweep, but the defender steps into the background as the swing starts.
console.log('\nvs a dodging defender:');
for (const move of KATANA.moves) {
  console.log(move.id.padEnd(22), DISTS.map((d) => `${d.toFixed(1)}:${sweep(move, d, 0, 1, true)}`).join('  '));
}

// 3) Clashes: both swing from 1.4 m apart; P1 presses 2 ticks after P0.
console.log('\nclash table, rows = P0 move, cols = P1 move, P1 presses 2 ticks later');
console.log('C = clash (P = perfect defense), K = someone killed, h = non-fatal hit, . = nothing');
const ids = KATANA.moves.map((m) => m.id.replace('katana.', ''));
console.log(''.padEnd(13), ids.map((s) => s.padEnd(12)).join(''));
let clashes = 0;
for (const m0 of KATANA.moves) {
  const cells = KATANA.moves.map((m1) => {
    const w = createDuel(KATANA, KATANA);
    w.fighters[0]!.pos.x = 0;
    w.fighters[1]!.pos.x = 1.4;
    w.fighters[0]!.stance = m0.stance;
    w.fighters[1]!.stance = m1.stance;
    let tag = '';
    for (let t = 0; t < 90; t++) {
      stepWorld(w, [t === 0 ? press(m0) : NO_INTENT, t === 2 ? press(m1) : NO_INTENT]);
      for (const e of w.events) if (e.type === 'clash') tag += e.perfect ? 'P' : 'C';
    }
    const dead = w.fighters.some((f) => f.state.t === 'dead');
    const hurt = w.fighters.some((f) => Object.values(f.wounds).some((v) => v > 0));
    if (tag) clashes++;
    return tag + (dead ? 'K' : hurt ? 'h' : tag ? '' : '.');
  });
  console.log(m0.id.replace('katana.', '').padEnd(13), cells.map((c) => c.padEnd(12)).join(''));
}
check('blades can clash (swept blade-vs-blade works)', clashes > 0);

// 4) Movement basics.
{
  const w = createDuel(KATANA, KATANA, 10);
  stepWorld(w, [{ ...NO_INTENT, jump: true }, NO_INTENT]);
  let peak = 0, landed = -1;
  for (let t = 1; t < 120 && landed < 0; t++) {
    stepWorld(w, [NO_INTENT, NO_INTENT]);
    peak = Math.max(peak, w.fighters[0]!.pos.y);
    if (w.fighters[0]!.pos.y === 0) landed = t;
  }
  console.log(`\njump: peak ${peak.toFixed(2)} m, airborne ${landed} ticks`);
  check('jump goes up and lands', peak > 0.5 && landed > 0);

  const d = createDuel(KATANA, KATANA, 10);
  stepWorld(d, [{ ...NO_INTENT, dodge: true }, NO_INTENT]);
  let maxZ = 0;
  let recovering = false;
  for (let t = 0; t < DODGE_FRAMES + d.rules.dodgeRecovery + 2; t++) {
    stepWorld(d, [NO_INTENT, NO_INTENT]);
    maxZ = Math.max(maxZ, d.fighters[0]!.pos.z);
    if (t === DODGE_FRAMES + 1) recovering = d.fighters[0]!.state.t === 'dodge' && d.fighters[0]!.pos.z === 0;
  }
  check('dodge steps out of the plane and returns', maxZ > 0.5 && d.fighters[0]!.pos.z === 0 && d.fighters[0]!.state.t === 'idle');
  check('a dodge ends with a short recovery on the line', recovering);

  // Knockback: two simultaneous cuts trade wounds; each wound pushes its victim back the same amount.
  {
    const cut = { ...NO_INTENT, attackNormal: true };
    const gap = (knockback: boolean) => {
      const w = createDuel(KATANA, KATANA, 1.3);
      w.rules = { ...w.rules, knockback };
      let clashed = false;
      for (let t = 0; t < 60; t++) { stepWorld(w, t === 0 ? [cut, cut] : [NO_INTENT, NO_INTENT]); clashed ||= w.events.some((e) => e.type === 'clash'); }
      const [a, b] = w.fighters;
      return { clashed, gap: b!.pos.x - a!.pos.x, mid: a!.pos.x + b!.pos.x };
    };
    const on = gap(true), off = gap(false);
    console.log(`knockback: gap after clash ${on.gap.toFixed(3)} m vs ${off.gap.toFixed(3)} m without; centre ${on.mid} vs ${off.mid}; clashed ${on.clashed}`);
    check('trading wounds pushes both fighters apart, symmetrically', on.gap > off.gap + 0.2 && Math.abs(on.mid - off.mid) < 1e-9);
  }

  // Disarmed: fists don't wound; standing over your sword and pressing catch picks it up.
  {
    const w = createDuel(KATANA, KATANA, 0.9);
    const f = w.fighters[0]!;
    f.disarmed = true; f.weapon = FISTS;
    w.drops = [{ weapon: KATANA, owner: 0, x: f.pos.x + 0.2, z: 0 }];
    const ev: string[] = [];
    for (let t = 0; t < 40; t++) { stepWorld(w, [t === 0 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT, NO_INTENT]); for (const e of w.events) ev.push(e.type === 'hit' ? (e.blunt ? 'punch' : 'cut') : e.type); }
    const foe = w.fighters[1]!;
    check('a disarmed jab lands as a punch: no wound, no kill', ev.includes('punch') && !ev.includes('cut') && foe.state.t !== 'dead' && Object.values(foe.wounds).every((v) => v === 0));
    f.pos.x = w.drops[0]!.x; f.state = { t: 'idle' };
    for (let t = 0; t < 40; t++) stepWorld(w, [t === 0 ? { ...NO_INTENT, catch: true } : NO_INTENT, NO_INTENT]);
    check('pressing catch over your dropped sword picks it up', !f.disarmed && f.weapon === KATANA && w.drops.length === 0);
  }

  // Throws (the throw button; Catch + Back under the old rule): the wakizashi first, then the katana itself.
  {
    type Def = { stance?: 'high' | 'mid' | 'low'; act?: Intent; at?: number };
    const throwAt = (thrower: 0 | 1, stance: 'high' | 'mid' | 'low', def: Def = {}, gap = 4, setup?: (w: World) => void, press?: (facing: number) => Intent) => {
      const w = createDuel(KATANA, KATANA, gap);
      setup?.(w);
      const a = w.fighters[thrower]!, d = w.fighters[1 - thrower]!;
      a.stance = stance; d.stance = def.stance ?? 'mid';
      const ev: string[] = [];
      for (let t = 0; t < 120; t++) {
        const it: Intent[] = [NO_INTENT, NO_INTENT];
        if (t === 0) it[thrower] = press ? press(a.facing) : { ...NO_INTENT, throw: true };
        if (def.act && t === (def.at ?? 0)) it[1 - thrower] = def.act;
        stepWorld(w, it);
        for (const e of w.events) ev.push(e.type === 'deflect' ? (e.caught ? 'caught' : 'deflect') : e.type);
      }
      return { w, a, d, ev, dead: d.state.t === 'dead' };
    };
    const head = throwAt(0, 'high');
    check('a wakizashi thrown at the head kills; the thrower keeps the katana', head.dead && head.a.weapon === KATANA && !head.a.sidearm && head.ev.includes('throw'));
    const mirrored = throwAt(1, 'high');
    check('throws: same result from either side', mirrored.dead && !mirrored.a.sidearm && mirrored.w.tick === head.w.tick);
    const guarded = throwAt(0, 'high', { stance: 'high' });
    check('a guard at the throw\'s height bats it aside', !guarded.dead && guarded.ev.includes('deflect') && Object.values(guarded.d.wounds).every((v) => v === 0));
    const catchAt = (stance: 'high' | 'mid') => {
      for (let at = 8; at <= 30; at++) { const r = throwAt(0, 'mid', { stance, act: { ...NO_INTENT, catch: true }, at }); if (r.ev.includes('caught')) return at; }
      return -1;
    };
    check('a catch at the throw\'s height snatches it (a timed read)', catchAt('high') < 0 && catchAt('mid') > 0);
    let dodged = false;
    for (let at = 8; at <= 26 && !dodged; at++) { const r = throwAt(0, 'mid', { act: { ...NO_INTENT, dodge: true }, at }); dodged = !r.dead && !r.ev.includes('hit') && r.ev.includes('land'); }
    check('a timed dodge lets a throw fly past', dodged);
    const second = throwAt(0, 'mid', { stance: 'mid' }, 4, (w) => { w.fighters[0]!.sidearm = false; });
    check('without the wakizashi the katana is thrown: disarmed, and it lands as a drop', second.a.disarmed && second.a.weapon === FISTS && second.w.drops.length === 1 && second.ev.includes('deflect'));
    const off = throwAt(0, 'high', {}, 4, (w) => { w.rules = { ...w.rules, throws: false }; });
    check('throws off: the throw button does nothing', !off.dead && off.a.sidearm && !off.ev.includes('throw'));
    const backCatch = (f: number): Intent => ({ ...NO_INTENT, catch: true, moveX: -f });
    const plain = throwAt(0, 'high', {}, 4, undefined, backCatch);
    check('throw button rule: Catch + Back is a catch, not a throw', plain.a.sidearm && !plain.ev.includes('throw'));
    const old = throwAt(0, 'high', {}, 4, (w) => { w.rules = { ...w.rules, throwButton: false }; }, backCatch);
    check('old rule (older replays): Catch + Back still throws', !old.a.sidearm && old.ev.includes('throw'));
    const both = (sa: 'high' | 'mid' | 'low', sb: 'high' | 'mid' | 'low', clash = true) => {
      const w = createDuel(KATANA, KATANA, 4);
      w.rules = { ...w.rules, throwClash: clash };
      w.fighters[0]!.stance = sa; w.fighters[1]!.stance = sb;
      for (let t = 0; t < 120; t++) stepWorld(w, t === 0 ? w.fighters.map(() => ({ ...NO_INTENT, throw: true })) : [NO_INTENT, NO_INTENT]);
      return w.fighters.filter((f) => f.state.t === 'dead').length;
    };
    check('blade meets blade: same-height throws clash in the air, nobody dies', both('mid', 'mid') === 0 && both('high', 'high') === 0);
    check('blade meets blade: different heights pass, both throwers die; off = same height passes too', both('high', 'low') === 2 && both('mid', 'mid', false) === 2);
  }

  // Stance flick (Nidhogg): blades crossed, change stance, their sword flies.
  {
    const flick = (who: number[], stances: ['high' | 'mid' | 'low', 'high' | 'mid' | 'low'] = ['mid', 'mid'], on = true) => {
      const w = createDuel(KATANA, KATANA, 1.6);
      w.rules = { ...w.rules, stanceFlick: on };
      w.fighters[0]!.stance = stances[0]; w.fighters[1]!.stance = stances[1];
      let flicks = 0;
      for (let t = 0; t < 30; t++) {
        stepWorld(w, [0, 1].map((i) => (t === 2 && who.includes(i) ? { ...NO_INTENT, moveY: 1 } : NO_INTENT)));
        flicks += w.events.filter((e) => e.type === 'disarm' && e.flick !== undefined).length;
      }
      return { w, flicks };
    };
    const a = flick([0]), b = flick([1]);
    check('flick: crossed blades + a stance change disarm the other fighter, sword lands behind them',
      a.flicks === 1 && a.w.fighters[1]!.disarmed && !a.w.fighters[0]!.disarmed && a.w.drops[0]!.x > a.w.fighters[1]!.pos.x);
    check('flick: same from the other side', b.flicks === 1 && b.w.fighters[0]!.disarmed && b.w.drops[0]!.x < b.w.fighters[0]!.pos.x);
    check('flick: both at once cancel; uncrossed stances or the rule off do nothing',
      flick([0, 1]).flicks === 0 && flick([0], ['high', 'mid']).flicks === 0 && flick([0], ['mid', 'mid'], false).flicks === 0);
  }

  // HP-bar mode (Ruleset.hpMode): a kill takes HP to 0, not one head/body wound.
  {
    const killers = KATANA.moves.filter((mv) => mv.stance === 'high' || mv.stance === 'mid');
    const swingAt = (rules: typeof DEFAULT_RULES, swings: number) => {
      for (const mv of killers) for (let d = 0.8; d <= 1.6; d += 0.1) {
        const w = createDuel(KATANA, KATANA, 3, rules);
        w.fighters[0]!.pos.x = 0; w.fighters[1]!.pos.x = d; w.fighters[0]!.stance = mv.stance;
        let hits = 0, dmg = 0;
        for (let t = 0; t < 90 * swings; t++) {
          stepWorld(w, [t % 90 === 0 ? press(mv) : NO_INTENT, NO_INTENT]);
          for (const e of w.events) if (e.type === 'hit') { hits++; dmg += e.damage ?? 0; }
          w.fighters[1]!.pos.x = d; w.fighters[0]!.pos.x = 0;
        }
        const torsoOrHead = w.fighters[1]!.wounds.head + w.fighters[1]!.wounds.torso >= 2;
        if (hits === swings && torsoOrHead) return { w, hits, dmg };
      }
      return null;
    };
    const bb = swingAt(DEFAULT_RULES, 1), hp1 = swingAt({ ...DEFAULT_RULES, hpMode: true }, 1);
    check('HP mode: off, a clean head/body cut kills', !!bb && bb.w.fighters[1]!.state.t === 'dead');
    check('HP mode: on, the same cut costs HP and they live', !!hp1 && hp1.w.fighters[1]!.state.t !== 'dead' && hp1.dmg > 0 && hp1.w.fighters[1]!.hp === 100 - hp1.dmg);
    const w = createDuel(KATANA, KATANA, 3, { ...DEFAULT_RULES, hpMode: true });
    check('HP mode: hit points are hashed (online desync check)', (() => { const a = hashWorld(w); w.fighters[0]!.hp = 50; return hashWorld(w) !== a; })());
  }

  // Dive kick and slide (Ruleset.diveKick / slide).
  {
    // Fighter 0 jumps at t=0 and presses Down + cut at t=8; fighter 1 does def(t).
    const kick = (gap: number, def: (t: number) => Intent = () => NO_INTENT, rules = DEFAULT_RULES) => {
      const w = createDuel(KATANA, KATANA, gap, rules);
      const ev: string[] = []; let land = -1, idleAt = -1;
      for (let t = 0; t < 110; t++) {
        stepWorld(w, [t === 0 ? { ...NO_INTENT, jump: true } : t >= 8 && t < 11 ? { ...NO_INTENT, moveY: -1, attackNormal: t === 8 } : NO_INTENT, def(t)]);
        for (const e of w.events) ev.push(e.type === 'kick' && e.caught ? 'caught' : e.type);
        const s = w.fighters[0]!.state;
        if (land < 0 && s.t === 'kick' && s.land === 0) land = t;
        if (land >= 0 && idleAt < 0 && s.t === 'idle') idleAt = t;
      }
      return { w, ev, recovery: idleAt - land };
    };
    const hit = kick(2);
    check('dive kick: knocks down, never kills', hit.ev.includes('kick') && hit.w.fighters.every((f) => f.state.t !== 'dead') && !hit.ev.includes('hit'));
    const miss = kick(4);
    check('dive kick: a whiff lands with a long recovery', !miss.ev.includes('kick') && miss.recovery >= 30);
    const caught = kick(2, (t) => (t === 12 ? { ...NO_INTENT, catch: true } : NO_INTENT));
    check('dive kick: a live catch takes the leg (kicker goes down)', caught.ev.includes('caught') && !caught.ev.includes('kick'));
    const cut = kick(2, (t) => (t === 2 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT));
    check('dive kick: a cut in its live frames beats it', !cut.ev.includes('kick') && cut.ev.includes('hit'));
    const off = kick(2, () => NO_INTENT, { ...DEFAULT_RULES, diveKick: false });
    check('dive kick: rule off = a jumping cut, no kick', !off.ev.includes('kick'));

    // Slide: sprint (double tap) and Down at t=12 toward a fighter who cuts at the given stance.
    const slide = (st: 'high' | 'mid' | 'low', on = true) => {
      const w = createDuel(KATANA, KATANA, 3, { ...DEFAULT_RULES, slide: on }); w.fighters[1]!.stance = st;
      const ev: string[] = []; let low = 9;
      for (let t = 0; t < 90; t++) {
        const a = t === 0 || (t >= 3 && t < 12) ? { ...NO_INTENT, moveX: 1 } : t === 12 ? { ...NO_INTENT, moveX: 1, moveY: -1 } : NO_INTENT;
        stepWorld(w, [a, t === 18 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT]);
        for (const e of w.events) ev.push(e.type);
        const f = w.fighters[0]!;
        if (f.state.t === 'slide' && f.state.frame === 12) low = Math.max(...bodyParts(f).map((p) => Math.max(p.cap.a.y, p.cap.b.y) + p.cap.r));
      }
      return { w, ev, low };
    };
    const sh = slide('high'), sm = slide('mid'), sl = slide('low');
    check('slide: under high and mid cuts, ends crouched at low', !sh.ev.includes('hit') && !sm.ev.includes('hit') && sh.low < 1 && sh.w.fighters[0]!.crouching && sh.w.fighters[0]!.stance === 'low');
    check('slide: a low cut still hits it', sl.ev.includes('hit'));
    check('slide: rule off = just a stance change', slide('high', false).w.fighters[0]!.pos.x < sh.w.fighters[0]!.pos.x - 1);
  }

  // Stage hazards (Ruleset.hazards).
  {
    const shoveAtEdge = (stage: string, side: 1 | -1, on = true) => {
      const w = createDuel(KATANA, KATANA, 4);
      w.stage = STAGE_HAZARDS[stage]; w.rules = { ...w.rules, hazards: on };
      const edge = side > 0 ? w.bounds.max : w.bounds.min;
      const [s0, s1] = side > 0 ? [0, 1] : [1, 0];
      const shover = w.fighters[s0]!, target = w.fighters[s1]!;
      target.pos.x = edge - side * 0.3; shover.pos.x = edge - side * 1.1;
      shover.facing = side; target.facing = (-side) as 1 | -1;
      const ev: string[] = [];
      for (let t = 0; t < 80; t++) {
        stepWorld(w, [0, 1].map((i) => (i === s0 && t === 0 ? { ...NO_INTENT, catch: true, moveX: side } : NO_INTENT)));
        for (const e of w.events) ev.push(e.type === 'hazard' ? e.kind : e.type);
      }
      return { w, target, ev };
    };
    const r = shoveAtEdge('snow', 1), l = shoveAtEdge('snow', -1);
    check('snow bridge: shoved off either end is a ring-out kill', r.target.state.t === 'dead' && r.ev.includes('ringout') && l.target.state.t === 'dead' && l.ev.includes('ringout'));
    {
      const w = createDuel(KATANA, KATANA, 4, { ...DEFAULT_RULES, hazards: true }); w.stage = STAGE_HAZARDS.snow;
      for (let t = 0; t < 240; t++) stepWorld(w, [NO_INTENT, { ...NO_INTENT, moveX: 1 }]);
      check('snow bridge: you can\'t walk off the end', w.fighters[1]!.state.t !== 'dead' && w.fighters[1]!.pos.x === w.bounds.max);
    }
    const wall = shoveAtEdge('dojo', 1);
    check('dojo: knocked into the wall stuns longer, no kill', wall.ev.includes('wall') && wall.target.state.t !== 'dead');
    const off = shoveAtEdge('snow', 1, false);
    check('hazards off: no ring-out', off.target.state.t !== 'dead' && !off.ev.includes('ringout'));
    {
      const w = createDuel(KATANA, KATANA, 4, { ...DEFAULT_RULES, hazards: true }); w.stage = STAGE_HAZARDS.grass;
      let blow = -1;
      for (let t = 0; t < 2000 && blow < 0; t++) if (gustAt(w.stage!, t)?.phase === 'blow') blow = t;
      for (let t = 0; t < blow; t++) stepWorld(w, [NO_INTENT, NO_INTENT]);
      const x0 = w.fighters.map((f) => f.pos.x);
      for (let t = 0; t < 20; t++) stepWorld(w, [NO_INTENT, NO_INTENT]);
      const d = w.fighters.map((f, i) => f.pos.x - x0[i]!);
      check('windswept hill: a gust pushes both fighters the same way, the same distance', blow > 0 && Math.abs(d[0]!) > 0.2 && Math.abs(d[0]! - d[1]!) < 1e-9);
    }
    {
      const hz = STAGE_HAZARDS.bamboo!;
      const run = (dodge: boolean) => {
        const w = createDuel(KATANA, KATANA, 4, { ...DEFAULT_RULES, hazards: true }); w.stage = hz;
        let impact = -1;
        for (let t = 0; t < 3000 && impact < 0; t++) if (fallerAt(hz, t, w.bounds)?.impact) impact = t;
        const x = fallerAt(hz, impact, w.bounds)!.x;
        let downed = false;
        for (let t = 0; t <= impact; t++) {
          w.fighters[0]!.pos.x = x; w.fighters[1]!.pos.x = x + 3;
          stepWorld(w, [t === impact - 6 && dodge ? { ...NO_INTENT, dodge: true } : NO_INTENT, NO_INTENT]);
          downed ||= w.fighters[0]!.state.t === 'stagger' && !!(w.fighters[0]!.state as { down?: boolean }).down;
        }
        return downed;
      };
      check('bamboo grove: a falling stalk knocks you down; a sidestep avoids it', run(false) && !run(true));
    }
  }

  // Sprint: double-tap forward runs even when close; a single press walks.
  {
    const dist = (taps: boolean) => {
      const w = createDuel(KATANA, KATANA, 4);
      const f = w.fighters[0]!, x0 = f.pos.x;
      for (let t = 0; t < 30; t++) {
        const fwd = taps ? !(t === 2 || t === 3) : true;   // release for two ticks = a second tap
        stepWorld(w, [{ ...NO_INTENT, moveX: fwd ? 1 : 0 }, NO_INTENT]);
      }
      return f.pos.x - x0;
    };
    const walk = dist(false), run = dist(true);
    console.log(`sprint: 30 ticks walking ${walk.toFixed(2)} m, double-tap ${run.toFixed(2)} m`);
    check('double-tap forward sprints', run > walk * 1.4);
  }

  // Back-step: double-tap back while engaged hops away faster than walking back.
  {
    const dist = (taps: boolean) => {
      const w = createDuel(KATANA, KATANA, 2);
      const f = w.fighters[0]!, x0 = f.pos.x;
      for (let t = 0; t < 20; t++) {
        const back = taps ? !(t === 2 || t === 3) : true;
        stepWorld(w, [{ ...NO_INTENT, moveX: back ? -1 : 0 }, NO_INTENT]);
      }
      return { d: x0 - f.pos.x, st: f.state.t };
    };
    const walk = dist(false), hop = dist(true);
    console.log(`back-step: 20 ticks walking back ${walk.d.toFixed(2)} m, double-tap ${hop.d.toFixed(2)} m`);
    check('double-tap back back-steps (faster than walking back)', hop.d > walk.d * 1.35 && walk.st === 'idle');
  }

  // Catch / shove triangle (cut > shove > catch > cut).
  {
    const cut = KATANA.moves.find((m) => m.stance === 'mid' && m.kind === 'normal')!;
    // Fighter 0 cuts; fighter 1 presses catch `catchAt` ticks later, holding stance `st`.
    const duel = (catchAt: number, st: 'mid' | 'high') => {
      const w = createDuel(KATANA, KATANA, 1.3);
      w.fighters[1]!.stance = st;
      const ev: string[] = [];
      for (let t = 0; t < 70; t++) {
        stepWorld(w, [t === 0 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT, t === catchAt ? { ...NO_INTENT, catch: true } : NO_INTENT]);
        for (const e of w.events) ev.push(e.type === 'catch' ? (e.critical ? 'critical' : 'deflect') : e.type);
      }
      return { w, ev };
    };
    // Find when the cut would land, then catch just before it (critical) and well before it (deflect).
    const probe = duel(999, 'mid');
    let landT = -1;
    { const w = createDuel(KATANA, KATANA, 1.3); for (let t = 0; t < 70 && landT < 0; t++) { stepWorld(w, [t === 0 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT, NO_INTENT]); if (w.events.some((e) => e.type === 'hit')) landT = t; } }
    const late = duel(landT - CATCH.startup - 1, 'mid');
    const early = duel(landT - CATCH.startup - CATCH.active + 2, 'mid');
    const wrong = duel(landT - CATCH.startup - 1, 'high');
    console.log(`catch: cut lands at tick ${landT}; late ${late.ev.join(',')}; early ${early.ev.join(',')}; wrong height ${wrong.ev.join(',')}`);
    check('uncaught cut lands', probe.ev.includes('hit') && landT > 0);
    check('a late catch at the right height is a lethal riposte', late.ev.includes('critical') && late.w.fighters[0]!.state.t === 'dead' && late.w.fighters[1]!.state.t !== 'dead');
    check('an early catch deflects (attacker staggered, nobody dies)', early.ev.includes('deflect') && early.w.fighters.every((f) => f.state.t !== 'dead'));
    check('a catch at the wrong height gets you cut', !wrong.ev.includes('critical') && !wrong.ev.includes('deflect') && wrong.ev.includes('hit'));

    // Shove beats catch: fighter 1 catches, fighter 0 shoves (catch + forward) from close range.
    const w = createDuel(KATANA, KATANA, 0.8);
    const ev: string[] = [];
    for (let t = 0; t < 30; t++) {
      stepWorld(w, [t === 2 ? { ...NO_INTENT, catch: true, moveX: 1 } : NO_INTENT, t === 0 ? { ...NO_INTENT, catch: true } : NO_INTENT]);
      for (const e of w.events) ev.push(e.type);
    }
    const s1 = w.fighters[1]!.state;
    check('a shove knocks down a catching opponent', ev.includes('shove') && s1.t === 'stagger' && !!s1.down);
    // Cut beats shove: fighter 1 is already swinging when the shove would land.
    const w2 = createDuel(KATANA, KATANA, 0.8);
    const ev2: string[] = [];
    for (let t = 0; t < 40; t++) {
      stepWorld(w2, [t === 4 ? { ...NO_INTENT, catch: true, moveX: 1 } : NO_INTENT, t === 0 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT]);
      for (const e of w2.events) ev2.push(e.type);
    }
    check('a cut already coming beats a shove', !ev2.includes('shove'));
  }

  // Perfect dodge: dodge just before a cut that would have landed; the attacker freezes.
  {
    const w = createDuel(KATANA, KATANA, 1.3);
    const cut = KATANA.moves.find((m) => m.stance === 'mid' && m.kind === 'normal')!;
    let evaded = false, frozen = 0;
    for (let t = 0; t < 60; t++) {
      const ia = t === 0 ? { ...NO_INTENT, attackNormal: true } : NO_INTENT;
      const ib = t === cut.startup - 6 ? { ...NO_INTENT, dodge: true } : NO_INTENT;
      stepWorld(w, [ia, ib]);
      if (w.events.some((e) => e.type === 'evade' && e.defender === 1)) { evaded = true; frozen = w.fighters[0]!.hitstop; }
    }
    console.log(`perfect dodge: evaded ${evaded}, attacker frozen ${frozen} frames`);
    check('a last-moment dodge through a cut is a perfect dodge', evaded && frozen > 10 && w.fighters[1]!.state.t !== 'dead');
  }

  // Stance: up/down presses walk through low < mid < high; down at low crouches.
  const s = createDuel(KATANA, KATANA, 10);
  const seq = [1, 0, 1, 0, -1, 0, -1, 0, -1, 0, -1, 0, 1, 0];
  const seen: string[] = [];
  for (const y of seq) {
    stepWorld(s, [{ ...NO_INTENT, moveY: y }, NO_INTENT]);
    if (y !== 0) seen.push(s.fighters[0]!.stance + (s.fighters[0]!.crouching ? '+c' : ''));
  }
  check(`stance presses: ${seen.join(' ')}`, seen.join(' ') === 'high high mid low low+c low+c low');

  // Facing: far apart you face where you run; close up you face the enemy even when backing off.
  const f = createDuel(KATANA, KATANA, 10);
  stepWorld(f, [{ ...NO_INTENT, moveX: -1 }, NO_INTENT]);
  const farFacing = f.fighters[0]!.facing;
  f.fighters[0]!.pos.x = 0; f.fighters[1]!.pos.x = 2;
  stepWorld(f, [{ ...NO_INTENT, moveX: -1 }, NO_INTENT]);
  check('facing: run direction when far, enemy when close', farFacing === -1 && f.fighters[0]!.facing === 1);

  // Input buffer: an attack pressed a few frames before recovery ends still comes out.
  const b = createDuel(KATANA, KATANA, 10);
  const mv = KATANA.moves.find((m) => m.stance === 'mid' && m.kind === 'normal')!;
  const total = mv.startup + mv.active + mv.recovery;
  stepWorld(b, [{ ...NO_INTENT, attackNormal: true }, NO_INTENT]);
  for (let t = 1; t < total + 2; t++) {
    stepWorld(b, [{ ...NO_INTENT, attackNormal: t === total - 3 }, NO_INTENT]);
  }
  check('buffered attack fires after recovery', b.fighters[0]!.state.t === 'attack');
}

// 5) Teams: a swing passes through an ally standing in front, and hits the enemy behind.
{
  const mv = KATANA.moves.find((m) => m.stance === 'mid' && m.kind === 'normal')!;
  const w = createWorld([
    { weapon: KATANA, team: 0, x: 0, facing: 1 },
    { weapon: KATANA, team: 0, x: 0.9, facing: 1 },
    { weapon: KATANA, team: 1, x: 1.2, facing: -1 },
  ]);
  for (let t = 0; t < 60; t++) stepWorld(w, [t === 0 ? press(mv) : NO_INTENT, NO_INTENT, NO_INTENT]);
  check('no friendly fire; enemy hit through ally', outcome(w, 1) === '-' && outcome(w, 2) !== '-');
}

// 6) Hitstop: a hit freezes both fighters for a few frames.
{
  const mv = KATANA.moves.find((m) => m.stance === 'mid' && m.kind === 'normal')!;
  const w = createDuel(KATANA, KATANA);
  w.fighters[0]!.pos.x = 0; w.fighters[1]!.pos.x = 1.0;
  let frozen = false;
  for (let t = 0; t < 60; t++) {
    stepWorld(w, [t === 0 ? press(mv) : NO_INTENT, NO_INTENT]);
    if (w.events.some((e) => e.type === 'hit')) frozen = w.fighters.every((f) => f.hitstop > 0);
  }
  check('hit applies hitstop to both fighters', frozen);
}

// 7) Determinism: identical input script twice -> identical state.
function run(): string {
  const w = createDuel(KATANA, KATANA);
  for (let t = 0; t < 400; t++) {
    const a: Intent = { ...NO_INTENT, moveX: t < 40 ? 1 : 0, attackNormal: t === 70 || t === 150, jump: t === 200, dodge: t === 260 };
    const b: Intent = { ...NO_INTENT, moveX: t < 30 ? -1 : 0, attackReverse: t === 80, moveY: t === 100 ? 1 : 0 };
    stepWorld(w, [a, b]);
  }
  return JSON.stringify(w);
}
check('deterministic', run() === run());

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }

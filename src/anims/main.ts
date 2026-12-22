/**
 * Animation gallery (anims.html): every animation the game has, each looping in its own cell, so
 * they can be audited side by side. Drag in a cell to orbit it, wheel to zoom; double-click resets.
 * Sim states are posed straight from the sim (jointsOf), presentation poses from src/render/anim.ts.
 *   Tabs group the clips (?tab=attacks|defense|movement|reactions|ceremony); attacks are a grid of
 *   stance (columns) by cut (rows). Faces animate as in the game (expression.ts).
 *   ?c=musashi  character · ?speed=0.5 · ?ps1=0  no vertex snapping · ?only=dodge  filter by name
 *   ?tune=katana.mid.normal  tweak panel for one move: sliders, frame scrubber, blade path, live
 *   reach (run through the real sim), and Copy for the edited line to paste into src/sim/data.
 */
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { createDuel, stepWorld } from '../sim/world';
import { FaceDriver } from '../render/expression';
import { EXPRESSIONS, type Expression } from '../render/faces';
import { applyFlinch } from '../render/flinch';
import { keyName } from '../game/prompts';
import { P1_KEYS } from '../input/input';
import { NO_INTENT } from '../sim/types';
import { bowPose, idlePose, runPose, victoryPose, walkPose, RUN_STRIDE, STRIDE } from '../render/anim';
import { ROSTER, MUSASHI } from '../render/characters';
import { Puppet, preloadLooks } from '../render/puppet';
import { PS1, flat } from '../render/ps1';
import { createScene } from '../render/setup';
import { jointsOf } from '../sim/combat';
import { KATANA } from '../sim/data/katana';
import { chargePoint, createFighter, type Fighter } from '../sim/fighter';
import { CATCH, CHARGE, DEFAULT_RULES, DODGE_DEPTH, DODGE_FRAMES, PICKUP, SHOVE, BACKSTEP } from '../sim/rules';
import { poseOf, solvePose, type Joints } from '../sim/skeleton';
import type { BladeKey, MoveDef, Stance } from '../sim/types';

const q = new URLSearchParams(location.search);
const look = ROSTER.find((l) => l.id === q.get('c')) ?? MUSASHI;
const speed = Number(q.get('speed') ?? 1);
if (q.get('ps1') === '0') PS1.enabled = false;

/** One looping clip: `len` frames at 60 fps (plus a short idle hold), posed per frame. */
type Group = 'attacks' | 'defense' | 'movement' | 'reactions' | 'ceremony';
const GROUPS: [Group, string][] = [['attacks', 'Attacks 斬'], ['defense', 'Defense 守'], ['movement', 'Movement 歩'], ['reactions', 'Reactions & faces 顔'], ['ceremony', 'Ceremony 礼']];
interface Clip {
  name: string; sub: string; len: number; move?: MoveDef; group: Group;
  pose: (f: Fighter, frame: number) => { j: Joints; x?: number; y?: number; z?: number };
  face?: (frame: number) => Expression | undefined;   // force a face (else the game's FaceDriver picks one)
  talk?: (frame: number) => boolean;                   // mouth flaps (victory shout)
  cam?: { radius: number; ty: number; alpha?: number; beta?: number };
}

const HOLD = 24;                                   // idle frames between loops, so the start reads
const sim = (f: Fighter) => ({ j: jointsOf(f) });
const idleJ = (f: Fighter, stance: Stance, frame: number) => solvePose(idlePose(look.weapon, stance, frame / 60), look.weapon.offHand);
const after = (f: Fighter, frame: number, end: number, stance: Stance) => {
  if (frame < end) return null;
  f.state = { t: 'idle' }; f.stance = stance;
  return { j: idleJ(f, stance, frame) };
};

const clips: Clip[] = [];
for (const m of KATANA.moves) {
  // Lengths are read live, so the tweak panel can change the timings.
  const end = () => m.startup + m.active + m.recovery;
  clips.push({
    name: `${m.stance} ${m.kind}`, move: m, group: 'attacks',
    get sub() { return `${m.name ?? m.id} ${m.kanji ?? ''} · ${m.startup}/${m.active}/${m.recovery}f`; },
    get len() { return end() + HOLD; },
    pose: (f, fr) => after(f, fr, end(), m.stance) ?? (f.stance = m.stance, f.state = { t: 'attack', move: m, frame: fr, startTick: 0, hasHit: false }, sim(f)),
  });
}
const dodgeEnd = DODGE_FRAMES + DEFAULT_RULES.dodgeRecovery;
const dodgeZ = (fr: number) => DODGE_DEPTH * Math.max(0, Math.sin(Math.PI * Math.min(1, fr / DODGE_FRAMES)));
const bsEnd = BACKSTEP.move + BACKSTEP.recovery;
// Distance hopped back by frame fr (the sim's per-frame steps, summed).
const bsX = (fr: number) => { let d = 0; for (let k = 0; k < Math.min(fr, BACKSTEP.move); k++) d += BACKSTEP.dist * (BACKSTEP.move - k) * 2 / (BACKSTEP.move * (BACKSTEP.move + 1)); return d; };
clips.push(
  { group: 'movement', name: 'back-step', sub: `double-tap back · ${BACKSTEP.move}f + ${BACKSTEP.recovery}f recovery · ${BACKSTEP.dist} m`, len: bsEnd + HOLD,
    pose: (f, fr) => { const a = after(f, fr, bsEnd, 'mid'); if (a) return { ...a, x: bsX(BACKSTEP.move) }; f.stance = 'mid'; f.state = { t: 'backstep', frame: fr }; return { ...sim(f), x: bsX(fr) }; } },
  { group: 'defense', name: 'dodge (sidestep)', sub: `${DODGE_FRAMES}f + ${DEFAULT_RULES.dodgeRecovery}f recovery`, len: dodgeEnd + HOLD,
    pose: (f, fr) => after(f, fr, dodgeEnd, 'mid') ?? (f.state = { t: 'dodge', frame: fr }, { ...sim(f), z: dodgeZ(fr) }) },
  { group: 'defense', name: 'perfect dodge', sub: 'evaded: no recovery (attacker freezes in game)', len: DODGE_FRAMES + HOLD,
    pose: (f, fr) => after(f, fr, DODGE_FRAMES, 'mid') ?? (f.state = { t: 'dodge', frame: fr, evaded: true }, { ...sim(f), z: dodgeZ(fr) }) },
);
for (const st of ['high', 'mid', 'low'] as const) {
  const end = CATCH.startup + CATCH.active + CATCH.recovery;
  clips.push({ group: 'defense', name: `catch ${st}`, sub: `parry / perfect defense window · ${CATCH.startup}/${CATCH.active}/${CATCH.recovery}f`, len: end + HOLD,
    pose: (f, fr) => after(f, fr, end, st) ?? (f.stance = st, f.state = { t: 'catch', frame: fr, stance: st }, sim(f)) });
}
const shoveEnd = SHOVE.startup + SHOVE.active + SHOVE.recovery;
clips.push(
  { group: 'defense', name: 'shove', sub: `${SHOVE.startup}/${SHOVE.active}/${SHOVE.recovery}f`, len: shoveEnd + HOLD,
    pose: (f, fr) => after(f, fr, shoveEnd, 'mid') ?? (f.state = { t: 'shove', frame: fr }, sim(f)) },
  { group: 'reactions', name: 'stagger (clash recoil)', sub: 'loser of a clash / blocked', len: 30 + HOLD,
    pose: (f, fr) => after(f, fr, 30, 'mid') ?? (f.state = { t: 'stagger', frame: fr, duration: 30 }, sim(f)) },
  { group: 'reactions', name: 'knockdown', sub: `shoved over · ${SHOVE.knockdown}f`, len: SHOVE.knockdown + HOLD,
    pose: (f, fr) => after(f, fr, SHOVE.knockdown, 'mid') ?? (f.state = { t: 'stagger', frame: fr, duration: SHOVE.knockdown, down: true }, sim(f)) },
  { group: 'movement', name: 'pick up', sub: `grab at ${PICKUP.grab}f of ${PICKUP.total}f`, len: PICKUP.total + HOLD,
    pose: (f, fr) => after(f, fr, PICKUP.total, 'mid') ?? (f.state = { t: 'pickup', frame: fr }, sim(f)) },
  { group: 'movement', name: 'stance change', sub: 'high → mid → low → mid, 8f each (rules.stanceFrames)', len: 4 * 40,
    pose: (f, fr) => {
      const seq: Stance[] = ['mid', 'high', 'mid', 'low', 'mid'];
      const k = Math.floor(fr / 40), u = fr % 40;
      f.state = { t: 'idle' }; f.stanceFrom = seq[k]!; f.stance = seq[k + 1]!;
      f.stanceDur = 8; f.stanceT = Math.max(0, 8 - u);
      return sim(f);
    } },
  { group: 'movement', name: 'jump', sub: 'airborne guard (jump cut: not built yet)', len: 50 + HOLD,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; const u = Math.min(1, fr / 50); return { j: idleJ(f, 'mid', fr), y: 4 * 0.75 * u * (1 - u) }; } },
  { group: 'movement', name: 'idle', sub: 'breathing in guard (presentation)', len: 240,
    pose: (f, fr) => ({ j: idleJ(f, 'mid', fr) }) },
  { group: 'movement', name: 'walk', sub: `${STRIDE} m per cycle at ${KATANA.walkSpeed} m/s (presentation)`, len: 120,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; return { j: solvePose(walkPose(poseOf(f), fr / 60 * KATANA.walkSpeed / STRIDE, 1), look.weapon.offHand) }; } },
  { group: 'movement', name: 'run (charge)', sub: `double-tap forward · stride ${RUN_STRIDE} m`, len: 90,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; return { j: solvePose(runPose(poseOf(f), fr / 60 * 4.5 / RUN_STRIDE, 1), look.weapon.offHand) }; } },
  { group: 'ceremony', name: 'bow (rei)', sub: 'round intro', len: 100,
    pose: (f, fr) => ({ j: solvePose(bowPose(look.weapon, 'mid', Math.min(1, fr / 80)), look.weapon.offHand) }) },
  { group: 'ceremony', name: 'victory (chiburi + sheathe)', sub: 'presentation · 4 s · victory shout', len: 300, talk: (fr) => fr > 20 && fr < 100,
    pose: (f, fr) => ({ j: solvePose(victoryPose(look.weapon, fr / 60), look.weapon.offHand) }) },
);
// Reactions and faces (presentation: what the game shows when these things happen to you).
const midNormal = KATANA.moves.find((m) => m.stance === 'mid' && m.kind === 'normal')!;
const cp = chargePoint(midNormal, DEFAULT_RULES);
const chargeHold = 50, chargeEnd = cp + chargeHold + midNormal.active + midNormal.recovery + (midNormal.startup - cp);
clips.push(
  { group: 'reactions', name: 'cut on the arm', sub: 'flinch + grimace (any non-fatal cut)', len: 70 + HOLD,
    pose: (f, fr) => { f.state = { t: 'idle' }; f.stance = 'mid'; return { j: applyFlinch(idleJ(f, 'mid', fr), fr < 30 ? { zone: 'armL', t: fr / 60, away: -1 } : null) }; },
    face: (fr) => (fr < 42 ? 'grimace' : undefined) },
  { group: 'reactions', name: 'charged cut (kiai)', sub: `hold □: freezes at frame ${cp}, glints at ${CHARGE.full}f, yells until released`, len: chargeEnd + HOLD,
    pose: (f, fr) => {
      const a = after(f, fr, chargeEnd, 'mid'); if (a) return a;
      f.stance = 'mid';
      const held = fr < cp + chargeHold, frame = fr < cp ? fr : held ? cp : fr - chargeHold;
      f.state = { t: 'attack', move: midNormal, frame, startTick: 0, hasHit: false, held, charge: held ? Math.max(0, Math.min(CHARGE.max, fr - cp)) : CHARGE.full };
      return sim(f);
    } },
  { group: 'reactions', name: 'cut caught / dodged', sub: 'shock: your cut was caught, perfect-dodged or turned by Perfect Defense', len: 60 + HOLD,
    pose: (f, fr) => after(f, fr, 40, 'mid') ?? (f.state = { t: 'stagger', frame: fr, duration: 40 }, sim(f)), face: (fr) => (fr < 40 ? 'shock' : undefined) },
  { group: 'reactions', name: 'death', sub: 'eyes shut, jaw slack (the ragdoll falls in game)', len: SHOVE.knockdown + 60,
    pose: (f, fr) => { f.state = { t: 'stagger', frame: Math.min(fr, SHOVE.knockdown - 1), duration: SHOVE.knockdown, down: true }; return sim(f); },
    face: (fr) => (fr < 8 ? 'shock' : 'dead') },
  { group: 'reactions', name: 'faces', sub: 'every expression (faces.ts)', len: EXPRESSIONS.length * 50,
    pose: (f, fr) => ({ j: idleJ(f, 'mid', fr) }), face: (fr) => EXPRESSIONS[Math.floor(fr / 50) % EXPRESSIONS.length], cam: { radius: 0.6, ty: 1.6, alpha: 0.25, beta: 1.5 } },
);
const only = q.get('only');
const tune = q.get('tune');
// Reactions are about the face: frame them from the front three-quarter, chest up.
for (const c of clips) if (c.group === 'reactions' && !c.cam) c.cam = c.name === 'knockdown' || c.name === 'death' ? { radius: 2.6, ty: 1.05, alpha: -0.5, beta: 1.2 } : { radius: 1.3, ty: 1.35, alpha: -0.55, beta: 1.45 };
const shown = tune ? clips.filter((c) => c.move && (c.move.id === tune || c.name === tune)).slice(0, 1)
  : only ? clips.filter((c) => c.name.includes(only)) : clips;
// Attacks read as a table: columns = stance (high, mid, low), rows = □ horizontal then △ vertical.
const STANCE_ORDER: Stance[] = ['high', 'mid', 'low'];
const attackRank = (c: Clip) => (c.move ? (c.move.kind === 'normal' ? 0 : 3) + STANCE_ORDER.indexOf(c.move.stance) : 99);
shown.sort((a, b) => (a.group === 'attacks' && b.group === 'attacks' ? attackRank(a) - attackRank(b) : 0));
let tab: Group = (GROUPS.find(([g]) => g === q.get('tab'))?.[0]) ?? 'attacks';
const filtered = !!(tune || only);

// ------------------------------------------------------------------------------------------

const canvas = document.getElementById('c') as HTMLCanvasElement;
const S = createScene(canvas, '#101012');
const { engine, scene } = S;
S.toggleCrt(false);
scene.fogMode = 0;
await preloadLooks(scene, [look]);

const SPACING = 8;
interface Cell { clip: Clip; f: Fighter; p: Puppet; cam: ArcRotateCamera; frame: number; label: HTMLDivElement; box: HTMLDivElement; face: FaceDriver; floor: ReturnType<typeof MeshBuilder.CreateGround> }
const cells: Cell[] = shown.map((clip, i) => {
  const x = (i % 6) * SPACING, z = Math.floor(i / 6) * SPACING;
  const p = new Puppet(scene, look, look.costumes[0]);
  p.root.position.set(x, 0, z);
  p.root.rotation.y = Math.PI / 2;                // facing +x, like P1 in the game
  const floor = MeshBuilder.CreateGround(`floor${i}`, { width: 3, height: 3 }, scene);
  floor.position.set(x, 0, z); floor.material = flat(scene, '#2a2622');
  // Each cell's camera only sees its own fighter and floor.
  const bit = 1 << (i % 28);
  for (const m of [...p.root.getChildMeshes(), floor]) m.layerMask = bit;
  const cc = clip.cam;
  const cam = new ArcRotateCamera(`cam${i}`, cc?.alpha ?? -Math.PI / 2 - 0.35, cc?.beta ?? 1.45, cc?.radius ?? 3.2, new Vector3(x, cc?.ty ?? 0.8, z), scene);
  cam.layerMask = bit; cam.minZ = 0.05; cam.fov = 0.7;
  const label = document.createElement('div'); label.className = 'label';
  label.innerHTML = `${clip.move ? buttonTag(clip.move) : ''}<b>${clip.name}</b>${clip.move && !tune ? ` <a href="?tune=${clip.move.id}">tune ›</a>` : ''}<br><span>${clip.sub}</span>`;
  const box = document.createElement('div'); box.className = 'cell';
  document.body.append(box, label);
  return { clip, f: createFighter(0, 0, KATANA, 0, 1), p, cam, frame: (i * 7) % clip.len, label, box, face: new FaceDriver(), floor };
});
/** The button that does a move, with its keyboard key: □ J horizontal, △ I vertical. */
function buttonTag(m: MoveDef): string {
  const [g, col, key, what] = m.kind === 'normal' ? ['□', '#e07ab3', P1_KEYS.normal, 'horizontal'] : ['△', '#4fc29a', P1_KEYS.reverse, 'vertical'];
  return `<i class="btn" style="--c:${col}">${g}<small>${keyName(key)}</small></i><em>${what}</em> `;
}
const visible = () => cells.filter((c) => filtered || c.clip.group === tab);
// Tabs, plus column headers on the attacks table.
const tabs = document.getElementById('tabs')!;
const heads = document.getElementById('heads')!;
if (!filtered) for (const [g, label] of GROUPS) {
  const b = document.createElement('button'); b.textContent = label; b.dataset.g = g;
  b.onclick = () => { tab = g; history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(q), tab: g })}`); show(); };
  tabs.appendChild(b);
}
function show(): void {
  const vis = new Set(visible());
  for (const c of cells) { const on = vis.has(c); c.p.root.setEnabled(on); c.floor.setEnabled(on); c.label.style.display = c.box.style.display = on ? '' : 'none'; }
  scene.activeCameras = [...vis].map((c) => c.cam);
  tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.g === tab));
  layout();
}

// Grid layout: as square as the window allows.
let cols = 1, rows = 1;
let top = 0;                       // px reserved above the grid (tabs + column headers)
function layout(): void {
  const vis = visible();
  const n = vis.length, W = window.innerWidth - (document.body.classList.contains('tuning') ? 340 : 0);
  const table = !filtered && tab === 'attacks';
  top = filtered ? 0 : table ? 64 : 40;
  const H = window.innerHeight - top;
  if (table) { cols = 3; rows = 2; }
  else {
    let best = 0;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c), size = Math.min(W / c, H / r);
      if (size > best) { best = size; cols = c; rows = r; }
    }
  }
  const fw = W / window.innerWidth, fh = H / window.innerHeight;
  vis.forEach((c, i) => {
    const cx = i % cols, cy = Math.floor(i / cols);
    c.cam.viewport = new Viewport((cx / cols) * fw, (1 - fh) * 0 + fh * (1 - (cy + 1) / rows), fw / cols, fh / rows);
    Object.assign(c.box.style, { left: `${(cx / cols) * W}px`, top: `${top + (cy / rows) * H}px`, width: `${W / cols}px`, height: `${H / rows}px` });
    Object.assign(c.label.style, { left: `${(cx / cols) * W + 4}px`, top: `${top + ((cy + 1) / rows) * H - 36}px` });
  });
  heads.style.display = table ? '' : 'none';
  heads.innerHTML = table ? STANCE_ORDER.map((st, k) => `<div style="left:${(k / 3) * W}px;width:${W / 3}px"><b>${st.toUpperCase()}</b> ${({ high: '上段', mid: '中段', low: '下段' })[st]} <small>stance · ${st === 'high' ? keyName(P1_KEYS.up) + ' from mid' : st === 'low' ? keyName(P1_KEYS.down) + ' from mid' : 'the default'}</small></div>`).join('') : '';
  engine.resize();
}
window.addEventListener('resize', layout);
show();

// Orbit the cell under the pointer.
let drag: { cell: Cell; x: number; y: number } | null = null;
const cellAt = (x: number, y: number) => (y < top ? undefined : visible()[Math.floor(((y - top) / (window.innerHeight - top)) * rows) * cols + Math.floor((x / window.innerWidth) * cols)]);
canvas.addEventListener('pointerdown', (e) => { const c = cellAt(e.clientX, e.clientY); if (c) { drag = { cell: c, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.cell.cam.alpha -= (e.clientX - drag.x) * 0.01;
  drag.cell.cam.beta = Math.max(0.2, Math.min(2.9, drag.cell.cam.beta - (e.clientY - drag.y) * 0.01));
  drag.x = e.clientX; drag.y = e.clientY;
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { const c = cellAt(e.clientX, e.clientY); if (c) c.cam.radius = Math.max(0.3, Math.min(8, c.cam.radius * (1 + e.deltaY * 0.001))); e.preventDefault(); }, { passive: false });
canvas.addEventListener('dblclick', (e) => { const c = cellAt(e.clientX, e.clientY); if (c) { c.cam.alpha = c.clip.cam?.alpha ?? -Math.PI / 2 - 0.35; c.cam.beta = c.clip.cam?.beta ?? 1.45; c.cam.radius = c.clip.cam?.radius ?? 3.2; } });

// Controls: pause and step, so a single frame can be inspected.
let paused = false, step = 0;
const bar = document.getElementById('bar')!;
const btn = (label: string, fn: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => fn(b); bar.appendChild(b); return b; };
btn('pause', (b) => { paused = !paused; b.classList.toggle('on', paused); });
btn('step ▸', () => { paused = true; step++; });
btn('0.25×', () => { slow = slow === 0.25 ? 1 : 0.25; });
let slow = 1;

// ---- tweak panel (?tune=<move id>) --------------------------------------------------------
const tuner = tune && cells[0]?.clip.move ? makeTuner(cells[0], cells[0].clip.move) : null;

function makeTuner(cell: Cell, m: MoveDef) {
  const W = m as { -readonly [K in keyof MoveDef]: MoveDef[K] };
  const panel = document.createElement('div'); panel.id = 'tune';
  document.body.appendChild(panel);
  document.body.classList.add('tuning');
  layout();
  // Blade-tip path over the active frames, parented to the puppet (fighter-local space).
  let path: ReturnType<typeof MeshBuilder.CreateLines> | null = null;
  const tipAt = (fr: number) => {
    const f = createFighter(0, 0, KATANA, 0, 1);
    f.stance = m.stance; f.state = { t: 'attack', move: m, frame: fr, startTick: 0, hasHit: false };
    const j = jointsOf(f), d = KATANA.bladeStart + KATANA.bladeLength;
    return new Vector3(j.grip.x + j.dir.x * d, j.grip.y + j.dir.y * d, j.grip.z + j.dir.z * d);
  };
  const drawPath = () => {
    path?.dispose();
    const pts: Vector3[] = [];
    for (let fr = m.startup; fr <= m.startup + m.active; fr += 0.25) pts.push(tipAt(fr));
    path = MeshBuilder.CreateLines('tipPath', { points: pts }, scene);
    path.color = new Color3(0.9, 0.1, 0.12); path.parent = cell.p.root; path.layerMask = cell.p.root.getChildMeshes()[0]?.layerMask ?? 1;
  };
  // What the move does to a standing, guarding opponent at each distance (the real sim).
  const reach = () => [0.8, 1.0, 1.2, 1.4, 1.6, 1.8].map((d) => {
    const w = createDuel(KATANA, KATANA, d); w.fighters[0]!.stance = m.stance;
    let out = '–';
    for (let t = 0; t < 80 && out === '–'; t++) {
      stepWorld(w, [t === 0 ? { ...NO_INTENT, attackNormal: m.kind === 'normal', attackReverse: m.kind === 'reverse' } : NO_INTENT, NO_INTENT]);
      for (const e of w.events) if (e.type === 'clash' && e.block) out = 'guard'; else if (e.type === 'hit') out = e.fatal ? 'KILL' : e.zone;
    }
    return `<span class="r ${out === 'KILL' ? 'k' : out === '–' ? 'n' : ''}">${d.toFixed(1)}<br>${out}</span>`;
  }).join('');
  const num = (v: number) => (Math.round(v * 1000) / 1000).toString();
  const keyLine = (k: BladeKey) => {
    const d = { x: k.tip.x - k.base.x, y: k.tip.y - k.base.y, z: k.tip.z - k.base.z };
    const l = Math.hypot(d.x, d.y, d.z) || 1;
    return `key(${[k.base.x, k.base.y, k.base.z, d.x / l, d.y / l, d.z / l].map((v) => num(v).padStart(5)).join(', ')})`;
  };
  const line = () => `{ id: '${m.id}', name: '${m.name}', kanji: '${m.kanji}', kind: '${m.kind}', stance: '${m.stance}', startup: ${m.startup}, active: ${m.active}, recovery: ${m.recovery}, lunge: ${num(m.lunge)},\n    from: ${keyLine(m.from)}, to: ${keyLine(m.to)} },`;
  // A blade key edited as hand position + direction (the tip follows at blade length).
  const setKey = (which: 'from' | 'to', part: 'base' | 'dir', axis: 'x' | 'y' | 'z', v: number) => {
    const k = W[which], d = { x: k.tip.x - k.base.x, y: k.tip.y - k.base.y, z: k.tip.z - k.base.z };
    const L = Math.hypot(d.x, d.y, d.z) || 1;
    const base = { ...k.base }, dir = { x: d.x / L, y: d.y / L, z: d.z / L };
    if (part === 'base') base[axis] = v; else dir[axis] = v;
    const dl = Math.hypot(dir.x, dir.y, dir.z) || 1;
    W[which] = { base, tip: { x: base.x + (dir.x / dl) * L, y: base.y + (dir.y / dl) * L, z: base.z + (dir.z / dl) * L } };
  };
  const getKey = (which: 'from' | 'to', part: 'base' | 'dir', axis: 'x' | 'y' | 'z') => {
    const k = m[which];
    if (part === 'base') return k.base[axis];
    const d = { x: k.tip.x - k.base.x, y: k.tip.y - k.base.y, z: k.tip.z - k.base.z };
    return d[axis] / (Math.hypot(d.x, d.y, d.z) || 1);
  };
  type Row = { label: string; min: number; max: number; step: number; get: () => number; set: (v: number) => void };
  const rows: Row[] = [
    { label: 'startup', min: 4, max: 30, step: 1, get: () => m.startup, set: (v) => { W.startup = v; } },
    { label: 'active', min: 1, max: 15, step: 1, get: () => m.active, set: (v) => { W.active = v; } },
    { label: 'recovery', min: 6, max: 40, step: 1, get: () => m.recovery, set: (v) => { W.recovery = v; } },
    { label: 'lunge m', min: 0, max: 1, step: 0.01, get: () => m.lunge, set: (v) => { W.lunge = v; } },
  ];
  for (const which of ['from', 'to'] as const) for (const part of ['base', 'dir'] as const) for (const axis of ['x', 'y', 'z'] as const) {
    const lim = part === 'base' ? (axis === 'y' ? [0.2, 2] : [-0.8, 0.9]) : [-1, 1];
    rows.push({ label: `${which} ${part === 'base' ? 'hand' : 'dir'} ${axis}`, min: lim[0]!, max: lim[1]!, step: 0.01,
      get: () => getKey(which, part, axis), set: (v) => setKey(which, part, axis, v) });
  }
  const orig = line();
  panel.innerHTML = `<h3>${m.name} <small>${m.id}</small></h3>
    <label class="scrub">frame <input type="range" id="fr" min="0" step="0.25"> <span id="frv"></span></label>
    <div class="btns"><button id="play">pause</button><button id="copy">copy line</button><button id="reset">reset</button></div>
    <div id="rows"></div>
    <h4>vs a standing guard (metres)</h4><div id="reach"></div>
    <h4>line for src/sim/data</h4><pre id="out"></pre>
    <p class="hint">Edits change this page only. Paste the line into the weapon file, then run npm run check.</p>`;
  const rowsEl = panel.querySelector('#rows')!;
  const inputs: [Row, HTMLInputElement, HTMLSpanElement][] = rows.map((r) => {
    const el = document.createElement('label'); el.className = 'row';
    el.innerHTML = `<span>${r.label}</span><input type="range" min="${r.min}" max="${r.max}" step="${r.step}"><b></b>`;
    rowsEl.appendChild(el);
    const inp = el.querySelector('input')!, val = el.querySelector('b')!;
    inp.oninput = () => { r.set(Number(inp.value)); val.textContent = num(Number(inp.value)); changed(); };
    return [r, inp, val];
  });
  const fr = panel.querySelector<HTMLInputElement>('#fr')!, frv = panel.querySelector('#frv')!;
  let scrubbing = false;
  fr.oninput = () => { scrubbing = true; paused = true; cell.frame = Number(fr.value); playBtn.textContent = 'play'; };
  const playBtn = panel.querySelector<HTMLButtonElement>('#play')!;
  playBtn.onclick = () => { paused = !paused; scrubbing = false; playBtn.textContent = paused ? 'play' : 'pause'; };
  panel.querySelector<HTMLButtonElement>('#copy')!.onclick = () => { void navigator.clipboard?.writeText(line()); };
  panel.querySelector<HTMLButtonElement>('#reset')!.onclick = () => location.reload();
  let reachT = 0;
  function changed(): void {
    for (const [r, inp, val] of inputs) if (document.activeElement !== inp) { inp.value = String(r.get()); val.textContent = num(r.get()); }
    panel.querySelector('#out')!.textContent = line() + (line() === orig ? '' : '\n// was:\n' + orig);
    cell.label.innerHTML = `<b>${cell.clip.name}</b><br><span>${cell.clip.sub}</span>`;
    drawPath();
    clearTimeout(reachT);
    reachT = window.setTimeout(() => { panel.querySelector('#reach')!.innerHTML = reach(); }, 120);
  }
  changed();
  return {
    frame(): void {
      fr.max = String(cell.clip.len - 1);
      if (!scrubbing) fr.value = String(cell.frame);
      const f = cell.frame;
      frv.textContent = `${f.toFixed(1)} · ${f < m.startup ? 'startup' : f < m.startup + m.active ? 'ACTIVE' : f < m.startup + m.active + m.recovery ? 'recovery' : 'idle'}`;
    },
  };
}

engine.runRenderLoop(() => {
  const dt = engine.getDeltaTime() / 1000;
  const adv = paused ? step : dt * 60 * speed * slow;
  step = 0;
  for (const c of visible()) {
    c.frame = (c.frame + adv) % c.clip.len;
    const { j, x = 0, y = 0, z = 0 } = c.clip.pose(c.f, c.frame);
    c.p.setJoints(j);
    const fd = c.face.update(c.f, adv / 60, c.clip.talk?.(c.frame) ?? false);
    const ex = c.clip.face?.(c.frame) ?? fd;
    c.p.setFace(ex);
    if (c.clip.name === 'faces') c.label.querySelector('span')!.textContent = `every expression · now: ${ex}`;
    const base = c.cam.target;
    c.p.root.position.set(base.x - x, y, base.z + z);   // x: distance moved backwards
  }
  if (tuner) tuner.frame();
  scene.render();
});

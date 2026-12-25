import { FaceDriver } from '../render/expression';
import { installPerfWarnings, softwareRendering } from './perfwarn';
import type { Expression } from '../render/faces';
import { BEHAVIOUR_HELP, Dummy, defaultDummy } from './training';
import { openTunePanel } from './tune';
import { chapterReplay, chapters, firstEvent, type Chapter } from './howto';
import { ReplayPlayer, ReplayRecorder, type ReplayData } from './replay';
import { BOT_CHARGE, BOT_ROLL } from '../bot/bot';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { ShowcaseCamera } from './showcase';
import { Showroom } from './showroom';
import { Wipe } from './wipe';
import { Ray } from '@babylonjs/core/Culling/ray';
import type { AbstractMesh } from '@babylonjs/core';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { IaiState } from './iai';
import { reactionMs } from './iai';
import { KillSubtitle, killSpot } from './killcam';
import { callParts, clipIndex, loadVoice, say } from '../render/voice';
import { FilmGrain } from '../render/film';
import { LOOK, LOOKS, playerColors, type LookId } from '../render/ps1';
import { downloadLogs, logNote, logTick, startLog } from './playlog';
import { keyName, type Btn } from './prompts';
import { rankOf } from './rank';
import { GAUNTLET, stageCard } from './gauntlet';
import { LessonRun, lessonsFor } from './lessons';
import { TEACH, Teacher, taught, type TeachKey } from './teach';
import { Ragdoll } from '../render/ragdoll';
import { chooseDeath, deathScript, type DeathKind } from '../render/deaths';
import { lockFeet, newFootLock, type FootLock } from '../render/footlock';
import { applyFlinch, type Flinch } from '../render/flinch';
import { applyBounce, type Bounce } from '../render/bounce';
import { CHARGE, DODGE_FRAMES, LOCK, PERFECT_DODGE_FRAMES, PICKUP, SHOVE } from '../sim/rules';
import { Glint } from '../render/glint';
import type { Vec3, Zone } from '../sim/types';
import type { Joints } from '../sim/skeleton';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Mesh } from '@babylonjs/core';
import { InputManager, P1_KEYS, P2_KEYS } from '../input/input';
import { bowPose, idlePose, limpPose, runPose, victoryPose, walkPose, RUN_STRIDE, STRIDE } from '../render/anim';
import type { Stage, StageId, StageVariant } from '../render/stages';
import { STAGES, applyEnv, buildStage } from '../render/stages';
/** The stages players pick from (and the attract loop cycles): not the draw's hidden alias of Sunset Field. */
const PICKABLE = STAGES.filter((s) => !('hidden' in s && s.hidden));
import { DEFAULT_RULES } from '../sim/rules';
import { RULE_PRESETS, savedPreset } from './presets';
import type { Ruleset } from '../sim/rules';
import { poseOf, solvePose, type Pose } from '../sim/skeleton';
import { cloneWorld, hashWorld } from '../sim/snapshot';
import { stepWorld, type World } from '../sim/world';
import { newRoomCode, normalizeCode } from '../net/link';
import { Party, FeedBuilder, advanceQueue, cleanName, matchSize, nextFighters, nextIsTeams, tournamentLive, type MatchKind, type MatchResult, type FighterTally } from '../net/party';
import { newBracket, settleBracket, recordBracket, bracketChampion, nextBracketPair, roundName } from '../net/bracket';
import { Spectator } from '../net/spectate';
import type { StartSettings } from '../net/link';
import { RollbackSession } from '../net/rollback';
import type { RollbackGame } from '../net/rollback';
import type { MatchSnapshot, RoundLog, Structure } from './match';
import { MUSASHI, ROSTER } from '../render/characters';
import type { CharacterLook } from '../render/puppet';
import { Effects } from '../render/effects';
import { WIND } from '../render/ribbons';
import { CONTROLS as CONTROL_LEVELS_LIVE, ControlFilter } from '../input/controls';
(window as unknown as { __wind: typeof WIND }).__wind = WIND;
/** Console: is this online connection direct or through the TURN relay? (docs/online-relay.md) */
(window as unknown as { __netRoute: () => Promise<string> }).__netRoute = async () => (party ? party.detectRoute() : 'not online');
import { HitboxOverlay, MODELS, Puppet, preloadLooks } from '../render/puppet';
import { flat } from '../render/ps1';
import { createScene } from '../render/setup';
import { bladeSegment, bodyParts, closestSegSeg, jointsOf, toWorld } from '../sim/combat';
import type { Fighter } from '../sim/fighter';
import { legsOut, zoneDisabled } from '../sim/fighter';
import { TICK_RATE } from '../sim/rules';
import type { Intent } from '../sim/types';
import { NO_INTENT } from '../sim/types';
import { Bot } from '../bot/bot';
import { Hud, type HudView } from './hud';
import { Screens } from './screens';
import { registerMenus, SIL_FIGHTERS_KEY } from './menus';
import type { MenuCtx } from './menus';
import { PS1 } from '../render/ps1';
import { SOUND, play, setMuted, setVolume, unlockAudio } from '../render/audio';
import { fallerAt, gustAt } from '../sim/hazards';
import type { HazardView } from '../render/stages';
import type { Side } from './match';
import { Match, INTRO, INTRO_TICKS, countdownAt } from './match';
import { BUILD_ID } from '../net/link';
import { installCrashScreen } from './crash';
import { Cameo } from '../render/cameo';
import { Severed } from '../render/sever';
import { barkSecs, pickBark } from './barks';

// ------------------------------------------------------------------------------------------
// Scene

const canvas = document.getElementById('c') as HTMLCanvasElement;
const S = createScene(canvas, '#141216');
const wipe = new Wipe(canvas);      // Kurosawa wipe for every scene change
const { engine, scene } = S;
const camera = new FreeCamera('cam', new Vector3(0, 1.4, -5), scene);
camera.minZ = 0.3;   // near plane: depth precision scales with it, and nothing comes closer
camera.fov = 0.75;
S.attach(camera);
const ARENA_HALF = 7;
let stage: Stage = buildStage(scene, 'dojo', ARENA_HALF);
let ambience: AudioBufferSourceNode | null = null;
/** Attract demo stages come from a shuffle bag: every stage once before any repeats, never twice in a row. */
let demoBag: StageId[] = [];
let lastDemoStage: StageId | null = null;
let shownStage: StageId | null = null;
let stageHazards = false;
const curStageId = (): StageId | null => shownStage;
function nextDemoStage(): StageId {
  if (!demoBag.length) {
    demoBag = PICKABLE.map((st) => st.id).sort(() => Math.random() - 0.5);
    if (demoBag[demoBag.length - 1] === lastDemoStage && demoBag.length > 1) demoBag.unshift(demoBag.pop()!);
  }
  return demoBag.pop()!;
}

let shownVariant: StageVariant = 'normal';
function setStage(id: StageId, variant: StageVariant = 'normal'): void {
  shownStage = id;
  ambience?.stop(); ambience = null;
  if (id === 'grass') ambience = play('wind', { volume: 0.35, loop: true });
  // Hazard scenery (the broken bridge) only when the match plays hazards; tug of war's ends are exits.
  const hz = !!match && match.rules.hazards && match.structure === 'duel';
  if (stage.id === id && stageHazards === hz && shownVariant === variant) return;
  stage.dispose();
  stageHazards = hz; shownVariant = variant;
  stage = buildStage(scene, id, ARENA_HALF, { hazards: hz, variant });
  applyEnv(scene, stageEnv(), S);
}
/** The stage's lighting; lit fighters on a silhouette stage get full light (the stage itself is unlit either way). */
function stageEnv(): typeof stage.env {
  return stage.silhouette && litFighters() && match?.structure !== 'iai' ? { ...stage.env, hemi: 0.95, sun: 0.85 } : stage.env;
}
const effects = new Effects(scene);
effects.onLand = (x, z, size) => stage.bloodLand?.(x, z, size) ?? false;   // rain: blood blooms in the puddles
/** FIRST BLOOD callout: the match (and rematch seed) whose first cut has already been called. */
let firstBloodOf: { m: unknown; seed: number } | null = null;
/** The director's "ooh" cameo for cuts to the groin (render/cameo.ts). ?cameo=1 shows it on every torso/leg hit (testing). */
const cameo = new Cameo(scene, camera, import.meta.env.BASE_URL);
const cameoParam = new URLSearchParams(location.search).get('cameo');
/** &noto=0: kneeling deaths don't wait for the killer to sheathe. */
const notoParam = new URLSearchParams(location.search).get('noto');
const cameoAlways = cameoParam === '1';
const cameoHoldSide: 1 | -1 = new URLSearchParams(location.search).get('cameoside') === 'left' ? -1 : 1;
cameo.hold = cameoParam === 'hold';
if (new URLSearchParams(location.search).get('models') === 'v1') MODELS.enabled = false;
{ const af = new URLSearchParams(location.search).get('affine'); if (af !== null) PS1.affine = Number(af); }
await preloadLooks(scene, ROSTER);
const input = new InputManager();
const hud = new Hud(document.body);
hud.visible = false;

// ------------------------------------------------------------------------------------------
// Settings + menu

type Mode = 'bot' | 'local' | 'botbot' | 'demo' | 'online' | 'training';
const settings = {
  botLevel: 5, levelA: 5, levelB: 7,
  blind: false, speed: 1, hitboxes: false,
  seed: null as number | null,           // fixed seed for repeatable bot matches (dev)
  stage: 'dojo' as StageId,
  variant: 'normal' as StageVariant,     // the stage's look: normal, or its silhouette version (render/silhouette.ts)
  rules: { ...RULE_PRESETS[savedPreset()] } as Ruleset,   // the Rules menu's preset (Beginner / Full), saved in the browser
  structure: 'duel' as Structure,        // duel rounds, or Nidhogg tug of war
  teamSize: 1,                           // relay: players per team sharing a controller
  queue: 0,                              // winner stays on: players in the line (0 = off)
  fighters: 2,                           // brawl: fighters on the field (extra ones are bots), offline duels only
  picks: { p1: 0, p2: 0, alt1: false, alt2: false },   // character select (indices into PLAYABLE)
};
let mode: Mode = 'bot';
/** Gauntlet run (gauntlet.ts): which fight we're on; null outside a gauntlet. `next` guards the hand-over. */
let gauntlet: { k: number; next: boolean } | null = null;
/** roundSeq of the last DISHONOURED callout (once per round). */
let shameCalled = -1;
/** Dev: &first=N plays first to N; &results=1 lets bot-vs-bot end on the results screen too. */
const devQ = new URLSearchParams(location.search);
const devFirst = Number(devQ.get('first') ?? 0);
const devResults = devQ.get('results') === '1';
let match: Match | null = null;
/**
 * Kill replay (offline): the last few seconds are kept as (world before the tick, intents applied).
 * After a kill, R / Select replays the exchange in slow motion on a copy of the world, then hands
 * back to the paused live match. Presentation only: the live match never sees it.
 */
/** DOA2-style: every take plays the same blow from `before` frames ahead; takes 1-2 cut `cut` frames
 *  after it lands and go straight to the next angle. The last runs on: the body goes down, then (at
 *  normal speed once the kill cam's slow motion is over) the winner's victory pose plays out. */
/** The replay's tracking shot on a severed head or forearm (see the replay camera). */
const sevCam = { on: false, pos: new Vector3(), hold: 0 };
const KILL_REPLAY = {
  before: 45, cut: 14, speed: 0.35,
  first: 1, takes: 3,          // takes 1 (over the shoulder) and 2 (low, behind the victim): the live blow counts as the first view
  delay: 22,                   // ticks of the live outcome (slow motion: ~1.2 s, long enough to read the wound label) before the replay cuts in
  slowFor: 40,                 // the last take's slow motion: this many ticks past the blow, then normal speed
  victory: 4.8, fall: 200,     // the last take ends 1.2 s after the winner's pose is done (a quiet hold over the body, as BB2 does), or `fall` ticks after a double kill
  maxTail: 900, skipLead: 4,
};
/** Debug log of every round-ending kill and what the replay did with it (window.__replayLog; also in the play log). */
const replayLog: string[] = [];
(window as unknown as { __replayLog: string[] }).__replayLog = replayLog;
function noteReplay(m: Match, type: string, note: string): void {
  const line = `r${m.round} t${m.world.tick} ${type}: ${note}`;
  replayLog.push(line); if (replayLog.length > 200) replayLog.shift();
  if (import.meta.env.DEV) console.debug('[replay]', line);
  logNote(m, type, note);
}
/** Who just died this tick, by whom and how (any death: cuts, throws, ring-outs, hazards). */
interface KillInfo { victim: number; killer: number; cause: string }
function killsIn(before: World, after: World): KillInfo | null {
  const dead = after.fighters.findIndex((f, i) => f.state.t === 'dead' && before.fighters[i]!.state.t !== 'dead');
  if (dead < 0) return null;
  let killer = -1, cause = 'other';
  for (const e of after.events) {
    if (e.type === 'hit' && e.fatal && e.defender === dead) { killer = e.attacker; cause = e.thrown ? 'throw' : 'cut'; }
    else if (e.type === 'ringout' && e.fighter === dead) cause = 'ringout';
    else if (e.type === 'hazard' && e.hit?.includes(dead)) cause = 'hazard';
  }
  if (killer < 0) {   // no blade: credit the nearest living enemy (ring-outs, hazards)
    const v = after.fighters[dead]!;
    let best = Infinity;
    for (const f of after.fighters) if (f.team !== v.team && f.state.t !== 'dead' && Math.abs(f.pos.x - v.pos.x) < best) { best = Math.abs(f.pos.x - v.pos.x); killer = f.id; }
  }
  return { victim: dead, killer, cause };
}
/** Only the winner may skip the replay: their attack press cuts to the last angle at the blow itself. */
function victorSkips(kr: NonNullable<typeof killReplay>): boolean {
  const c = kr.live.sides[kr.killer]?.control;
  if (!c || c.kind !== 'human') return false;
  const h = humanIntents()[c.slot];
  return !!h && (h.attackNormal || h.attackReverse);
}
function killReplaySpeed(): number {
  const c = killReplay?.copy;
  return c && c.phase === 'outcome' && c.phaseTick >= KILL_REPLAY.slowFor ? 1 : KILL_REPLAY.speed;
}
let history: { world: World; intents: Intent[]; kill: KillInfo | null }[] = [], historySeq = -1;
let warmFrames = 0;   // see warmEffects
/** take: 0 = the exchange from the side, 1 = over the killer's shoulder, 2 = low behind the victim (just the blow). */
let killReplay: { live: Match; liveViews: View[]; copy: Match; frames: Intent[][]; i: number; take: number; k: number; killer: number; victim: number } | null = null;
let autoReplayed: { m: Match | null; seq: number } = { m: null, seq: -1 }, replayStartedAt = 0;   // the match + round whose deciding blow already auto-replayed (a new match restarts the round count)
function canKillReplay(m: Match | null): boolean {
  return !!m && !net && !killReplay && (m.phase === 'outcome' || m.phase === 'over') && history.some((h) => h.kill && h.kill.killer >= 0);
}
function startKillReplay(): void {
  const live = match;
  if (!live || !canKillReplay(live)) return;
  let k = -1;
  for (let i = history.length - 1; i >= 0; i--) if (history[i]!.kill && history[i]!.kill!.killer >= 0) { k = i; break; }
  const one = KILL_REPLAY.first + 1 >= KILL_REPLAY.takes;   // a single take runs on to the end
  const from = Math.max(0, k - KILL_REPLAY.before), to = one ? history.length : Math.min(history.length, k + KILL_REPLAY.cut);
  const kill = history[k]!.kill!, victim = kill.victim, killer = kill.killer;
  noteReplay(live, 'replay-start', `${kill.cause}, killer ${killer} victim ${victim}, ${history.length - 1 - k} ticks after the blow`);
  replayStartedAt = performance.now();
  const copy = new Match(live.sides.map((s) => ({ ...s })) as [Side, Side], live.firstTo, 1, live.rules, live.structure, live.stage, live.teamSize, live.queue);
  copy.world = cloneWorld(history[from]!.world);
  copy.phase = 'fight';
  copy.phaseTick = 1e6;   // long past the round start (no BEGIN banner)
  for (const v of views) { v.puppet.root.setEnabled(false); v.ghost.root.setEnabled(false); v.hitboxes.enabled = false; for (const t of v.trail) t.root.setEnabled(false); }
  const liveViews = views;
  views = [];
  buildViews(copy);
  killReplay = { live, liveViews, copy, frames: history.slice(from, to).map((h) => h.intents), i: 0, take: KILL_REPLAY.first, k, killer, victim };
  match = copy;
  replayTag(true);
}
/** Next angle: rewind to just before the blow on a fresh copy (fresh puppets: the ragdoll restarts). */
function nextKillTake(atBlow = false): void {
  sevCam.on = false; sevCam.hold = 0;
  const kr = killReplay!;
  const last = kr.take + 2 >= KILL_REPLAY.takes;
  const from = Math.max(0, kr.k - (atBlow ? KILL_REPLAY.skipLead : KILL_REPLAY.before)), to = last ? history.length : Math.min(history.length, kr.k + KILL_REPLAY.cut);
  retireViews(views);
  views = [];
  kr.copy.world = cloneWorld(history[from]!.world);
  kr.copy.phase = 'fight'; kr.copy.phaseTick = 1e6;
  buildViews(kr.copy);
  kr.frames = history.slice(from, to).map((h) => h.intents); kr.i = 0; kr.take++;
  replayTag(true);   // a hard cut, straight to the next angle
}
function endKillReplay(): void {
  if (!killReplay) return;
  const kr = killReplay, live = kr.live;
  noteReplay(live, 'replay-end', `take ${kr.take}, ${((performance.now() - replayStartedAt) / 1000).toFixed(1)} s`);
  if (live.phase === 'outcome') {
    // The replay already showed the fall and the victory pose: run the live outcome out (same steps a
    // player would see, recorded as usual) and keep the replay's puppets, which are in that end state.
    while (live.phase === 'outcome') {
      const ins = [NO_INTENT, NO_INTENT];
      live.step(ins); recorder?.record(ins, live); logTick(live);
    }
    if (recorder && live.log.length !== savedRounds) { savedRounds = live.log.length; saveReplay(); }
    retireViews(kr.liveViews);
  } else {
    retireViews(views);
    views = kr.liveViews;
    for (const v of views) v.puppet.root.setEnabled(true);
  }
  match = live;
  killReplay = null;
  document.body.classList.remove('replay-take');
  quietUntil = renderFrame + 20;   // the press that skipped the replay mustn't also start a rematch
  replayTag(!!player);
}
function replayHint(on: boolean): void {
  let el = document.querySelector<HTMLElement>('.replay-hint');
  if (!el && !on) return;
  if (!el) { el = document.createElement('div'); el.className = 'replay-hint ui-float'; el.innerHTML = '<b>R</b><b>SELECT</b> REPLAY THE KILL'; el.onclick = startKillReplay; document.querySelector('.hud')?.appendChild(el); }
  el.style.display = on ? '' : 'none';
}
function replayTag(on: boolean): void {
  let tag = document.querySelector<HTMLElement>('.replay-tag');
  if (on && !tag) { tag = document.createElement('div'); tag.className = 'replay-tag ui-float'; document.querySelector('.hud')?.appendChild(tag); }
  document.body.classList.toggle('replay-take', on && !!killReplay);   // kill replay: no labels, banners or callouts, just REPLAY
  if (tag) { tag.style.display = on ? '' : 'none'; tag.textContent = 'REPLAY'; }
}
/** Replays (replay.ts): every bot / local match is recorded; ?replay=last plays the latest back. */
let recorder: ReplayRecorder | null = null, player: ReplayPlayer | null = null, savedRounds = -1;
const REPLAY_KEY = 'chanbara.replay.last';
const LIBRARY_KEY = 'chanbara.replays', LIBRARY_SIZE = 6;
/** Saves the match being recorded as the "last" replay, and keeps it in a small library of real
 *  fights (those with a decided round) that attract mode replays. */
// Safety net: any uncaught error shows a reload panel (crash.ts) instead of a frozen game; the match
// so far is saved as the 'last' replay first, so ?replay=last can reproduce it.
installCrashScreen({ onCrash: () => { try { saveReplay(); } catch { /* */ } if (party) leaveOnline(); }, downloadLogs: () => downloadLogs() });

function saveReplay(): void {
  if (!recorder || recorder.ticks < 60 || !match) return;
  const data = recorder.data;
  data.meta = { rounds: match.log.filter((r) => r.winner >= 0).map((r) => r.round), stage: curStageId() ?? undefined };
  try {
    localStorage.setItem(REPLAY_KEY, JSON.stringify(data));
    if (!data.meta.rounds.length) return;
    const lib = replayLibrary().filter((d) => d.date !== data.date);
    lib.push(data);
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(lib.slice(-LIBRARY_SIZE)));
  } catch { /* storage full or blocked: replays are a nicety */ }
}
function replayLibrary(): ReplayData[] {
  try { return JSON.parse(localStorage.getItem(LIBRARY_KEY) ?? '[]') as ReplayData[]; } catch { return []; }
}
/** Attract mode: play one real round from the library (fast-forwarded to its start), names on screen. */
function startReplayBout(data: ReplayData): boolean {
  const r = pick(data.meta?.rounds ?? []);
  if (!r) return false;
  const p = new ReplayPlayer(data, (id) => ROSTER.find((l) => l.id === id) ?? MUSASHI);
  while (p.match.round < r && !p.done) p.step();
  if (p.match.round !== r) return false;
  player = p;
  match = p.match;
  const st = STAGES.find((s) => s.id === data.meta?.stage);
  if (st) setStage(st.id);
  buildViews(match);
  lastRound = match.roundSeq;
  lastScreen = match.tug.seq;
  replayNames(data.sides.map((s) => s.name).join('  vs  '), new Date(data.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
  return true;
}
function replayNames(names: string | null, when = ''): void {
  let el = document.querySelector<HTMLElement>('.replay-names');
  if (!el && !names) return;
  if (!el) { el = document.createElement('div'); el.className = 'replay-names'; document.body.appendChild(el); }   // on the page: the HUD is hidden in attract mode
  el.style.display = names ? '' : 'none';
  if (names) el.innerHTML = `<small>REAL FIGHT · ${when}</small>${names}`;
}
addEventListener('beforeunload', saveReplay);
let menuOpen = true;
let paused = false, stepOnce = false;
const debugEl = document.getElementById('debug')!;
const menuEl = document.getElementById('menu')!;
/** The menu screens (title, main menu, lobby, pause...). While any is open the game ignores input. */
const screens = new Screens(menuEl);
screens.onChange = () => {
  menuOpen = screens.open;
  hud.visible = !menuOpen && match !== null && mode !== 'demo';
  renderDebug();
};
let quietUntil = 0;                  // render frame until which player input is ignored (after closing a menu)

function el(tag: string, text = '', cls = ''): HTMLElement {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function btn(parent: HTMLElement, label: string, on: boolean, fn: () => void): HTMLButtonElement {
  const b = el('button', label) as HTMLButtonElement;
  if (on) b.classList.add('on');
  b.onclick = fn;
  parent.appendChild(b);
  return b;
}
function stepper(parent: HTMLElement, value: number, min: number, max: number, set: (v: number) => void, fmt = (v: number) => String(v)): void {
  const row = el('div', '', 'row');
  btn(row, '−', false, () => { set(Math.max(min, value - 1)); renderMenu(); renderDebug(); });
  row.appendChild(el('span', fmt(value)));
  btn(row, '+', false, () => { set(Math.min(max, value + 1)); renderMenu(); renderDebug(); });
  parent.appendChild(row);
}

/** Redraw the open menu screen after outside changes (network, settings). */
function renderMenu(): void { screens.refresh(); }

/** Open the right menu for the moment (pause in a match, else the main menu), or close menus. */
function showMenu(on: boolean): void {
  if (!on) { screens.close(); quietUntil = renderFrame + 12; return; }
  // In a party the lobby is home: a match keeps running behind it, and between matches the attract demo does.
  if (party && (mode === 'online' || mode === 'demo')) screens.reset('title', 'main', 'online', 'lobby');
  else if (match && mode !== 'demo') screens.reset('pause');
  else screens.reset('title', 'main');
}

// ------------------------------------------------------------------------------------------
// Fighters on screen

interface View {
  key: string;                            // pool key (character + costume), see viewPool
  puppet: Puppet; hitboxes: HitboxOverlay;
  ghost: Puppet; ghostFlash: number;      // dodge afterimage
  puffState: string; puffAir: boolean; puffT: number;   // footstep puffs
  dirtState?: unknown;   // the dirt-kick state already sprayed
  trail: Puppet[]; trailBuf: { x: number; y: number; z: number; ry: number; j: Joints }[]; trailA: number;   // BB2-style afterimage trail on dodges and dashes
  lastFrame: number;                      // attack frame last tick (for telegraph sounds), -1 = not attacking
  prev: Vector3; deathT: number; winT: number; dripT: number;
  // blind prototype bookkeeping
  vis: number; lastX: number; moved: number; lastStance: string; lastState: string; lastAirborne: boolean;
  walkPhase: number; walkAmt: number; walkX: number;   // footwork (presentation)
  runPhase: number; runAmt: number;
  rag: Ragdoll | null; killZone: Zone | null; killBack: number;   // death ragdoll and the blow that started it
  swordFlung: boolean;
  severZone: 'head' | 'armL' | 'armR' | null;   // dismemberment on the killing blow (render/sever.ts)
  sever: Severed | null;
  heldSide: TransformNode | null;      // the wakizashi in the left hand during a throw's wind-up
  deathKind: DeathKind;                   // how this fighter dies (deaths.ts)
  wound: (() => Vector3) | null;          // world position of the killing wound (follows the body)
  notoBy: number;   // knees death held until this fighter's victory sheathes the blade (-1 = not held)
  holdT: number; holdPose: ReturnType<typeof jointsOf> | null;   // killer frozen in the follow-through ('still' deaths)
  feet: FootLock;                         // planted feet stay put (footlock.ts)
  look: Vector3 | null;                   // where the head looks (world, smoothed)
  flinch: Flinch | null;                  // procedural hit reaction (flinch.ts)
  bounce: Bounce | null;                  // clash bounce (bounce.ts)
  face: FaceDriver;                       // which painted expression the face shows (expression.ts)
  glint: Glint;                           // charged-cut glimmer on the blade (glint.ts)
}
let views: View[] = [];

/** Sim pose plus footwork while walking (idle state, on the ground). Presentation only. */
/** `arms`: override the arms and blade (a sheathed sword: hand on the hilt) while the legs walk as usual. */
/** Arms and blade of the sheathed pose (iai): hand resting on the hilt, blade in the scabbard. */
function sheathArms(weapon: Parameters<typeof victoryPose>[0]): Pick<Pose, 'handR' | 'dir' | 'handL'> {
  const s = victoryPose(weapon, 3.5);
  return { handR: s.handR, dir: s.dir, handL: s.handL };
}
function walkJoints(v: View, f: Fighter, dt: number, arms?: Pick<Pose, 'handR' | 'dir' | 'handL'>) {
  const dx = f.pos.x - v.walkX;
  v.walkX = f.pos.x;
  const walking = f.state.t === 'idle' && f.pos.y <= 0 && !f.crouching && Math.abs(dx) > 1e-4 && Math.abs(dx) < 0.2;
  // Above walking pace (sprint, or running with nobody near) the charge takes over from the shuffle.
  const speed = dt > 0 ? Math.abs(dx) / dt : 0;
  const running = walking && speed > f.weapon.walkSpeed + 0.6;
  if (walking) { v.walkPhase += (dx * f.facing) / STRIDE; v.runPhase += Math.abs(dx) / RUN_STRIDE; }
  v.runAmt = Math.max(0, Math.min(1, v.runAmt + (running ? 7 : -6) * dt));
  v.walkAmt = Math.max(0, Math.min(1 - v.runAmt, v.walkAmt + (walking && !running ? 8 : -5) * dt));
  const base = arms ? { ...poseOf(f), ...arms } : null;
  if (v.walkAmt <= 0.001 && v.runAmt <= 0.001) return base ? solvePose(base, f.weapon.offHand) : jointsOf(f);
  let pose = runPose(walkPose(base ?? poseOf(f), v.walkPhase, v.walkAmt), v.runPhase, v.runAmt);
  if (legsOut(f) === 1) pose = limpPose(pose, v.walkPhase, v.walkAmt, zoneDisabled(f, 'legR'));
  if (arms) pose = { ...pose, ...arms };
  return solvePose(pose, f.weapon.offHand);
}

/**
 * Puppet pool: building a fighter (cloning ~15 parts, its face texture, ghost, glint) cost 25-35 ms
 * at every round start. Retired views go back here by character + costume and are reset on reuse.
 */
type ViewKit = Pick<View, 'puppet' | 'ghost' | 'hitboxes' | 'glint' | 'trail'>;
const viewPool = new Map<string, ViewKit[]>();
const kitKey = (s: Side) => `${s.look.id}|${s.costume > 0 ? 1 : 0}`;
function retireViews(list: View[]): void {
  for (const v of list) {
    v.heldSide?.dispose(); v.heldSide = null;          // parented to the puppet's arm
    v.puppet.root.setEnabled(false); v.ghost.root.setEnabled(false); v.hitboxes.enabled = false;
    for (const t of v.trail) t.root.setEnabled(false);
    const k = v.key; if (!viewPool.has(k)) viewPool.set(k, []);
    viewPool.get(k)!.push({ puppet: v.puppet, ghost: v.ghost, hitboxes: v.hitboxes, glint: v.glint, trail: v.trail });
  }
}
function takeKit(s: Side, f: Fighter): ViewKit {
  const kit = viewPool.get(kitKey(s))?.pop();
  if (kit) { kit.puppet.reset(); kit.ghost.reset(); for (const t of kit.trail) { t.reset(); t.root.setEnabled(true); t.setVisibility(0); } return kit; }
  const puppet = new Puppet(scene, s.look, s.look.costumes[0], s.costume > 0);
  return { puppet, hitboxes: new HitboxOverlay(scene), glint: new Glint(scene, puppet.bones.weapon, f.weapon.bladeStart, f.weapon.bladeLength),
    ghost: new Puppet(scene, s.look, s.look.costumes[0], s.costume > 0),
    trail: [0, 1].map(() => { const t = new Puppet(scene, s.look, s.look.costumes[0], s.costume > 0); t.setVisibility(0); return t; }) };
}

function buildViews(m: Match): void {
  clearFlyers();
  retireViews(views);
  warmFrames = 3;
  views = m.sides.map((s, i) => {
    const f = m.world.fighters[i]!;
    const kit = takeKit(s, f);
    return {
      ...kit, key: kitKey(s), ghostFlash: 0, trailBuf: [], trailA: 0, puffState: f.state.t, puffAir: false, puffT: 0, lastFrame: -1,
      prev: new Vector3(f.pos.x, f.pos.y, f.pos.z), deathT: 0, winT: 0, dripT: 0,
      vis: 0, lastX: f.pos.x, moved: 0, lastStance: f.stance, lastState: f.state.t, lastAirborne: false, walkPhase: 0, walkAmt: 0, walkX: f.pos.x, runPhase: 0, runAmt: 0, rag: null, killZone: null, killBack: -1, swordFlung: false, severZone: null, sever: null, heldSide: null, deathKind: 'ragdoll', wound: null, notoBy: -1, holdT: 0, holdPose: null, feet: newFootLock(), look: null, flinch: null, bounce: null, face: new FaceDriver(),
    };
  });
  for (const v of views) silhouetteView(v, shapeFighters(m));
  applyMono();
}

/**
 * Roll past (presentation only; the sim just moves the fighter): tuck toward the hips and somersault
 * forward through the sidestep, untucking as it ends. frame < 0: not rolling.
 */
function rollPose(j: Joints, frame: number): Joints {
  if (frame < 0 || frame > DODGE_FRAMES + 2) return j;
  const u = Math.min(1, frame / DODGE_FRAMES);
  const tuck = Math.sin(Math.PI * u) * 0.5;                       // how far in toward the centre
  const th = 2 * Math.PI * (u * u * (3 - 2 * u));                 // one full turn, eased in and out
  const c = { x: 0, y: 0.62 - 0.12 * Math.sin(Math.PI * u), z: 0 };
  const cos = Math.cos(th), sin = Math.sin(th);
  const pt = (p: Vec3): Vec3 => {
    const x = p.x * (1 - tuck * 0.4), y = (p.y - c.y) * (1 - tuck), z = p.z * (1 - tuck);
    return { x, y: c.y + y * cos - z * sin, z: y * sin + z * cos };   // head goes forward and down first
  };
  const vec = (d: Vec3): Vec3 => ({ x: d.x, y: d.y * cos - d.z * sin, z: d.y * sin + d.z * cos });
  const out = { ...j } as Joints;
  for (const k of ['hips', 'neck', 'head', 'shoulderL', 'elbowL', 'handL', 'shoulderR', 'elbowR', 'handR', 'hipL', 'kneeL', 'footL', 'hipR', 'kneeR', 'footR', 'grip'] as const) out[k] = pt(j[k]);
  out.dir = vec(j.dir); out.chest = vec(j.chest); out.pelvisFwd = vec(j.pelvisFwd);
  return out;
}

/** Iaijutsu draw leaderboard: the fastest human draws on this machine (top 10, saved in the browser). */
const IAI_KEY = 'chanbara.iai.best';
type IaiRow = { ms: number; name: string; at: string };
const iaiBoard: IaiRow[] = (() => { try { return JSON.parse(localStorage.getItem(IAI_KEY) ?? '[]') as IaiRow[]; } catch { return []; } })();
let iaiSaved = -1, iaiRecord = false;
/** The line under the winner: each human's draw time, the best on this machine, and a new record. */
function iaiSub(m: Match): string {
  if (m.phase !== 'outcome' || !m.iai) return '';
  const st = m.iai;
  const rows = m.sides.flatMap((s, i) => { const ms = s.control.kind === 'human' ? reactionMs(st, i) : null; return ms === null ? [] : [{ i, ms }]; });
  if (iaiSaved !== m.roundSeq && !killReplay && !player) {
    iaiSaved = m.roundSeq;
    const before = iaiBoard[0]?.ms ?? Infinity;
    for (const r of rows) iaiBoard.push({ ms: r.ms, name: m.memberName(r.i), at: new Date().toISOString().slice(0, 10) });
    iaiBoard.sort((a, b) => a.ms - b.ms).splice(10);
    iaiRecord = rows.some((r) => r.ms < before);
    try { localStorage.setItem(IAI_KEY, JSON.stringify(iaiBoard)); } catch { /* private mode */ }
  }
  const mine = rows.map((r) => `${m.memberName(r.i)} ${r.ms} ms`).join(' · ');
  const best = iaiBoard[0] ? `best ${iaiBoard[0].ms} ms` : '';
  return [mine, iaiRecord ? 'NEW RECORD' : best].filter(Boolean).join(' · ');
}

/** Iaijutsu draw: the signal's clack, and each draw (the first one flashes the screen white). */
function iaiTick(st: IaiState, t: number): void {
  if (t === st.signalAt && st.fault < 0) { play('clap', { volume: 1 }); hud.pop(0.5); bark('いま！', { level: 'core', over: true }); stage.cue?.('signal'); }
  const drew = st.press.flatMap((p, i) => (p === t ? [i] : []));
  if (!drew.length) return;
  // The first draw: too soon, or very fast.
  if (st.press.filter((p) => p >= 0 && p <= t).length === drew.length) {
    const ms = reactionMs(st, drew[0]!);
    if (st.fault >= 0) bark('はやまったな。', { level: 'core', delay: 700, over: true });
    else if (ms !== null && ms < 260) bark('はやい！', { level: 'event', delay: 900, over: true });
  }
  play('draw', { volume: 0.9, rate: 1.2 });
  if (st.press.every((p, i) => p < 0 || p === t || drew.includes(i))) {
    const fl = document.querySelector<HTMLElement>('.iai-flash') ?? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'iai-flash' }));
    fl.style.cssText = 'position:fixed;inset:0;background:#fff8e8;pointer-events:none;z-index:40;opacity:0.85;transition:none';
    requestAnimationFrame(() => requestAnimationFrame(() => { fl.style.transition = 'opacity 0.35s ease-out'; fl.style.opacity = '0'; }));
  }
}

/** The iaijutsu draw shows the fighters as black silhouettes against the sunset (Sunset Field). */
// An overlay pass in flat near-black over each mesh (no material swap: the puppets are pooled and
// their own materials stay untouched for the other modes).
function silhouette(p: Puppet, on: boolean): void { p.setSilhouette(on, stage.silhouette ?? '#000000'); }
/**
 * Fighters as flat shapes: always in the draw; on silhouette stages unless Options > Silhouette fighters is
 * "Lit" (then they're drawn normally over the silhouetted stage). Dev: &lit=1 / &lit=0.
 */
const litParam = new URLSearchParams(location.search).get('lit');
const litFighters = (): boolean => (litParam ? litParam === '1' : localStorage.getItem(SIL_FIGHTERS_KEY) === 'lit');
function shapeFighters(m: Match): boolean { return m.structure === 'iai' || (!!stage.silhouette && !litFighters()); }
addEventListener('chanbara:silfighters', () => { applyEnv(scene, stageEnv(), S); if (match) for (const v of views) silhouetteView(v, shapeFighters(match)); });
/** The fighter on a silhouette stage (its dodge afterimages are tinted separately: afterTint). */
function silhouetteView(v: Pick<View, 'puppet' | 'ghost' | 'trail'>, on: boolean): void {
  silhouette(v.puppet, on);   // the ghost and trail use their own materials, tinted by afterTint()
}

/**
 * Shader warm-up: effects that stay hidden until something happens (charge glint, dodge ghost, wound
 * flash) compiled their shaders the first time they showed, stalling that frame by up to ~200 ms
 * mid-fight. For a few frames after the views are built (under the wipe) they are drawn faintly.
 */
function warmEffects(on: boolean): void {
  for (const v of views) {
    if (on) {
      v.glint.update(1, 0, false);
      for (const gm of v.ghost.root.getChildMeshes()) if (gm.material !== ghostMat() && !gm.metadata?.bladeLine) gm.material = ghostMat();
      v.ghost.setVisibility(0.05);
      const t0 = v.trail[0]; if (t0) { for (const gm of t0.root.getChildMeshes()) if (!gm.metadata?.bladeLine) gm.material = trailMat(); t0.setVisibility(0.05); }
      const pm = v.puppet.root.getChildMeshes()[0];
      if (pm) { pm.renderOverlay = true; pm.overlayAlpha = 0.002; }
    } else {
      v.glint.update(0, 0, false);
      v.ghost.setVisibility(0);
      for (const t of v.trail) t.setVisibility(0);
      const pm = v.puppet.root.getChildMeshes()[0];
      if (pm) { pm.renderOverlay = false; pm.overlayAlpha = 0; }
      if (match && shapeFighters(match)) silhouetteView(v, true);   // the warm-up borrowed the overlay
    }
  }
}

/** Demo mode draws its fighters from everyone whose weapon the sim can fight with (only the katana
 *  so far); new characters join automatically once their weapon exists. */
// Only Musashi for now (owner, 2026-12-22): every mode, attract included. Widen when more fighters are ready.
/** A gauntlet fight against a named character (the ninja, the bodyguard): their look, in their other colours in a mirror. */
function gauntletLook(gf: (typeof GAUNTLET)[number], mine: CharacterLook): Partial<Side> {
  const look = 'look' in gf ? ROSTER.find((l) => l.id === gf.look) : undefined;
  return look ? { look, costume: look === mine ? 1 : 0 } : {};
}
const DEMO_POOL: CharacterLook[] = ROSTER.filter((l) => l.id === 'musashi' || l.id === 'yojimbo' || l.id === 'ninja');
const PLAYABLE = DEMO_POOL;            // character select offers the same fighters
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
let demoBouts = 0;

/** Training room (training.ts): the dummy's settings, what just happened and the frame advantage. */
const dummy = new Dummy();
/** Guided lessons (lessons.ts), or null for free practice. */
let lessonRun: LessonRun | null = null;
const LESSONS_KEY = 'chanbara.lessons';
const lessonsDone = (): number => Number(localStorage.getItem(LESSONS_KEY) ?? 0);
/** Point the dummy at the current lesson (or back to defaults once they're all done). */
function applyLesson(): void {
  const l = lessonRun?.lesson;
  dummy.cfg = { ...defaultDummy(), ...(l?.dummy ?? {}) };
  trainingPanel();
}
function onLessonDone(): void {
  const run = lessonRun;
  if (!run) return;
  play('parry', { volume: 0.6, rate: 1.6 });
  bark('見事', { level: 'core' });
  try { localStorage.setItem(LESSONS_KEY, String(Math.max(lessonsDone(), run.k + 1))); } catch { /* private mode */ }
  window.setTimeout(() => {
    if (lessonRun !== run) return;
    run.next();
    if (run.finished) { lessonRun = null; dummy.last = 'All lessons done: free practice. Keys 1/2/3 change the dummy.'; }
    applyLesson();
  }, 1800);
}
let trainingShown = '';
function trainingPanel(): void {
  let el = document.querySelector<HTMLElement>('.training');
  if (mode !== 'training') { if (el) el.style.display = 'none'; trainingShown = ''; return; }
  const run = lessonRun, l = run?.lesson;
  if (run && l) {
    const pips = Array.from({ length: l.need }, (_, i) => `<i class="${i < run.prog ? 'on' : ''}"></i>`).join('');
    const done = run.doneAt >= 0;
    const html = `<div class="tlh"><span class="tlk">${run.k + 1} / ${run.list.length}</span><span class="tlj">${l.jp}</span>${l.title}<span class="tlp">${pips}</span></div>`
      + `<div class="tlesson">${done ? '<span class="tldone">見事 · Well done</span>' : glyphs(l.text)}</div><div class="th">N skip lesson · Esc menu</div>`;
    if (!el) { el = document.createElement('div'); el.className = 'training'; document.body.appendChild(el); }
    el.style.display = ''; el.classList.add('lesson');
    if (html !== trainingShown) { el.innerHTML = html; trainingShown = html; }
    return;
  }
  const c = dummy.cfg, a = dummy.advantage;
  const adv = a === null ? '' : `<span class="ta ${a > 0 ? 'plus' : a < 0 ? 'minus' : ''}">${a > 0 ? '+' : ''}${a} frames</span>`;
  const html = `<div><b>1</b> dummy: <em>${c.behaviour}</em> <b>2</b> stance: <em>${c.stance}</em> <b>3</b> cut: <em>${c.reverse ? 'reverse' : 'normal'}</em></div>`
    + `<div class="th">${BEHAVIOUR_HELP[c.behaviour]}</div>`
    + `<div class="tl">${dummy.last || 'cut the dummy, block it, dodge it…'} ${adv}</div>`;
  if (!el) { el = document.createElement('div'); el.className = 'training'; document.body.appendChild(el); }
  el.style.display = ''; el.classList.remove('lesson');
  if (html !== trainingShown) { el.innerHTML = html; trainingShown = html; }
}

/** How to Play (howto.ts): chapters played as scripted replays, captions on the page. */
let howto: { list: Chapter[]; k: number; slowAt: number; endAt: number } | null = null;
const GLYPH_HTML: Record<string, [string, string, string]> = {
  sq: ['□', '#e07ab3', 'normal'], tri: ['△', '#4fc29a', 'reverse'], ci: ['○', '#e2605a', 'dodge'], x: ['✕', '#6f9ee6', 'jump'], l1: ['L1', '#c9c2b4', 'catch'], r1: ['R1', '#c9c2b4', 'throw'],
};
function glyphs(text: string): string {
  return text.replace(/\[(sq|tri|ci|x|l1|r1)\]/g, (_, b: string) => {
    const [g, c, k] = GLYPH_HTML[b]!;
    return `<span class="hg" style="--c:${c}">${g}<i>${keyName(P1_KEYS[k as 'catch'])}</i></span>`;
  });
}
function startHowto(): void {
  start('bot');
  recorder = null;
  howto = { list: chapters(), k: -1, slowAt: -1, endAt: 0 };
  nextHowtoChapter();
}
function nextHowtoChapter(): void {
  if (!howto) return;
  const k = howto.k + 1;
  const ch = howto.list[k];
  if (!ch) { endHowto(); return; }
  howto.k = k;
  const p = new ReplayPlayer(chapterReplay(ch), () => MUSASHI);
  while (p.tick < INTRO_TICKS) p.step();
  p.match.world.fighters.forEach((f, i) => { f.stance = f.stanceFrom = ch.stances[i]!; });
  p.match.phaseTick = 1000;   // as chapterMatch: no BEGIN banner
  player = p; match = p.match;
  buildViews(match);
  effects.clear();
  lastRound = match.roundSeq; lastScreen = match.tug.seq;
  howto.slowAt = ch.slow ? firstEvent(ch, ch.slow) : -1;
  howto.endAt = INTRO_TICKS + ch.len;
  let el = document.querySelector<HTMLElement>('.howto');
  if (!el) { el = document.createElement('div'); el.className = 'howto'; document.body.appendChild(el); }
  el.style.display = '';
  el.innerHTML = `<div class="hh"><span class="hn">${k + 1} / ${howto.list.length}</span><b>${ch.title}</b><span class="hj">${ch.jp}</span></div><p>${glyphs(ch.caption)}</p><div class="hs">any key: skip</div>`;
}
function endHowto(): void {
  if (!howto) return;
  howto = null; player = null;
  const el = document.querySelector<HTMLElement>('.howto');
  if (el) el.style.display = 'none';
  start('demo', true);
  screens.reset('title');
  showMenu(true);
}
/** Slow motion around the chapter's big moment. */
function howtoSpeed(): number {
  if (!howto || howto.slowAt < 0 || !player) return 1;
  const t = player.tick - INTRO_TICKS - howto.slowAt;
  return t > -14 && t < 45 ? 0.25 : 1;
}

/** Watch a recorded match: the same Match, fed the recorded inputs (nobody can join in). */
function playReplay(data: ReplayData): void {
  start('bot');
  recorder = null;
  player = new ReplayPlayer(data, (id) => ROSTER.find((l) => l.id === id) ?? MUSASHI);
  match = player.match;
  buildViews(match);
  replayTag(true);
}

function start(m: Mode, keepMenu = false, keepParty = false): void {
  if (m === 'online') return;                       // online matches start from the lobby
  if (party && !keepParty) leaveOnline();
  if (killReplay) endKillReplay();                  // e.g. pressing start during the attract demo's replay
  mode = m;
  // Character select picks. A mirror match in the same colours tints player 2.
  // Dev: &p1=<id>&p2=<id> override the character select (e.g. &p2=yojimbo).
  const devLook = (k: string) => PLAYABLE.find((l) => l.id === devQ.get(k));
  const l1 = devLook('p1') ?? PLAYABLE[settings.picks.p1] ?? MUSASHI, l2 = devLook('p2') ?? PLAYABLE[settings.picks.p2] ?? MUSASHI;
  const c1 = settings.picks.alt1 ? 1 : 0;
  let c2 = settings.picks.alt2 ? 1 : 0;
  if (l1 === l2 && c1 === c2) c2 = 1 - c1;
  const human = (slot: number, name: string): Side => ({ name, look: slot === 0 ? l1 : l2, costume: slot === 0 ? c1 : c2, control: { kind: 'human', slot }, wins: 0 });
  // A bot plays player `slot`'s pick (look and costume). It used to choose its look by comparing costume
  // numbers, so with two different characters in the same costume the bot got player 1's character.
  const bot = (level: number, slot: number, name = `CPU Lv${level}`): Side => ({ name, look: slot === 0 ? l1 : l2, costume: slot === 0 ? c1 : c2, control: { kind: 'bot', level }, wins: 0 });
  if (m !== 'bot') gauntlet = null;
  const gf = gauntlet ? GAUNTLET[gauntlet.k] : undefined;
  const sides: Side[] =
    m === 'bot' && gf ? [human(0, 'P1'), { ...bot(gf.level, 1, gf.name), ...gauntletLook(gf, l1) }]
    : m === 'bot' ? [human(0, 'P1'), bot(settings.botLevel, 1)]
    : m === 'local' ? [human(0, 'P1'), human(1, 'P2')]
    : m === 'training' ? [human(0, 'P1'), human(1, 'DUMMY')]
    : m === 'demo' ? demoSides(bot)
    : [bot(settings.levelA, 0, `A · Lv${settings.levelA}`), bot(settings.levelB, 1, `B · Lv${settings.levelB}`)];
  // Brawl: fill up to settings.fighters with bots at the chosen level, everyone for themselves.
  if (!gf && (m === 'bot' || m === 'local' || m === 'botbot') && settings.fighters > 2 && settings.structure === 'duel' && !settings.queue)
    for (let i = 2; i < settings.fighters; i++) sides.push(bot(m === 'botbot' ? settings.levelB : settings.botLevel, i % 2, `CPU ${i + 1}`));
  saveReplay();
  const seed = settings.seed ?? (Date.now() % 100000) + 1;
  // Demo: every bout is a fresh random pairing on a random stage (the first honours ?stage=).
  const stageId = gf ? gf.stage as StageId : m === 'demo' && demoBouts++ > 0 ? nextDemoStage() : m !== 'demo' && settings.structure === 'iai' ? 'dusk' : settings.stage;
  match = new Match(sides, gf ? 1 : devFirst && m !== 'demo' && m !== 'training' ? devFirst : m === 'botbot' || m === 'demo' || m === 'training' ? 1e9 : settings.structure === 'iai' ? 3 : 5, seed, { ...settings.rules }, m === 'demo' || gf ? 'duel' : settings.structure, stageId, m === 'demo' || m === 'training' || gf ? 1 : settings.teamSize, m === 'demo' || m === 'training' || m === 'botbot' || gf ? 0 : settings.queue);
  recorder = m === 'bot' || m === 'local' ? new ReplayRecorder(match, seed) : null;
  player = null; savedRounds = 0;
  // The iaijutsu draw is always the silhouette version; the attract loop shows one now and then.
  const variant: StageVariant = gf ? 'normal' : m === 'demo' ? (Math.random() < 0.3 ? 'sil' : 'normal') : settings.structure === 'iai' ? 'sil' : settings.variant;
  setStage(stageId, variant);
  lastDemoStage = m === 'demo' ? curStageId() : lastDemoStage;
  buildViews(match);
  if (m === 'bot' || m === 'local') startLog(match, m, settings.stage);
  effects.clear();
  lastRound = match.roundSeq;
  lastScreen = match.tug.seq;
  paused = false;
  applyBlindLighting(m === 'bot' && settings.blind); blindLit = m === 'bot' && settings.blind;
  replayNames(null);
  trainingPanel();
  // Attract mode alternates bot bouts with real fights from the replay library.
  if (m === 'demo' && demoBouts % 2 === 0) { const lib = replayLibrary(); if (lib.length) startReplayBout(pick(lib)); }
  if (!keepMenu) showMenu(false);
}

function demoSides(bot: (level: number, slot: number, name?: string) => Side): [Side, Side] {
  const a = pick(DEMO_POOL), b = pick(DEMO_POOL);
  const level = () => 6 + Math.floor(Math.random() * 4);
  const sa = bot(level(), 0), sb = bot(level(), 1);
  return [{ ...sa, look: a, costume: 0 }, { ...sb, look: b, costume: a === b ? 1 : 0 }];   // a mirror match tints player 2
}

// ------------------------------------------------------------------------------------------
// Input: keyboard always works; each gamepad is claimed by pressing any button on it.

const padOrder: number[] = [];
let prevPadButtons: boolean[][] = [];
function scanPads(): { pressed: (pad: number, b: number) => boolean } {
  const pads = navigator.getGamepads();
  const now: boolean[][] = [];
  for (const p of pads) {
    if (!p) continue;
    now[p.index] = p.buttons.map((b) => b.pressed);
    if (now[p.index]!.some(Boolean) && !padOrder.includes(p.index)) padOrder.push(p.index);
    const slot = padOrder.indexOf(p.index);
    if (slot >= 0 && slot < 2 && (now[p.index]!.some(Boolean) || p.axes.some((a) => Math.abs(a) > 0.4))) usingPad[mode === 'local' ? slot : 0] = true;
  }
  const prev = prevPadButtons;
  prevPadButtons = now;
  return { pressed: (pad, b) => !!now[pad]?.[b] && !prev[pad]?.[b] };
}

function merge(a: Intent, b: Intent): Intent {
  const pick = (x: number, y: number) => (Math.abs(x) >= Math.abs(y) ? x : y);
  return {
    moveX: pick(a.moveX, b.moveX), moveY: pick(a.moveY, b.moveY),
    attackNormal: a.attackNormal || b.attackNormal, attackReverse: a.attackReverse || b.attackReverse,
    jump: a.jump || b.jump, dodge: a.dodge || b.dodge, catch: a.catch || b.catch, throw: !!(a.throw || b.throw),
  };
}

/** HUD preferences (saved): button prompts and showing the opponent's stance. */
const hudOpts = { prompts: true, learn: true, foeStance: true, look: 'film' as LookId, ...JSON.parse(localStorage.getItem('chanbara.hud') ?? '{}') as object } as { prompts: boolean; learn: boolean; foeStance: boolean; look: LookId };
/** Button presses per prompt button (all local players), saved: a label fades once it's been used LEARNED times. */
const LEARNED = 12;
const usedCounts: Partial<Record<Btn, number>> = JSON.parse(localStorage.getItem('chanbara.used') ?? '{}') as Partial<Record<Btn, number>>;
const prevShown: Intent[] = [];
const BTN_OF: [Btn, keyof Intent][] = [['sq', 'attackNormal'], ['tri', 'attackReverse'], ['ci', 'dodge'], ['x', 'jump'], ['l1', 'catch'], ['r1', 'throw']];
if (!(hudOpts.look in LOOKS)) hudOpts.look = 'film';
{ const ql = new URLSearchParams(location.search).get('look'); if (ql && ql in LOOKS) hudOpts.look = ql as LookId; }   // dev: ?look=game
const grain = new FilmGrain(document.body);
/** The look preset (Options > Look): colour grading in the PS1 post-process + film grain. The HUD keeps its colours. */
/**
 * Black-and-white looks: every UI layer goes through an SVG filter that turns it grey except strong
 * reds, so red is the only colour on screen (the 3D scene does the same in the PS1 post-process).
 */
document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="keep-red" color-interpolation-filters="sRGB">
  <feColorMatrix in="SourceGraphic" type="matrix" values=".3 .59 .11 0 0  .3 .59 .11 0 0  .3 .59 .11 0 0  0 0 0 1 0" result="grey"/>
  <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  4 -3.2 -3.2 0 -0.5" result="mask"/>
  <feComposite in="SourceGraphic" in2="mask" operator="in" result="red"/>
  <feMerge><feMergeNode in="grey"/><feMergeNode in="red"/></feMerge>
</filter></svg>
<style>html.mono #menu, html.mono .hud, html.mono .killsub, html.mono .ui-float, html.mono #debug { filter: url(#keep-red); }</style>`);

/**
 * With the PS1 filter on, the UI is pixelated at the same pixel size as the 3D view (screen height /
 * PS1.lines), so text and menus don't look sharper than the game: average each block (thin strokes
 * become grey blocks instead of vanishing), keep one sample per block, then grow it to fill the block.
 * The debug bar stays crisp (a dev tool).
 */
document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="pixelate" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
  <feConvolveMatrix id="pixelate-avg" order="3" kernelMatrix="1 1 1 1 1 1 1 1 1" divisor="9" edgeMode="none" preserveAlpha="false" result="avg"/>
  <feFlood id="pixelate-dot" x="1" y="1" width="1" height="1" flood-color="#fff"/>
  <feComposite id="pixelate-tile" width="3" height="3"/>
  <feTile result="grid"/>
  <feComposite in="avg" in2="grid" operator="in"/>
  <feMorphology id="pixelate-grow" operator="dilate" radius="1"/>
</filter>
<filter id="pixelate-hi" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
  <feConvolveMatrix id="pixelate-hi-avg" order="3" kernelMatrix="1 1 1 1 1 1 1 1 1" divisor="9" edgeMode="none" preserveAlpha="false" result="avg"/>
  <feFlood id="pixelate-hi-dot" x="1" y="1" width="1" height="1" flood-color="#fff"/>
  <feComposite id="pixelate-hi-tile" width="3" height="3"/>
  <feTile result="grid"/>
  <feComposite in="avg" in2="grid" operator="in"/>
  <feMorphology id="pixelate-hi-grow" operator="dilate" radius="1"/>
</filter></svg>
<style>
  /* Pictures and big lettering go through the block filter; small text uses the pixel font instead (.pxfont). */
  html.ps1 #menu .title-jp, html.ps1 #menu .title, html.ps1 #menu .logo-jp, html.ps1 #menu .logo, html.ps1 #menu .press,
  html.ps1 #menu .tile, html.ps1 #menu .ready-bar, html.ps1 #menu .vs-mark,
  html.ps1 #menu .vs-left, html.ps1 #menu .vs-right, html.ps1 #menu .room-code, html.ps1 #menu .winner,
  html.ps1 .hud .portrait, html.ps1 .hud .pips, html.ps1 .hud .doll,
  html.ps1 .hud .banner, html.ps1 .hud .callouts, html.ps1 .hud .tug { filter: url(#pixelate); }
  /* Lettering drawn as text (the kanji name) sits on the finer 480-line text grid. */
  html.ps1.uihi .hud .jpname, html.ps1.uihi #menu .plate-jp, html.ps1.uihi #menu .plate-en { filter: url(#pixelate-hi); }
  /* Tucked title logo: filter the unscaled menu layer (a filter on the scaled logo shrinks its grid to nothing). */
  html.ps1 #menu.title-tucked { filter: url(#pixelate); }
  html.ps1.mono #menu.title-tucked { filter: url(#keep-red) url(#pixelate); }
  /* The kill subtitle's lettering goes through the same filter as the rest of the screen's text. */
  html.ps1 .killsub .ks-text { filter: url(#pixelate-hi); }
</style>`);
/** Lock the game to 16:9: the largest 16:9 box that fits the window, centred (black bars around it). */
function fitFrame(): void {
  const W = window.innerWidth, H = window.innerHeight;
  let w = W, h = Math.round((W * 9) / 16);
  if (h > H) { h = H; w = Math.round((H * 16) / 9); }
  const st = document.documentElement.style;
  st.setProperty('--fx', Math.floor((W - w) / 2) + 'px'); st.setProperty('--fy', Math.floor((H - h) / 2) + 'px');
  st.setProperty('--fw', w + 'px'); st.setProperty('--fh', h + 'px');
  // Menus and the kill subtitle are laid out on a 1280 x 720 page and zoomed to the frame (index.html),
  // so they look the same at any window size.
  st.setProperty('--mz', String(h / 720));
}
fitFrame();
S.togglePs1(PS1.enabled);   // the PS1 setup sized the buffer before fitFrame gave the canvas its 16:9 box
// After the PS1 setup's own resize handler (which ran with the old size): re-fit, then re-apply it.
window.addEventListener('resize', () => { fitFrame(); S.togglePs1(PS1.enabled); });
let uiPixel = 0;
/** Keep the UI's pixel size in step with the 3D view's (call every frame; it only touches the DOM on change). */
let uiZoom = 0;
let uiSyncKey = '';
/**
 * The canvas's CSS size, kept by a ResizeObserver. Reading clientWidth/Height mid-frame forces the
 * browser to lay out the page right then if anything in the DOM changed (the kill frame adds labels
 * and callouts): that cost 8 ms on every first kill.
 */
const cvSize = { w: engine.getRenderingCanvas()!.clientWidth, h: engine.getRenderingCanvas()!.clientHeight };
// The canvas's CSS box is set by fitFrame (and can settle after the first layout, e.g. once fonts or the
// fullscreen button load), but the PS1 setup sized the render buffer at startup from whatever box the
// canvas had then: the first frames were stretched until a window resize. Re-fit the buffer whenever the
// box really changes (engine.resize only touches the canvas's width/height attributes, not its CSS box).
new ResizeObserver(([e]) => {
  if (!e) return;
  const changed = Math.abs(e.contentRect.width - cvSize.w) > 0.5 || Math.abs(e.contentRect.height - cvSize.h) > 0.5;
  cvSize.w = e.contentRect.width; cvSize.h = e.contentRect.height;
  if (changed) S.togglePs1(PS1.enabled);
}).observe(engine.getRenderingCanvas()!);

function syncUiPixels(): void {
  // Runs every frame: nothing to do unless the canvas size or the PS1 switch changed.
  const key = `${cvSize.h}|${PS1.enabled}|${PS1.lines}`;
  if (key === uiSyncKey) return;
  uiSyncKey = key;
  // The HUD is designed for a 640-line frame and scales exactly with it (no clamp or rounding, so it
  // looks the same at any window size).
  const z = (cvSize.h || 640) / 640;
  if (z !== uiZoom) { uiZoom = z; document.documentElement.style.setProperty('--uiz', String(z)); }
  const on = PS1.enabled;
  document.documentElement.classList.toggle('ps1', on);
  if (!on) return;
  const n = Math.max(2, Math.round((cvSize.h ?? 720) / PS1.lines));
  // Text grid: the PS1's 480-line hi-res mode (what many games used for text and menus), half the 3D's block.
  const h = cvSize.h ?? 720;
  // The zoomed menu layer (a 1280 x 720 page) uses the same text grid in reference pixels: one size at any window size.
  document.documentElement.style.setProperty('--pxm', 720 / (PS1.lines * 2) + 'px');
  document.documentElement.style.setProperty('--pxh', 640 / (PS1.lines * 2) + 'px');   // same, inside the HUD's --uiz zoom
  document.documentElement.style.setProperty('--px', Math.max(1, Math.round((h / (PS1.lines * 2)) * 4) / 4) + 'px');
  if (n === uiPixel) return;
  uiPixel = n;
  const hi = Math.round(h / (PS1.lines * 2));
  document.documentElement.classList.toggle('uihi', hi >= 2);
  setBlock('pixelate', n);
  if (hi >= 2) setBlock('pixelate-hi', hi);
}
/** Sets an SVG pixelate filter's block size to n screen pixels. */
function setBlock(id: string, n: number): void {
  const r = Math.ceil((n - 1) / 2);
  const set = (part: string, attrs: Record<string, string | number>) => { const el = document.getElementById(`${id}-${part}`); for (const [k, v] of Object.entries(attrs)) el?.setAttribute(k, String(v)); };
  set('avg', { order: n, kernelMatrix: Array(n * n).fill(1).join(' '), divisor: n * n });
  set('dot', { x: r, y: r });
  set('tile', { width: n, height: n });
  set('grow', { radius: r });
}
function applyMono(): void {
  const cv = engine.getRenderingCanvas();
  // The draw is always in colour: its whole picture is the red-gold sunset behind black figures.
  Object.assign(LOOK, LOOKS[match?.structure === 'iai' && mode !== 'demo' ? 'colour' : hudOpts.look]);
  document.documentElement.classList.toggle('mono', LOOK.mono > 0);
  grain.strength = LOOK.grain;
  grain.enabled = LOOK.grain > 0;
}
const saveHud = () => localStorage.setItem('chanbara.hud', JSON.stringify(hudOpts));
/** Which device each local player used last, so prompts show pad glyphs or keyboard keys. */
const usingPad = [false, false];
let shownIntents: Intent[] = [];

/** Each local player's control level (src/input/controls.ts), applied between their pad/keys and the game. */
const controlLevels = CONTROL_LEVELS_LIVE;
const controlFilters = [new ControlFilter(), new ControlFilter()];
/** The fighter a local input slot drives (for the filter: picking up a sword while disarmed). */
function slotFighter(slot: number): Fighter | null {
  if (!match) return null;
  if (mode === 'online') return net && net.slot !== null ? match.world.fighters[net.slot] ?? null : null;
  const i = match.sides.findIndex((s) => s.control.kind === 'human' && s.control.slot === slot);
  return i >= 0 ? match.world.fighters[i] ?? null : null;
}
function humanIntents(): Intent[] {
  const raw = readHumanIntents();
  const humans = mode === 'training' ? 1 : 2;   // training: index 1 is the dummy
  shownIntents = raw.map((it, i) => (i < humans ? controlFilters[i]!.filter(it, controlLevels[i]!, slotFighter(i)) : it));
  return shownIntents;
}
function readHumanIntents(): Intent[] {
  if (mode === 'local') return [input.read(P1_KEYS, padOrder[0] ?? null), input.read(P2_KEYS, padOrder[1] ?? null)];
  if (mode === 'bot' || mode === 'online') return [merge(input.read(P1_KEYS, padOrder[0] ?? null), input.read(P2_KEYS, null))];
  if (mode === 'training' && match) return [merge(input.read(P1_KEYS, padOrder[0] ?? null), input.read(P2_KEYS, null)), dummy.intent(match.world)];
  return [];
}

// ------------------------------------------------------------------------------------------
// Online: the party (party.ts: a room of up to 8 that stays together between matches), the
// rollback session when you fight, and the spectator feed when you watch.

type OnlineState = { s: 'idle'; error?: string } | { s: 'working'; text: string } | { s: 'lobby'; code: string };
let online: OnlineState = { s: 'idle' };
let party: Party | null = null;
/** The party match in progress on this machine: fighting (slot 0/1, rollback) or watching (spectator). */
let net: { party: Party; slot: number | null; session: RollbackSession<MatchSnapshot> | null; spect: Spectator | null; lastNet: number; ending: boolean } | null = null;
/** "Get ready": the next pair called by the host, and when the auto-start fires (local clock). */
let partyCall: { ids: string[]; at: number } | null = null;
const PARTY_OVER_TICKS = 330;      // after the match is decided: victory pose + line, then back to the lobby
const PARTY_AUTOSTART_S = 12;      // the lobby's countdown before the next match starts by itself
let autoStartTimer = 0;
let partyAutoStart = true;

// The lobby's countdown: tick the number in place once a second.
window.setInterval(() => {
  if (!partyCall || partyCall.at === Infinity) return;
  const secs = Math.max(0, Math.ceil((partyCall.at - performance.now()) / 1000));
  document.querySelectorAll('#menu .cd').forEach((el) => { el.textContent = String(secs); });
}, 250);

const NAME_KEY = 'chanbara.name';
function myName(): string { return localStorage.getItem(NAME_KEY) || 'Player'; }
function myLook(): string { return localStorage.getItem('chanbara.look') || PLAYABLE[settings.picks.p1]?.id || MUSASHI.id; }

function leaveOnline(error?: string): void {
  if (mode === 'online') { saveReplay(); recorder = null; }
  clearTimeout(autoStartTimer);
  party?.close();
  party = null; net = null; partyCall = null;
  if (mode === 'online') match = null;
  online = { s: 'idle', error };
  chatLog.length = 0;
  screens.reset('title', 'main', 'online');
}
const chatLog: { from: string; text: string }[] = [];

function wireParty(p: Party): void {
  party = p;
  p.onClose = (why) => { if (party === p) leaveOnline(why); };
  p.onChange = () => {
    // Host: a fighter left mid-match = the match ends; anyone joining mid-match starts watching it.
    const f = p.lobby.fighters;
    if (p.isHost && f && !f.every((id) => p.member(id))) hostEndMatch(true);
    // Tournament: whoever left loses their next match by walkover.
    else if (p.isHost && p.lobby.bracket && settleBracket(p.lobby.bracket, (id) => !!p.member(id))) { announceBracket(p); p.sendRoster(); }
    if (p.isHost && dev.autoStart && !p.lobby.fighters && p.lobby.queue.length >= dev.autoStart) hostStart();   // ?host=CODE: start as soon as enough are in (&players=N)
    renderMenu();
  };
  p.onMessage = (w, from) => {
    if (w.k === 'net') { if (net?.session) { net.lastNet = performance.now(); net.session.receive(w.m); } }
    else if (w.k === 'feed') net?.spect?.push(w.start, w.ins);
    else if (w.k === 'roster') { renderMenu(); if (p.isHost && p.lobby.fighters) catchUpLateJoiners(); }
    else if (w.k === 'start') startPartyMatch(w.s, w.fighters, w.names, w.looks, w.feed);
    else if (w.k === 'end') endPartyMatch();
    else if (w.k === 'call') { partyCall = { ids: w.ids, at: w.secs === null ? Infinity : performance.now() + w.secs * 1000 }; if (w.ids.includes(p.me)) play('clash', { volume: 1, rate: 0.7 }); renderMenu(); }
    else if (w.k === 'chat') { chatLog.push({ from: w.from ?? '', text: String(w.text).slice(0, 160) }); renderMenu(); }
    void from;
  };
}

const dev: { autoStart: number; netbot: number; kind?: MatchKind } = { autoStart: 0, netbot: 0 };   // dev/testing: ?host=CODE auto-starts (&players=N), &netbot=LEVEL plays for you
let netBot: Bot | null = null;

async function hostRoom(fixedCode?: string): Promise<void> {
  online = { s: 'working', text: 'Creating a room…' };
  renderMenu();
  try {
    const code = fixedCode ?? newRoomCode();
    const p = await Party.host(code, { name: myName(), look: myLook() });
    wireParty(p);
    const devFirst = Number(devQ.get('first') ?? 0);
    if (devFirst >= 1) p.lobby.firstTo = Math.min(9, devFirst);   // dev: &first=N
    if (dev.kind) p.lobby.kind = dev.kind;
    online = { s: 'lobby', code };
    p.sendRoster();
  } catch (e) { online = { s: 'idle', error: (e as Error).message }; }
  renderMenu();
}

async function joinRoom(raw: string): Promise<void> {
  const code = normalizeCode(raw);
  if (code.length !== 4) { online = { s: 'idle', error: 'Room codes are 4 letters.' }; renderMenu(); return; }
  online = { s: 'working', text: `Joining ${code}…` };
  renderMenu();
  try {
    const p = await Party.join(code, { name: myName(), look: myLook() });
    wireParty(p);
    online = { s: 'lobby', code };
  } catch (e) { online = { s: 'idle', error: (e as Error).message }; }
  renderMenu();
}

/** Host: start the next match from the front of the queue (2 for a duel, 4 for 2v2, 3-4 for a free-for-all). */
function hostStart(): void {
  const p = party;
  const n = p ? matchSize(p.lobby) : 0;
  if (!p?.isHost || p.lobby.fighters || n < 2) return;
  clearTimeout(autoStartTimer);
  // Tournament: draw a new one when none is under way (everyone in the room, by lot).
  if (p.lobby.kind === 'bracket' && !tournamentLive(p.lobby)) {
    const b = newBracket(p.lobby.queue);
    settleBracket(b, (id) => !!p.member(id));
    p.lobby.bracket = b;
    p.broadcast({ k: 'chat', from: '', text: `A tournament for ${p.lobby.queue.length}: the draw is made.` });
  }
  const teams = nextIsTeams(p.lobby);
  // Slots are sides. In 2v2 the first two in the line are a team, and a side's team is slot % 2.
  const ids = nextFighters(p.lobby);
  if (ids.length < 2) return;
  const mem = ids.map((id) => p.member(id)!);
  const looks = mem.map((m) => (PLAYABLE.some((l) => l.id === m.look) ? m.look : MUSASHI.id));
  // Costumes: in 2v2 each team wears its own colours (team A the first costume, team B the alternate),
  // so you can tell friend from foe; otherwise a repeated character gets the other costume.
  const costumes = ids.map((_, i) => (teams ? i % 2 : looks.slice(0, i).filter((l) => l === looks[i]).length % 2));
  const structure = n > 2 ? 'duel' : settings.structure;      // tug of war and the draw are 1v1
  const s: StartSettings = { seed: (Date.now() % 100000) + 1, stage: settings.stage, variant: structure === 'iai' ? 'sil' : settings.variant, rules: { ...settings.rules }, costumes, firstTo: p.lobby.firstTo, structure, teamSize: 1, queue: 0, ...(teams ? { teams: true } : {}) };
  p.lobby.fighters = ids;
  p.lobby.teams = teams;
  p.feed = new FeedBuilder(ids.length);
  partyCall = null;
  p.sendRoster();
  p.broadcast({ k: 'start', s, fighters: ids, names: mem.map((m) => m.name), looks, feed: [] });
}
let lastStart: { s: StartSettings; names: string[]; looks: string[] } | null = null;

/** Host: anyone who joined after the match began gets it from the first frame, to fast-forward. */
const caughtUp = new Set<string>();
function catchUpLateJoiners(): void {
  const p = party, f = p?.lobby.fighters;
  if (!p || !f || !lastStart || !p.feed) return;
  for (const m of p.members) {
    if (m.id === p.me || f.includes(m.id) || caughtUp.has(m.id)) continue;
    caughtUp.add(m.id);
    p.sendTo(m.id, { k: 'start', s: lastStart.s, fighters: f, names: lastStart.names, looks: lastStart.looks, feed: p.feed.all });
  }
}

function startPartyMatch(s: StartSettings, ids: string[], names: string[], looks: string[], feed: number[]): void {
  const p = party;
  if (!p) return;
  if (net && mode === 'online') return;                      // already in it (a late catch-up start)
  lastStart = { s, names, looks };
  if (p.isHost) { caughtUp.clear(); for (const m of p.members) caughtUp.add(m.id); }
  partyCall = null;
  if (killReplay) endKillReplay();
  replayTag(false);                                         // the lobby's attract demo may have been showing a recorded fight
  mode = 'online';
  const n = ids.length, slot = ids.indexOf(p.me);
  const me = slot >= 0 ? slot : null;
  const lookOf = (id: string | undefined) => PLAYABLE.find((l) => l.id === id) ?? MUSASHI;
  const side = (i: number): Side => ({ name: `${names[i] ?? `P${i + 1}`}${i === me ? ' (you)' : ''}`, look: lookOf(looks[i]), costume: s.costumes[i] ?? 0, control: { kind: 'human', slot: i }, wins: 0 });
  const m = new Match(ids.map((_, i) => side(i)), s.firstTo, s.seed, s.rules, s.structure ?? 'duel', s.stage ?? 'dojo', 1, 0, !!s.teams);
  m.rematchOnInput = false;
  match = m;
  startLog(m, 'online', s.stage ?? settings.stage);
  setStage(s.stage as StageId, s.variant ?? 'normal');
  buildViews(m);
  effects.clear();
  lastRound = m.roundSeq;
  lastScreen = m.tug.seq;
  paused = false;
  applyBlindLighting(false);
  const rec = new ReplayRecorder(m, s.seed, n);
  recorder = rec; player = null; savedRounds = 0;
  const saveRounds = () => { if (m.log.length !== savedRounds) { savedRounds = m.log.length; saveReplay(); } };
  if (me !== null) {
    const game: RollbackGame<MatchSnapshot> = {
      save: () => m.snapshot(), load: (x) => m.restore(x), step: (inputs) => m.step(inputs), hash: () => hashWorld(m.world),
    };
    const session = new RollbackSession(game, me, (msg) => party?.sendNet(msg), 2, 10, (_f, resim) => { if (!resim) afterTick(m); }, n);
    // Online replays record confirmed frames only (never a prediction a rollback later fixed).
    session.onConfirmed = (_f, ins) => { rec.recordPacked(ins); saveRounds(); };
    net = { party: p, slot: me, session, spect: null, lastNet: performance.now(), ending: false };
    netBot = dev.netbot ? new Bot(me, dev.netbot, s.seed + me) : null;
  } else {
    const spect = new Spectator((ins) => m.step(ins), (_f, catchingUp) => { if (!catchingUp) afterTick(m); }, n);
    net = { party: p, slot: null, session: null, spect, lastNet: performance.now(), ending: false };
    spect.push(0, feed);
    netBot = null;
    // Watchers record too: the feed is the confirmed inputs.
    const recordFeed = (ins: readonly number[]) => { for (let k = 0; k + n <= ins.length; k += n) rec.recordPacked(ins.slice(k, k + n)); };
    const origPush = spect.push.bind(spect);
    spect.push = (start, ins) => { origPush(start, ins); recordFeed(ins); saveRounds(); };
    recordFeed(feed);
  }
  showMenu(false);
}

/** Host: the match is over (or a fighter left): score it, move the queue, send everyone back. */
function hostEndMatch(abandoned = false): void {
  const p = party, m = match, f = p?.lobby.fighters;
  if (!p?.isHost || !f) return;
  const l = p.lobby;
  const result = m && mode === 'online' ? partyResult(m, f, abandoned) : null;
  const winners = result?.winners ?? (result?.winner ? [result.winner] : []);
  if (result) {
    l.last = result;
    l.games++;
    result.ids.forEach((id, i) => {
      const t = (l.table[id] ??= { w: 0, l: 0, kills: 0, deaths: 0 });
      if (winners.includes(id)) t.w++; else if (winners.length) t.l++;
      t.kills += result.stats[i]!.kills; t.deaths += result.stats[i]!.deaths ?? 0;
    });
  }
  advanceQueue(l, winners);
  // Tournament: the winner goes through (a draw or an abandoned match with nobody left standing is played again).
  const wasLive = tournamentLive(l);
  if (wasLive && l.bracket && winners.length === 1) recordBracket(l.bracket, f, winners[0]!);
  if (l.bracket) settleBracket(l.bracket, (id) => !!p.member(id));
  l.fighters = null;
  p.feed = null;
  p.sendRoster();
  p.broadcast({ k: 'end' });
  if (wasLive) announceBracket(p);
  // The next match is called, except after a tournament's final (the host starts the next one).
  const ids = wasLive && !tournamentLive(l) ? [] : nextFighters(l);
  if (ids.length >= 2) {
    const secs = dev.autoStart ? 3 : partyAutoStart ? PARTY_AUTOSTART_S : null;
    p.broadcast({ k: 'call', ids, secs });
    if (secs !== null) autoStartTimer = window.setTimeout(() => hostStart(), secs * 1000);
  }
}

/** Host: tell the room what the tournament's state means: the champion, or which round is next. */
function announceBracket(p: Party): void {
  const b = p.lobby.bracket;
  if (!b || p.lobby.kind !== 'bracket') return;
  const champ = bracketChampion(b), name = (id: string) => p.member(id)?.name ?? id;
  if (champ !== undefined) { p.broadcast({ k: 'chat', from: '', text: champ ? `${name(champ)} wins the tournament! 優勝` : 'The tournament is over: nobody is left.' }); return; }
  const nx = nextBracketPair(b);
  if (nx) p.broadcast({ k: 'chat', from: '', text: `${roundName(b, nx.round)}: ${name(nx.ids[0])} vs ${name(nx.ids[1])}` });
}

/** The scoreboard entry for a finished party match (host). Per-fighter numbers come from the round log:
 *  a round's winner is a side (a team in 2v2, where every member gets the credit). */
function partyResult(m: Match, ids: string[], abandoned: boolean): MatchResult {
  const stats: FighterTally[] = ids.map(() => ({ kills: 0, deaths: 0, perfects: 0, evades: 0, catches: 0, throws: 0, dishonour: 0, fastest: 0 }));
  for (const r of m.log) {
    if (r.winner < 0) continue;
    ids.forEach((_, i) => {
      const t = stats[i]!;
      if (m.teamOf(i) !== r.winner) { if (r.how !== 'timeout') t.deaths = (t.deaths ?? 0) + 1; return; }
      if (r.how !== 'timeout') t.kills++;
      if (!t.fastest || r.ticks < t.fastest) t.fastest = r.ticks;
      if (r.dishonour === r.winner) t.dishonour++;
    });
  }
  const wins = m.sides.map((s) => s.wins);
  const present = ids.filter((id) => party?.member(id));
  // Abandoned: in a duel the one who stayed wins; with more fighters nobody does.
  const mw = m.matchWinner;
  const winners = abandoned ? (ids.length === 2 && present.length === 1 ? present : [])
    : mw >= 0 ? ids.filter((_, i) => m.teamOf(i) === mw) : [];
  const names = ids.map((id, i) => party?.member(id)?.name ?? m.sides[i]?.name ?? id);
  return { ids, names, wins, winner: winners[0] ?? null, winners, teams: m.teams || undefined, rounds: m.log.length, stats, accolades: accolades(m, names, stats, wins) };
}

/** Smash-style end-of-match awards. Only ones that actually happened are given. In 2v2 a team earns them together. */
function accolades(m: Match, names: readonly string[], stats: readonly FighterTally[], wins: readonly number[]): MatchResult['accolades'] {
  const out: MatchResult['accolades'] = [];
  // One entry per team (a side's team is named after its captain, side 0 or 1 in 2v2).
  const teams = names.map((_, i) => i).filter((i) => m.teamOf(i) === i);
  const who = (t: number) => m.teammates(t).map((k) => names[k]).join(' & ');
  const fast = teams.filter((i) => stats[i]!.fastest > 0).sort((a, b) => stats[a]!.fastest - stats[b]!.fastest)[0];
  if (fast !== undefined) out.push({ title: 'SWIFTEST BLADE', jp: '神速', who: who(fast), why: `a kill ${(stats[fast]!.fastest / TICK_RATE).toFixed(1)} s into a round` });
  const w = m.matchWinner;
  if (w >= 0) {
    const others = teams.filter((t) => t !== w);
    if (others.every((t) => wins[t] === 0) && wins[w]! >= 2) out.push({ title: 'FLAWLESS', jp: '完勝', who: who(w), why: `won ${wins[w]}–0` });
    // Came back from two or more rounds behind the leader.
    const tally = new Map<number, number>(teams.map((t) => [t, 0]));
    let worst = 0;
    for (const r of m.log) {
      if (r.winner >= 0) tally.set(r.winner, (tally.get(r.winner) ?? 0) + 1);
      const best = Math.max(0, ...others.map((t) => tally.get(t) ?? 0));
      worst = Math.max(worst, best - (tally.get(w) ?? 0));
    }
    if (worst >= 2) out.push({ title: 'COMEBACK', jp: '逆転', who: who(w), why: `won from ${worst} rounds down` });
  }
  const dis = teams.find((i) => stats[i]!.dishonour > 0);
  if (dis !== undefined) out.push({ title: 'DISHONOURED', jp: '卑怯', who: who(dis), why: `${stats[dis]!.dishonour} dishonourable kill${stats[dis]!.dishonour > 1 ? 's' : ''}` });
  const long = m.log.reduce((a, r) => (r.ticks > a.ticks ? r : a), m.log[0] ?? { ticks: 0, winner: -1 } as RoundLog);
  if (long.ticks > 20 * TICK_RATE && long.winner >= 0 && names[long.winner]) out.push({ title: 'WAR OF NERVES', jp: '我慢', who: who(long.winner), why: `outlasted a ${Math.round(long.ticks / TICK_RATE)} s standoff` });
  return out;
}

/** Everyone: the host ended the match: back to the lobby, the party still together. */
function endPartyMatch(): void {
  if (mode === 'online') { saveReplay(); recorder = null; }
  net = null; netBot = null;
  if (killReplay) endKillReplay();
  start('demo', true, true);
  screens.reset('title', 'main', 'online', 'lobby');
  showMenu(true);
}

// renderOnline: replaced by the lobby screen (menus.ts).

// ------------------------------------------------------------------------------------------
// Feel: screen shake, flashes, blood, sparks, the blind prototype's sound pings.

let shake = 0;
let punch = 0;                       // camera push toward the action on big moments (decays)
const GLINT = { high: '#ffffff', mid: '#ffe08a', low: '#ff9a7a' } as const;

/** World position of a fighter's sword tip (for the glint; presentation only). */
function tipOf(f: Fighter): Vector3 {
  const j = jointsOf(f), d = f.weapon.bladeStart + f.weapon.bladeLength;
  const p = toWorld(f, { x: j.handR.x + j.dir.x * d, y: j.handR.y + j.dir.y * d, z: j.handR.z + j.dir.z * d });
  return new Vector3(p.x, p.y, p.z);
}

/** An expanding ring at a perfect defense. */
function shockwave(at: Vector3): void {
  const ring = MeshBuilder.CreateTorus('shock', { diameter: 0.3, thickness: 0.015, tessellation: 24 }, scene);
  ring.material = flat(scene, '#fff6d8');
  ring.position.copyFrom(at);
  ring.rotation.z = Math.PI / 2;
  rings.push({ mesh: ring, t: 0 });
}
let renderFrame = 0;
let lastRound = 0;
let lastScreen = 0;                  // tug of war: screen changes wipe like new rounds
const rings: { mesh: Mesh; t: number }[] = [];
let BLIND_TARGET = 1;
let blindLit = false;
/** Who the local player can't see: the blind prototype's opponent, or (dirt kick) their foe while dirt is in
 *  their eyes. Only with one local human: a shared screen can't hide anything from one player. */
const blindOn = (): boolean => {
  if (mode === 'bot' && settings.blind) { BLIND_TARGET = 1; return true; }
  return dirtBlind() !== null;
};
/** The local player's fighter while dirt is in their eyes (and sets BLIND_TARGET to their foe). */
function dirtBlind(): Fighter | null {
  const me = localHumans();
  if (me.length !== 1 || !match || killReplay || match.phase !== 'fight') return null;
  const f = match.world.fighters[me[0]!];
  if (!f || f.blind <= 0 || f.state.t === 'dead') return null;
  const foe = match.world.fighters.findIndex((o) => o.team !== f.team && o.state.t !== 'dead');
  if (foe < 0) return null;
  BLIND_TARGET = foe;
  return f;
}

function applyBlindLighting(on: boolean): void {
  applyEnv(scene, stageEnv(), S);
  if (!on) return;
  S.hemi.intensity *= 0.3;
  S.sun.intensity *= 0.2;
  scene.fogStart = 1.5;
  scene.fogEnd = 7;
}

function ping(i: number, strength: number): void {
  const v = views[i];
  const f = match?.world.fighters[i];
  if (!v || !f) return;
  v.vis = Math.max(v.vis, strength);
  const ring = MeshBuilder.CreateTorus('ping', { diameter: 0.4, thickness: 0.02, tessellation: 16 }, scene);
  ring.material = flat(scene, '#e8e2d0');
  ring.position.set(f.pos.x, 0.05 + f.pos.y, f.pos.z);
  rings.push({ mesh: ring, t: 0 });
}

/** Footstep puff colour per stage ground. */
/** What a standoff gust carries on each stage (none indoors). */
const GUST_COLOR: Record<string, string> = { snow: '#f4f7fa', bamboo: '#9aa86a', grass: '#b5a35a', dusk: '#c8925a', rain: '#6e7a5a', cherry: '#f5bfd0', hill: '#f5bfd0' };
let standT = 0, standX: number[] = [];
/**
 * Standoff wind: both fighters hold still, apart, for a couple of seconds and a gust blows through
 * (leaves / snow / petals, a breath of wind, headbands streaming). Render-only, so random is fine.
 */
function standoffWind(m: Match, dt: number): void {
  WIND.gust = Math.max(0, WIND.gust - dt * 0.45);
  const fs = m.world.fighters.filter((f) => f.state.t !== 'dead');
  const still = m.phase === 'fight' && fs.length === 2 && !killReplay && fs.every((f, i) => f.state.t === 'idle' && Math.abs(f.pos.x - (standX[i] ?? f.pos.x)) < 0.004)
    && Math.abs(fs[0]!.pos.x - fs[1]!.pos.x) > 2.2;
  standX = fs.map((f) => f.pos.x);
  standT = still ? standT + dt : Math.min(standT, 0);   // moving resets the wait (but not a gust cooldown)
  const col = GUST_COLOR[m.stage];
  if (standT < 2.4 || !col) return;
  standT = -4;   // another gust if they keep waiting
  WIND.dir = Math.random() < 0.5 ? 1 : -1; WIND.gust = 1;
  effects.gust((fs[0]!.pos.x + fs[1]!.pos.x) / 2, WIND.dir, col, 80);
  const w = play('wind', { volume: 0.55, rate: 1.1 });
  if (w) window.setTimeout(() => { try { w.stop(); } catch { /* already done */ } }, 3800);
}
/** Fighters who lost their topknot this round (reset with the round). */
const topknotCut = new Set<number>();
(window as unknown as { __topknot: Set<number> }).__topknot = topknotCut;
/**
 * Topknot cut: a live blade that passes just over the head (within TOPKNOT_R of the topknot, but
 * clear of the head itself) shears the topknot off. A hair from death: the fight goes on.
 * Render-only (the sim never knows), so it can't change a result.
 */
const TOPKNOT_R = 0.12;
const TOPKNOT_FORCE = new URLSearchParams(location.search).get('topknot') === '1';   // dev: the first live blade near anyone cuts their topknot
function topknotCheck(m: Match, f: Fighter, i: number): void {
  if (topknotCut.has(i) || m.phase !== 'fight' || f.state.t === 'dead' || killReplay) return;
  const j = jointsOf(f);
  const knot = { x: j.head.x - f.facing * 0.04, y: j.head.y + 0.17, z: j.head.z };
  for (const a of m.world.fighters) {
    if (a === f || a.team === f.team) continue;
    const s = bladeSegment(a);
    if (!s) continue;
    // The blade moves several cm a frame: test this frame's blade and the paths its tip and middle swept.
    const mid = (q: { a: typeof s.a; b: typeof s.a }) => ({ x: (q.a.x + q.b.x) / 2, y: (q.a.y + q.b.y) / 2, z: (q.a.z + q.b.z) / 2 });
    const segs = [s, ...(a.lastBlade ? [{ a: a.lastBlade.b, b: s.b }, { a: mid(a.lastBlade), b: mid(s) }] : [])];
    const near = segs.some((q) => closestSegSeg(q.a, q.b, knot, knot).dist2 < TOPKNOT_R * TOPKNOT_R);
    const head = closestSegSeg(s.a, s.b, j.head, j.head).dist2 < 0.16 * 0.16;
    if (!(near && !head) && !(TOPKNOT_FORCE && Math.abs(a.pos.x - f.pos.x) < 2.2)) continue;
    topknotCut.add(i);
    effects.tuft(new Vector3(knot.x, knot.y, knot.z), new Vector3(a.facing * 1.6, 0.9, 0), '#16100e');
    play('swing', { volume: 0.5, rate: 1.6 });
    hud.callout(m.world.fighters.indexOf(a), 'TOPKNOT', '髷 · a hair\u2019s breadth from death', '#6a6a6a', 1.6);
    return;
  }
}
const PUFF_COLOR: Record<string, string> = { snow: '#eef2f6', dojo: '#9c8466', bamboo: '#7d7050', grass: '#8f9a64', dusk: '#a08a62', rain: '#5a4a38', cherry: '#f2b8c8', hill: '#f2b8c8' };
let trailMatCache: StandardMaterial | null = null;
/** The afterimage trail's colour: BB2's cyan (the mono look keeps only red, so it greys out there). */
function trailMat(): StandardMaterial {
  if (trailMatCache && trailMatCache.getScene() === scene) return afterTint(trailMatCache, '#38e0ff');
  const g = new StandardMaterial('trail', scene);
  g.disableLighting = true; g.emissiveColor = Color3.FromHexString('#38e0ff');
  g.diffuseColor = Color3.Black(); g.specularColor = Color3.Black(); g.needDepthPrePass = true;
  return (trailMatCache = g);
}
let ghostMatCache: StandardMaterial | null = null;
/** Afterimages on a silhouette stage are shadows in its dark tone, not a lit cyan copy. */
function afterTint(m: StandardMaterial, normal: string): StandardMaterial {
  const want = stage.silhouette && match && shapeFighters(match) ? stage.silhouette : normal;
  if (m.metadata !== want) { m.emissiveColor = Color3.FromHexString(want); m.metadata = want; }
  return m;
}
function ghostMat(): StandardMaterial {
  if (ghostMatCache && ghostMatCache.getScene() === scene) return afterTint(ghostMatCache, '#9cc8ff');
  const g = new StandardMaterial('ghost', scene);
  g.disableLighting = true;
  g.emissiveColor = Color3.FromHexString('#9cc8ff');
  g.diffuseColor = Color3.Black(); g.specularColor = Color3.Black();
  g.needDepthPrePass = true;           // the ghost hides its own back parts
  return (ghostMatCache = g);
}

/** Weapons lying on the floor (world.drops), rebuilt whenever the list changes (it's replaced, never mutated). */
let dropNodes: TransformNode[] = [];
let shownDrops: unknown = null;
/** Owners whose dropped sword is still in the air after a flick (hidden until the flyer lands), until ms. */
const flickHide = new Map<number, number>();
function drawDrops(m: Match | null): void {
  const drops = m?.world.drops ?? [];
  const now = performance.now();
  for (const n of dropNodes) n.setEnabled(!((flickHide.get(n.metadata as number) ?? 0) > now));
  if (drops === shownDrops) return;
  shownDrops = drops;
  for (const n of dropNodes) n.dispose();
  dropNodes = drops.map((d) => {
    const n = new TransformNode('drop', scene);
    const part = (w: number, h: number, dd: number, x: number, color: string) => {
      const b = MeshBuilder.CreateBox('drop-part', { width: w, height: h, depth: dd }, scene);
      b.material = flat(scene, color); b.parent = n; b.position.x = x;
    };
    part(0.72, 0.012, 0.03, 0.12, '#cfd4d8');        // blade
    part(0.025, 0.03, 0.07, -0.25, '#3a2f22');       // tsuba
    part(0.24, 0.028, 0.032, -0.38, '#2a2320');      // wrapped handle
    n.position.set(d.x, 0.02, d.z + 0.15);
    n.rotation.y = (Math.random() - 0.5) * 0.8;
    n.metadata = d.owner;
    n.setEnabled(!((flickHide.get(d.owner) ?? 0) > now));
    return n;
  });
}

/**
 * Stance markers over each fighter's head (上 中 下, the current one lit), where you're looking when
 * you read your opponent. While a stance change is under way the target blinks and an arrow shows
 * the direction. Hidden for the opponent when Options > Enemy stance is off.
 */
const stanceEls: HTMLDivElement[] = [];
const ladderEls: HTMLDivElement[] = [];
function drawStanceMarkers(m: Match | null): void {
  const show = !!m && mode !== 'demo' && !menuOpen && (m.phase === 'fight' || m.phase === 'intro') && m.structure !== 'iai';   // the draw is all silhouettes
  const view = m ? hudView(m) : null;
  const cv = engine.getRenderingCanvas()!;
  (m?.world.fighters ?? []).forEach((f, i) => {
    let el = stanceEls[i];
    if (!el) {
      el = document.createElement('div');
      Object.assign(el.style, { position: 'fixed', zIndex: '5', pointerEvents: 'none', transform: 'translate(-50%, -100%)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', font: 'bold 15px/1 serif' });
      el.className = 'ui-float';
      document.body.appendChild(el); stanceEls[i] = el;
    }
    const mine = !view || view.players.some((p) => p.index === i);
    const v = views[i];
    const unseen = blindOn() && i === BLIND_TARGET;   // blind: no name tag or stance marker giving them away
    if (!show || !v || f.state.t === 'dead' || unseen) { el.style.display = 'none'; if (ladderEls[i]) ladderEls[i]!.style.display = 'none'; return; }
    const ladder = mine || hudOpts.foeStance || mode === 'botbot';
    const c = playerColors()[i] ?? '#d8a24a';
    const changing = f.stanceT > 0 && f.stanceFrom !== f.stance;
    const blink = Math.floor(performance.now() / 70) % 2 === 0;
    const order = ['high', 'mid', 'low'] as const, k = { high: '上', mid: '中', low: '下' } as const;
    const arrow = changing ? (order.indexOf(f.stance) < order.indexOf(f.stanceFrom) ? '▲' : '▼') : '';
    // Who's playing this fighter: small red name and a down chevron (online especially, after side swaps).
    const who = m!.sides[f.team]?.name ?? '';
    const tag = `<span style="font:11px/1 'Dela Gothic One',sans-serif;letter-spacing:.08em;color:#d0101a;text-shadow:0 1px 0 #000,0 0 4px #000;white-space:nowrap">${who.toUpperCase()}</span><span style="color:#d0101a;font-size:10px;line-height:.8;margin-bottom:3px;text-shadow:0 1px 0 #000">▼</span>`;
    let lad = ladderEls[i];
    if (!lad) {
      lad = document.createElement('div');
      Object.assign(lad.style, { position: 'fixed', zIndex: '5', pointerEvents: 'none', transform: 'translate(-50%, -50%)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1px', font: 'bold 12px/1 serif' });
      lad.className = 'ui-float';
      document.body.appendChild(lad); ladderEls[i] = lad;
    }
    const ladKey = `${ladder}|${f.stance}|${changing && !blink}|${changing}|${f.crouching}|${arrow}|${c}`;
    const ladHtml = lad.dataset.key === ladKey ? lad.dataset.html! : !ladder ? '' : order.map((s) => {
      const on = s === f.stance;
      const bg = on ? (changing && !blink ? 'transparent' : c) : 'rgba(10,8,6,0.55)';
      const col = on ? (changing && !blink ? c : '#111') : '#8a8273';
      return `<i style="font-style:normal;width:17px;padding:2px 0;text-align:center;border-radius:2px;background:${bg};color:${col};${on ? `box-shadow:0 0 6px ${c}` : ''}">${k[s]}</i>`;
    }).join('') + (f.crouching ? `<b style="color:${c};font-size:11px">伏</b>` : '') + (arrow ? `<b style="color:${c};font-size:10px;position:absolute;right:-13px;top:50%;transform:translateY(-50%)">${arrow}</b>` : '');
    const html = tag;
    if (lad.dataset.html !== ladHtml) { lad.innerHTML = ladHtml; lad.dataset.html = ladHtml; }
    lad.dataset.key = ladKey;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; el.style.position = 'fixed'; }
    const head = v.puppet.bones.head.getAbsolutePosition();
    const vp = camera.viewport.toGlobal(cvSize.w, cvSize.h);
    const s = Vector3.Project(head.add(new Vector3(0, 0.2, 0)), Matrix.Identity(), scene.getTransformMatrix(), vp);
    // The ladder sits at head height just behind the fighter's back (out of the space between them).
    const b = Vector3.Project(head.add(new Vector3(-f.facing * 0.42, -0.02, 0)), Matrix.Identity(), scene.getTransformMatrix(), vp);
    if (!Number.isFinite(s.x) || !Number.isFinite(b.x)) return;
    // Moved with transform, not left/top: no page layout every frame.
    // Name tags introduce the fighters, then get out of the way (4 s into the fight); they stay up when telling
    // fighters apart is harder: online, brawls and relays, and mirror matches.
    const mirror = m!.sides.length === 2 && m!.sides[0]!.look.id === m!.sides[1]!.look.id;
    const tagOn = m!.phase === 'intro' || m!.phaseTick < 240 || mode === 'online' || m!.sides.length > 2 || m!.teamSize > 1 || mirror;
    el.style.transition = 'opacity 500ms'; el.style.opacity = tagOn ? '1' : '0';
    el.style.display = 'flex'; el.style.left = '0'; el.style.top = '0'; el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) scale(${uiZoom || 1}) translate(-50%, -100%)`; el.style.transformOrigin = '0 0';
    lad.style.display = ladHtml ? 'flex' : 'none'; lad.style.left = '0'; lad.style.top = '0'; lad.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px) scale(${uiZoom || 1}) translate(-50%, -50%)`; lad.style.transformOrigin = '0 0';
  });
  for (let k = m?.world.fighters.length ?? 0; k < stanceEls.length; k++) { stanceEls[k]!.style.display = 'none'; if (ladderEls[k]) ladderEls[k]!.style.display = 'none'; }
}

/** "PICK UP [button]" floating over dropped weapons near a disarmed local player (Metal Slug style). */
const pickLabels: HTMLDivElement[] = [];
function drawPickLabels(m: Match | null): void {
  const view = m && !menuOpen && mode !== 'demo' ? hudView(m) : null;
  const drops = m?.world.drops ?? [];
  const cv = engine.getRenderingCanvas()!;
  drops.forEach((d, k) => {
    let el = pickLabels[k];
    if (!el) {
      el = document.createElement('div');
      Object.assign(el.style, { position: 'fixed', zIndex: '5', pointerEvents: 'none', transform: 'scale(var(--uiz, 1)) translate(-50%, -100%)', transformOrigin: '0 0', whiteSpace: 'nowrap',
        font: "bold 14px/1 'Trebuchet MS', sans-serif", letterSpacing: '2px', color: '#fff4d8', textShadow: '2px 2px 0 #000' });
      el.className = 'ui-float';
      document.body.appendChild(el); pickLabels[k] = el;
    }
    const p = view?.players.find((q) => q.fighter.disarmed && Math.abs(q.fighter.pos.x - d.x) < 2);
    if (!p || !m) { el.style.display = 'none'; return; }
    const near = Math.abs(p.fighter.pos.x - d.x) <= PICKUP.reach;
    const btn = p.pad ? '<span style="display:inline-block;padding:2px 6px;border-radius:7px 7px 4px 4px;background:#2a2a2e;color:#c9c2b4;font-size:11px">L1</span>'
      : `<span style="display:inline-block;padding:2px 5px;border-radius:3px;background:#efe8d8;color:#1a1712;font:bold 11px monospace">${keyName(p.keys.catch)}</span>`;
    el.innerHTML = `PICK UP ${btn}<div style="text-align:center;font-size:18px;line-height:1;margin-top:2px">▼</div>`;
    const s = Vector3.Project(new Vector3(d.x, 0.55 + 0.06 * Math.sin(performance.now() / 160), d.z), Matrix.Identity(), scene.getTransformMatrix(), camera.viewport.toGlobal(cvSize.w, cvSize.h));
    if (!Number.isFinite(s.x)) return;
    el.style.display = ''; el.style.left = `${s.x}px`; el.style.top = `${s.y}px`; el.style.opacity = near ? '1' : '0.55';
  });
  for (let k = drops.length; k < pickLabels.length; k++) pickLabels[k]!.style.display = 'none';
}

/** Swords knocked flying by a killing blow (presentation only): spin out of the hand, bounce, settle. */
interface Flyer { node: TransformNode; v: Vector3; spin: Vector3; bounced: number; resting: boolean; vanish?: boolean }
let flyers: Flyer[] = [];
/** A katana (short = a wakizashi) pointing along +x, handle at the origin's -x side. */
function swordMesh(short = false): TransformNode {
  const n = new TransformNode('flying-sword', scene);
  const k = short ? 0.6 : 1;
  const part = (w: number, h: number, d: number, x: number, color: string) => {
    const b = MeshBuilder.CreateBox('fly-part', { width: w, height: h, depth: d }, scene);
    b.material = flat(scene, color); b.parent = n; b.position.x = x;
  };
  part(0.72 * k, 0.012, 0.03, 0.12 * k, '#cfd4d8'); part(0.025, 0.03, 0.07, -0.25 * k, '#3a2f22'); part(0.24 * k, 0.028, 0.032, -0.25 * k - 0.13 * k, '#2a2320');
  return n;
}
function flingSword(from: Vector3, back: number, power = 1, short = false): void {
  const node = swordMesh(short);
  node.position.copyFrom(from);
  node.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  flyers.push({ node, v: new Vector3(back * (1.2 + Math.random()) * power, (3.2 + Math.random()) * power, (Math.random() - 0.3) * 1.2 * power),
    spin: new Vector3(Math.random() * 6 - 3, Math.random() * 4 - 2, 14 + Math.random() * 8), bounced: 0, resting: false });
}
function updateFlyers(dt: number): void {
  for (const f of flyers) {
    if (f.resting) continue;
    f.v.y -= 9.8 * dt;
    f.node.position.addInPlace(f.v.scale(dt));
    f.node.rotation.addInPlace(f.spin.scale(dt));
    if (f.node.position.y < 0.03) {
      f.node.position.y = 0.03;
      if (f.vanish) { f.resting = true; f.node.setEnabled(false); play('block', { volume: 0.4, rate: 1.7 }); continue; }   // the sim's drop takes over
      if (f.bounced < 2 && f.v.y < -1) { f.v.y *= -0.3; f.v.x *= 0.5; f.v.z *= 0.5; f.spin.scaleInPlace(0.4); f.bounced++; play('block', { volume: 0.35, rate: 1.8 }); }
      else { f.resting = true; f.node.rotation.set(0, f.node.rotation.y, 0); }   // lie flat
    }
  }
}
function clearFlyers(): void { for (const f of flyers) f.node.dispose(); flyers = []; }

/** HP mode: a red number pops off the hit and floats up (MMO style); clean cuts in gold, bigger. */
function damagePop(at: { x: number; y: number; z: number }, dmg: number, clean: boolean): void {
  const cv = engine.getRenderingCanvas()!;
  const s = Vector3.Project(new Vector3(at.x, at.y + 0.15, at.z), Matrix.Identity(), scene.getTransformMatrix(), camera.viewport.toGlobal(cvSize.w, cvSize.h));
  if (!Number.isFinite(s.x)) return;
  const el = document.createElement('div');
  el.className = clean ? 'dmg-pop big' : 'dmg-pop';
  el.textContent = String(Math.round(dmg));
  el.style.left = `${(s.x + (Math.random() - 0.5) * 24).toFixed(0)}px`; el.style.top = `${s.y.toFixed(0)}px`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

/** Hazard telegraphs: a 風 sign with the wind's direction, and the first creak / gust sound. */
const gustSign = document.createElement('div');
gustSign.className = 'gust-sign';
document.body.appendChild(gustSign);
let lastGust = '', lastFaller = -1;
function drawHazardSigns(hz: HazardView): void {
  const g = hz.gust, key = g ? `${g.phase}${g.dir}` : '';
  if (key !== lastGust) {
    if (g && g.phase === 'warn' && !lastGust.startsWith('warn')) play('wind', { volume: 0.9, rate: 1.15 });
    gustSign.style.display = g ? 'block' : 'none';
    gustSign.innerHTML = g ? `<b>風</b><span>${g.dir > 0 ? 'WIND →→' : '←← WIND'}</span>` : '';   // a gust (grass stage hazard) about to push everyone that way
    gustSign.classList.toggle('blow', g?.phase === 'blow');
    lastGust = key;
  }
  if (hz.faller && hz.faller.k !== lastFaller) { lastFaller = hz.faller.k; play('block', { volume: 0.5, rate: 0.3 }); }
}

/** Thrown blades in flight (world.projectiles): point first along the line, with a slight wobble. */
const thrownNodes = new Map<number, TransformNode>();
function drawThrown(m: Match | null): void {
  const live = new Set<number>();
  for (const p of m?.world.projectiles ?? []) {
    live.add(p.id);
    let n = thrownNodes.get(p.id);
    if (!n) {
      // Edge-on a blade is under a pixel at 240 lines: in flight it's drawn three times as thick,
      // with a white streak behind it so the throw reads at a glance.
      n = swordMesh(p.kind === 'side');
      n.scaling.set(1.15, 3, 1.6);
      const streak = MeshBuilder.CreateBox('thrown-streak', { width: 0.9, height: 0.008, depth: 0.012 }, scene);
      streak.material = flat(scene, '#ffffff'); streak.parent = n; streak.position.x = -0.75; streak.visibility = 0.55;
      thrownNodes.set(p.id, n);
    }
    n.position.set(p.x, p.y, p.z);
    n.rotation.set(0, p.dir > 0 ? 0 : Math.PI, Math.sin(p.travelled * 9) * 0.06);
  }
  for (const [id, n] of thrownNodes) if (!live.has(id)) { n.dispose(); thrownNodes.delete(id); }
}

/** Dev: ?charge=0.5 makes bots hold that share of their attacks to a full charge. */
{ const c = new URLSearchParams(location.search).get('charge'); if (c !== null) BOT_CHARGE.override = Number(c); }
{ const r = new URLSearchParams(location.search).get('roll'); if (r !== null) BOT_ROLL.override = Number(r); }   // dev: &roll=1 bots roll past on every close sidestep
/** Dev: ?death=knees|throat|gut|stumble|plant|still|ragdoll forces every death to one kind. */
/** Dev: &sever=head|arm forces dismemberment on every kill, &sever=0 turns it off. */
const forcedSever = new URLSearchParams(location.search).get('sever');
const forcedDeath = ((): DeathKind | null => {
  const d = new URLSearchParams(location.search).get('death');
  return d && ['ragdoll', 'knees', 'throat', 'gut', 'stumble', 'plant', 'still'].includes(d) ? d as DeathKind : null;
})();
/** Every dead fighter's death has played out (the camera stays on it until then). */
function deathsDone(m: Match): boolean {
  return m.world.fighters.every((f, i) => {
    const v = views[i];
    if (f.state.t !== 'dead' || !v?.rag) return true;
    if (v.notoBy >= 0 && v.rag.scripted) return false;   // kneeling, waiting for the noto: hold the two-shot
    return v.rag.settled || v.deathT > 3.2 || (v.deathKind === 'plant' && v.deathT > 1.4);
  });
}

/** Kill cam: the killing blow's world point, and the callout pointing at it. */
const killSub = new KillSubtitle(document.body);
/** Blade lock meter: a tug bar (the marker slides toward whoever is losing) and the mash prompt. */
const lockEl = document.createElement('div');
lockEl.className = 'ui-float lockmeter';
lockEl.innerHTML = `<div class="lm-title"><b>連打</b> MASH ATTACK</div><div class="lm-bar"><i></i></div>
<style>
  .lockmeter { position: fixed; left: 50%; top: 22%; transform: scale(var(--uiz, 1)) translateX(-50%); transform-origin: 0 0; z-index: 6; display: none; pointer-events: none; text-align: center; }
  .lockmeter .lm-title { font: bold 20px 'Trebuchet MS', sans-serif; color: #fff8e4; letter-spacing: 3px; text-shadow: 2px 2px 0 #000;
    animation: lm-pulse 0.25s infinite alternate; }
  .lockmeter .lm-title b { color: #e8383f; font: 900 26px 'Yu Mincho', serif; margin-right: 8px; }
  .lockmeter .lm-bar { width: 340px; height: 14px; margin-top: 6px; background: linear-gradient(90deg, #6a1a1a, #2a2a2a 50%, #6a1a1a); border: 2px solid #000; position: relative; }
  .lockmeter .lm-bar i { position: absolute; top: -5px; width: 6px; height: 20px; margin-left: -3px; background: #fff8e4; border: 2px solid #000; left: 50%; }
  @keyframes lm-pulse { from { transform: scale(1); } to { transform: scale(1.08); } }
</style>`;
document.body.appendChild(lockEl);
const lockMark = lockEl.querySelector('i')!;
let lockShown = false, lockCam = false, lockSparkT = 0, lastLockBal = 0;
/** Show the meter while two fighters are locked (marker: the left fighter's lead pushes it right). */
function updateLockMeter(m: Match | null): void {
  const fs = m?.world.fighters ?? [];
  const a = fs.find((f) => f.state.t === 'lock');
  const b = a && a.state.t === 'lock' ? fs[a.state.with] : undefined;
  const on = !!a && !!b && mode !== 'demo' && !killReplay;
  if (on !== lockShown) { lockShown = on; lockEl.style.display = on ? 'block' : 'none'; }
  if (!on || a.state.t !== 'lock') return;
  // Sparks where the blades grind, as the balance shifts (BB2 flashes one as they push).
  lockSparkT -= 1 / 60;
  if (a.state.bal !== lastLockBal && lockSparkT <= 0) {
    lockSparkT = 0.3;
    const at = new Vector3((a.pos.x + b!.pos.x) / 2, 1.55, 0);
    effects.sparks(at, 6); effects.clashStar(at, 0.35); play('block', { volume: 0.35, rate: 1.4 + Math.random() * 0.3 });
  }
  lastLockBal = a.state.bal;
  const left = a.pos.x <= b!.pos.x ? a : b!, ls = left.state;
  const bal = ls.t === 'lock' ? ls.bal : 0;
  lockMark.style.left = `${50 + 50 * Math.max(-1, Math.min(1, bal / LOCK.win))}%`;
}
/** The spoken kill call (voice.html tunes it; &voice=1 turns it on for this visit). */
const voiceOn = new URLSearchParams(location.search).get('voice') === '1';
/** A match bark (start, end, events, Kurosawa): only with the voice on, its barks ticked, sound up, and live play. */
/**
 * A match bark. Levels: 'core' always speaks (round start, match end), 'event' now and then (normal
 * chatter: half the time, 6 s apart; chatty: every time, 2.5 s apart), 'extra' only when chatty.
 * Only with the voice on, sound up, in live play; recorded clips only (no clip = silence).
 */
function bark(text: string | string[], opts: { level?: 'core' | 'event' | 'extra'; kuro?: boolean; delay?: number; over?: boolean } = {}): void {
  const vs = loadVoice(), level = opts.level ?? 'event';
  if (!(vs.enabled || voiceOn) || !vs.barks || SOUND.muted || SOUND.volume <= 0 || killReplay || mode === 'demo') return;
  if (level === 'extra' && vs.chatter !== 'chatty') return;
  if (level === 'event' && (vs.chatter === 'quiet' || (vs.chatter === 'normal' && Math.random() < 0.5))) return;
  const t = Array.isArray(text) ? text[Math.floor(Math.random() * text.length)] : text;
  if (!t) return;
  const go = (): void => {
    const now = performance.now();
    if (!opts.over && now < voiceBusyUntil) return;                                   // don't talk over a line in progress
    if (level !== 'core' && !opts.over && now - lastEventBark < (vs.chatter === 'chatty' ? 2500 : 6000)) return;
    if (level !== 'core') lastEventBark = now;
    voiceBusyUntil = now + 1400;
    say([t], vs, 0, opts.kuro ? vs.kuroVoice : vs.clipVoice, { clipsOnly: true, gain: SOUND.volume });
  };
  if (opts.delay) setTimeout(go, opts.delay); else go();
}
let lastEventBark = -1e9;
let voiceBusyUntil = 0, lastBarkPhase = '';
/** Kurosawa's lines (whole clips; the bark board on voice.html lists them). */
let KURO_LINES: string[] = [];
void clipIndex().then((idx) => { KURO_LINES = idx?.lines.filter((l) => l.cat === 'kurosawa').map((l) => l.text) ?? []; });
/** The kill the subtitle describes (its match and round), so it shows for that round only. */
let killSubFor: { m: Match; seq: number } | null = null;
let killShot: { at: Vector3; fade: number; bone: TransformNode | null; local: Vector3 | null } | null = null;
let camLookY = 1.0;

const ZONE_HIT: Record<Zone, string> = { head: 'HEAD CUT', torso: 'BODY CUT', armL: 'ARM CUT', armR: 'SWORD ARM CUT', legL: 'LEG CUT', legR: 'LEG CUT' };

/** Called after every sim tick: turn sim events and state changes into effects. */
/** Victory line subtitle (barks.ts), film style at the bottom of the frame. */
const barkEl = document.createElement('div');
barkEl.className = 'bark ui-float';
Object.assign(barkEl.style, { position: 'fixed', left: '50%', bottom: '13%', transform: 'scale(var(--uiz, 1)) translateX(-50%)', transformOrigin: '0 100%', zIndex: '6', display: 'none', pointerEvents: 'none',
  maxWidth: '80vw', textAlign: 'center', font: "bold 22px/1.3 'Trebuchet MS', sans-serif", color: '#fff8e4', letterSpacing: '1px',
  textShadow: '2px 2px 0 #000, -2px 2px 0 #000, 2px -2px 0 #000, -2px -2px 0 #000' });
document.body.appendChild(barkEl);
let barkShown = '', barkOwner = -1;
function showBark(text: string | null, who = ''): void {
  const key = text ? `${who}|${text}` : '';
  if (key === barkShown) return;
  barkShown = key;
  barkEl.style.display = text ? 'block' : 'none';
  if (text) barkEl.innerHTML = `<small style="display:block;font-size:12px;letter-spacing:3px;color:#d0101a">${who}</small>\u201c${text}\u201d`;
}

/** Per match: each fighter's state on the previous tick ('windup' / 'active' / 'recovery' for attacks). */
const lastStates = new WeakMap<Match, string[]>();
function afterTick(m: Match): void {
  const w = m.world;
  if (!killReplay) logTick(m);
  if (m.iai && m.phase === 'fight' && !killReplay) iaiTick(m.iai, m.phaseTick - 1);
  if (mode === 'training' && !killReplay) { dummy.observe(w); if (lessonRun?.step(w)) onLessonDone(); trainingPanel(); }
  const riposte = w.events.some((e) => e.type === 'catch' && e.critical);
  // What each fighter was doing on the tick before (for COUNTER / PUNISH: what the victim was caught in).
  const before = lastStates.get(m);
  lastStates.set(m, w.fighters.map((f) => { const s = f.state; return s.t === 'attack' ? (s.frame < s.move.startup ? 'windup' : s.frame >= s.move.startup + s.move.active ? 'recovery' : 'active') : s.t; }));
  // Bushido code: a dishonourable kill is called out once (the round still counts).
  const sh = m.shame;
  if (sh && shameCalled !== m.roundSeq && mode !== 'demo' && !killReplay) {
    shameCalled = m.roundSeq;
    const killer = w.fighters.findIndex((f) => f.team === sh.by);
    hud.callout(Math.max(0, killer), 'DISHONOURED', sh.why === 'downed' ? '卑怯 · cut down an enemy on the ground' : (sh.why === 'blinded' ? '卑怯 · cut down an enemy with dirt in their eyes' : '卑怯 · attacked during the bow'), '#3a3a3a', 2.2);
    bark('卑怯者！', { level: 'core', delay: 500, over: true });
  }
  // The referee as teacher (teach.ts): a technique done to a local player is named and explained in their hint line.
  if (hudOpts.learn && !killReplay && mode !== 'demo') for (const e of w.events) for (const v of localHumans()) {
    const k = taught(e, v, before?.[v]);
    if (k) teacher.saw(k, v, performance.now() / 1000);
  }
  for (const e of w.events) {
    // Blade lock: the bind and the break.
    if (e.type === 'lock' || e.type === 'lockbreak') {
      const fa = w.fighters[e.type === 'lock' ? e.a : e.winner]!, fb = w.fighters[e.type === 'lock' ? e.b : e.loser]!;
      const at = e.type === 'lock' ? new Vector3(e.at.x, e.at.y, e.at.z) : new Vector3((fa.pos.x + fb.pos.x) / 2, 1.3, 0);
      effects.sparks(at, e.type === 'lock' ? 26 : 36);
      effects.clashStar(at, e.type === 'lock' ? 0.8 : 1.1);
      play('clash', { volume: 1, rate: e.type === 'lock' ? 0.8 : 1.1 });
      shake = Math.max(shake, e.type === 'lock' ? 0.1 : 0.16);
      if (mode !== 'demo' && !killReplay) {
        if (e.type === 'lock') { hud.callout(e.a, 'BLADE LOCK', '鍔迫り合い · mash attack!', '#c8902a', 1.4); hud.callout(e.b, 'BLADE LOCK', '鍔迫り合い · mash attack!', '#c8902a', 1.4); }
        else if (!e.tie) hud.callout(e.winner, 'OVERPOWERED', 'they are wide open: finish it', '#b8202a', 1.4);
      }
      continue;
    }
    if (mode !== 'demo' && m.structure !== 'iai') {
      // Side callouts for the big moments (on the side of the player who did it).
      if (!killReplay) {
        if (e.type === 'evade') bark('みきり！');
        else if (e.type === 'catch') bark(e.bare ? 'しんけん、しらはどり！' : e.critical ? 'かえしわざ！' : []);
        else if (e.type === 'disarm') bark('かたなを、おとした！');
        else if (e.type === 'hit' && !e.fatal && !e.clean) bark('あさい！');
        else if (e.type === 'throw') bark('なげ！', { level: 'extra' });
        else if (e.type === 'hit' && e.fatal && m.structure === 'tug') bark('すすめ！', { level: 'core', delay: 900, over: true });   // the right of way
      }
      if (e.type === 'evade') hud.callout(e.defender, 'PERFECT DODGE', '見切り · the attacker is frozen', '#2a6fb0');
      else if (e.type === 'clash' && e.perfect && e.by !== undefined) hud.callout(e.by, 'PERFECT DEFENSE', 'opposite cut, same stance', '#c8902a');
      else if (e.type === 'clash' && e.block) hud.callout(e.b, 'GUARD', '', '#5a5a5a', 0.8);
      else if (e.type === 'catch' && e.bare) hud.callout(e.catcher, 'SHIRAHA-DORI', '真剣白刃取り · the blade changes hands', '#c8902a');
      else if (e.type === 'catch') hud.callout(e.catcher, e.critical ? 'RIPOSTE' : 'DEFLECT', e.critical ? 'caught at the last instant' : 'too early to counter', e.critical ? '#b8202a' : '#2a8a6a');
      else if (e.type === 'shove') hud.callout(e.shover, 'KNOCKDOWN', 'shove beats catch', '#7a4a20');
      else if (e.type === 'dirt') hud.callout(e.kicker, 'DIRT KICK', '目潰し · they can\u2019t see (or catch)', '#7a4a20');
      else if (e.type === 'kick') hud.callout(e.caught ? e.target : e.kicker, e.caught ? 'LEG CATCH' : 'DIVE KICK', e.caught ? 'caught and thrown down' : 'knocked down', '#7a4a20');
      else if (e.type === 'disarm' && e.flick !== undefined) hud.callout(e.flick, 'FLICK', 'blades crossed: their sword is gone', '#8a2a8a');
      else if (e.type === 'disarm') { const by = w.events.find((x) => x.type === 'hit' && x.defender === e.fighter); if (by && by.type === 'hit') hud.callout(by.attacker, 'DISARM', 'their sword is on the floor', '#8a2a8a'); }
      else if (e.type === 'pickup') hud.callout(e.fighter, 'RE-ARMED', '', '#5a5a5a', 0.8);
      else if (e.type === 'clash' && e.charged !== undefined) hud.callout(e.charged, 'CHARGED', 'a full charge wins the clash', '#c8902a');
      else if (e.type === 'deflect') hud.callout(e.by, e.caught ? 'CAUGHT' : 'DEFLECTED', e.caught ? 'thrown blade snatched from the air' : 'thrown blade knocked aside', '#2a8a6a');
      else if (e.type === 'hit' && e.last && e.fatal) hud.callout(e.attacker, 'AIUCHI', '相打ち · the dying blow takes them too', '#b8202a', 2.2);
      else if (e.type === 'hit' && e.draw && e.fatal) hud.callout(e.attacker, 'IAI', '居合 · cut down straight from the scabbard', '#c8902a', 1.8);
      else if (e.type === 'hit' && e.dying) hud.callout(e.defender, 'LAST CUT', '死に際 · one swing left before the fall', '#6a1a1a', 1.4);
      else if (e.type === 'hit' && !e.blunt) {
        // Counter: they were winding up a cut of their own. Punish: they'd missed, or were off balance.
        const was = before?.[e.defender];
        const tag = e.thrown ? null : was === 'windup' ? ['COUNTER', 'hit during their wind-up', '#b8861a'] as const
          : was === 'recovery' ? ['PUNISH', 'hit while they recover from a miss', '#c0501a'] as const
          : was === 'stagger' ? ['PUNISH', 'hit while they\'re off balance', '#c0501a'] as const : null;
        const wound = `${ZONE_HIT[e.zone].toLowerCase()} · ${e.clean ? 'clean' : 'shallow'}`;
        if (tag) hud.callout(e.attacker, tag[0], e.fatal ? tag[1] : `${tag[1]} · ${wound}`, tag[2], 1.4);
        else if (!e.fatal) hud.callout(e.attacker, ZONE_HIT[e.zone], e.clean ? 'clean' : 'shallow', '#6a2a2a', 0.9);
      }
    }
    // FIRST BLOOD: the match's first cut that draws blood (rematches start over).
    if (e.type === 'hit' && !e.blunt && !killReplay && mode !== 'demo' && m.structure !== 'iai' && !(firstBloodOf?.m === m && firstBloodOf.seed === m.seed)) {
      firstBloodOf = { m, seed: m.seed };
      hud.callout(e.attacker, 'FIRST BLOOD', '一番槍 · the first cut of the match', '#8a0c12', 1.8);
    }
    if (e.type === 'hit' && !e.blunt) views[w.fighters.findIndex((f) => f.id === e.defender)]?.puppet.flashZone(e.zone);
    // A cut across the groin (just below the hip joint): the director winces from the corner.
    if (e.type === 'hit' && !e.blunt && !killReplay && (e.zone === 'torso' || e.zone === 'legL' || e.zone === 'legR')) {
      const hipY = views[e.defender]?.puppet.bones.pelvis.getAbsolutePosition().y;
      // He pops up on the side of the one who landed it (screen left = lower x), facing into the stage.
      const attX = w.fighters[e.attacker]?.pos.x ?? 0, defX = w.fighters[e.defender]?.pos.x ?? 0;
      if (hipY !== undefined && (cameoAlways || (e.at.y - hipY > -0.13 && e.at.y - hipY < 0.03))) { cameo.show(attX < defX ? -1 : 1); play('clap', { volume: 0.7 }); if (KURO_LINES.length) bark(KURO_LINES, { level: 'core', kuro: true, delay: 350, over: true }); }
    }   // the cut limb flashes red
    // Faces react: pain when cut, shock when your cut is caught, dodged or turned aside, a shout when you win the moment.
    const face = (id: number | undefined, ex: Expression, secs: number) => { if (id !== undefined) views[id]?.face.react(ex, secs); };
    if (e.type === 'hit' && !e.fatal) face(e.defender, 'grimace', 0.7);
    else if (e.type === 'catch') { face(e.attacker, 'shock', 0.6); face(e.catcher, 'yell', 0.4); }
    else if (e.type === 'evade') face(e.attacker, 'shock', 0.7);
    else if (e.type === 'clash' && e.perfect && e.by !== undefined) { face(e.by === e.a ? e.b : e.a, 'shock', 0.5); face(e.by, 'yell', 0.35); }
    else if (e.type === 'clash' && e.block) face(e.b, 'grimace', 0.3);
    else if (e.type === 'shove') face(e.shover, 'yell', 0.4);
    else if (e.type === 'dirt') face(e.target, 'grimace', 2.5);
    else if (e.type === 'kick') face(e.caught ? e.target : e.kicker, 'yell', 0.4);
    else if (e.type === 'disarm') face(e.fighter, 'shock', 0.8);
    if (e.type === 'clash') {
      // Blades meet: bind (same tick), or the clash's loser is flung open and the winner kicks back.
      const sameTick = !e.block && !e.perfect && e.by === undefined && (() => {
        const sa = w.fighters[e.a]!.state, sb = w.fighters[e.b]!.state;
        return sa.t === 'stagger' && sb.t === 'stagger' && sa.duration === w.fighters[e.a]!.weapon.recoilFrames && sb.duration === w.fighters[e.b]!.weapon.recoilFrames;
      })();
      for (const id of [e.a, e.b]) {
        const f = w.fighters[id]!, v = views[id];
        if (!v) continue;
        const st = f.state;
        const lost = st.t === 'stagger' && st.duration === f.weapon.staggerFrames && st.duration !== f.weapon.recoilFrames;
        const role: Bounce['role'] = e.block ? (id === e.a ? 'lose' : 'win') : sameTick ? 'bind' : lost ? 'lose' : 'win';
        v.bounce = { t: 0, role, contact: { x: 0, y: e.at.y - f.pos.y, z: (e.at.x - f.pos.x) * f.facing } };
      }
    }
    if (e.type === 'hit' && e.damage) damagePop(e.at, e.damage, e.clean);
    if (e.type === 'hit' && !e.fatal) {
      // The part that was hit jerks away from the blow (punches too).
      const vd = views[e.defender], att = w.fighters[e.attacker]!, def = w.fighters[e.defender]!;
      if (vd) vd.flinch = { zone: e.zone, t: 0, away: (att.pos.x - def.pos.x) * def.facing >= 0 ? -1 : 1 };
    }
    if (e.type === 'ringout') {
      // Knocked off the broken end of the bridge: a limp body tipping over the edge.
      const vd = views[e.fighter], f = w.fighters[e.fighter]!;
      if (vd) { vd.killZone = 'torso'; vd.killBack = (e.at.x > f.pos.x - 0.01 ? 1 : -1) * f.facing; vd.deathKind = 'ragdoll'; }
      if (mode !== 'demo') { hud.callout(1 - e.fighter, 'RING OUT', 'off the broken bridge', '#2a6fb0'); bark('じょうがい！', { level: 'core', over: true }); }
    }
    if (e.type === 'hit' && e.fatal) {
      // The ragdoll is thrown away from the killer, hardest at the part that was hit.
      const vd = views[e.defender], att = w.fighters[e.attacker]!, def = w.fighters[e.defender]!;
      if (vd) {
        vd.killZone = e.zone; vd.killBack = (att.pos.x - def.pos.x) * def.facing >= 0 ? -1 : 1;
        const va = views[e.attacker];
        vd.deathKind = chooseDeath({
          zone: e.zone, moveId: att.state.t === 'attack' ? att.state.move.id : undefined, fromBehind: vd.killBack > 0,
          riposte, running: (va?.runAmt ?? 0) > 0.3, armed: !def.disarmed, tick: w.tick,
        });
        if (forcedDeath) vd.deathKind = forcedDeath;
        // Dismemberment: some clean head kills take the head off (deterministic per tick, so the replay
        // takes repeat it); a killing blow to an arm takes the forearm.
        const roll = ((w.tick * 2654435761) >>> 0) % 100;
        const arm = e.zone === 'armL' || e.zone === 'armR' ? e.zone : (att.pos.x - def.pos.x) * def.facing >= 0 ? 'armR' : 'armL';
        vd.severZone = forcedSever === '0' ? null : forcedSever === 'head' ? 'head' : forcedSever === 'arm' ? arm
          : e.zone === 'head' && e.clean && roll < 45 ? 'head' : e.zone === 'armL' || e.zone === 'armR' ? e.zone : null;
        if (m.structure === 'iai') { vd.severZone = null; vd.deathKind = 'still'; }
        if (vd.severZone && (vd.deathKind === 'still' || vd.deathKind === 'plant')) vd.deathKind = 'knees';
        if (vd.deathKind === 'still' && va) { va.holdT = 1.05; va.holdPose = null; }
        // Kneeling deaths in a duel wait for the killer's noto: no blood until the blade clicks home.
        vd.notoBy = vd.deathKind === 'knees' && !vd.severZone && m.structure === 'duel' && notoParam !== '0' && va?.puppet.look.weapon.id === 'katana' ? e.attacker : -1;
        // The killing blow knocks the sword out of the hand (if they still held one). Not when they
        // plant it and die kneeling on it; in the delayed death it slips from the hand as they fall.
        if (!def.disarmed && !vd.swordFlung && vd.deathKind !== 'plant' && vd.deathKind !== 'still') {
          vd.swordFlung = true;
          const hand = vd.puppet.bones.weapon.getAbsolutePosition();
          flingSword(hand.clone(), Math.sign(def.pos.x - att.pos.x) || -def.facing);
        }
      }
    }
    if (e.type === 'hit' && e.fatal && m.structure === 'duel' && !killShot) {
      const att = w.fighters[e.attacker]!;
      // Pin the wound to the victim's body part so the marker follows them as they fall.
      const at = new Vector3(e.at.x, e.at.y, e.at.z);
      const boneName = ({ head: 'head', torso: 'torso', armL: 'foreArmL', armR: 'foreArmR', legL: 'thighL', legR: 'thighR' } as const)[e.zone];
      const bone = (views[e.defender]?.puppet.bones as Record<string, TransformNode> | undefined)?.[boneName] ?? null;
      killShot = { at, fade: 0, bone, local: null };      // pinned on the next rendered frame (bones posed)
      if (!killReplay) {
        const def = w.fighters[e.defender]!;
        killSub.set({ spot: killSpot(def, e.zone, e.at), clean: e.clean, riposte, move: att.state.t === 'attack' ? att.state.move : undefined,
          thrown: e.thrown ? (e.thrown === 'side' ? att.sword.sidearm?.name : att.sword.throwable?.name) ?? 'blade' : undefined,
          sever: views[e.defender]?.severZone === 'head' ? 'head' : views[e.defender]?.severZone ? 'arm' : undefined });
        killSubFor = { m, seq: m.roundSeq };
        const vs = loadVoice();
        if ((vs.enabled || voiceOn) && !SOUND.muted && SOUND.volume > 0) {
          const spot = killSpot(def, e.zone, e.at), mv = att.state.t === 'attack' ? att.state.move.name : undefined;
          const sev = views[e.defender]?.severZone;
          say(callParts({ romaji: sev === 'head' ? 'kubi' : spot.romaji, move: mv, clean: e.clean, riposte, thrown: !!e.thrown, sever: sev === 'head' ? 'head' : sev ? 'arm' : undefined }, vs.style), vs, vs.delay, vs.clipVoice, { clipsOnly: true, gain: SOUND.volume });
          voiceBusyUntil = performance.now() + vs.delay + 1800;
          // Follow-ups after the call: a severed piece, a mercy kill on the unarmed, a clean kill's praise.
          const after = vs.delay + 1900;
          if (sev) bark(sev === 'head' ? 'くびが、とんだ！' : 'うでが、とんだ！', { level: 'event', delay: after });
          else if (def.disarmed) bark('ぶしの、なさけ…', { level: 'extra', delay: after });
          else if (e.clean && m.structure === 'duel') bark('みごと！', { level: 'extra', delay: after });
        }
      }
      if (!killReplay) noteReplay(m, 'callout', `${e.zone}${e.clean ? ' clean' : ''}`);
    } else if (e.type === 'hit' && e.fatal && !killReplay) {
      noteReplay(m, 'callout-skipped', m.structure !== 'duel' ? `structure ${m.structure}` : 'a label is already up (double kill?)');
    }
    const at = new Vector3(e.at.x, e.at.y, e.at.z);
    if (e.type === 'hit') {
      const att = w.fighters[e.attacker]!, def = w.fighters[e.defender]!;
      const dir = new Vector3(Math.sign(def.pos.x - att.pos.x) || 1, 0.3, 0);
      if (e.blunt) { play('block', { volume: 0.8, rate: 0.6 }); shake = Math.max(shake, 0.06); punch = Math.max(punch, 0.2); continue; }   // a punch: thud, no blood
      effects.blood(at, dir, e.fatal ? (m.structure === 'iai' ? 5 : 70) : 18);   // the draw saves its blood for the burst
      if (e.fatal) {
        // The geyser: a pulsing jet from the wound that follows the falling body.
        const v = views[e.defender];
        const bn = ({ head: 'head', torso: 'torso', armL: 'foreArmL', armR: 'foreArmR', legL: 'thighL', legR: 'thighR' } as const)[e.zone];
        const bone = (v?.puppet.bones as Record<string, TransformNode> | undefined)?.[bn];
        const local = bone ? Vector3.TransformCoordinates(at, bone.getWorldMatrix().clone().invert()) : null;
        const side = dir.x;
        const wound = () => (bone && local ? Vector3.TransformCoordinates(local, bone.getWorldMatrix()) : at);
        if (v) v.wound = wound;
        // The delayed death holds the gush until the body gives way (the 'spray' event below).
        if (v?.deathKind !== 'still' && v?.notoBy === -1) effects.jet(wound, () => new Vector3(side * 0.8, 0.9, 0).normalize(), 1.6, 70);
      }
      play(e.fatal ? 'kill' : 'cut', { volume: e.fatal ? 1 : 0.8 });
      shake = Math.max(shake, e.fatal ? 0.22 : 0.08);
      if (e.fatal) { hud.pop(0.55); punch = Math.max(punch, 0.6); }
      if (blindOn()) ping(e.defender, 1);
      if (!e.fatal) hud.pop(0.12);
    } else if (e.type === 'evade') {
      // Perfect dodge: the blade passes through where you were. The attacker freezes (in the sim);
      // here, your afterimage flashes on the line and the swing whistles past.
      play('swing', { volume: 0.9, rate: 1.5 });
      play('parry', { volume: 0.35, rate: 1.8 });
      const v = views[e.defender];
      if (v) v.ghostFlash = 1;
      hud.pop(0.2);
      punch = Math.max(punch, 0.5);
    } else if (e.type === 'catch') {
      // A caught cut. Critical (caught right before impact): the riposte kill gets the full treatment.
      effects.sparks(at, e.critical ? 50 : 30);
      shockwave(at);
      play('parry', { volume: 1, rate: e.critical ? 0.85 : 1.1 });
      if (e.critical) play('clash', { volume: 0.7, rate: 0.6 });
      shake = Math.max(shake, e.critical ? 0.2 : 0.12);
      hud.pop(e.critical ? 0.6 : 0.35);
      punch = Math.max(punch, e.critical ? 1 : 0.7);
    } else if (e.type === 'kick') {
      play('block', { volume: 0.8, rate: 0.5 });
      const down = w.fighters[e.caught ? e.kicker : e.target]!;
      effects.dust(new Vector3(down.pos.x, 0.05, down.pos.z));
      shake = Math.max(shake, 0.12);
      punch = Math.max(punch, 0.4);
    } else if (e.type === 'shove') {
      play('block', { volume: 0.7, rate: 0.55 });          // a dull thud
      effects.dust(new Vector3(w.fighters[e.target]!.pos.x, 0.05, w.fighters[e.target]!.pos.z));
      shake = Math.max(shake, 0.1);
      punch = Math.max(punch, 0.3);
    } else if (e.type === 'disarm') {
      const drop = e.flick !== undefined ? [...w.drops].reverse().find((d) => d.owner === e.fighter) : undefined;
      const hand = views[e.fighter]?.puppet.bones.weapon.getAbsolutePosition();
      if (drop && hand) {
        // Flicked: the sword spins up out of the hand and comes down where the sim dropped it.
        const T = 0.7, node = swordMesh();
        node.position.copyFrom(hand);
        flyers.push({ node, v: new Vector3((drop.x - hand.x) / T, (0.03 - hand.y + 4.9 * T * T) / T, (drop.z + 0.15 - hand.z) / T),
          spin: new Vector3(0, 0, 16 * Math.sign(drop.x - hand.x || 1)), bounced: 0, resting: false, vanish: true });
        flickHide.set(e.fighter, performance.now() + T * 1000 + 30);
        play('parry', { volume: 0.7, rate: 1.4 });
      }
      effects.sparks(at, 16);
      play('clash', { volume: 0.7, rate: 1.3 });           // the sword rings as it leaves the hand
      shake = Math.max(shake, 0.08);
    } else if (e.type === 'pickup') {
      play('sheathe', { volume: 0.6, rate: 1.3 });
    } else if (e.type === 'throw') {
      play('swing', { volume: 0.9, rate: e.kind === 'side' ? 1.6 : 1.1 });
    } else if (e.type === 'deflect') {
      // A thrown blade knocked aside by a guard or a swing, or snatched out of the air.
      effects.sparks(at, e.caught ? 30 : 18);
      effects.clashStar(at, e.caught ? 1.1 : 0.8);
      if (e.caught) shockwave(at);
      play(e.caught ? 'parry' : 'block', { volume: 0.9, rate: e.caught ? 1.2 : 1.4 });
      shake = Math.max(shake, 0.07);
      hud.pop(e.caught ? 0.35 : 0.15);
      // The wakizashi bounces away (a thrown katana lands as a drop instead: world.drops).
      if (e.kind === 'side') flingSword(at.clone(), Math.sign((w.fighters[e.owner]?.pos.x ?? 0) - at.x) || 1, e.caught ? 0.3 : 0.6, true);
    } else if (e.type === 'hazard') {
      if (e.kind === 'faller') { effects.dust(at); play('block', { volume: 1, rate: 0.5 }); shake = Math.max(shake, 0.12); }
      else { effects.dust(at); play('block', { volume: 0.9, rate: 0.6 }); shake = Math.max(shake, 0.1); }
    } else if (e.type === 'ringout') {
      play('swing', { volume: 0.8, rate: 0.6 });
      shake = Math.max(shake, 0.1);
    } else if (e.type === 'land') {
      effects.dust(at);
      if (e.kind === 'side') flingSword(new Vector3(at.x, 0.1, at.z), 0, 0.2, true);
      play('block', { volume: 0.4, rate: 1.8 });
    } else if (e.type === 'dirt') {
      effects.puff(at, PUFF_COLOR[m.stage] ?? '#8f8576', 14, 1.6);
      play('block', { volume: 0.5, rate: 0.5 });
    } else if (e.block) {
      effects.sparks(at, 10);
      effects.clashStar(at, 0.6);
      play('block', { volume: 0.8 });
      shake = Math.max(shake, 0.05);
    } else if (e.perfect) {
      // Perfect Defense is the big moment: the longest freeze (in the sim), a burst of sparks, a
      // shockwave ring, a white flash, a double clang and the camera punching in.
      effects.sparks(at, 44);
      effects.clashStar(at, 1.5);
      shockwave(at);
      play('parry', { volume: 1 });
      play('clash', { volume: 0.6, rate: 0.7 });
      shake = Math.max(shake, 0.16);
      hud.pop(0.5);
      punch = Math.max(punch, 1);
    } else {
      // Steel on steel: a bright star, a ring and sparks so a clash always reads.
      effects.sparks(at, 24);
      effects.clashStar(at);
      shockwave(at);
      play('clash', { volume: 0.9 });
      shake = Math.max(shake, 0.09);
      hud.pop(0.18);
    }
    if (e.type !== 'hit' && blindOn()) ping(BLIND_TARGET, 1);
  }
  // Telegraphs: a glint on the blade and a "shing" the moment a swing starts (pitched by stance, so
  // you can hear high from low), then the whoosh when it starts to cut. Something to react to.
  w.fighters.forEach((f, i) => {
    const v = views[i];
    const fr = f.state.t === 'attack' ? f.state.frame : -1;
    if (f.state.t === 'attack' && v) {
      const m = f.state.move;
      if (v.lastFrame < 0 || fr < v.lastFrame) {
        play('draw', { volume: 0.4, rate: m.stance === 'high' ? 1.25 : m.stance === 'low' ? 0.8 : 1 });
        effects.glint(() => tipOf(f), GLINT[m.stance]);
      }
      if (v.lastFrame < m.startup && fr >= m.startup) play('swing', { volume: 0.65 });
    }
    if (v) v.lastFrame = fr;
  });
  if (m.phase === 'intro' && m.phaseTick === 20) play('draw', { volume: 0.7 });
  if (blindOn()) {
    // "Sound" from the opponent: footsteps, swings, stance shifts, jumps, dodges.
    const f = w.fighters[BLIND_TARGET]!, v = views[BLIND_TARGET]!;
    v.moved += Math.abs(f.pos.x - v.lastX);
    if (v.moved > 0.55) { ping(BLIND_TARGET, 0.35); v.moved = 0; }
    if (f.state.t !== v.lastState && (f.state.t === 'attack' || f.state.t === 'dodge')) ping(BLIND_TARGET, f.state.t === 'attack' ? 0.9 : 0.5);
    if (f.stance !== v.lastStance) ping(BLIND_TARGET, 0.55);
    const air = f.pos.y > 0;
    if (air !== v.lastAirborne) ping(BLIND_TARGET, 0.6);
    v.lastX = f.pos.x; v.lastStance = f.stance; v.lastState = f.state.t; v.lastAirborne = air;
  }
}

// ------------------------------------------------------------------------------------------
// Debug bar

function renderDebug(): void {
  const show = !menuOpen && match !== null && (mode === 'botbot' || mode === 'online' || settings.hitboxes || paused);
  debugEl.style.display = show ? 'flex' : 'none';
  if (!show) return;
  debugEl.replaceChildren();
  if (mode === 'botbot') {
    debugEl.appendChild(el('span', 'A'));
    stepper(debugEl, settings.levelA, 1, 9, (v) => { settings.levelA = v; start('botbot'); });
    debugEl.appendChild(el('span', 'B'));
    stepper(debugEl, settings.levelB, 1, 9, (v) => { settings.levelB = v; start('botbot'); });
    for (const sp of [0.25, 0.5, 1, 2, 4]) btn(debugEl, `${sp}×`, settings.speed === sp, () => { settings.speed = sp; renderDebug(); });
  }
  btn(debugEl, paused ? 'resume (\\)' : 'pause (\\)', paused, () => { paused = !paused; renderDebug(); });
  if (paused) btn(debugEl, 'step (.)', false, () => { stepOnce = true; });
  btn(debugEl, 'hitboxes (H)', settings.hitboxes, () => { settings.hitboxes = !settings.hitboxes; renderDebug(); });
  btn(debugEl, 'export log', false, () => {
    if (!match) return;
    const data = { exported: new Date().toISOString(), rules: match.rules, sides: match.sides.map((s) => ({ name: s.name, control: s.control, wins: s.wins })), rounds: match.log };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `chanbara-log-${Date.now()}.json`;
    a.click();
  });
  debugEl.appendChild(el('span', '', 'stats'));
  updateStats();
}

/** Online status banner: waiting on a quiet opponent, giving up after a long silence, or out of sync. */
const netBanner = document.createElement('div');
netBanner.className = 'net-banner';
Object.assign(netBanner.style, { position: 'fixed', left: '50%', top: '18%', transform: 'translateX(-50%)', zIndex: '9', display: 'none', pointerEvents: 'none',
  padding: '8px 18px', background: 'rgba(10,8,6,0.85)', color: '#f4ecd8', border: '1px solid #d0101a', font: "bold 18px 'Trebuchet MS', sans-serif", letterSpacing: '2px' });
document.body.appendChild(netBanner);
const NET_WAIT_MS = 1200, NET_LOST_MS = 10000;
let desyncNoted = false;
function updateNetBanner(): void {
  const s = net?.session;
  if (!net || !s || mode !== 'online') { netBanner.style.display = 'none'; desyncNoted = false; return; }
  const quiet = performance.now() - net.lastNet;
  if (quiet > NET_LOST_MS) { leaveOnline('Connection lost: no word from your opponent for 10 seconds.'); netBanner.style.display = 'none'; return; }
  if (s.stats.desync !== null && !desyncNoted) {
    desyncNoted = true;
    console.warn(`[net] desync at frame ${s.stats.desync}`);
    if (match) logNote(match, 'desync', `frame ${s.stats.desync}`);
  }
  const text = quiet > NET_WAIT_MS ? `WAITING FOR OPPONENT… ${Math.floor(quiet / 1000)}s` : s.stats.desync !== null ? 'OUT OF SYNC: finish the round, then rematch' : '';
  netBanner.textContent = text;
  netBanner.style.display = text ? 'block' : 'none';
}

function updateStats(): void {
  const s = debugEl.querySelector('.stats');
  if (!s || !match) return;
  const log = match.log;
  const avg = log.length ? log.reduce((a, r) => a + r.ticks, 0) / log.length / TICK_RATE : 0;
  const zones: Record<string, number> = {};
  for (const r of log) zones[r.how] = (zones[r.how] ?? 0) + 1;
  const last = log[log.length - 1];
  const ns = net?.session?.stats;
  if (mode === 'online' && ns) {
    s.textContent = `ping ${Math.round(net!.party.rtt)} ms · frame ${ns.frame} · rollbacks ${ns.rollbacks} (deepest ${ns.maxRollbackSeen}f) · waits ${ns.stalls}` + (ns.desync !== null ? ` · DESYNC at ${ns.desync}!` : '');
    return;
  }
  s.textContent = mode === 'botbot'
    ? `${match.sides.map((s) => `${s.name} ${s.wins}`).join(' – ')} · ${log.length} rounds · avg ${avg.toFixed(1)}s\n` +
      `finishing zone: ${Object.entries(zones).map(([z, n]) => `${z} ${n}`).join(' · ') || '-'}` +
      (last ? ` · last: R${last.round} ${last.winner < 0 ? 'trade' : match.sides[last.winner]!.name} (${(last.ticks / TICK_RATE).toFixed(1)}s)` : '')
    : `tick ${match.world.tick}${paused ? ' · PAUSED' : ''}`;
}

// ------------------------------------------------------------------------------------------
// Keyboard shortcuts

for (const ev of ['keydown', 'pointerdown', 'touchstart'] as const) window.addEventListener(ev, unlockAudio, { passive: true });

window.addEventListener('keydown', (e) => {
  if (mode === 'local') usingPad[Object.values(P2_KEYS).includes(e.code) ? 1 : 0] = false; else usingPad[0] = false;
  if (screens.key(e)) { e.preventDefault(); return; }
  if (howto && !e.repeat) { e.preventDefault(); endHowto(); return; }
  if (mode === 'training' && !menuOpen && !e.repeat && e.code === 'KeyN' && lessonRun && lessonRun.doneAt < 0) {   // skip this lesson
    lessonRun.next();
    if (lessonRun.finished) lessonRun = null;
    applyLesson(); return;
  }
  if (mode === 'training' && !menuOpen && !e.repeat && !lessonRun && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3')) {
    dummy.cycle(e.code === 'Digit1' ? 'behaviour' : e.code === 'Digit2' ? 'stance' : 'cut');
    trainingPanel(); return;
  }
  if (menuOpen) return;
  if (e.code === 'Escape') showMenu(true);
  else if (e.code === 'KeyH') { settings.hitboxes = !settings.hitboxes; renderDebug(); }
  else if (e.code === 'KeyR') { if (!killReplay) startKillReplay(); }   // only the winner's attack skips a replay
  else if (e.code === 'KeyP') S.togglePs1();
  else if (e.code === 'KeyC') S.toggleCrt();
  else if (e.code === 'Backslash') { paused = !paused; renderDebug(); }
  else if (e.code === 'Period' && paused) stepOnce = true;
});

// ------------------------------------------------------------------------------------------
// Main loop: fixed 60 Hz simulation, render interpolated between the last two sim states.

const STEP = 1 / TICK_RATE;
let acc = 0;
let vsyncLocked = false;
const camPos = new Vector3(0, 1.4, -5);
const showroom = new Showroom(scene);
/** The two picks as character select shows them (a mirror match in the same colours tints player 2). */
function showroomPicks() {
  const l1 = PLAYABLE[settings.picks.p1] ?? MUSASHI, l2 = PLAYABLE[settings.picks.p2] ?? MUSASHI;
  const c1 = settings.picks.alt1 ? 1 : 0;
  let c2 = settings.picks.alt2 ? 1 : 0;
  if (l1 === l2 && c1 === c2) c2 = 1 - c1;
  return [{ look: l1, costume: c1 }, { look: l2, costume: c2 }];
}
const camTarget = new Vector3(0, 1, 0);
const camXParam = new URLSearchParams(location.search).get('camx') !== null ? Number(new URLSearchParams(location.search).get('camx')) : null;
const showcase = new ShowcaseCamera();

// Demo camera cheat: scenery between the camera and a fighter (a bamboo stalk, a post) is hidden
// while it's in the way, the way film crews pull set pieces out of a shot. Floors and anything big
// enough to stand on stay.
let occluders = new Set<AbstractMesh>();
function hideOccluders(): void {
  const want = new Set<AbstractMesh>();
  if (mode === 'demo' && match) {
    const cam = camera.position;
    const meshes = stage.root.getChildMeshes(true).filter((m) => {
      const b = m.getBoundingInfo().boundingBox, ext = b.extendSizeWorld;
      return m.name !== 'ground' && b.maximumWorld.y > 0.3 && Math.max(ext.x, ext.z) < 4;
    });
    for (const f of match.world.fighters) for (const y of [0.4, 1.1, 1.7]) {
      const to = new Vector3(f.pos.x, y, f.pos.z).subtract(cam);
      const len = to.length();
      const ray = new Ray(cam, to.scale(1 / len), len);
      for (const m of meshes) {
        if (want.has(m)) continue;
        const b = m.getBoundingInfo().boundingBox;
        const along = Vector3.Dot(b.centerWorld.subtract(cam), ray.direction);
        if (along > -0.3 && along < len - 0.35 && ray.intersectsBoxMinMax(b.minimumWorld, b.maximumWorld, 0.3)) want.add(m);
      }
    }
  }
  for (const m of occluders) if (!want.has(m) && !m.isDisposed()) m.setEnabled(true);
  for (const m of want) m.setEnabled(false);
  occluders = want;
}

const teacher = new Teacher(typeof localStorage === 'undefined' ? null : localStorage);
/** Fighter indices played by humans on this screen (they get the referee's explanations). */
function localHumans(): number[] {
  return mode === 'local' ? [0, 1] : mode === 'bot' || mode === 'training' ? [0] : mode === 'online' && net && net.slot !== null ? [net.slot] : [];
}
/** A one-line tip for the moment, above the button prompts (only for moves the rules allow). */
function promptHint(m: Match, f: Fighter): string | null {
  if (m.phase !== 'fight' || f.state.t === 'dead') return null;
  const r = m.world.rules, foes = m.world.fighters.filter((o) => o.team !== f.team && o.state.t !== 'dead');
  const ahead = foes.find((o) => (o.pos.x - f.pos.x) * f.facing > 0);
  // They're wide open: lost a blade lock, staggered by a Perfect Defense, frozen by a perfect dodge.
  const open = foes.find((o) => o.state.t === 'stagger' && !o.state.down && o.state.duration - o.state.frame > 14 && (o.state.duration === LOCK.open || o.state.duration === o.weapon.staggerFrames));
  if (f.dying > 0) return 'You\u2019re dying: <b>one last cut!</b>';
  if (f.sheathed && f.state.t === 'idle') return 'Sheathed: <b>□ / △</b> draws and cuts fastest, but you have no guard';
  if (open && f.state.t === 'idle') return 'They\u2019re open: <b>cut now!</b>';
  const ref = hudOpts.learn ? teacher.line(f.id, performance.now() / 1000) : null;
  if (ref) return ref;
  if (r.stickyFacing && foes.some((o) => (o.pos.x - f.pos.x) * f.facing < 0 && Math.abs(o.pos.x - f.pos.x) < 2.5)) return 'Enemy behind you: <b>○ + away</b> turns round';
  if (f.disarmed && r.barehandCatch && ahead && !m.world.drops.length) return 'No sword: <b>L1</b> at their cut\u2019s height takes the blade';
  return null;
}

/** Who plays on this screen: local humans get prompts (P1 bottom-right, or left/right in local 2P). */
function hudView(m: Match): HudView {
  const players: HudView['players'] = [];
  const add = (index: number, slot: number, _side: 'left' | 'right', keys: typeof P1_KEYS) => {
    const fighter = m.world.fighters[index];
    // On the side of the screen your fighter is on (which flips only when you cross the opponent).
    const foe = m.world.fighters.find((o) => o.team !== fighter?.team);
    const side = fighter && foe && fighter.pos.x > foe.pos.x ? 'right' : 'left';
    if (!fighter) return;
    // Count fresh presses (live fights only) toward each button's label fading.
    const it = shownIntents[slot] ?? NO_INTENT, was = prevShown[slot] ?? NO_INTENT;
    prevShown[slot] = it;
    if (m.phase === 'fight' && !killReplay && mode !== 'demo') {
      let changed = false;
      for (const [b, k] of BTN_OF) if (it[k] && !was[k] && (usedCounts[b] ?? 0) < LEARNED) { usedCounts[b] = (usedCounts[b] ?? 0) + 1; changed = true; }
      if (changed) try { localStorage.setItem('chanbara.used', JSON.stringify(usedCounts)); } catch { /* private mode */ }
    }
    const learned = hudOpts.learn ? Object.fromEntries(BTN_OF.map(([b]) => [b, (usedCounts[b] ?? 0) >= LEARNED])) as Partial<Record<Btn, boolean>> : undefined;
    players.push({ index, side, fighter, keys, pad: usingPad[slot]!, intent: it, catches: m.world.rules.catches && controlLevels[slot] !== 'beginner', throws: m.world.rules.throws && controlLevels[slot] !== 'beginner', throwBtn: !!m.world.rules.throwButton, bareCatch: !!m.world.rules.barehandCatch, dirt: !!m.world.rules.dirtKick && controlLevels[slot] === 'expert', sheathe: !!m.world.rules.sheathe && controlLevels[slot] === 'expert', jump: controlLevels[slot] !== 'beginner', holdBlock: !!m.world.rules.holdBlock,
      nearDrop: fighter.disarmed && m.world.drops.some((d) => Math.abs(d.x - fighter.pos.x) <= PICKUP.reach), hint: promptHint(m, fighter), learned });
  };
  if (mode === 'local') { add(0, 0, 'left', P1_KEYS); add(1, 1, 'right', P2_KEYS); }
  else if (mode === 'bot' || mode === 'training') add(0, 0, 'right', P1_KEYS);
  else if (mode === 'online' && net && net.slot !== null) add(net.slot, 0, 'right', P1_KEYS);
  return { players, prompts: hudOpts.prompts && !player && !killReplay, foeStance: hudOpts.foeStance };
}

let lastCount = 99;
// Dev: &fps=1 shows frames per second, frame time and draw calls (top-left).
const fpsEl = new URLSearchParams(location.search).get('fps') ? Object.assign(document.body.appendChild(document.createElement('div')), {
  style: 'position:fixed;left:4px;top:4px;z-index:99;font:12px monospace;color:#0f0;background:#000a;padding:2px 5px;pointer-events:none' }) : null;
let fpsT = 0, fpsN = 0, fpsWorst = 0;
// Per-frame cost split (with &fps=1): game logic vs scene.render, sim steps per frame, long frames.
const perf = { upd: 0, updMax: 0, rnd: 0, rndMax: 0, steps: [0, 0, 0, 0], hitches: [] as string[] };
(window as unknown as { __perf: typeof perf }).__perf = perf;
const newStuff: string[] = [];
(window as unknown as { __new: string[] }).__new = newStuff;
(window as unknown as { __match: () => Match | null }).__match = () => match;   // test scripts (logs/throwshots.ts)
(window as unknown as { __kr: () => unknown }).__kr = () => killReplay && { take: killReplay.take, i: killReplay.i, n: killReplay.frames.length, phase: killReplay.copy.phase, pt: killReplay.copy.phaseTick, winT: views[killReplay.killer]?.winT, liveRound: killReplay.live.round, livePhase: killReplay.live.phase };
(window as unknown as { __scene: typeof scene }).__scene = scene;   // test scripts: mesh counts
(window as unknown as { __stage: () => typeof stage }).__stage = () => stage;   // test scripts (logs/puddles.ts)
if (fpsEl) { scene.onNewMaterialAddedObservable.add((mt) => newStuff.push(`f${renderFrame} mat ${mt.name}`)); scene.onNewMeshAddedObservable.add((me) => { newStuff.push(`f${renderFrame} mesh ${me.name}`); }); }
let frameT0 = 0, frameSteps = 0;
/**
 * Dev server only: a frame-rate sample every 5 s to logs/perf/<session>.jsonl (vite.config.ts /__perflog),
 * on every screen, so slowdowns over a long session can be read afterwards: fps, worst frame, logic and
 * render ms, scene object counts, JS heap, and what was on screen.
 */
const perfLog = import.meta.env.DEV && !navigator.webdriver;
const perfSession = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const pl = { t: 0, n: 0, worst: 0, slow: 0, u: 0, r: 0, uMax: 0, rMax: 0, since: performance.now() };
/** Once per session: what the browser is running on (a slow machine vs a starved browser look the same in fps). */
const softwareGLCheck = softwareRendering;
const perfEnv = (() => {
  try {
    const gl = engine._gl as WebGL2RenderingContext;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { gpu: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '?', ua: navigator.userAgent.slice(0, 160),
      brave: 'brave' in navigator, cores: navigator.hardwareConcurrency, software: softwareGLCheck() };
  } catch { return null; }
})();
let perfFirst = true;

const softwareGL = softwareGLCheck();
installPerfWarnings();
function perfSample(ms: number, u: number, r: number): void {
  pl.t += ms; pl.n++; pl.worst = Math.max(pl.worst, ms); if (ms > 34) pl.slow++;
  pl.u += u; pl.r += r; pl.uMax = Math.max(pl.uMax, u); pl.rMax = Math.max(pl.rMax, r);
  if (performance.now() - pl.since < 5000) return;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const sample = {
    session: perfSession, at: new Date().toISOString().slice(11, 19), up: Math.round(performance.now() / 1000),
    fps: Math.round(pl.n * 1000 / Math.max(1, pl.t)), worst: Math.round(pl.worst), slowFrames: pl.slow,
    logic: +(pl.u / pl.n).toFixed(1), logicMax: +pl.uMax.toFixed(1), render: +(pl.r / pl.n).toFixed(1), renderMax: +pl.rMax.toFixed(1),
    mode, stage: stage.id, phase: match?.phase ?? null, menu: menuOpen ? (document.querySelector('#menu .screen')?.className.match(/screen-(\S+)/)?.[1] ?? '?') : null,
    hidden: document.hidden, meshes: scene.meshes.length, active: scene.getActiveMeshes().length, mats: scene.materials.length,
    tex: scene.textures.length, geo: scene.geometries.length, nodes: scene.transformNodes.length,
    heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null, res: `${engine.getRenderWidth()}x${engine.getRenderHeight()}`,
    win: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, focus: document.hasFocus(), ...(perfFirst ? { env: perfEnv } : {}),
  };
  perfFirst = false;
  void fetch('/__perflog', { method: 'POST', body: JSON.stringify(sample) }).catch(() => { /* not the dev server */ });
  Object.assign(pl, { t: 0, n: 0, worst: 0, slow: 0, u: 0, r: 0, uMax: 0, rMax: 0, since: performance.now() });
}
const knownFx = new Set<string>();
const seenActive = new Set<number>();
engine.runRenderLoop(() => {
  frameT0 = performance.now();
  if (fpsEl) {
    const ms = engine.getDeltaTime(); fpsT += ms; fpsN++; fpsWorst = Math.max(fpsWorst, ms);
    if (fpsT > 500) {
      const n = fpsN;
      fpsEl.textContent = `${Math.round(n * 1000 / fpsT)} fps · worst ${fpsWorst.toFixed(0)} ms · logic ${(perf.upd / n).toFixed(1)}/${perf.updMax.toFixed(1)} · render ${(perf.rnd / n).toFixed(1)}/${perf.rndMax.toFixed(1)} ms · steps 0:${perf.steps[0]} 1:${perf.steps[1]} 2+:${perf.steps[2]! + perf.steps[3]!} · ${scene.getActiveMeshes().length} meshes · ${engine.getRenderWidth()}x${engine.getRenderHeight()}${softwareGL ? ' · SOFTWARE RENDERING: graphics acceleration is off' : ''}${document.hasFocus() ? '' : ' · NOT FOCUSED: the browser throttles inactive windows, click the game'}`;
      fpsT = 0; fpsN = 0; fpsWorst = 0; perf.upd = perf.updMax = perf.rnd = perf.rndMax = 0; perf.steps = [0, 0, 0, 0];
    }
  }
  syncUiPixels();
  // Frame pacing: on a 60 Hz display a frame is one sim step, but rAF timestamps wobble by a
  // millisecond or so, which made some frames run 0 steps and the next 2 (a stutter, and a frame of
  // extra lag now and then). Within 2 ms of one step, count it as exactly one step.
  let dt = Math.min(engine.getDeltaTime() / 1000, 0.25);
  vsyncLocked = Math.abs(dt - STEP) < 0.002;
  if (vsyncLocked) dt = STEP;
  renderFrame++;
  const pads = scanPads();
  if (padOrder.length) unlockAudio();
  if (menuOpen) screens.pad((b) => padOrder.some((p) => pads.pressed(p, b)));
  else if (padOrder.some((p) => pads.pressed(p, 9))) showMenu(true);                 // Options/Start: pause
  else if (padOrder.some((p) => pads.pressed(p, 8))) { if (!killReplay) startKillReplay(); }   // Share/Select: replay the kill

  const m = match;
  if (m && (!menuOpen || net || mode === 'demo')) {   // online games and the title's attract demo keep running
    const speed = mode === 'botbot' ? settings.speed : 1;
    if (!paused || net) acc += dt * (killReplay ? killReplaySpeed() : howto ? howtoSpeed() : m.timeScale) * speed;
    if (stepOnce) { acc = Math.max(acc, STEP); }
    let steps = 0;
    while (acc >= STEP && steps < 12) {
      m.world.fighters.forEach((f, i) => views[i]?.prev.set(f.pos.x, f.pos.y, f.pos.z));
      if (net?.session) {
        // Online: the rollback session simulates (and re-simulates) frames; effects fire from onStep.
        net.session.tick(netBot ? netBot.think(m.world) : menuOpen ? NO_INTENT : humanIntents()[0]!);
        if (!net) break;
      } else if (net?.spect) {
        // Watching: play the host's feed of confirmed inputs (spectate.ts).
        net.spect.tick();
      } else {
        if (killReplay) {
          // Kill replay: step the copy with the recorded intents; any attack press skips it.
          const kr = killReplay;
          stepWorld(kr.copy.world, kr.frames[kr.i] ?? kr.copy.world.fighters.map(() => NO_INTENT));
          kr.copy.phaseTick++;
          // At the kill, switch the copy to the outcome so the kill cam frames it as it did live.
          if (kr.copy.phase === 'fight' && kr.copy.world.fighters[kr.victim]?.state.t === 'dead') {
            kr.copy.phase = 'outcome'; kr.copy.phaseTick = 0;
            // The round's result, so the winner's victory pose plays at the end of the last take.
            const res = kr.live.log[kr.live.log.length - 1];
            if (res && kr.copy.log.length === 0) kr.copy.log.push(res);
          }
          afterTick(kr.copy);
          if (kr.take + 1 < KILL_REPLAY.takes && victorSkips(kr)) { kr.take = KILL_REPLAY.takes - 2; nextKillTake(true); input.endTick(); break; }
          const lastTake = kr.take + 1 >= KILL_REPLAY.takes, winner = views[kr.killer];
          const standing = kr.copy.world.fighters[kr.killer]?.state.t !== 'dead';
          // With a noto death the take also waits for the body to go down after the gush.
          const vv = views[kr.victim], fallen = !vv || vv.notoBy < 0 || (!!vv.rag && !vv.rag.scripted && vv.deathT > 0);
          const posed = (winner && standing ? winner.winT >= KILL_REPLAY.victory && fallen : kr.copy.phase === 'outcome' && kr.copy.phaseTick >= KILL_REPLAY.fall) || kr.i >= kr.frames.length + KILL_REPLAY.maxTail;
          if (++kr.i >= kr.frames.length ? !lastTake || posed : lastTake && posed) {
            if (kr.take + 1 < KILL_REPLAY.takes) nextKillTake();
            else { endKillReplay(); input.endTick(); break; }
          }
        } else if (player) {
          player.step();
          if (howto && player.tick >= howto.endAt) { howto.endAt = Infinity; wipe.start(() => nextHowtoChapter()); }   // wipe.start swaps at once
        }
        else {
          const ins = renderFrame < quietUntil ? [NO_INTENT, NO_INTENT] : humanIntents();
          if (m.roundSeq !== historySeq) { history = []; historySeq = m.roundSeq; }
          const before = net ? null : cloneWorld(m.world);
          const phase0 = m.phase;
          m.step(ins);
          if (before) {
            const kill = killsIn(before, m.world);
            if (kill) noteReplay(m, 'death', `${kill.cause}, killer ${kill.killer} victim ${kill.victim}${phase0 === 'fight' && m.phase === 'outcome' ? ', ends the round' : ''}`);
            history.push({ world: before, intents: m.lastIntents, kill });
            if (history.length > KILL_REPLAY.before + 600) history.shift();
          }
          recorder?.record(ins, m);
          if (recorder && (m.log.length !== savedRounds)) { savedRounds = m.log.length; saveReplay(); }
        }
        afterTick(m);
      }
      input.endTick();
      acc -= STEP;
      steps++;
      frameSteps = steps;
      if (match !== m) break;                          // left the match mid-loop
      if (!killReplay && m.roundSeq !== lastRound) {   // new round or rematch: clean the floor, reset views (not the replay's copy)
        lastRound = m.roundSeq;
        stage.cue?.('reset'); topknotCut.clear();
        if (mode === 'demo') {                        // demo: new fighters and stage after every kill
          // ...unless a real match started meanwhile; menus stay open. The demo is the lobby's backdrop too:
          // a new bout must keep the party (it used to close the room after one bout of waiting for friends).
          wipe.start(() => { if (match === m) start('demo', menuOpen, true); });
          break;
        }
        wipe.start(() => { effects.clear(); buildViews(m); });
      }
      if (!killReplay && m.tug.seq !== lastScreen) {                  // tug of war: the runner left the screen
        lastScreen = m.tug.seq;
        const dir = m.runner === 0 ? -1 : 1;           // the new screen slides in from the side being run toward
        wipe.start(() => { effects.clear(); buildViews(m); }, { dir });
      }
      if (stepOnce) { stepOnce = false; acc = 0; break; }
    }
    if (paused) acc = 0;
    // Match over (offline): the results screen.
    // Gauntlet: a win moves on to the next fight (stage card, then a wipe into it); a loss or the last win ends the run.
    if (gauntlet && !gauntlet.next && mode === 'bot' && match === m && m.phase === 'over' && m.phaseTick > 90 && m.matchWinner === 0 && !m.dishonoured(0) && gauntlet.k + 1 < GAUNTLET.length) {
      const g = gauntlet; g.next = true; g.k++;
      const st = STAGES.find((s) => s.id === GAUNTLET[g.k]?.stage);
      stageCard(g.k, st?.name ?? '', 2600, () => { if (gauntlet === g) { g.next = false; wipe.start(() => start('bot')); } });
    } else if (!menuOpen && match === m && !gauntlet?.next && (mode === 'bot' || mode === 'local' || (mode === 'botbot' && devResults)) && m.phase === 'over' && m.phaseTick > 90) screens.push('results');
    if (renderFrame % 15 === 0) updateStats();
    updateNetBanner();
    // Party host: the match is decided and the victory has played out: back to the lobby.
    if (party?.isHost && net && match === m && mode === 'online' && m.phase === 'over' && m.phaseTick > PARTY_OVER_TICKS) hostEndMatch();
  } else {
    input.endTick();
  }

  // Draw fighters.
  // Interpolate positions between sim steps only on faster displays; at 60 Hz draw the newest state
  // (poses aren't interpolated, so a blended position would trail the pose).
  const alpha = vsyncLocked ? 1 : Math.min(1, acc / STEP);
  const ts = killReplay ? killReplaySpeed() : m?.timeScale ?? 1;
  if (m) {
    m.world.fighters.forEach((f, i) => {
      const v = views[i];
      if (!v) return;
      const p = v.puppet;
      topknotCheck(m, f, i);
      p.root.position.set(v.prev.x + (f.pos.x - v.prev.x) * alpha, v.prev.y + (f.pos.y - v.prev.y) * alpha, v.prev.z + (f.pos.z - v.prev.z) * alpha);
      if (f.hitstop > 0 && (f.state.t === 'stagger' || f.state.t === 'dead')) p.root.position.x += renderFrame % 2 ? 0.025 : -0.025;
      p.root.rotation.y = (f.facing * Math.PI) / 2;
      // Head tracking: watch the nearest enemy's head, or their body once they're down. Smoothed so
      // the head turns at a human speed. Presentation only.
      {
        let best: Vector3 | null = null, bd = Infinity;
        m.world.fighters.forEach((o, k) => {
          if (k === i || o.team === f.team) return;
          const d = Math.abs(o.pos.x - f.pos.x);
          if (d >= bd) return;
          const ov = views[k];
          if (!ov) return;
          bd = d;
          best = (o.state.t === 'dead' ? ov.puppet.bones.pelvis : ov.puppet.bones.head).getAbsolutePosition().clone();
        });
        if (f.state.t === 'dead' || !best) { v.look = null; p.lookAt = null; }
        else {
          const target: Vector3 = best;
          v.look ??= target.clone();
          v.look.addInPlace(target.subtract(v.look).scale(1 - Math.exp(-dt * 9)));
          p.model.computeWorldMatrix(true);
          p.lookAt = Vector3.TransformCoordinates(v.look, p.model.getWorldMatrix().clone().invert());
        }
      }
      p.bones.weapon.setEnabled(!f.disarmed && !v.swordFlung);
      // The wakizashi: on the hip until drawn for a throw, in the left hand through the wind-up.
      const drawing = f.state.t === 'throw' && f.state.kind === 'side' && f.state.frame < (f.sword.sidearm?.startup ?? 0) && f.state.frame > 3;
      p.showSidearm(f.sidearm && !drawing);
      if (drawing && !v.heldSide) {
        v.heldSide = swordMesh(true);
        v.heldSide.parent = p.bones.foreArmL; v.heldSide.position.set(0, 0.27, 0); v.heldSide.rotation.set(0, 0, Math.PI / 2);
        v.heldSide.scaling.setAll(1 / (p.model.scaling.x || 1));
      } else if (!drawing && v.heldSide) { v.heldSide.dispose(); v.heldSide = null; }
      // Charged cut: the blade brightens tip to hilt as it charges; a 'shing' and a star when full.
      const charge = f.state.t === 'attack' ? f.state.charge ?? 0 : 0;
      if (v.glint.update(charge / CHARGE.full, dt * ts, LOOK.mono > 0) && mode !== 'demo') play('draw', { volume: 0.75, rate: 1.6 });   // the sword is on the floor (drops) or flying (flyers)
      // After the slow-mo, the round's winner does their victory pose (presentation only).
      const won = m.structure === 'tug' ? m.phase === 'over' && m.matchWinner === i
        : m.phase !== 'fight' && m.phase !== 'intro' && m.log.length > 0 && m.log[m.log.length - 1]!.winner === i && f.state.t !== 'dead';
      // The face: a pre-fight line from one fighter after the bow, a victory shout, otherwise state + reactions.
      // A victory line on some wins (every match win): subtitled, and the mouth moves for as long as it's up.
      const bark = won ? pickBark(p.look.id, m.seed, m.round, m.phase === 'over' || (m.sides[f.team]?.wins ?? 0) >= m.firstTo) : null;
      const barkEnd = bark ? 0.35 + barkSecs(bark) : 1.7;
      if (won && bark && v.winT > 0.35 && v.winT < barkEnd && !menuOpen) { showBark(bark, p.look.name.replace(/^The /, '').toUpperCase()); barkOwner = i; }
      else if (barkOwner === i) { showBark(null); barkOwner = -1; }
      const talking = (m.phase === 'intro' && i === m.round % 2 && m.phaseTick > INTRO.bow + 4 && m.phaseTick < INTRO.bow + 50)
        || (won && v.winT > 0.35 && v.winT < barkEnd);
      p.setFace(v.face.update(f, dt * ts, talking));
      if (won && m.timeScale === 1) {
        if (v.winT < 2.15 && v.winT + dt >= 2.15 && p.look.weapon.id === 'katana') play('sheathe', { volume: 0.8 });   // noto: the slide begins
        v.winT += dt;
        p.setJoints(solvePose(victoryPose(p.look.weapon, v.winT), p.look.weapon.offHand));
      } else {
        v.winT = 0;
        const intro = m.phase === 'intro' && !m.broke[i] && (m.structure === 'duel' || m.round <= 1);
        // Delayed death: the killer holds the end of the swing, frozen, until the loser falls.
        if (v.holdT > 0 && !v.holdPose && !(f.state.t === 'attack' && f.state.frame < f.state.move.startup + f.state.move.active + 4)) v.holdPose = jointsOf(f);
        if (v.holdPose) { v.holdT -= dt * ts; if (v.holdT <= 0) v.holdPose = null; }
        // The draw: sword in the scabbard, hand on the hilt, until this fighter draws.
        const sheathed = !!m.iai && (m.phase === 'intro' || (m.phase === 'fight' && m.iai.press[i]! < 0)) && f.state.t === 'idle';
        const pose = v.holdPose ?? (sheathed ? solvePose(victoryPose(p.look.weapon, 3.5), p.look.weapon.offHand) : intro
          ? solvePose(m.phaseTick < INTRO.bow ? bowPose(p.look.weapon, f.stance, m.phaseTick / INTRO.bow) : idlePose(p.look.weapon, f.stance, performance.now() / 1000 + i), p.look.weapon.offHand)
          : walkJoints(v, f, dt, f.sheathed && f.state.t !== 'attack' ? sheathArms(p.look.weapon) : undefined));
        // Planted feet stay on their spot through lunges, stance changes and shoves (not while walking,
        // which has its own footwork, or in the air).
        const rolling = f.state.t === 'dodge' && !!f.state.roll;
        const planted = !intro && !v.holdPose && f.pos.y <= 0 && v.walkAmt < 0.1 && v.runAmt < 0.1 && !rolling;
        if (v.flinch) { v.flinch.t += dt * ts; if (v.flinch.t > 0.5) v.flinch = null; }
        if (v.bounce) { v.bounce.t += dt * ts; if (v.bounce.t > 0.6) v.bounce = null; }
        const reacted = rollPose(applyBounce(applyFlinch(pose, v.flinch), v.bounce), rolling && f.state.t === 'dodge' ? f.state.frame : -1);
        p.setJoints(lockFeet(v.feet, { ...reacted, footL: { ...reacted.footL }, footR: { ...reacted.footR }, kneeL: { ...reacted.kneeL }, kneeR: { ...reacted.kneeR } },
          p.root.position.x, f.facing, dt * ts, planted));
      }
      // Dodge afterimage: a faint copy stays on the fighting line, so a side view can tell a dodge
      // from a step; it flashes on a perfect dodge.
      v.ghostFlash = Math.max(0, v.ghostFlash - dt * 2.2);
      const dodging = f.state.t === 'dodge' && f.pos.z > 0.02;
      if (dodging || v.ghostFlash > 0) {
        v.ghost.root.position.set(p.root.position.x, p.root.position.y, 0);
        v.ghost.root.rotation.y = p.root.rotation.y;
        v.ghost.setJoints(jointsOf(f));
        // One flat colour, depth drawn first: a semi-transparent textured copy showed its own torso
        // through its arms (alpha-blended parts don't hide each other) and read as a broken model.
        for (const gm of v.ghost.root.getChildMeshes()) if (gm.material !== ghostMat() && !gm.metadata?.bladeLine) gm.material = ghostMat();
        v.ghost.setVisibility(Math.max(dodging ? 0.22 : 0, v.ghostFlash * 0.7));
      } else v.ghost.setVisibility(0);
      // Footstep puffs in the stage's ground (snow, dust, petals): dodges, landings and running steps.
      if (ts > 0 && m.phase !== 'intro') {
        const col = PUFF_COLOR[m.stage] ?? '#8f8576';
        const air = f.pos.y > 0.05;
        const feet = new Vector3(p.root.position.x, 0, p.root.position.z);
        if (f.state.t === 'dodge' && v.puffState !== 'dodge') effects.puff(feet, col, 8, 1.2);
        else if (v.puffAir && !air) effects.puff(feet, col, 10, 1.4);
        v.puffT -= dt * ts;
        if (!air && v.runAmt > 0.6 && v.puffT <= 0) { effects.puff(feet, col, 4, 0.8); v.puffT = 0.24; }
        // Dirt kick: a spray thrown up off the front foot toward the enemy's face (hit or miss).
        if (f.state.t === 'shove' && f.state.dirt && f.state.frame >= SHOVE.startup && v.dirtState !== f.state) {
          v.dirtState = f.state;
          for (let k = 1; k <= 4; k++) effects.puff(new Vector3(f.pos.x + f.facing * k * 0.45, 0.2 + k * 0.3, f.pos.z), col, 5, 1.1);
          play('swing', { volume: 0.4, rate: 0.7 });
        }
        v.puffState = f.state.t; v.puffAir = air;
      }
      // Afterimage trail (BB2 leaves cyan copies behind fast moves): copies of where the fighter was
      // 4 and 8 frames ago while dodging, rolling or dashing, fading out once they slow down.
      const fast = f.state.t === 'dodge' || (v.runAmt > 0.6 && f.state.t === 'idle');
      v.trailA = fast ? Math.min(1, v.trailA + dt * 10) : Math.max(0, v.trailA - dt * 4);
      if (ts > 0) { v.trailBuf.unshift({ x: p.root.position.x, y: p.root.position.y, z: p.root.position.z, ry: p.root.rotation.y, j: jointsOf(f) }); if (v.trailBuf.length > 9) v.trailBuf.pop(); }
      v.trail.forEach((t, k) => {
        const s = v.trailBuf[(k + 1) * 4];
        if (!s || v.trailA <= 0) { t.setVisibility(0); return; }
        t.root.position.set(s.x, s.y, s.z); t.root.rotation.y = s.ry; t.setJoints(s.j);
        for (const gm of t.root.getChildMeshes()) if (gm === t.shadow) gm.isVisible = false; else if (gm.material !== trailMat() && !gm.metadata?.bladeLine) gm.material = trailMat();
        t.setVisibility(v.trailA * (k === 0 ? 0.32 : 0.16));
      });
      // Wounds bleed: drips from cut limbs while alive, a slow pool once dead.
      const wounded = (Object.keys(f.wounds) as (keyof typeof f.wounds)[]).filter((z) => f.wounds[z] > 0);
      if (wounded.length && m.phase !== 'intro') {
        v.dripT += dt * ts * (f.state.t === 'dead' ? 6 : 1.5 * wounded.length);
        while (v.dripT >= 1) {
          v.dripT -= 1;
          if (f.state.t === 'dead') effects.drip(new Vector3(f.pos.x - f.facing * Math.random() * 1.1, 0.12, f.pos.z + (Math.random() - 0.5) * 0.4));
          else {
            const parts = bodyParts(f).filter((bp) => wounded.includes(bp.zone));
            const bp = parts[Math.floor(Math.random() * parts.length)];
            if (bp) { const u = Math.random(); effects.drip(new Vector3(bp.cap.a.x + (bp.cap.b.x - bp.cap.a.x) * u, bp.cap.a.y + (bp.cap.b.y - bp.cap.a.y) * u, bp.cap.a.z + (bp.cap.b.z - bp.cap.a.z) * u)); }
          }
        }
      }
      if (f.state.t === 'dead') {
        // Ragdoll from the pose at the moment of death (presentation only).
        v.deathT += dt * ts;
        // Snow bridge with hazards: no floor past the broken ends, so a body thrown that way goes over.
        const edges = m.world.stage?.ringOut && m.world.rules.hazards && m.structure === 'duel' ? m.world.bounds : null;
        const fx = f.pos.x, ff = f.facing;
        v.rag ??= new Ragdoll(jointsOf(f), v.killBack, v.killZone, { kick: v.deathKind === 'ragdoll' ? 1 : 0, script: deathScript(v.deathKind, v.killBack, v.notoBy >= 0),
          floor: edges ? (z) => { const x = fx + ff * z; return x >= edges.min - 0.15 && x <= edges.max + 0.15; } : undefined });
        // Noto: the killer's blade is home (the slide ends at 3.05 s into the victory pose), or nobody is sheathing.
        if (v.notoBy >= 0 && v.rag.waiting('noto') && ((views[v.notoBy]?.winT ?? 0) >= 3.05 || v.deathT > 9)) { v.rag.open('noto'); if ((views[v.notoBy]?.winT ?? 0) >= 3.05) play('block', { volume: 0.5, rate: 2.2 }); }
        v.rag.update(dt * ts);
        for (const ev of v.rag.events.splice(0)) {
          if (ev === 'spray' && v.wound) {
            // The wound gives way as the body does: a fresh gush (the big one in a delayed death).
            const big = v.deathKind === 'still' || v.notoBy >= 0;
            const up = new Vector3(-f.facing * 0.5, 1, 0).normalize();
            effects.jet(v.wound, () => up, v.notoBy >= 0 ? 2.3 : big ? 1.8 : 0.9, v.notoBy >= 0 ? 150 : big ? 90 : 35);
            if (big) { play('kill', { volume: 0.5, rate: 0.7 }); shake = Math.max(shake, 0.1); }
            if (v.deathKind === 'still' && !f.disarmed && !v.swordFlung) {      // the sword slips from the limp hand
              v.swordFlung = true;
              flingSword(p.bones.weapon.getAbsolutePosition().clone(), -f.facing, 0.3);
            }
          }
        }
        p.setJoints(v.rag.toJoints());
        p.model.rotation.x = 0;
        if (v.severZone) {
          const bone = p.bones[v.severZone === 'head' ? 'head' : v.severZone === 'armL' ? 'foreArmL' : 'foreArmR'];
          if (!v.sever) {
            v.sever = new Severed(bone, v.killBack, v.severZone === 'head' ? 0.1 : 0.05, ((m.roundSeq * 7919 + i * 31) % 1000) / 1000);
            // The stump: a fountain from the neck (or elbow) that follows the falling body (Sanjuro).
            const rag = v.rag, model = p.model;
            const [a, b] = v.severZone === 'head' ? ['neck', 'hips'] as const : v.severZone === 'armL' ? ['elbowL', 'shoulderL'] as const : ['elbowR', 'shoulderR'] as const;
            const pt = (k: typeof a | typeof b) => { const q = rag.toJoints()[k]; return Vector3.TransformCoordinates(new Vector3(q.x, q.y, q.z), model.getWorldMatrix()); };
            const at = () => pt(a), dir = () => pt(a).subtract(pt(b)).normalize();
            effects.blood(at(), dir(), 50);
            effects.jet(at, dir, v.severZone === 'head' ? 2.4 : 1.6, 110);
          }
          v.sever.update(dt * ts);
          v.sever.apply();
        }
      } else { v.deathT = 0; v.rag = null; v.killZone = null; v.killBack = -1; v.swordFlung = false; v.severZone = null; v.sever = null; v.wound = null; v.notoBy = -1; v.deathKind = 'ragdoll'; p.model.rotation.x = 0; }
      p.updateShadow();   // after the pose (and ragdoll), so the shadow sits under the body
      p.setDisabled(f.state.t === 'dead' ? [] : (['armL', 'armR', 'legL', 'legR'] as const).filter((z) => zoneDisabled(f, z)));
      p.updateWounds(dt, performance.now() / 1000);
      v.hitboxes.enabled = settings.hitboxes && !(blindOn() && i === BLIND_TARGET);
      const inDodgeWindow = f.state.t === 'dodge' && !f.state.evaded && f.state.frame <= PERFECT_DODGE_FRAMES;
      if (settings.hitboxes) { v.hitboxes.update(bodyParts(f), bladeSegment(f)); v.hitboxes.dodgeWindow = inDodgeWindow; }
      // Training room: a fighter flickers while their dodge is in the perfect-dodge window.
      if (mode === 'training' && !(blindOn() && i === BLIND_TARGET)) p.setVisibility(inDodgeWindow && renderFrame % 4 < 2 ? 0.45 : 1);
      if (blindOn() && i === BLIND_TARGET) {
        v.vis = Math.max(0, v.vis - dt * 1.4);
        p.setVisibility(f.state.t === 'dead' ? 1 : v.vis);
      } else p.setVisibility(1);
    });
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]!;
    r.t += dt;
    r.mesh.scaling.setAll(1 + r.t * 9);
    r.mesh.visibility = Math.max(0, 1 - r.t / 0.6);
    if (r.t > 0.6) { r.mesh.dispose(); rings.splice(i, 1); }
  }
  effects.update(dt * ts);
  if (cameo.hold && !cameo.active) cameo.show(cameoHoldSide);
  cameo.update(dt, engine.getAspectRatio(camera));
  const hzw = m && m.world.stage && m.world.rules.hazards ? m.world : null;
  const hzView: HazardView = { gust: hzw ? gustAt(hzw.stage!, hzw.tick) : null, faller: hzw ? fallerAt(hzw.stage!, hzw.tick, hzw.bounds) : null };
  stage.update(dt * ts, m ? m.world.fighters.flatMap((f) => [bladeSegment(f), f.lastBlade].filter((s): s is NonNullable<typeof s> => !!s)) : [], hzView);
  drawHazardSigns(hzView);

  // Camera: demo mode hands it to the showcase director; otherwise a side view framing both
  // fighters that closes in on the victim during the kill cam.
  if (m && mode === 'demo') {
    const last = m.log[m.log.length - 1];
    const winner = m.phase !== 'fight' && m.phase !== 'intro' && last && m.timeScale === 1 && last.winner >= 0 ? last.winner : null;
    showcase.update(dt, {
      fighters: m.world.fighters.map((f, i) => {
        const b = views[i]?.puppet.bones.pelvis.getAbsolutePosition();   // where the body really is (ragdoll)
        return { pos: f.pos, facing: f.facing, dead: f.state.t === 'dead', body: b ? { x: b.x, y: b.y, z: b.z } : undefined };
      }),
      killCam: m.phase === 'outcome' && m.timeScale < 1, winner,
    });
    camPos.set(showcase.pos.x, showcase.pos.y, showcase.pos.z);
    camTarget.set(showcase.target.x, showcase.target.y, showcase.target.z);
  } else if (m) {
    const fs = m.world.fighters;
    // Tug of war: frame whoever is standing, and look ahead of a lone runner.
    const up = m.structure === 'tug' ? fs.filter((f) => f.state.t !== 'dead') : fs;
    const xs = (up.length ? up : fs).map((f) => f.pos.x);
    if (m.structure === 'tug' && up.length === 1 && m.runner >= 0) xs.push(xs[0]! + (m.runner === 0 ? 2.5 : -2.5));
    let midX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const dist = Math.max(...xs) - Math.min(...xs);
    let z = -Math.max(3.8, dist * 0.85 + 2.8), y = 1.3 + dist * 0.04;
    if (killReplay) { z *= 0.8; y -= 0.12; }   // the replay is shot a little closer and lower
    // The draw: one fixed low, wide shot looking up a little, so the horizon is at their knees and
    // both stand black against the setting sun.
    const iaiShot = m.structure === 'iai' && m.phase !== 'over';
    const victim = fs.find((f) => f.state.t === 'dead');
    let lookY = 1.0;
    // Victory: a three-quarter shot from the winner's front side at hip height, pushing in slowly,
    // framed on the sword going home.
    const last = m.log[m.log.length - 1];
    const champ = m.phase === 'outcome' && m.timeScale === 1 && last && last.winner >= 0 ? fs[last.winner] : undefined;
    let offX = 0;
    const dying = m.phase === 'outcome' && !deathsDone(m);
    const vv = victim ? views[fs.indexOf(victim)] : undefined;
    if (champ && champ.state.t !== 'dead' && m.structure === 'duel' && !dying) {
      const push = Math.min(1, m.phaseTick / 200);
      midX = champ.pos.x; offX = champ.facing * (1.15 - 0.25 * push); z = -2.6 + 0.4 * push; y = 1.3; lookY = 1.12;
    } else if (m.phase === 'outcome' && killShot && (m.timeScale < 1 || dying)) {
      // Kill cam, by kind of death: the delayed death is a wide still frame of both standing; the
      // kneeling deaths are shot low; otherwise close in on the wound itself.
      const kind = vv?.deathKind ?? 'ragdoll';
      const sv = vv?.sever;
      // Dismemberment: frame the piece in flight and the body together.
      if (sv) { const p = sv.world; midX = (p.x + (victim?.pos.x ?? p.x)) / 2; z = -3.1; y = Math.max(0.55, p.y * 0.6 + 0.5); lookY = Math.max(0.35, p.y * 0.7 + 0.2); }
      else if (kind === 'still') { z = -Math.max(4.6, dist * 0.9 + 3.2); y = 1.2; lookY = 1.0; }
      // Noto: a low two-shot, the kneeling victim and the winner sheathing, so the click and the gush are both in frame.
      else if (vv && vv.notoBy >= 0) { const kx = fs[vv.notoBy]?.pos.x ?? midX; midX = ((victim?.pos.x ?? kx) + kx) / 2; z = -Math.max(3.6, Math.abs(kx - (victim?.pos.x ?? kx)) * 0.9 + 2.8); y = 0.7; lookY = 0.95; }
      else if (kind === 'knees' || kind === 'plant' || kind === 'throat' || kind === 'gut') {
        midX = killShot.at.x; z = killShot.at.z - 2.5; y = Math.max(0.45, killShot.at.y - 0.4); lookY = Math.max(0.5, killShot.at.y - 0.1);
      } else { midX = killShot.at.x; z = killShot.at.z - 2.3; y = killShot.at.y + 0.1; lookY = killShot.at.y; }
    } else if (m.phase === 'outcome' && victim && m.timeScale < 1) { midX = victim.pos.x; z = -2.9; y = 1.15; }
    // Blade lock: push in close on the bind.
    const locked = fs.find((f) => f.state.t === 'lock');
    // Like BB2: a hard cut to a low, close three-quarter shot (from the left fighter's side), and a hard cut back out.
    let snap = false;
    if (locked && locked.state.t === 'lock') { const o = fs[locked.state.with]; if (o) { const left = Math.min(locked.pos.x, o.pos.x); midX = (locked.pos.x + o.pos.x) / 2; offX = left - midX - 0.35; z = -1.75; y = 0.95; lookY = 1.3; } }
    if (!!locked !== lockCam) { lockCam = !!locked; snap = true; }
    if (iaiShot) { midX = 0; offX = 0; z = -4.9; y = 0.42; lookY = 1.3; }
    camLookY += (lookY - camLookY) * (snap ? 1 : 1 - Math.exp(-dt * 5));
    const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    camPos.x += (midX + offX - camPos.x) * k; camPos.y += (y - camPos.y) * k; camPos.z += (z - camPos.z) * k;
    camTarget.x += (midX - camTarget.x) * k;
  }
  if (camXParam !== null) { camPos.x = camXParam; camTarget.x = camXParam; }   // dev: &camx=N parks the camera (stage ends, scenery)
  if (punch > 0.001) {                // push the camera a little toward what it looks at
    const k = punch * 0.28;
    camPos.set(camPos.x + (camTarget.x - camPos.x) * k * 0.2, camPos.y, camPos.z + (camTarget.z - camPos.z) * k * 0.2);
  }
  punch *= Math.exp(-dt * 4);
  shake *= Math.exp(-dt * 9);
  const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
  camera.position.set(camPos.x + sx, camPos.y + sy, camPos.z);
  if (mode === 'demo') camera.setTarget(new Vector3(camTarget.x + sx * 0.5, camTarget.y + sy * 0.5, camTarget.z));
  else camera.setTarget(new Vector3(camTarget.x + sx * 0.5, camLookY + sy * 0.5, 0));
  {
    // Kill replay takes 2 and 3: fixed angles (hard cuts, no easing). Over the killer's shoulder,
    // then low on the floor behind the victim looking up at the killer.
    const kr = killReplay, fs = match?.world.fighters, kf = kr && fs ? fs[kr.killer] : undefined, vf = kr && fs ? fs[kr.victim] : undefined;
    const sv = kr ? views[kr.victim]?.sever : null;
    if (!sv) sevCam.hold = 0;
    if (kr && kr.take > 0 && kf && vf) {
      const d = Math.sign(vf.pos.x - kf.pos.x) || kf.facing;
      // Last take with a dismemberment: cut to a close tracking shot on the piece the moment it comes
      // off, follow it down in the slow motion, hold a beat once it lies still, then back to the angle.
      if (sv && kr.take === KILL_REPLAY.takes - 1 && sevCam.hold < 1.2) {
        const p = sv.world, want = new Vector3(p.x - d * 0.7, Math.max(0.28, p.y + 0.22), p.z - 1.5);
        if (!sevCam.on) { sevCam.pos.copyFrom(want); sevCam.on = true; }
        sevCam.pos = Vector3.Lerp(sevCam.pos, want, 1 - Math.exp(-dt * 7));
        if (sv.resting) sevCam.hold += dt;
        camera.position.set(sevCam.pos.x + sx, sevCam.pos.y + sy, sevCam.pos.z); camera.setTarget(p);
      } else if (kr.take === 1) { camera.position.set(kf.pos.x - d * 1.5 + sx, 1.55 + sy, -0.9); camera.setTarget(new Vector3(vf.pos.x, 1.2, 0)); }
      else { camera.position.set(vf.pos.x + d * 1.3 + sx, 0.35 + sy, -1.1); camera.setTarget(new Vector3(kf.pos.x, 1.35, 0)); }
    }
  }
  if (showroom.active) {                // character select: the camera goes to the showroom set
    showroom.setPicks(showroomPicks());
    showroom.update(dt);
    camera.position.copyFrom(showroom.camPos);
    camera.setTarget(showroom.camTarget);
  }

  // Kill replay hint: offered once a kill has happened (offline).
  // Every round-ending kill replays by itself, shortly after the blow (offline duels and the attract demo).
  // m === match: on the frame a replay ends, m is still the replay's copy (in its outcome, never marked as
  // replayed); without this check it started a fresh replay of the live match, which after the last round
  // is 'over' (still replayable), so the match-winning kill replayed forever.
  if (m && m === match && !killReplay && m.phase === 'outcome' && m.phaseTick >= KILL_REPLAY.delay && (autoReplayed.m !== m || autoReplayed.seq !== m.roundSeq) && (mode === 'bot' || mode === 'local' || mode === 'demo')) {
    autoReplayed = { m, seq: m.roundSeq };
    const why = net ? 'online' : m.structure !== 'duel' ? `structure ${m.structure}` : menuOpen && mode !== 'demo' ? 'menu open' : !history.some((h) => h.kill) ? 'no death recorded (timeout?)' : !canKillReplay(m) ? 'no killer (double kill?)' : '';
    if (why) noteReplay(m, 'replay-skipped', why); else startKillReplay();
  }
  replayHint(canKillReplay(m) && !menuOpen && mode !== 'demo');

  // The wound point follows the victim's body part through the slow motion (the kill cam frames it).
  const labelOk = !menuOpen || (mode === 'demo' && screens.current?.id === 'title');   // the attract demo runs behind the title (other menus cover it)
  if (killShot && m && m.phase === 'outcome' && labelOk) {
    if (killShot.bone) {
      const mtx = killShot.bone.computeWorldMatrix(true);
      if (!killShot.local) killShot.local = Vector3.TransformCoordinates(killShot.at, mtx.clone().invert());
      else killShot.at = Vector3.TransformCoordinates(killShot.local, mtx);
    }
  } else if (!m || m.phase === 'intro' || m.phase === 'over') killShot = null;
  // The kill subtitle: letterbox bars and one line, from the blow through every replay take, until the next round.
  updateLockMeter(m);
  killSub.show(labelOk && !!killSubFor && (!!killReplay || (!!m && m === killSubFor.m && m.roundSeq === killSubFor.seq && (m.phase === 'outcome' || m.phase === 'fight'))));

  // Countdown clicks and the start call (from the match's deterministic intro ticks).
  if (m && mode !== 'demo') {
    const c = m.phase === 'intro' ? countdownAt(m.phaseTick) : m.phase === 'fight' && m.phaseTick < 5 ? -1 : 99;
    // Barks: the round's name as the count starts, はじめ at the go, the result as the round ends.
    const bp = `${m.roundSeq}:${m.phase}`;
    if (bp !== lastBarkPhase) {
      lastBarkPhase = bp;
      const last = m.log[m.log.length - 1];
      if (m.phase === 'outcome' && last?.how === 'trade') bark('あいうち！', { level: 'core', delay: 300, over: true });
      else if (m.phase === 'outcome' && last?.how === 'timeout') bark('じかんぎれ！', { level: 'core', over: true });
      else if (m.phase === 'over') bark(last?.winner === -1 ? 'ひきわけ！' : 'しょうぶあり！', { level: 'core', delay: 400, over: true });
      // The first round's bow: the formal call to a fair fight.
      else if (m.phase === 'intro' && m.round === 1 && m.structure !== 'iai') bark('いざ、じんじょうに、しょうぶ！', { level: 'core', delay: 500, over: true });
    }
    if (c !== lastCount && m.structure !== 'iai') {
      if (c === 3) {
        const final = m.sides.length === 2 && m.sides.every((sd) => sd.wins === m.firstTo - 1);
        bark(final ? 'さいごの、いっせん！' : m.round === 1 ? 'かまえ！' : (['', 'だいにせん！', 'だいさんせん！'][m.round - 1] ?? 'かまえ！'), { level: 'core', over: true });
      } else if (c === -1 && lastCount >= 1 && lastCount <= 3) bark('はじめ！', { level: 'core', over: true });
    }
    if (c !== lastCount) {
      if (c >= 1 && c <= 3) play('block', { volume: 0.55, rate: 1.6 });
      else if (c === -1 && lastCount >= 1 && lastCount <= 3) play('clash', { volume: 0.8, rate: 0.8 });
      lastCount = c;
    }
  }
  drawDrops(m);
  drawThrown(m);
  drawPickLabels(m);
  drawStanceMarkers(m);
  if (!m || (menuOpen && mode !== 'demo')) { showBark(null); barkOwner = -1; }
  if (m?.phase === 'intro' && flyers.length) clearFlyers();     // new round: tidy the floor
  updateFlyers(dt * (m?.timeScale ?? 1));
  hideOccluders();
  // Dirt in your eyes: the blind view (dark, the foe shows only when they make a sound) and grit over the screen.
  const bl = blindOn();
  if (bl !== blindLit) { applyBlindLighting(bl); blindLit = bl; if (bl && views[BLIND_TARGET]) views[BLIND_TARGET]!.vis = 1; }
  const grit = dirtBlind();
  const eyes = document.querySelector<HTMLElement>('.dirt-eyes') ?? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'dirt-eyes' }));
  eyes.style.opacity = grit ? String(Math.min(1, grit.blind / 60) * 0.85) : '0';
  if (m && !menuOpen) standoffWind(m, dt);
  if (m && !menuOpen && mode !== 'demo') hud.update(m, grit ? 'dirt in your eyes: you see them only when they make a sound' : blindOn() ? 'blind: you see your opponent only when they make a sound' : m.iai ? iaiSub(m) : '', hudView(m));
  const tRender = performance.now();
  if (warmFrames > 0) warmEffects(true);
  scene.render();
  if (warmFrames > 0) { warmFrames--; warmEffects(false); }
  wipe.capture();
  wipe.update(dt);
  if (perfLog) perfSample(engine.getDeltaTime(), tRender - frameT0, performance.now() - tRender);
  if (fpsEl) {
    const tEnd = performance.now(), u = tRender - frameT0, r = tEnd - tRender;
    perf.upd += u; perf.updMax = Math.max(perf.updMax, u); perf.rnd += r; perf.rndMax = Math.max(perf.rndMax, r);
    perf.steps[Math.min(3, frameSteps)]!++;
    for (const am of scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length)) if (!seenActive.has(am.uniqueId)) { seenActive.add(am.uniqueId); if (renderFrame > 30) newStuff.push(`f${renderFrame} active ${am.name} ${am.material?.name ?? ''}`); }
    const fx = Object.keys((engine as unknown as { _compiledEffects: Record<string, unknown> })._compiledEffects ?? {});
    if (fx.length !== knownFx.size) { for (const k of fx) if (!knownFx.has(k)) { knownFx.add(k); if (renderFrame > 3) newStuff.push(`f${renderFrame} effect ${k.slice(0, 160)}`); } }
    if (perf.hitches.length > 300) perf.hitches.splice(0, 100);   // a long session must not grow without bound
    if (newStuff.length > 500) newStuff.splice(0, 200);
    if (u + r > 12) perf.hitches.push(`f${renderFrame} logic ${u.toFixed(1)} render ${r.toFixed(1)} steps ${frameSteps} ${match?.phase ?? "-"} ${match?.world.events.map((e) => e.type).join(",") ?? ""} meshes ${scene.meshes.length} mats ${scene.materials.length}`);
    if (perf.hitches.length > 200) perf.hitches.shift();
  }
  frameSteps = 0;
});

// ------------------------------------------------------------------------------------------
// Menus: the screens get the game through this context (see menus.ts for the flow).

const CONTROLS = `Keyboard P1  A/D move (double-tap forward: sprint · double-tap back: back-step) · W/S stance (S at low = crouch)
             I J K M = the pad's diamond:  I vertical cut (△) · J horizontal cut (□) · K sidestep (○) · M or Space jump (✕)
             U catch (L1) · U + forward: shove · O throw (R1: wakizashi first, then the katana)
             Hold a cut: charge it (the blade glints when full; wins clashes, breaks catches)
             Blades crossed (same stance, close): change stance to flick their sword away
             In a jump, S + a cut: dive kick (knocks down; a catch or a live cut beats it) · Sprinting, S: slide under high cuts
             Expert controls only: S + U dirt kick · hold W at high stance: sheathe (next cut is a fast draw) · hold a cut: charge
Keyboard P2  ←/→ move · ↑/↓ stance · , horizontal cut · ; vertical cut · . sidestep · / jump · RShift catch · ' throw
Gamepad     stick/d-pad move+stance · □/X horizontal cut · △/Y vertical cut · ○/B sidestep · ✕/A jump · L1 catch (+ forward: shove) · R1 throw · Start: pause
Kill replay R or Share/Select after a kill · Training room: 1 dummy behaviour · 2 its stance · 3 its cut
Menus       ↑↓ choose · ←→ change · Enter/M/✕ confirm · Esc/K/○ back
Control levels (Options, per player): Beginner = move, stance, cuts, sidestep · Normal adds jump/catch/shove/throw · Expert = all
Anytime     H hitboxes · P PS1 filter · C CRT · 0 mute · \\ pause · . (while paused) step one frame`;
// Mute: a speaker in the bottom-left corner of the frame, always there (and 0 on the keyboard: M is jump).
const muteBtn = document.createElement('button');
muteBtn.className = 'mute-btn';
const drawMute = () => {
  const off = SOUND.muted || SOUND.volume === 0;
  muteBtn.title = off ? 'Sound off (0)' : 'Sound on (0)';
  muteBtn.setAttribute('aria-label', muteBtn.title);
  muteBtn.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges"><path fill="currentColor" d="M2 6h3l4-3h1v10H9l-4-3H2z"/>${off
    ? '<path fill="#d0101a" d="M11 6h1v1h1V6h1v1h-1v1h1v1h-1v1h-1V9h-1v1h-1V9h1V8h-1V7h1z"/>'
    : '<path fill="currentColor" d="M11 6h1v4h-1zM13 4h1v8h-1z"/>'}</svg>`;
};
const toggleMute = () => { unlockAudio(); if (SOUND.volume === 0) setVolume(0.7); else setMuted(!SOUND.muted); drawMute(); };
muteBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMute(); muteBtn.blur(); });
muteBtn.addEventListener('keydown', (e) => e.preventDefault());   // Enter/Space belong to the game
window.addEventListener('keydown', (e) => { if (e.code === 'Digit0' && !e.repeat && !(e.target instanceof HTMLInputElement)) toggleMute(); });
drawMute();
document.body.appendChild(muteBtn);
// Fullscreen, next to mute (and F).
const fsBtn = document.createElement('button');
fsBtn.className = 'mute-btn fs-btn';
const drawFs = () => {
  const on = !!document.fullscreenElement;
  fsBtn.title = on ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
  fsBtn.setAttribute('aria-label', fsBtn.title);
  fsBtn.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges"><path fill="currentColor" d="${on
    ? 'M5 2h1v4H2V5h3zM10 2h1v3h3v1h-4zM2 10h4v4H5v-3H2zM10 10h4v1h-3v3h-1z'
    : 'M2 2h4v1H3v3H2zM10 2h4v4h-1V3h-3zM2 10h1v3h3v1H2zM13 10h1v4h-4v-1h3z'}"/></svg>`;
};
const toggleFs = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); };
fsBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleFs(); fsBtn.blur(); });
fsBtn.addEventListener('keydown', (e) => e.preventDefault());
document.addEventListener('fullscreenchange', drawFs);
window.addEventListener('keydown', (e) => { if (e.code === 'KeyF' && !e.repeat && !(e.target instanceof HTMLInputElement)) toggleFs(); });
drawFs();
if (document.fullscreenEnabled) document.body.appendChild(fsBtn);

const menuCtx: MenuCtx = {
  settings,
  stages: PICKABLE,
  roster: PLAYABLE,          // character select shows only the playable fighters (locked ? tiles hidden for now)
  playable: PLAYABLE,
  showroom: (on) => showroom.setActive(on),
  startMatch: (kind) => { gauntlet = kind === 'gauntlet' ? { k: 0, next: false } : null; start(kind === 'local' ? 'local' : 'bot'); },
  startMode: (m) => start(m),
  howTo: () => startHowto(),
  training: (lessons) => { lessonRun = lessons ? new LessonRun(lessonsFor(settings.rules)) : null; start('training'); applyLesson(); },
  lessonCount: () => ({ done: Math.min(lessonsDone(), lessonsFor(settings.rules).length), total: lessonsFor(settings.rules).length }),
  attract: () => { if (!match || mode !== 'demo') { if (party) leaveOnline(); start('demo', true); } },
  inMatch: () => match !== null && mode !== 'demo',
  isOnline: () => mode === 'online' && !!net?.session,
  resume: () => showMenu(false),
  restart: () => start(mode),
  quitToTitle: () => { if (party) leaveOnline(); match = null; gauntlet = null; screens.reset('title'); },
  rematch: () => { if (gauntlet) { gauntlet = { k: 0, next: false }; start('bot'); return; } match?.rematch(); showMenu(false); },
  results: () => {
    const m = match;
    if (!m) return { winner: '', lines: [] };
    const w = m.sides[m.matchWinner];
    const sum = (k: 'perfects' | 'evades' | 'blocks') => m.log.reduce((a, r) => a + r[k], 0);
    return {
      winner: w ? `${w.name} WINS` : 'DRAW',
      rank: gauntlet ? (m.matchWinner === 0 && m.dishonoured(0) ? { kanji: '卑怯', name: 'DISHONOURED', why: `A dishonourable kill on the ${GAUNTLET[gauntlet.k]?.name.toLowerCase()}: the gauntlet ends here.` } : m.matchWinner === 0 ? { kanji: '踏破', name: 'GAUNTLET CLEARED', why: `All ${GAUNTLET.length} opponents cut down.` } : { kanji: '無念', name: `FELL AT FIGHT ${gauntlet.k + 1} OF ${GAUNTLET.length}`, why: `Cut down by the ${GAUNTLET[gauntlet.k]?.name.toLowerCase()}.` })
        : w ? rankOf(m.log, m.matchWinner, m.structure) : null,
      lines: [`${m.sides.map((s) => `${s.name} ${s.wins}`).join(' – ')}`,
        `${m.log.length} ${m.structure === 'tug' ? 'kills' : 'rounds'} · perfect defenses ${sum('perfects')} · perfect dodges ${sum('evades')} · blocks ${sum('blocks')}`],
    };
  },
  online: {
    view: () => online,
    party: () => party ? {
      me: party.me, host: party.isHost, members: party.members, lobby: party.lobby,
      call: partyCall ? { ids: partyCall.ids, secs: Math.max(0, Math.ceil((partyCall.at - performance.now()) / 1000)) } : null,
      auto: partyAutoStart, inMatch: !!net,
    } : null,
    host: () => void hostRoom(),
    join: (code) => void joinRoom(code),
    leave: () => leaveOnline(),
    start: () => hostStart(),
    invite: () => `${location.origin}${location.pathname}?room=${'code' in online ? online.code : ''}`,
    chat: chatLog,
    say: (text) => { party?.say(text); },
    name: () => myName(),
    setName: (n) => { const c = cleanName(n, 'Player'); localStorage.setItem(NAME_KEY, c); party?.pick({ name: c }); renderMenu(); },
    looks: () => PLAYABLE.map((l) => ({ id: l.id, name: l.name })),
    look: () => myLook(),
    cycleLook: (d) => {
      const i = Math.max(0, PLAYABLE.findIndex((l) => l.id === myLook()));
      const next = PLAYABLE[(i + PLAYABLE.length + (d < 0 ? -1 : 1)) % PLAYABLE.length]!;
      localStorage.setItem('chanbara.look', next.id); party?.pick({ look: next.id }); renderMenu();
    },
    edit: (fn) => { if (!party?.isHost) return; fn(party.lobby); party.sendRoster(); },
    toggleAuto: () => { partyAutoStart = !partyAutoStart; if (!partyAutoStart) { clearTimeout(autoStartTimer); partyCall = partyCall && { ...partyCall, at: Infinity }; } renderMenu(); },
  },
  video: {
    ps1: () => PS1.enabled, crt: () => S.crt.enabled,
    togglePs1: () => S.togglePs1(), toggleCrt: () => S.toggleCrt(), screen: S.crt,
  },
  sound: { volume: () => (SOUND.muted ? 0 : SOUND.volume), setVolume: (v: number) => { setVolume(v); drawMute(); } },
  downloadLogs,
  hud: {
    prompts: () => hudOpts.prompts, foeStance: () => hudOpts.foeStance,
    togglePrompts: () => { if (hudOpts.prompts && hudOpts.learn) hudOpts.learn = false; else if (hudOpts.prompts) hudOpts.prompts = false; else { hudOpts.prompts = true; hudOpts.learn = true; } saveHud(); },
    promptMode: () => (!hudOpts.prompts ? 'Off' : hudOpts.learn ? 'Learning' : 'Always'),
    toggleFoeStance: () => { hudOpts.foeStance = !hudOpts.foeStance; saveHud(); },
    look: () => hudOpts.look,
    setLook: (id: LookId) => { hudOpts.look = id; saveHud(); applyMono(); },
  },
  controlsText: CONTROLS,
  activeRules: () => match?.world.rules ?? settings.rules,
};
registerMenus(screens, menuCtx);
applyMono();

// Debug-friendly deep links: ?mode=botbot&a=5&b=9&speed=2&hitboxes=1
{
  const q = new URLSearchParams(location.search);
  const qm = q.get('mode');
  if (q.get('a')) settings.levelA = Number(q.get('a'));
  if (q.get('b')) settings.levelB = Number(q.get('b'));
  if (q.get('speed')) settings.speed = Number(q.get('speed'));
  if (q.get('hitboxes') === '1') settings.hitboxes = true;
  if (q.get('blind') === '1') settings.blind = true;
  if (q.get('tug') === '1') settings.structure = 'tug';
  if (q.get('iai') === '1') settings.structure = 'iai';
  if (q.get('brawl')) settings.fighters = Math.max(2, Math.min(4, Number(q.get('brawl'))));   // dev: &brawl=4
  if (q.get('queue')) settings.queue = Math.max(0, Math.min(8, Number(q.get('queue'))));   // dev: &queue=4 winner stays on
  if (q.get('team')) settings.teamSize = Math.max(1, Math.min(4, Number(q.get('team'))));   // dev: &team=2 relay
  if (q.get('seed')) settings.seed = Number(q.get('seed'));
  const qs = STAGES.find((s) => s.id === q.get('stage'));
  if (qs) settings.stage = qs.id;
  if (q.get('sil')) settings.variant = q.get('sil') === '1' ? 'sil' : 'normal';   // dev: &sil=1 silhouette version of the stage
  if (q.get('hazards')) settings.rules.hazards = q.get('hazards') === '1';   // dev: &hazards=1|0
  if (q.get('hp')) settings.rules.hpMode = q.get('hp') === '1';            // dev: &hp=1 HP-bar mode
  if (q.get('ps1') === '0') S.togglePs1(false);
  const replay = q.get('replay') === 'last' ? localStorage.getItem(REPLAY_KEY) : null;
  if (replay) playReplay(JSON.parse(replay) as ReplayData);
  else if (qm === 'howto') startHowto();
  else if (qm === 'bot' || qm === 'local' || qm === 'botbot' || qm === 'demo' || qm === 'training') start(qm);
  else screens.reset('title');
  dev.netbot = Number(q.get('netbot') ?? 0);
  // Dev: &gauntlet=K starts a gauntlet at fight K (0-4); &gcard=K just shows that fight's stage card.
  if (q.get('gauntlet')) { gauntlet = { k: Math.max(0, Math.min(GAUNTLET.length - 1, Number(q.get('gauntlet')))), next: false }; start('bot'); }
  // Dev: &dirt=1 bots dirt-kick often.
  if (q.get('dirt') === '1') Bot.dirtRate = 3;
  // Dev: ?teach=perfectDodge shows the referee's explanation for P1 (for screenshots), repeating.
  const devTeach = q.get('teach');
  if (devTeach && devTeach in TEACH) window.setInterval(() => teacher.force(devTeach as TeachKey, 0, performance.now() / 1000), 1000);
  // Dev: ?mode=training&lesson=K opens the lessons at lesson K.
  if (qm === 'training' && q.get('lesson') !== null) { lessonRun = new LessonRun(lessonsFor(settings.rules)); for (let k = 0; k < Number(q.get('lesson')); k++) lessonRun.next(); applyLesson(); }
  if (q.get('gcard')) { const k = Number(q.get('gcard')); stageCard(k, STAGES.find((x) => x.id === GAUNTLET[k]?.stage)?.name ?? '', 600000, () => {}); }
  // Dev: ?tune=1 opens the live feel panel (offline only: online peers must agree on every number).
  if (q.get('tune') === '1' && !q.get('room') && !q.get('host')) openTunePanel(() => [...new Set([settings.rules, match?.rules, match?.world.rules].filter((r): r is Ruleset => !!r))]);
  const room = q.get('room');
  if (room) { screens.reset('title', 'main', 'online', 'lobby'); void joinRoom(room); }              // invite link: ?room=KXQZ
  const hostCode = q.get('host');
  // Dev: ?host=CODE auto-starts once &players=N are in (default 2); &kind=teams|ffa sets 2v2 / free-for-all.
  if (hostCode) {
    dev.autoStart = Math.max(2, Math.min(8, Number(q.get('players') ?? 2)));
    const kind = q.get('kind');
    if (kind === 'teams' || kind === 'ffa' || kind === 'bracket') dev.kind = kind;
    void hostRoom(normalizeCode(hostCode));
  }
  // Dev: fast-forward a match (no rendering) to just after the first kill, e.g. to inspect the
  // kill cam. &seed= makes it repeatable.
  const started = match as Match | null;   // assigned inside start(); TS can't see that
  // Dev: start fighter 1 with one or both legs cut (?legs=1|2), to see the limp and the kneel.
  const legs = Number(q.get('legs') ?? 0);
  if (started && legs > 0) { const f = started.world.fighters[0]!; f.wounds.legR = 2; if (legs > 1) f.wounds.legL = 2; }
  // dev: ?arm=1 off-hand arm cut (one-handed grip), ?arm=r sword arm cut (left hand takes the sword)
  if (started && q.get('arm')) started.world.fighters[0]!.wounds[q.get('arm') === 'r' ? 'armR' : 'armL'] = 2;
  // Dev: ?lock=1 skips the intro and starts the round in a blade lock (try the mash; bots mash too).
  if (started && q.get('lock') === '1') {
    const m = started;
    while (m.phase === 'intro') { m.step(humanIntents()); afterTick(m); }
    const [fa, fb] = m.world.fighters;
    if (fa && fb) {
      const mid = (fa.pos.x + fb.pos.x) / 2;
      fa.pos.x = mid - LOCK.dist / 2; fb.pos.x = mid + LOCK.dist / 2; fa.facing = 1; fb.facing = -1;
      fa.state = { t: 'lock', frame: 0, with: fb.id, bal: 0 }; fb.state = { t: 'lock', frame: 0, with: fa.id, bal: 0 };
      m.world.events.push({ type: 'lock', a: fa.id, b: fb.id, at: { x: mid, y: 1.3, z: 0 } }); afterTick(m);
    }
  }
  if (started && (q.get('until') === 'clash' || q.get('until') === 'lock')) {
    // Dev: stop just after the first blade clash (e.g. to look at sparks with &speed=0.1), or blade lock.
    const want = q.get('until') === 'lock' ? 'lock' : 'clash';
    const m = started;
    let since = -1;
    const after = Number(q.get('after') ?? 2);
    for (let t = 0; t < 60 * 120 && since < after; t++) {
      m.world.fighters.forEach((f, i) => views[i]?.prev.set(f.pos.x, f.pos.y, f.pos.z));
      m.step(humanIntents());
      if (since >= 0) since++;
      else if (m.world.events.some((e) => e.type === want)) since = 0;
      if (since < after) afterTick(m);
    }
  }
  if (started && q.get('until') === 'kill') {
    const m = started;
    let since = -1;                                   // tug of war has no outcome phase: count ticks since the kill
    const after = Number(q.get('after') ?? 12);
    for (let t = 0; t < 60 * 120 && !(m.phase === 'outcome' && m.phaseTick >= after) && since < after; t++) {
      if (m.structure === 'tug' && (since >= 0 || m.log.length > 0)) since++;
      m.world.fighters.forEach((f, i) => views[i]?.prev.set(f.pos.x, f.pos.y, f.pos.z));
      m.step(humanIntents());
      afterTick(m);
    }
  }
}
void NO_INTENT;

/** Read-only handle for browser tests (scripts/*.ts drive headless Chrome). */
(globalThis as unknown as { __chanbara: object }).__chanbara = {
  get match() { return match; }, get player() { return player; }, get recorder() { return recorder; },
  get party() { return party && { me: party.me, members: party.members, lobby: party.lobby, net: net && { slot: net.slot, frame: net.session?.frame ?? net.spect?.frame ?? 0, desync: net.session?.stats.desync ?? null } }; },
  get faces() { return views.map((v) => v.puppet.face?.expression ?? null); },
};

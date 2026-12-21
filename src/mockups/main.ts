import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { idlePose, victoryPose } from '../render/anim';
import { EXILE, MUSASHI, OUTLAW, SNOW, STARTERS, WARLORD } from '../render/characters';
import type { CharacterLook } from '../render/puppet';
import { Puppet } from '../render/puppet';
import { flat } from '../render/ps1';
import { createScene } from '../render/setup';
import type { StageId } from '../render/stages';
import { applyEnv, buildStage } from '../render/stages';
import { solvePose } from '../sim/skeleton';
import type { Stance } from '../sim/types';
import { v3 } from '../sim/types';

// Mockups: static compositions of title, select, HUD and ending screens, built from the real
// characters and stages so the good ones can grow into the real screens. ?view=<id>; no view = gallery.

const VIEWS = [
  { id: 'title-arcade', name: 'Title · arcade', note: 'Two duelists against a red sun, chrome logo, red katakana, PRESS START. Tekken 3 / Soul Blade energy.' },
  { id: 'title-film', name: 'Title · film poster', note: 'Black-and-white jidaigeki poster: vertical red katakana, menu set like opening credits, film grain.' },
  { id: 'select-versus', name: 'Select · versus', note: 'Tekken-style: both fighters idling with a giant portrait behind each, roster tiles below, cursors, timer.' },
  { id: 'select-lineup', name: 'Select · dojo lineup', note: 'All five stand in the dojo; the chosen one steps forward. Stats, costume swatches and the special move.' },
  { id: 'tug-run', name: 'Tug-of-war HUD · RUN!', note: 'Map strip top-centre (ends marked 終), whose turn it is to run, and a flashing RUN! after a kill.' },
  { id: 'the-end', name: 'The End', note: 'The winner finishes on a film set; THE END with red katakana over it and a 終 stamp.' },
] as const;

const KATAKANA: Record<string, string> = {
  musashi: '宮本武蔵', exile: 'ジ・エグザイル', snow: 'スノー・アヴェンジャー', warlord: 'フォグ・ウォーロード', outlaw: 'アウトロー',
};

const q = new URLSearchParams(location.search);
const view = q.get('view');
const ui = document.getElementById('ui')!;
const canvas = document.getElementById('c') as HTMLCanvasElement;

if (q.get('still') === '1') document.head.insertAdjacentHTML('beforeend', '<style>.blink{animation:none!important}</style>');   // for screenshots
if (!view) gallery();
else void compose(view);

function gallery(): void {
  canvas.style.display = 'none';
  ui.innerHTML = `<div id="gallery">
    <h1>CHANBARA CLASH · mockups</h1>
    <p>Static ideas for the title, select, HUD and ending screens. Click any to open it live (real 3D, PS1 filter, idle animation).</p>
    <div class="grid">${VIEWS.map((v) => `
      <a class="shot" href="?view=${v.id}"><img src="mockups/${v.id}.png" alt="${v.name}" loading="lazy"><div><b>${v.name}</b><small>${v.note}</small></div></a>`).join('')}
    </div></div>`;
}

// ------------------------------------------------------------------------------------------

async function compose(id: string): Promise<void> {
  const S = createScene(canvas);
  const { engine, scene } = S;
  const camera = new FreeCamera('cam', new Vector3(0, 1.3, -5), scene);
  camera.minZ = 0.05;
  camera.fov = 0.75;
  S.attach(camera);
  const look = (pos: [number, number, number], target: [number, number, number]) => {
    camera.position.set(...pos);
    camera.setTarget(new Vector3(...target));
  };
  const setStage = (sid: StageId) => { const st = buildStage(scene, sid, 7); applyEnv(scene, st.env, S); return st; };

  interface Actor { p: Puppet; stance: Stance; mode: 'idle' | 'victory' | 'relaxed'; t0: number }
  const actors: Actor[] = [];
  const place = (l: CharacterLook, costume: number, x: number, z: number, yaw: number, stance: Stance = 'mid', mode: Actor['mode'] = 'idle') => {
    const p = new Puppet(scene, l, l.costumes[costume]);
    p.root.position.set(x, 0, z);
    p.root.rotation.y = yaw;
    actors.push({ p, stance, mode, t0: Math.random() * 5 });
    return p;
  };
  const RIGHT = Math.PI / 2, LEFT = -Math.PI / 2, CAMERA = Math.PI;

  let stage: { update(dt: number, b: never[]): void } | null = null;

  // Start rendering right away: Babylon finishes compiling new materials while the loop runs,
  // and the portrait captures below wait on that.
  let t = 0;
  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime() / 1000;
    t += dt;
    for (const a of actors) {
      const idle = idlePose(a.p.look.weapon, a.stance, t + a.t0);
      const pose = a.mode === 'victory' ? victoryPose(a.p.look.weapon, Math.min(6, 2.5 + t))
        : a.mode === 'relaxed' ? { ...idle, handR: v3(0.25, 0.98, 0.04), dir: v3(0.1, -1, 0.15), handL: v3(-0.25, 0.98, 0.04) }   // arms down: nothing covers the face
        : idle;
      a.p.setJoints(solvePose(pose, a.p.look.weapon.offHand));
    }
    stage?.update(dt, []);
    scene.render();
  });

  switch (id) {
    case 'portrait': {
      // One character's head, framed to fill the window. Screenshot it at a small size to bake a portrait.
      const l = STARTERS.find((c) => c.id === q.get('c')) ?? MUSASHI;
      scene.clearColor.set(0.16, 0.13, 0.12, 1);
      S.toggleCrt(false);
      const p = place(l, Number(q.get('costume') ?? 0), 0, 0, Math.PI - 0.35, 'mid', 'relaxed');
      const j = solvePose(idlePose(l.weapon, 'mid', 0), l.weapon.offHand);
      p.setJoints(j);
      const hy = j.head.y * l.scale;
      look([-0.24, hy + 0.03, -0.66 * l.scale], [0, hy - 0.03, 0]);
      camera.fov = 0.62;
      break;
    }
    case 'title-arcade': {
      stage = setStage('grass');
      const sun = MeshBuilder.CreateDisc('bigsun', { radius: 4.6, tessellation: 32 }, scene);
      sun.position.set(0, 3.2, 24);
      const sm = new StandardMaterial('bigsun', scene);
      sm.emissiveColor = Color3.FromHexString('#cf3a24'); sm.disableLighting = true; sm.fogEnabled = false;
      sun.material = sm;
      place(MUSASHI, 0, -1.5, 0, RIGHT - 0.25, 'high');
      place(EXILE, 0, 1.5, 0, LEFT + 0.25, 'low');
      look([0, 0.55, -6.2], [0, 2.0, 2]);
      ui.innerHTML = `
        <div style="position:absolute;left:0;right:0;top:7%;text-align:center">
          <div class="jp" style="position:absolute;left:50%;top:-6%;transform:translateX(-50%) rotate(-7deg);font-weight:800;font-size:clamp(70px,15vw,210px);color:#b3121a;opacity:.82;letter-spacing:-.02em;white-space:nowrap;text-shadow:0 0 30px rgba(0,0,0,.5)">チャンバラ</div>
          <div style="position:relative;font-family:Anton,sans-serif;font-size:clamp(54px,11vw,150px);letter-spacing:.06em;line-height:1;
            background:linear-gradient(#ffffff 0%,#efe1b2 42%,#8a6a2c 52%,#f6ebc8 70%,#c9a45a 100%);-webkit-background-clip:text;background-clip:text;color:transparent;
            -webkit-text-stroke:2px #1b1208;filter:drop-shadow(0 5px 0 #000)">CHANBARA</div>
          <div style="position:relative;margin-top:-.15em;font-family:Anton,sans-serif;font-size:clamp(26px,5vw,66px);letter-spacing:.55em;padding-left:.55em;
            background:linear-gradient(#ff6a5a,#c8141c 55%,#6a0a0e);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:1px #2a0406;
            transform:skewX(-10deg);filter:drop-shadow(0 4px 0 #000)">CLASH</div>
        </div>
        <div class="blink" style="position:absolute;left:0;right:0;bottom:15%;text-align:center;font-family:Anton,sans-serif;font-size:clamp(18px,2.6vw,30px);letter-spacing:.3em;color:#f3e7c4;text-shadow:0 3px 0 #000">PRESS START BUTTON</div>
        <div style="position:absolute;left:0;right:0;bottom:5%;text-align:center;color:#d9cfb0;font-size:12px;letter-spacing:.2em;text-shadow:0 2px 0 #000">© 2026 TJ BUCKNER · PROTOTYPE · NOT FOR SALE</div>`;
      break;
    }

    case 'title-film': {
      stage = setStage('bamboo');
      place(EXILE, 1, -0.4, 0, RIGHT - 0.5, 'low');
      look([0.6, 1.1, -4.6], [-0.3, 1.25, 0]);
      canvas.style.filter = 'grayscale(1) contrast(1.4) brightness(.9)';
      ui.innerHTML = `
        ${grain()}
        <div style="position:absolute;left:0;right:0;top:0;height:9%;background:#000"></div>
        <div style="position:absolute;left:0;right:0;bottom:0;height:9%;background:#000"></div>
        <div style="position:absolute;left:5%;top:13%;font-family:'Cormorant Garamond',serif;font-weight:700;letter-spacing:.5em;font-size:13px;color:#e9e3d2">A TJ BUCKNER PICTURE</div>
        <div class="jp" style="position:absolute;right:6%;top:11%;writing-mode:vertical-rl;font-weight:800;font-size:clamp(60px,10vw,150px);line-height:1;color:#c8141c;text-shadow:0 0 18px rgba(0,0,0,.6)">チャンバラ</div>
        <div class="jp" style="position:absolute;right:calc(6% + clamp(66px,10.5vw,158px));top:13%;writing-mode:vertical-rl;font-weight:700;font-size:clamp(20px,2.6vw,36px);color:#efe9da;letter-spacing:.2em">クラッシュ</div>
        <div style="position:absolute;left:5%;bottom:15%;font-family:'Cormorant Garamond',serif;color:#efe9da">
          <div style="font-size:clamp(30px,5vw,64px);font-weight:700;letter-spacing:.14em;line-height:1">CHANBARA CLASH</div>
          <div style="margin-top:22px;display:grid;gap:6px;font-size:clamp(16px,1.9vw,22px);letter-spacing:.35em">
            <div><span style="color:#c8141c">▶ </span>VERSUS</div><div style="opacity:.75">&nbsp;&nbsp; PRACTICE</div>
            <div style="opacity:.75">&nbsp;&nbsp; ONLINE</div><div style="opacity:.75">&nbsp;&nbsp; OPTIONS</div>
          </div>
        </div>
        ${scratches()}`;
      break;
    }

    case 'select-versus': {
      const st = setStage('dojo');
      st.root.setEnabled(false);
      scene.clearColor.set(0.04, 0.035, 0.045, 1);
      const portraits = STARTERS.map((l) => `mockups/portraits/${l.id}.png`);   // baked by ?view=portrait
      for (const [i, side] of [[0, -1], [1, 1]] as const) {
        const tint = i === 0 ? '#d6262e' : '#2f6fd6';
        const plane = MeshBuilder.CreatePlane('portrait', { width: 4.2, height: 4.2 }, scene);
        plane.position.set(side * 1.75, 1.7, 2.6);
        const pm = new StandardMaterial('portrait', scene);
        pm.emissiveTexture = new Texture(portraits[i === 0 ? 0 : 2]!, scene, true, true, Texture.NEAREST_SAMPLINGMODE);
        pm.emissiveColor = Color3.FromHexString(tint).scale(1.2);
        pm.disableLighting = true;
        pm.alpha = 0.55;
        plane.material = pm;
        const ped = MeshBuilder.CreateCylinder('pedestal', { height: 0.06, diameter: 1.4, tessellation: 16 }, scene);
        ped.position.set(side * 1.45, 0.03, 0);
        ped.material = flat(scene, i === 0 ? '#3a1014' : '#10203a');
        const ring = MeshBuilder.CreateTorus('ring', { diameter: 1.45, thickness: 0.03, tessellation: 24 }, scene);
        ring.position.set(side * 1.45, 0.07, 0);
        const rm = new StandardMaterial('ring', scene); rm.emissiveColor = Color3.FromHexString(tint); rm.disableLighting = true;
        ring.material = rm;
      }
      place(MUSASHI, 0, -1.45, 0, RIGHT - 0.7, 'mid');
      place(SNOW, 0, 1.45, 0, LEFT + 0.7, 'mid');
      look([0, 1.25, -4.4], [0, 1.15, 0]);
      const tiles = STARTERS.map((l, i) => `
        <div style="position:relative;width:clamp(54px,7.5vw,92px);aspect-ratio:1;border:3px solid ${i === 0 ? 'var(--p1)' : i === 2 ? 'var(--p2)' : '#3a352d'};background:#111 url(${portraits[i]}) center/cover;image-rendering:pixelated;box-shadow:0 3px 0 #000">
          ${i === 0 ? '<span style="position:absolute;left:-3px;top:-18px;background:var(--p1);padding:0 5px;font:bold 11px Anton,sans-serif;letter-spacing:.1em">1P</span>' : ''}
          ${i === 2 ? '<span style="position:absolute;right:-3px;top:-18px;background:var(--p2);padding:0 5px;font:bold 11px Anton,sans-serif;letter-spacing:.1em">2P</span>' : ''}
        </div>`).join('') + `<div style="width:clamp(54px,7.5vw,92px);aspect-ratio:1;border:3px solid #3a352d;background:#151418;display:grid;place-items:center;font:clamp(24px,3vw,40px) Anton,sans-serif;color:#6a645a">?</div>`;
      const plate = (l: CharacterLook, c: number, align: 'left' | 'right', color: string) => `
        <div style="position:absolute;${align}:3%;bottom:24%;text-align:${align};text-shadow:0 3px 0 #000">
          <div class="jp" style="color:${color};font-weight:800;font-size:clamp(16px,2vw,26px)">${KATAKANA[l.id]}</div>
          <div style="font-family:Anton,sans-serif;font-size:clamp(30px,5vw,64px);letter-spacing:.04em;line-height:1">${l.name.replace(/^The /, '').toUpperCase()}</div>
          <div style="color:#cfc6ad;letter-spacing:.12em;font-size:12px;margin-top:4px">${l.weapon.name.toUpperCase()} · ◀ COSTUME ${c + 1}/${l.costumes.length}: ${l.costumes[c]!.name.toUpperCase()} ▶</div>
        </div>`;
      ui.innerHTML = `
        <div style="position:absolute;left:0;right:0;top:4%;text-align:center;font-family:Anton,sans-serif;letter-spacing:.3em;font-size:clamp(18px,2.6vw,32px);text-shadow:0 3px 0 #000">CHOOSE YOUR SAMURAI</div>
        <div style="position:absolute;left:50%;top:10%;transform:translateX(-50%);font-family:Anton,sans-serif;font-size:clamp(36px,5vw,64px);color:#f0c64e;text-shadow:0 3px 0 #000">27</div>
        ${plate(MUSASHI, 0, 'left', 'var(--p1)')}${plate(SNOW, 0, 'right', '#6fa0ff')}
        <div style="position:absolute;left:0;right:0;bottom:5%;display:flex;gap:10px;justify-content:center">${tiles}</div>`;
      break;
    }

    case 'select-lineup': {
      stage = setStage('dojo');
      const sel = 1;
      STARTERS.forEach((l, i) => {
        const p = place(l, 0, (i - 2) * 1.15, i === sel ? -0.8 : 0.4, CAMERA + (i - 2) * -0.12, i === sel ? 'mid' : 'low');
        if (i !== sel) p.setVisibility(0.42);
      });
      S.hemi.intensity = 0.5;
      look([0.8, 1.35, -5.4], [0.6, 1.05, 0]);
      const bar = (label: string, n: number) => `<div style="display:flex;align-items:center;gap:10px"><span style="width:76px;color:#cfc6ad;letter-spacing:.12em;font-size:12px">${label}</span>${Array.from({ length: 5 }, (_, k) => `<span style="width:22px;height:11px;background:${k < n ? '#d8b15a' : '#2c2924'};transform:skewX(-14deg);box-shadow:0 2px 0 #000"></span>`).join('')}</div>`;
      const l = STARTERS[sel]!;
      ui.innerHTML = `
        <div style="position:absolute;left:3%;top:6%;width:min(360px,40vw);background:linear-gradient(90deg,rgba(10,9,8,.92),rgba(10,9,8,.6));border-left:4px solid var(--red);padding:16px 18px;text-shadow:0 2px 0 #000">
          <div class="jp" style="color:var(--red);font-weight:800;font-size:20px">${KATAKANA[l.id]}</div>
          <div style="font-family:Anton,sans-serif;font-size:clamp(30px,4vw,52px);line-height:1;letter-spacing:.04em">${l.name.toUpperCase()}</div>
          <div style="color:#cfc6ad;margin:6px 0 12px;font-size:12px">${l.title}</div>
          <div style="display:grid;gap:7px;margin-bottom:12px">${bar('REACH', 3)}${bar('SPEED', 2)}${bar('POWER', 4)}${bar('DEFENSE', 4)}</div>
          <div style="font-size:12px;color:#e6dcc2"><b style="color:#d8b15a;letter-spacing:.1em">SPECIAL · CART & KIN</b><br>Park the cart to draw a different weapon from it. The boy tosses a pebble on a cooldown.</div>
          <div style="display:flex;gap:6px;margin-top:12px">${l.costumes.map((c, k) => `<span title="${c.name}" style="width:26px;height:26px;border:2px solid ${k === 0 ? '#f0c64e' : '#3a352d'};background:${Object.values(c.colors)[0]}"></span>`).join('')}</div>
        </div>
        <div style="position:absolute;right:3%;bottom:6%;color:#cfc6ad;letter-spacing:.15em;font-size:12px;text-shadow:0 2px 0 #000">◀ ▶ CHOOSE · ✕ CONFIRM · △ COSTUME</div>
        <div class="blink" style="position:absolute;right:3%;top:6%;font-family:Anton,sans-serif;letter-spacing:.25em;color:#6fa0ff;text-shadow:0 2px 0 #000">2P · PRESS START</div>`;
      break;
    }

    case 'tug-run': {
      stage = setStage('snow');
      place(MUSASHI, 0, 1.6, 0, RIGHT, 'low');
      const dead = place(MUSASHI, 1, -0.9, 0, RIGHT, 'mid');
      dead.model.rotation.x = -1.45;
      for (let i = 0; i < 60; i++) {
        const b = MeshBuilder.CreateBox('pool', { width: 0.05 + Math.random() * 0.12, height: 0.004, depth: 0.04 + Math.random() * 0.1 }, scene);
        b.position.set(-1.6 + Math.random() * 2.4, 0.003, (Math.random() - 0.4) * 0.8);
        b.rotation.y = Math.random() * 3;
        b.material = flat(scene, Math.random() < 0.5 ? '#7a0a0e' : '#9c1016');
      }
      look([0.4, 1.3, -4.6], [0.4, 1.0, 0]);
      const seg = (k: number) => {
        if (k === 0 || k === 8) return `<span class="jp" style="width:30px;height:30px;display:grid;place-items:center;border:2px solid ${k === 8 ? '#f0c64e' : '#6a645a'};background:#120f0e;font-weight:800;color:${k === 8 ? '#f0c64e' : '#8a8270'}">終</span>`;
        const cur = k === 5;
        const won = k > 4 && k <= 5;
        return `<span style="position:relative;width:${k === 4 ? 16 : 34}px;height:${k === 4 ? 16 : 12}px;${k === 4 ? 'transform:rotate(45deg);' : 'transform:skewX(-14deg);'}background:${won || cur ? 'var(--p1)' : '#2c2924'};border:1px solid #000">${cur ? '<span style="position:absolute;left:50%;top:-24px;transform:translateX(-50%) skewX(14deg);font:12px Anton,sans-serif;color:var(--p1)">1P▼</span>' : ''}</span>`;
      };
      ui.innerHTML = `
        ${card('left', 'P1 · TJ', 'Musashi · Wanderer', '#6b5a45')}${card('right', 'P2 · CPU Lv7', 'Musashi · The Bodyguard', '#56606b')}
        <div style="position:absolute;left:50%;top:5%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;background:rgba(10,9,8,.75);padding:8px 14px;border:1px solid #2a2722">${Array.from({ length: 9 }, (_, k) => seg(k)).join('')}</div>
        <div style="position:absolute;left:50%;top:13%;transform:translateX(-50%);color:#cfc6ad;font-size:12px;letter-spacing:.2em;text-shadow:0 2px 0 #000">SCREEN 2 OF 4 · RIGHT OF WAY: 1P</div>
        <div class="blink" style="position:absolute;right:6%;top:34%;text-align:right;transform:skewX(-10deg)">
          <div style="font-family:Anton,sans-serif;font-size:clamp(56px,10vw,130px);line-height:.9;letter-spacing:.04em;background:linear-gradient(#fff6c0,#f0c64e 50%,#c06a14);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-stroke:3px #1b0e04;filter:drop-shadow(0 6px 0 #000)">RUN!</div>
          <div style="font-family:Anton,sans-serif;font-size:clamp(34px,6vw,80px);color:#f0c64e;-webkit-text-stroke:2px #1b0e04;letter-spacing:-.05em;filter:drop-shadow(0 5px 0 #000)">▶▶▶</div>
        </div>`;
      break;
    }

    case 'the-end': {
      buildFilmSet(scene);
      applyEnv(scene, { clear: '#0c0a0b', fogStart: 6, fogEnd: 18, hemi: 0.55, sun: 0.75, ground: '#2b211b' }, S);
      place(MUSASHI, 0, 0, -0.2, CAMERA + 0.35, 'mid', 'victory');
      look([0, 1.25, -4.3], [0, 1.25, 0]);
      canvas.style.filter = 'sepia(.35) contrast(1.1)';
      ui.innerHTML = `
        ${grain()}
        <div style="position:absolute;left:0;right:0;top:0;height:10%;background:#000"></div>
        <div style="position:absolute;left:0;right:0;bottom:0;height:10%;background:#000"></div>
        <div style="position:absolute;left:0;right:0;top:20%;text-align:center">
          <div style="position:relative;display:inline-block">
            <div style="font-family:'Cormorant Garamond',serif;font-weight:700;font-size:clamp(64px,12vw,170px);letter-spacing:.12em;color:#f3ecdc;text-shadow:0 4px 0 #000,0 0 30px rgba(0,0,0,.7)">THE END</div>
            <div class="jp" style="position:absolute;left:6%;top:42%;font-weight:800;font-size:clamp(44px,8vw,116px);color:#c8141c;opacity:.88;transform:rotate(-7deg);white-space:nowrap;mix-blend-mode:screen;text-shadow:0 0 10px rgba(200,20,28,.4)">ジ・エンド</div>
            <div class="jp" style="position:absolute;right:-9%;top:-10%;width:clamp(56px,8vw,104px);aspect-ratio:1;border-radius:50%;border:4px solid #c8141c;color:#c8141c;display:grid;place-items:center;font-weight:800;font-size:clamp(30px,4.6vw,60px);transform:rotate(12deg);background:rgba(243,236,220,.08)">終</div>
          </div>
        </div>
        <div style="position:absolute;left:0;right:0;bottom:14%;text-align:center;font-family:'Cormorant Garamond',serif;font-weight:700;letter-spacing:.35em;font-size:clamp(14px,1.8vw,22px);color:#e9e3d2;text-shadow:0 2px 0 #000">MIYAMOTO MUSASHI WINS · 5 – 3</div>
        <div class="blink" style="position:absolute;left:0;right:0;bottom:4%;text-align:center;letter-spacing:.3em;font-size:12px;color:#cfc6ad">PRESS START · REMATCH</div>
        ${scratches()}`;
      break;
    }
  }

}

// ------------------------------------------------------------------------------------------

function card(side: 'left' | 'right', name: string, sub: string, color: string): string {
  return `<div style="position:absolute;top:3%;${side}:2%;display:flex;${side === 'right' ? 'flex-direction:row-reverse;text-align:right;' : ''}gap:10px;align-items:center;background:rgba(10,9,8,.82);border:1px solid #2a2722;padding:8px 10px">
    <div style="width:40px;height:40px;background:${color};border:2px solid #111"></div>
    <div><div style="font-weight:700;letter-spacing:.05em">${name}</div><div style="color:#9a937f;font-size:12px">${sub}</div></div></div>`;
}

function grain(): string {
  const svg = encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(#n)' opacity='.55'/></svg>`);
  return `<div style="position:absolute;inset:0;background:url(&quot;data:image/svg+xml,${svg}&quot;);opacity:.16;mix-blend-mode:overlay"></div>`;
}

function scratches(): string {
  return [12, 37, 71, 88].map((x, i) => `<div style="position:absolute;top:0;bottom:0;left:${x}%;width:${i % 2 ? 1 : 2}px;background:rgba(255,255,255,${0.08 + i * 0.03})"></div>`).join('');
}

/** A tiny film set: painted backdrop on struts, director's chair, clapperboard, lights, camera. */
function buildFilmSet(scene: import('@babylonjs/core').Scene): void {
  const floor = MeshBuilder.CreateBox('floor', { width: 20, height: 0.1, depth: 12 }, scene);
  floor.position.set(0, -0.05, 3);
  floor.material = flat(scene, '#2b211b');
  // Painted sunset backdrop in bands, slightly torn at one corner.
  ['#3a1a3a', '#7a2a3a', '#c4502e', '#e08a3a', '#e8b860'].forEach((c, i) => {
    const band = MeshBuilder.CreateBox('band', { width: 7, height: 0.7, depth: 0.04 }, scene);
    band.position.set(0, 3.6 - i * 0.7, 2.4);
    band.material = flat(scene, c);
  });
  const torn = MeshBuilder.CreateBox('torn', { width: 1.4, height: 1.0, depth: 0.04 }, scene);
  torn.position.set(3.0, 3.4, 2.2);
  torn.rotation.z = -0.5; torn.rotation.x = -0.3;
  torn.material = flat(scene, '#3a1a3a');
  const painted = MeshBuilder.CreateDisc('paintsun', { radius: 0.9, tessellation: 20 }, scene);
  painted.position.set(-1.2, 1.8, 2.37);
  painted.material = flat(scene, '#f2d27a');
  for (const x of [-3.4, -1.2, 1.2, 3.4]) {
    const strut = MeshBuilder.CreateBox('strut', { width: 0.08, height: 4.2, depth: 0.08 }, scene);
    strut.position.set(x, 2.1, 2.6);
    strut.material = flat(scene, '#5a4232');
  }
  // Director's chair.
  const wood = flat(scene, '#3a2a1e'), canvasM = flat(scene, '#8a1a1e');
  for (const [w, h, d, x, y, z, m] of [
    [0.5, 0.05, 0.4, 2.6, 0.55, 0.6, canvasM], [0.5, 0.3, 0.03, 2.6, 0.95, 0.8, canvasM],
    [0.04, 1.1, 0.04, 2.37, 0.55, 0.42, wood], [0.04, 1.1, 0.04, 2.83, 0.55, 0.42, wood],
    [0.04, 1.1, 0.04, 2.37, 0.55, 0.8, wood], [0.04, 1.1, 0.04, 2.83, 0.55, 0.8, wood],
  ] as const) {
    const b = MeshBuilder.CreateBox('chair', { width: w, height: h, depth: d }, scene);
    b.position.set(x, y, z);
    b.material = m;
  }
  // Clapperboard on the floor.
  const clap = MeshBuilder.CreateBox('clap', { width: 0.36, height: 0.03, depth: 0.28 }, scene);
  clap.position.set(-1.3, 0.015, -0.6); clap.rotation.y = 0.4;
  clap.material = flat(scene, '#151515');
  for (let i = 0; i < 4; i++) {
    const stripe = MeshBuilder.CreateBox('stripe', { width: 0.05, height: 0.035, depth: 0.07 }, scene);
    stripe.position.set(-1.45 + i * 0.1, 0.03, -0.72); stripe.rotation.y = 0.4;
    stripe.material = flat(scene, '#eeeeee');
  }
  // Two lights on stands, and a camera on a tripod.
  for (const x of [-3, 3.6]) {
    const pole = MeshBuilder.CreateCylinder('stand', { height: 2.4, diameter: 0.05, tessellation: 5 }, scene);
    pole.position.set(x, 1.2, 0.8);
    pole.material = flat(scene, '#222');
    const head = MeshBuilder.CreateBox('lamp', { width: 0.35, height: 0.3, depth: 0.3 }, scene);
    head.position.set(x, 2.45, 0.8);
    const lm = new StandardMaterial('lamp', scene); lm.emissiveColor = Color3.FromHexString('#fff0c8'); lm.disableLighting = true;
    head.material = lm;
  }
  const body = MeshBuilder.CreateBox('cam', { width: 0.3, height: 0.25, depth: 0.45 }, scene);
  body.position.set(-3.1, 1.45, -0.4); body.rotation.y = 0.6;
  body.material = flat(scene, '#1c1c1c');
  for (const r of [0.35, -0.35]) {
    const reel = MeshBuilder.CreateCylinder('reel', { height: 0.05, diameter: 0.3, tessellation: 10 }, scene);
    reel.position.set(-3.1, 1.75, -0.4 + r * 0.4); reel.rotation.z = Math.PI / 2; reel.rotation.y = 0.6;
    reel.material = flat(scene, '#2a2a2a');
  }
  for (const a of [0, 2.1, 4.2]) {
    const leg = MeshBuilder.CreateCylinder('tripod', { height: 1.4, diameter: 0.03, tessellation: 4 }, scene);
    leg.position.set(-3.1 + Math.sin(a) * 0.25, 0.65, -0.4 + Math.cos(a) * 0.25);
    leg.rotation.set(Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3);
    leg.material = flat(scene, '#2a2a2a');
  }
}

void OUTLAW; void WARLORD;

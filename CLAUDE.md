# Chanbara Clash (repo: bushido)

Side-view, online, low-poly sword-fighting game for a group of friends: Bushido Blade 2's duel
mechanics + Nidhogg's tug-of-war structure + a PS1/CRT look. Players are in different states, so
online play (rollback netcode, room codes) is a core requirement, not a stretch goal.

## IP rules
- Non-commercial fan project for friends (owner's decision, 2026-12-21). Never copy another game's
  assets (models, textures, sounds, levels); reference screenshots are for looking at only.
- Historical figures, film-character homages and real people (e.g. famous directors as cameos) are
  allowed as stylised caricatures. Keep it affectionate; no defamatory or degrading portrayals.
- Reference images live in `reference/` (gitignored, never published or committed).
- Research notes (our own writing: takeaways, review themes, source links) live in `research/<genre>/README.md`
  and are committed, so later projects can reuse them. Add to them after every research pass.

## Commands (PowerShell-friendly)
- `npm run dev`: Vite dev server (`--host`, so other devices on the LAN can open it)
- `npm run check`: typecheck + smoke + bot-vs-bot + round-flow tests. Run before every commit.
- `npm run build`: typecheck + static build to `dist/` (pages: `index.html`, `characters.html`, `mockups.html`, `anims.html`, `frames.html`, `experiment.html`, `voice.html`, `tools.html`, `paint.html`, `golf/index.html`)
- `tools.html`: index of every tool page and dev URL; add new tools and dev params there
- `paint.html?m=<model>`: texture painter (`src/paint/main.ts`): paint on the model or the flat atlas, onion-skin the turnaround
  (flat views, A-pose). Save = new candidate in `art/textures/candidates/<model>/`; Use in game = the hand-painted override
  `art/textures/<model>.png` + `public/models/<model>.png`; Back to generated restores `candidates/<model>/generated.png`
- `npm run experiment [-- rounds]`: bot-vs-bot under each rule variant in `src/experiment/core.ts`; writes `logs/*.csv|json` (gitignored). `experiment.html` runs the same in the browser
- Deploy: push to `main` → GitHub Actions → https://tjbuckner.github.io/bushido/
  (`BASE_PATH` env sets Vite's `base`; a custom domain later means `BASE_PATH=/`)

## Samurai mini-golf (second game, prototype)
- `golf/index.html` (page `golf/`), `src/golf/`: `physics.ts` (pure ball physics, same rules as src/sim: no DOM, random or trig),
  `holes.ts` (loads the 9-hole course from `course/<n>.json`, plus the test holes; moving hazards are `Gate`s on the hole's 240 Hz tick clock),
  `holefile.ts` (the hole file format: a block's walls are added on load; `formatHole` writes one item per line, a terrain row per line). Hills = `Hole.terrain` (physics.ts `terrainAt`: mm heights on a grid; the page stands everything on `groundY`), a zone's `slope` is a flat current; zones can be ovals or polygons (`inZone`); `Hole.bridges` are raised decks (dry over water, optional rail walls, `gap` = broken in the middle; drawn by `bridges.ts`: red taiko arch, stone, planks); a gate named `door` is a sliding shoji door, `flap` a one-way flap (others are water wheels); a post of kind `drum` is a taiko bumper; `Hole.tunnels` drop the ball in at `a` and roll it out at `b` (`Ball.hidden` while underground; with `bucket` it is a bucket water wheel that only catches while a bucket is down and lifts the ball into a `fromAbove` trough, a plank bridge that starts high and runs downhill); a water zone with `tide` is a tidal flat (`tideLevel`: water while the tide is in, crossable while it is out, a ball can never rest on it); a current zone with `tide` turns round (`tideFactor`). Blue always means water: the course uses real slopes (`terrain`, drawn with drifting downhill chevrons), not currents. Blocks have a `kind` (`blocks.ts`: castle wall, mill, snowbank, boat, memorial stone; looks only). `npx tsx scripts/golf-shots.ts [holes] [look] [x,z]` screenshots holes from fixed views, the hole editor `golf/edit.html`
  (`editor.ts`: top-down, Hills brush (raise/lower/smooth/flatten/ramp), Save = dev server `/__golfhole?n=N` writes the file, Play = `golf/?draft=1` from localStorage, Run checks = `editcheck.ts` worker
  running plan.ts `bestScore`/`hasAce`/`teeShotFaults`, the same as tests/golf.ts; `npx tsx scripts/golf-editor.ts [hole]` tests it end to end), `preview.ts` (aim line),
  `golfer.ts` (the samurai at the ball, presentation only), `scenery.ts` (props round each hole and its hidden cat, `&orbit=0` circles it, `&cat=1` finds the cat), `splash.ts` (water splashes, frog, crab), `temari.ts` (the balls: thread pattern in the player colour, rolls as it moves), `ink.ts` (your putt painted as a fading brush stroke, red for a hole in one), `scroll.ts` (the scorecard scroll with red seals under par; solo shows it after each hole); player rings use `keepColourMaterial` (ps1.ts: alpha-0 pixels keep their colour in the B&W looks; others' rings dithered), `sfx.ts` (synthesised sounds), `main.ts` (page; `?hole=N`, `?test=1`, `&look=game`; online: `?host=CODE&players=N`, `?room=CODE`, `&bot=1` = a bot putts, `&miss=1` = and misses like a person).
  Online (`online.ts` lobby/scoreboard, `round.ts` messages): party rooms in the 'golf' namespace, golf messages in party `app` messages;
  each screen replays every shot from its owner's hole tick, so ghosts end exactly where their owner's ball did.
  `npx tsx scripts/golf-e2e.ts [players] [secs]` plays a whole round in N browsers and checks that (GPU=1 for the real GPU;
  `KILL_HOST=40` closes the host mid-round: the first guest takes over the same code, scores carried by name; `IDLE_LAST=1` tests the shot clock).
  `npx tsx scripts/golf-stats.ts [rounds] [hole=N] [file=a.json,b.json]`: per-hole difficulty from a bot that misses like a person, plus real play from `logs/golf/` (the dev server logs every finished hole). `npx tsx scripts/golf-mockups.ts <dir or files>` screenshots hole files that aren't in the course (design mockups) from the tee, above and the side. `npx tsx scripts/golf-overview.ts` = each course hole from above with a numbered key (for design reviews). Plan, course, hazard list: `docs/golf.md`. `tests/golf.ts` (also checks each hole is makeable in par). `npx tsx scripts/golf-flicker.ts <dir> [holes]` marks pixels that flicker as the camera moves (`__golf.hold(view)` pins the camera). `npx tsx scripts/golf-leaks.ts [laps]` rebuilds the course lap after lap and fails if scene objects or the heap keep growing (per-hole materials go in `holeMats`).

## Layout
- `src/sim`: the game. Pure, deterministic, renderer-free. `stepWorld(world, intents[])` = one 60 Hz tick.
- `src/sim/data`: weapons as data (`weapons.ts` registry: a look's weapon id picks the sim weapon; katana, ninjatō = katana cuts, shorter and faster). `src/sim/rules.ts`: global feel constants (hitstop, jump, dodge).
- `src/sim/skeleton.ts`: pose from fighter state + IK -> hit capsules. The renderer draws the same joints.
- `src/game`: the playable page (`index.html`): menu, `match.ts` round flow (render-free), `hud.ts`, main loop.
- Menus: friends get the simple menus; `?dev=1` also shows what isn't ready for them (Extras, offline party modes, online
  2v2 / free-for-all, CRT settings, title logo; `DEV` in menus.ts). Rules shows a preset + 4 switches, the rest under Advanced.
- Menus: `screens.ts` (stack engine: keyboard/pad/mouse), `menus.ts` (every screen + flow, talks to the game via `MenuCtx`),
  `screens.css` (PS1 look: lacquer window, double frame, red focus slab; `Item.section` draws group headings). `npx tsx scripts/menu-tour.ts` walks every screen
  and screenshots `logs/menus/`; `npx tsx scripts/lobby-chat.ts` tests the online lobby + chat with two browsers.
- `src/bot`: practice bot, levels 1-9. A fake controller: reads the world, returns an `Intent`.
- `src/input`: keyboard/gamepad → `Intent`. Keyboard must always work with no pad.
- `src/render`: Babylon.js. `puppet.ts` rigid-segment fighters posed by IK, `characters.ts` /
  `weapons.ts` looks, `ps1.ts` the PS1 effect. Import Babylon by deep path
  (`@babylonjs/core/Meshes/meshBuilder`), never the package root: the root pulls in all of it (5x bigger).
- `src/render/stages.ts`: stages (dojo, bamboo, snow, grass = Sunset Field, rain, beach = Ganryū Island; dusk = the hazard-free alias of the field the draw uses) with their own env; scenery may react to blades.
- `src/render/silhouette.ts`: every stage's silhouette version (`&sil=1`, menu: Stage ... · Silhouette; the draw always uses it): repaints the
  stage by depth in one colour family (`SIL_PALETTES`), new sky + sun/moon, fighters and afterimages in the nearest tone (Options > Silhouette fighters = Lit, or &lit=1, keeps them lit in colour). Presentation only.
- `npx tsx scripts/stage-shots.ts [url] [ids]`: every stage (normal + silhouette, film + colour look) at the opening of a bout, HUD hidden,
  plus contact sheets `logs/stages/sheet-film|game.png` (real GPU). Film look rule: only red stays in colour, and the renderer saturates,
  so crimson/plum scenery comes out red: check new colours in the film sheet.
- `src/render/anim.ts`: presentation-only poses (idle, victory). Never feeds the sim.
- Scene changes use the Kurosawa wipe (`src/game/wipe.ts`); demo mode (`?mode=demo`) is the attract
  loop with `src/game/showcase.ts` as its camera director.
- `src/viewer`: character viewer page. `src/mockups`: screen mockups (`?view=`), PNGs in `public/mockups/`.

## Dev URLs (game page)
- `?mode=botbot&a=5&b=9&speed=2&hitboxes=1` bot vs bot; `?mode=bot&blind=1` blind prototype
- `&tug=1` Nidhogg tug of war (`Match` structure `tug`, rules in `TUG`); `npx tsx scripts/tug-stats.ts 7 7` = balance over 20 bot matches
- `&seed=3&until=kill&after=12` fast-forward to just after the first kill (repeatable)
- `&death=knees|throat|gut|stumble|plant|still|ragdoll` force a death type (`src/render/deaths.ts`); `&charge=1` bots charge every attack
- `?replay=last` plays back the latest bot/local match (`src/game/replay.ts`: setup + packed human inputs; bots re-think from the seed). `tests/replay.ts` checks replays match every tick
- `?mode=howto` the How to Play video (`src/game/howto.ts`: chapters = scripted replays; `findTiming` searches the sim for the press frame that makes each big moment happen, and tests/replay.ts checks they still do)
- `?mode=training- `?mode=training` training room (`src/game/training.ts`): slot 1 is a scripted dummylesson=K` guided lessons (`src/game/lessons.ts`, tests/lessons.ts checks each is completable); `?mode=training` training room (`src/game/training.ts`): slot 1 is a scripted dummy (keys 1/2/3 = behaviour/stance/cut); the readout shows the last exchange and frame advantage. `tests/training.ts` checks each behaviour
- `&fps=1` frame-rate overlay (fps, logic/render ms, sim steps per frame, meshes; long frames in `__perf.hitches`). On the dev server every
  page load also logs a sample every 5 s to `logs/perf/<session>.jsonl` (fps, worst frame, object counts, heap, screen/stage)
- `&affine=0..1` PS1 affine texture warp strength (`PS1.affine`, default 0.7; also on characters.html)
- `&tune=1` live feel panel (`src/game/tune.ts`, offline only): edits rules and the feel objects in rules.ts / katana.ts in place; Copy changes gives JSON to paste back
- Headless screenshots: Chrome `--headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --screenshot=...` against `vite preview`

## Online
- `src/net/rollback.ts`: GGPO-style rollback for 2-4 players (input delay 2, max rollback 10, time sync, redundant inputs,
  desync hashes every 60 confirmed frames; messages carry the sender's slot and go to every other fighter). Anything the match does must be deterministic and live in
  `Match.step` (e.g. rematch is decided there from synced inputs). `Match.snapshot()/restore()` must
  capture every field that changes, including the round log.
- `src/net/party.ts`: the party, a Halo-style room of up to 8 that stays connected between matches (star around the host).
  The host's queue picks the fighters (lobby Fighters: 1v1, 2v2 = the first two in line vs the next two, a free-for-all of up to 4;
  winner stays on / rotate; or Tournament = a knockout drawn by lot, `src/net/bracket.ts`, tested by `tests/bracket.ts`); they run rollback with messages relayed by the host,
  which joins the input streams (`FeedBuilder`) and streams confirmed frames to everyone else; `src/net/spectate.ts`
  plays that feed a few frames behind (late joiners fast-forward from frame 0). The host ends the match (`Match.rematchOnInput`
  off), scores it (lobby scoreboard + accolades in main.ts `partyResult`) and calls the next pair ("GET READY").
- `src/net/link.ts`: room codes, ICE config, start settings; a 4-letter code is the host's peer id. TURN relay: optional, via `VITE_ICE_URL` (a Cloudflare
  Worker returning short-lived TURN credentials; set as a repo Actions variable). Plan + Worker code: `docs/online-relay.md`. console `__netRoute()` = direct/relay.
- Tests: `npm run rollback` (simulated bad networks must match an offline replay);
  `npx tsx scripts/online-e2e.ts` with `vite preview --port 4175` running (two real browsers, bots over PeerJS);
  `npx tsx scripts/party-e2e.ts [secs] [url] [fighters] [kind]` (N fighters + a late watcher; `4 teams` = 2v2, `3 ffa`, `3 bracket` (120 s: a whole tournament); `GPU=1` for 4+ fighters,
  software rendering starves the PC and joins time out; 90+ s also checks the lobby rotation);
  `npx tsx scripts/lobby-chat.ts` (menus, chat, start).
- Dev URLs: `?host=ABCD` (fixed room, auto-start as soon as two are in; `&players=4&kind=teams|ffa|bracket` waits for 4 and fights 2v2 / free-for-all / a tournament), `?room=ABCD` (join), `&netbot=7` (a bot plays for you),
  `&first=N` on the host (lobby first-to).
- Effects only fire for freshly simulated frames (`onStep(f, resim)`), never during re-simulation.

## Babylon gotchas
- Deep imports drop side effects: e.g. `import '@babylonjs/core/Meshes/instancedMesh'` before `createInstance()`.
- Portraits/thumbnails: bake PNGs with headless Chrome screenshots of `mockups.html?view=portrait&c=<id>` at 512px
  (headless windows have a minimum width; off-camera render-target captures are unreliable).

## Character models (Blender)
- New characters follow `docs/character-template.md` (Musashi is the reference build). Playable: Musashi, Yojimbo, the ninja
  (Fūma Kotarō: `ninja()` in characters.py, masked so no face projection; balance with `scripts/ninja-stats.ts`).
- `art/blender/`: `lib.py` (lofts, tubes, atlas painting, AO bake, export), `characters.py` (one
  builder per character + costume palettes), `build.py`. Run `npm run models [-- musashi]`.
- Output `public/models/<id>-<costume>.glb` + `.png` atlas. Each mesh is named after a bone and
  authored in that bone's local game space (see `characters.py` header); `lib.to_blender` handles
  axes (verified by `build.py -- axes` + viewer `?axestest=1`).
- Loader (`src/render/models.ts`): bakes the glTF root transform, converts linear vertex colours to
  sRGB, loads the atlas PNG directly, and sets `hasVertexAlpha = false` (RGBA colours otherwise make
  meshes transparent and the body renders inside-out).
- `CharacterLook.models` maps costume -> model; missing costumes fall back to the primitive `dress()`.
  `?models=v1` on any page forces the primitive versions for comparison.
- Viewer camera for inspection: `characters.html?c=musashi&ui=0&ps1=0&crt=0&alpha=0&beta=1.5&radius=0.85&ty=1.62`;
  `scripts/console.ts <url> <secs> <png>` screenshots any page and prints its console.
- Target art: a PS1-style turnaround split into `reference/<id>/ps1-<costume>-front|side|back.png`
  (`art/blender/split_turnaround.py`). `npm run compare` writes `logs/compare/<model>.png` (target | ours),
  `-overlay.png` (red = only target, blue = only ours) and width profiles. Pose/cameras live in `sheet.py`.
- `npm run models` then runs `project.py` for models listed in `scripts/models.ts` PROJECT: it projects
  the target's painting onto the atlas (torso, pelvis, left leg, face; sleeves stay hand-painted) and
  fills unseen texels with tinted procedural cloth. Each projected part needs its own UV island.
  Without the (gitignored) reference files the procedural paint is kept, so commit the built PNG.
- Last, `finish.py` reduces each atlas to 16 colours per 128 px quadrant (PS1 4-bit CLUT style) and writes
  `logs/uv/<model>-guide.png` (UV wireframes over the texture). A hand-painted `art/textures/<model>.png`
  replaces the generated texture as-is: paint over a copy of the built PNG using the guide.
- Faces: only forward-facing head faces get the face texture; the sides stay vertex-coloured skin.
- Animated faces (`src/render/faces.ts`): expressions (blink, talk, yell, grimace, shock, dead) are painted at load over the
  atlas face corner, positions in `CharacterLook.faces` (measure with a luminance map of the built PNG); `expression.ts`
  picks one per frame from state + events. Viewer: `characters.html?c=musashi&face=yell|cycle`. `erase` rects clean projection leftovers.
- `npm run poses [-- model [filter]]`: renders the model in every guard/attack/idle/victory pose
  (`logs/poses/`) and prints how many arm vertices end up inside the body (CLIP). Check it after arm,
  sleeve or torso changes. `npm run compare` also writes `-heads.png` (head close-ups vs the target).
- Musashi's face texture wraps round the head, mirrored (`face_wrap_uv`), painted from the front and
  side views. Headband tails are not modelled: `CharacterLook.ribbons` + `src/render/ribbons.ts`
  animate cloth strips anchored to a bone (presentation only).
- Hand-made parts: `npm run blend -- <model>` writes `art/blender/custom/<model>.blend` (every builder part in an A-pose,
  game atlas; refuses to overwrite). Meshes in its "custom" collection named after a bone replace the builder part on
  the next `npm run models`; `<bone>+<label>` adds to it. Workflow + rules: `art/blender/custom.py` header.
- Live Blender (MCP): `exec(open('art/blender/live_preview.py').read()); show('musashi-0')` loads a built
  model on a rest pose using the PNG the game loads.

## Sound
- `src/render/audio.ts` plays cues from `public/sfx/*.mp3`, which is git-ignored: 効果音ラボ's licence
  allows use in games but forbids redistributing raw files, and this repo is public. Missing files fall
  back to synthesised stand-ins (`src/render/synth.ts`), so the deployed site has (simpler) sound.
- Never script around a site's bot protection (Cloudflare challenges etc.); the owner downloads those by hand.

## Tools
- Blender 5.3: `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` (run headless with `--background --python`).

## Architecture rules
- `src/sim` never imports DOM, renderer, `Math.random` or wall-clock time. Same inputs = same world.
- Sim math is `+ - * /` and `Math.sqrt` only (exactly specified by IEEE 754). No sin/cos/atan2/hypot:
  they can differ across browsers and would desync online play. Data files may precompute with sqrt.
- Game-feel timing lives in deterministic code, so it is identical for every player: hitstop and
  input buffers in the sim, round flow and kill-cam slow motion in `src/game/match.ts`.
  Purely visual effects (blood, sparks, shake) may use Math.random in `src/render`/`src/game/main.ts`.
- Nothing may favour a fighter by index (step order, tie-breaks). The smoke test checks index and
  left/right mirror symmetry.
- The sim supports N fighters on teams (1v1, relay, brawl, and `Match.teams` = simultaneous 2v2: side i on team i % 2). No friendly fire.
- Design switches live in `world.rules` (`Ruleset` in rules.ts), never as globals, so experiments and
  online peers agree. Decide them with `npm run experiment` data, not guesses.
- Weapons are data. New mechanics become generic data flags, never per-weapon combat code.
- Hit detection is custom (swept blade segment vs body capsules), not a physics engine.
- The renderer only reads world state; it never mutates the sim.
- Bots use their own seeded RNG and see the world with a reaction delay; they never touch the sim.

## Side-view model
World: x along the field, y up, z depth (0 = fighting plane, dodge steps toward +z). This matches
Babylon's left-handed axes, so sim coordinates go into the scene unconverted. Fighter-local: x right,
y up, z forward (`facing` ±1 maps local z to world ±x).

## BB2 mechanics to match
- No health bars. Head/torso hits can kill instantly; arm hits weaken or disarm; legs don't cripple.
- Two attack buttons (normal/reverse); up/down presses change stance (high/mid/low; down at low crouches).
- Clash (`resolveClash` in `src/sim/combat.ts`) is an interpretation, not a spec: opposite kind in
  the same stance = Perfect Defense (first swing staggers); otherwise the later swing staggers;
  same-tick swings both recoil.
- All frame data and body capsules are placeholders until tuned in the debug view.

## Conventions
- TypeScript strict with `noUncheckedIndexedAccess`. Tests are plain `tsx` scripts that exit non-zero on failure.
- The user is new to game dev: briefly explain game-specific choices; skip web basics.

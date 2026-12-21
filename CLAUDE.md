# Bushido (working title)

Side-view, online, low-poly sword-fighting game for a group of friends: Bushido Blade 2's duel
mechanics + Nidhogg's tug-of-war structure + a PS1/CRT look. Players are in different states, so
online play (rollback netcode, room codes) is a core requirement, not a stretch goal.

## IP rules
- Never copy another game's assets, names, characters, levels or look (BB2, Nidhogg, etc.).
- Historical figures are fine (Musashi, Tomoe Gozen, Benkei...). Film characters get original
  names and are archetype homages only; never model a real actor's likeness or use their name.

## Commands (PowerShell-friendly)
- `npm run dev`: Vite dev server (`--host`, so other devices on the LAN can open it)
- `npm run check`: typecheck + smoke test + bot-vs-bot test. Run before every commit.
- `npm run build`: typecheck + static build to `dist/` (pages: `index.html`, `characters.html`)
- Deploy: push to `main` → GitHub Actions → https://tjbuckner.github.io/bushido/
  (`BASE_PATH` env sets Vite's `base`; a custom domain later means `BASE_PATH=/`)

## Layout
- `src/sim`: the game. Pure, deterministic, renderer-free. `stepWorld(world, intents[])` = one 60 Hz tick.
- `src/sim/data`: weapons as data. `src/sim/rules.ts`: global feel constants (hitstop, jump, dodge).
- `src/bot`: practice bot, levels 1-9. A fake controller: reads the world, returns an `Intent`.
- `src/input`: keyboard/gamepad → `Intent`. Keyboard must always work with no pad.
- `src/render`: Babylon.js. `puppet.ts` rigid-segment fighters posed by IK, `characters.ts` /
  `weapons.ts` looks, `ps1.ts` the PS1 effect. Import Babylon by deep path
  (`@babylonjs/core/Meshes/meshBuilder`), never the package root: the root pulls in all of it (5x bigger).
- `src/viewer`: character viewer page.

## Architecture rules
- `src/sim` never imports DOM, renderer, `Math.random` or wall-clock time. Same inputs = same world.
- Sim math is `+ - * /` and `Math.sqrt` only (exactly specified by IEEE 754). No sin/cos/atan2/hypot:
  they can differ across browsers and would desync online play. Data files may precompute with sqrt.
- Game-feel timing (hitstop, slow-mo, buffers) lives in the sim, so it is identical for every player.
- Nothing may favour a fighter by index (step order, tie-breaks). The smoke test checks index and
  left/right mirror symmetry.
- The sim supports N fighters on teams (1v1, relay 2v2, brawl). No friendly fire.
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

# Bushido

Browser-based 1v1 sword-fighting game using Bushido Blade 2's *mechanics*. All art, names, audio and
levels must be original: never copy BB2 (or any game's) assets, characters or look.

## Commands (PowerShell-friendly)
- `npm run dev`: Vite dev server (`--host`, so other devices on the LAN can open it)
- `npm run check`: typecheck + smoke test. Run before every commit.
- `npm run build`: typecheck + static build to `dist/`
- Deploy: push to `main` → GitHub Actions → https://tjbuckner.github.io/bushido/
  (`BASE_PATH` env sets Vite's `base`; a custom domain later means `BASE_PATH=/`)

## Architecture rules
- `src/sim` is pure and deterministic: no DOM, no renderer, no `Math.random`, no wall-clock time.
  Same inputs = same world. `stepWorld` advances exactly one 60 Hz tick. Randomness, if ever
  needed, comes from a seeded RNG stored in the world.
- Nothing in the sim may favour fighter 0 over fighter 1 (step order, tie-breaks). The smoke test
  checks index symmetry.
- Weapons are data: a new weapon is a new file in `src/sim/data` with no combat-code changes.
- Hit detection is custom (swept blade segment vs body capsules), not a physics engine.
- The renderer only reads world state (plus an interpolation alpha); it never mutates the sim.
- `src/input` reduces keyboard/gamepad to an abstract `Intent`. Keyboard must always work with no pad.

## BB2 mechanics to match
- No health bars. Head/torso hits can kill instantly; arm hits weaken or disarm; legs don't cripple
  (BB2 removed leg wounds).
- Two attack buttons (normal/reverse). One button cycles three stances (high/mid/low). Crouch button.
- Clash (`resolveClash` in `src/sim/combat.ts`) is an interpretation, not a spec: opposite kind in
  the same stance = Perfect Defense (first swing staggers); otherwise the later swing staggers;
  same-tick swings both recoil.
- All frame data in `src/sim/data/*.ts` is placeholder until tuned in the debug view.

## Conventions
- TypeScript strict with `noUncheckedIndexedAccess`. Tests are plain `tsx` scripts that exit non-zero on failure.
- The user is new to game dev: briefly explain game-specific choices; skip web basics.

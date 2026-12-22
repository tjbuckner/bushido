---
name: character-lookdev
description: Build or refine a Chanbara Clash character model in Blender and review it against references. Use when asked to create, improve, polish or compare a character model, costume, face, weapon model or texture.
---

# Character look-dev loop

Target fidelity: PS1-era fighting games (Street Fighter EX Plus Alpha, Tekken 3, Bushido Blade).
That means ~1.5–2.5k triangles, smooth (Gouraud) shading, bold readable colours, slightly oversized
head/hands/feet, small nearest-filtered textures (64–128 px) carrying the detail, baked AO in vertex
colours. One costume per character for now; player 2 in a mirror match gets a tint (`alt`).

Start from `docs/character-template.md`: Musashi is the template every character follows.

## Files
- `art/blender/characters.py`: one builder function per character + costume dict. Parts are named after
  bones and authored in bone-local GAME space (x right, y along the bone, z forward); see its header for
  bone origins and lengths (must match `src/sim/skeleton.ts` LIMB).
- `art/blender/lib.py`: `Part.loft / tube / cone / box`, `Atlas` (face texture painting), `bake_ao`, export.
- `src/render/characters.ts`: the character's `models: { 0: 'models/<id>-0.glb' }` entry (gameplay data,
  blurb, fallback primitive look).
- References: `reference/<id>/` (git-ignored; never commit or publish them).

## Loop
1. Read the references in `reference/<id>/` (and `reference/sfex/`, `reference/bushido/` for style).
   Write down silhouette, palette (hex), signature details, proportions before changing anything.
2. Edit the builder. Change one area at a time (head, torso, arms, legs, weapon).
3. `npm run lookdev -- <id>`: rebuilds the model, renders face / front / 3-4 / side / back / in-game PS1,
   and writes `logs/lookdev/<id>/sheet.png` with the references beside the renders. Read that PNG.
4. Compare honestly against the references and list the biggest remaining gaps. Repeat.
5. Before committing: `npm run check`. Commit models (`public/models/*`) with the builder change.

## With a target turnaround (the preferred route)
When the character has a PS1-style front/side/back sheet (`reference/<id>/ps1-*`):
1. `npm run compare` and read `logs/compare/<model>-overlay.png`: fit the silhouette first (loft radii,
   lengths) until red/blue slivers are small in all three views. Height mismatches usually come from where
   a garment ends (e.g. the hakama gather), not the skeleton.
2. Add the model to PROJECT in `scripts/models.ts`; `npm run models` projects the painting. Give every
   projected part its own UV island (shared islands get scribbled over), and keep hand-painted textures
   where the pose can't line up (sleeves). The face is aligned separately (`sheet.head_alignment`).
3. Geometry that duplicates painted detail (e.g. a sash knot) goes behind the costume's `painted` flag.
4. Check in-game with `npm run lookdev`: baked lighting in the painting can darken it a second time.

## Gotchas (already solved; don't re-debug)
- Axes are verified: `lib.to_blender`. If in doubt: `build.py -- axes` + `characters.html?axestest=1`.
- `src/render/models.ts` must keep `hasVertexAlpha = false` (else parts render see-through / inside-out),
  the linear->sRGB vertex colour conversion, and load the atlas PNG directly.
- AO needs >= 128 samples or it looks blotchy.
- Vite preview serves `dist/`: rebuild after `npm run models` (lookdev does this).
- Off-camera render-target captures are unreliable headless; take screenshots of real pages instead.
- Never script around a site's bot protection to fetch references; ask the owner to download them.

# Character template (Musashi is the reference)

Every fighter is built the way Musashi is. Copy his pieces, change the data, and run the same checks.
If something here stops matching his code, his code wins: update this file.

## 1. Target art
- A PS1-style front / side / back turnaround (Gemini or ChatGPT; prompt pattern in the chat history:
  "PS1 low-poly character sheet, ~8 heads tall, A-pose, white background, front/side/back").
- Split it: `art/blender/split_turnaround.py -- <sheet.png> reference/<id> ps1-<costume>`.
- Keep it in `reference/` (git-ignored). Note palette hex values and signature details before modelling.

## 2. Body: shared, do not change per character
- Skeleton: `src/sim/skeleton.ts` LIMB (torso 0.55, arms 0.28/0.27, legs 0.43/0.43, shoulder 0.19, hip 0.11).
  Hitboxes come from it, so every character has the same body for gameplay. `CharacterLook.scale` sizes the
  model only (Benkei big, Snow small) and is cosmetic.
- The torso turns into swings (`TWIST`), hips follow, low cuts crouch (`reachDrop`). Models must survive this:
  vest/torso sides should not be much wider than Musashi's (`rx` ~0.23-0.29 at the chest).
- Parts are named after bones and authored in bone-local game space (`characters.py` header).

## 3. Model: `art/blender/characters.py`
- One builder function + costume dicts. Reuse `head_base`, `arm_parts`, `leg_parts`, `ring`, `scabbard`.
- Sleeve limits (from the pose checker): upper-arm bell at the elbow no wider than about rx 0.082 / rz 0.106.
  Wider looks great in an A-pose and cuts through the chest in a guard.
- Texture atlas: 256 px, painted in 128-unit coordinates. Musashi's layout:
  face (0,64,64,64) · torso (64,64,64,64) · sleeves (0,0,64,64) · sash (64,16,48,16) · gaiter (64,0,48,16) ·
  pelvis (64,48,64,16) · thigh (64,32,32,16) · shin (96,32,32,16) · cuff (112,16,16,16) · white (112,0,16,16).
  Keep it unless a character needs different islands; every projected part needs its own island.
- Face: `head_base(..., wrap=True)` wraps a mirrored face texture round the front and sides (PS1 style).
- Cloth that should move (headband tails, sash ends, a scarf) is not modelled: add `ribbons` to the
  `CharacterLook` (`src/render/ribbons.ts`), anchored to a bone.
- Set `painted=True` in the costume when the target painting is projected (lighter baked AO, no duplicate
  geometry for painted details).

## 4. Game data: `src/render/characters.ts`
- `CharacterLook`: name, title, blurb, scale, weapon look, costumes, `models: { 0: 'models/<id>-0.glb' }`,
  `ribbons`. Keep the primitive `dress()` as the fallback.
- Weapon: `src/sim/data/<weapon>.ts` (guards, moves as data; no per-weapon code) + a look in `weapons.ts`.
  Guard hands sit a fist in front of the navel (z >= ~0.36 for a two-handed grip) or the off arm clips.
  Demo mode picks up the character automatically once the sim supports its weapon.

## 5. Checks (all must be run before calling a character done)
| command | what to look at | bar |
|---|---|---|
| `npm run models -- <id>` | builds, projects the target, 16-colour palette, `logs/uv/<model>-guide.png` | no errors |
| `npm run compare -- <model> reference/<id>/ps1-<costume>` | `-overlay.png` silhouettes, `-heads.png` faces | small red/blue slivers |
| `npm run poses -- --all` | arm clipping on every frame of every move | average < 3%, worst frame < 20% |
| `npm run poses -- <model> <move>` | key frames rendered large | reads clearly at 240p |
| `npm run lookdev -- <id>` | in-game render beside the references | not too dark, readable |
| `?mode=demo` | the character fighting under a roaming camera | nothing vanishes |
| `npm run check` | sim tests | all PASS |

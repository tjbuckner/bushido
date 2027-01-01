# Samurai mini-golf: plan

A second, smaller game for Friday nights: everyone putts at once (no waiting for turns), samurai
holes, the Chanbara look. Page: `golf/` (dev: http://localhost:5173/golf/, live: /bushido/golf/).

## The first-Friday version (keep it to this)
- 9 holes (6 until 2026-12-29), 2-8 players in one party room, everyone plays the same hole at the same time.
- Other players' balls show as ghosts (balls don't hit each other).
- Scorecard after each hole and at the end; lowest total wins.
- Keyboard, mouse or pad. No characters swinging yet (just the ball, the course, the look).

Everything else (power-ups, characters, more holes, hazards that move) waits until people have played it.

## Steps
1. **Feel (now).** Grey-box page with two test holes. Tune power, friction, camera and controls until a
   putt feels good. Numbers live in `BALL` (src/golf/physics.ts); `tests/golf.ts` checks the holes are makeable.
2. **Pick 6 holes** from the shortlist below; sketch each from above (shape, one idea, par).
3. **Grey-box all 6** in src/golf/holes.ts, adding only the mechanics they need.
4. **Online (done 2026-12-29):** the party room (src/net/party.ts) already does rooms, chat and up to 8 players. A shot is
   just (start, direction, power); every screen replays it with the same physics (pure maths, + - * / sqrt,
   so it ends in the same place everywhere). No rollback needed. Everyone plays the hole at once; the host
   moves on when all have holed out or picked up (8 strokes). `scripts/golf-e2e.ts` checks it in N browsers.
   The samurai (src/golf/golfer.ts, done): stands side-on at the ball, putts with the sheathed sword, the
   backswing follows the power meter; arms up when holed at par or better, slumps otherwise. Others show
   as see-through ghosts at their own balls. Fighter choice in the lobby (Musashi, Yojimbo, the ninja).
5. **Art pass (first version done 2026-12-29):** scenery round each hole in src/golf/scenery.ts (dojo room,
   bamboo grove + torii, garden pond with koi, castle keep, mill house, Ganryū at sunset: one red thing
   each for the film look), synthesised sounds in src/golf/sfx.ts (putt, rails, cup, splash, clappers).
6. **Dry run, then Friday.**

## Controls and camera (decided for the prototype)
- **Camera:** behind the ball, low (third person), turning with your aim, with an overhead map to plan
  bank shots (see Camera below).
- **Aim:** left/right (arrows, A/D, mouse, stick); Shift for fine aim.
- **Power:** hold, watch the meter rise and fall, release (Space, mouse button, pad button). Later idea:
  a perfect "kiai" release, like the quick-draw.
- **Aim line:** dotted, short (up to 2.6 m at full power, 10 dots), follows the ball off walls, and does NOT bend
  for slopes, sand or ice: it helps with angles; reading the green is still the player's job.

## Camera (in the prototype)
- A flyover at the start of each hole, from the cup back to the tee (any key or tap skips it).
- Hold Tab (or V; the eye button on phones) for the overhead map of the whole hole.
- Mouse wheel or -/+ to zoom; Up/Down (W/S) to raise or lower the camera.
- Later, if people want it: pinch to zoom on phones; turning the camera with the right stick.

## Hazards to build (cheapest first)
Done: walls, bamboo posts, real hills (the hole's `terrain`: heights in mm on a 10 or 20 cm grid, blended between corners; the ball is pulled downhill at 5/7 g per unit of slope and sits still below about 15%; painted in the editor with the Hills brush), flat currents (a zone's `slope`: a push with no height, for streams and tilted ice), sand, ice, water (+1 stroke, dropped beside where the ball went in: `fromWater`, 0.15-0.3 m back along its own path), bridges, sliding doors, water wheels, taiko drum bumpers (a post of kind `drum`: the ball leaves with all the speed it hit with plus 0.9 m/s), one-way flaps (a gate named `flap`: passes balls heading to the left of a→b, a wall the other way) and tunnels (`Hole.tunnels`: drop into the mouth, roll out of the exit a moment later, heading `out` or on the same way, at 85% of the speed). Also tidal flats (a water zone with `tide`: the sea covers the sand for 40% of the cycle, goes out, and comes back; cross in one putt while it is out, because a ball that stops on it waits there until the tide comes back over it: +1, dropped on the shore. Ganryūjima's tide; currents with a tide still turn round, but the course no longer uses currents: blue always means water), bucket water wheels (a tunnel with `bucket`: catches only while one of its 4 buckets is down, lifts the ball half a turn and tips it out at 0.5 m/s plus 80% of its speed; Asakura's lifting wheels) into troughs (a plank bridge `fromAbove`: starts high and runs downhill, walled at the high end), and broken bridges (`gap`).

| Hazard | What it does | Work |
|---|---|---|
| Stream | A current that carries the ball sideways (a slope zone, drawn as moving water) | tiny |
| Cliff edge | A side with no rail: roll off and it's +1, like water | tiny |
| Humps and bowls | Real bumps in the felt (a mound, a dip around the cup) | medium: the felt gets heights |
| Swinging lantern | A pendulum that knocks the ball away | medium (moving) |
| Wind | Gusts that push the ball (shown by blowing leaves), like Sunset Field | small |
| Falling bamboo | A stalk you hit sways and drops across the lane for the next shot | medium |
| Sleeping guard | Roll past too close and he wakes and kicks your ball back (a stealth hole) | medium-large |
| Crumbling bridge | Planks fall away after a ball rolls over them | medium |

Moving hazards run on the hole's clock, so every player online sees them in the same place.

## The course (picked 2026-12-29; each hole is a file in src/golf/course/, edited with golf/edit.html)
1. Dojo floor (par 2): fast polished wood, two pillars; room behind the cup, so slamming it doesn't rattle in.
2. Bamboo grove (par 3): S-bend round the stalks (safe), or thread the one straight gap through them (the ace).
3. Koi pond bridge (par 3): narrow arched bridge, no rails, pond both sides; the cup sits in line with it.
4. Castle gate (par 3): a gentle ramp, a narrow gate, a stone lantern in front of the cup.
5. Water wheel (par 3): the wheel's paddles block the channel; time the putt. A hard bank off the angled
   corner wall can drop in.
6. Ganryū Island (par 4): long beach hole, sand along the shore, tide pools, a beached boat.

`tests/golf.ts` searches for the best score on each (a good player can make par on all of them) and
checks a hole-in-one line exists on every par 3 or less.

## Hole shortlist (the 9 we picked from)
| # | Hole | Idea | Par | New mechanic |
|---|---|---|---|---|
| 1 | Dojo floor 道場 | Straight, polished wood: learn power | 2 | none |
| 2 | Bamboo grove 竹林 | Thread a path between stalks | 3 | posts (done) |
| 3 | Koi pond bridge 鯉 | Narrow arched bridge, water both sides | 3 | water (done), a red taiko bridge (a `bridge`: 42 cm arch, no rails) over one pond |
| 4 | Castle gate 城門 | Uphill ramp through the gate; too soft rolls back | 3 | hills (done): a 29 cm ramp up to the gate terrace |
| 5 | Zen garden 枯山水 | Raked sand slows you, rocks to bank off | 3 | sand (done) |
| 6 | Water wheel 水車 | Turning paddles block the gap: time it | 3 | moving obstacle |
| 7 | Snow bridge 雪 | Ice, and a broken bridge to go around | 4 | ice (done) |
| 8 | Torii path 鳥居 | A line of gates; banks through them are a shortcut | 3 | none |
| 9 | Ganryū Island 巌流島 | Beach and tide pools, a long finale | 4 | none |

## The cup (2026-12-29)
A real hole (`CUP` in physics.ts): over it, the ball falls and tips toward the middle; dropped 14 cm = in.
Reaching the far side part-way down it hits the lip: straight on and fast = climbs out slowed, glancing =
rides round and spins out sideways (horseshoe), otherwise knocked back in. Dead centre holds up to ~1.7 m/s,
the very edge only dying putts. The ball visibly dips as it drops.

## UI pass (2026-12-29, from the screenshot research in research/mini-golf)
- **Hole badge** top-left: a red flag with the number, then kanji + name, par, strokes, distance to the cup (feet).
- **Meter in feet:** marks at 5/10/20/30/40 ft for how far a putt rolls on this hole's flat ground, and the putt's
  distance above it while charging (feet: the owner's call; course metres x 3.28).
- **Slope marks, G cycles:** arrows (chevrons), grid (faint lines + dots drifting downhill, like Everybody's Golf), or both. Saved.
- **Callouts:** big kanji + English for the hole title, results (一発 hole in one, 鷲 eagle, 見事 birdie, 良し par,
  惜 bogey, 無念 worse), lip-outs (惜しい SO CLOSE) and water (池). Brush font if the PC has one (HG行書体), else Mincho.
- **Player colours** by join order (`colourOf`, the same on every screen): a ring under each ball, the name tag's edge,
  and the **standings** sidebar (place, colour, name, ± par, this hole; ties share a place).
- **Putter:** the katana is hidden; a putter (grip, red ferrule, shaft, head) sits on the weapon bone.
- **Watchers:** holed out (or picked up), a samurai plays the duel game's chiburi + noto (the putter goes home in the
  scabbard), walks to a spot beside the green near the cup and stands watching whoever is putting. Solo waits 4.6 s for it.

## Room flow (done 2026-12-29)
- **Shot clock:** once half the room has finished a hole, each putt of the rest has 20 s; out of time = picked
  up at strokes + 2, never better than par + 2 (idling must not pay).
- **Watching:** finished players follow someone still playing (←/→ or a tap switches).
- **Host leaves:** the first guest re-hosts the same code, the rest rejoin, scores are carried by name, and
  each player re-sends their result for the hole. Party connections silent for 10 s count as gone.
- **Meter** beside the ball; **slopes** drawn as chevrons drifting downhill (faster = steeper).
- **Scenery** fades where it stands between the camera and the ball.

## Holes 7-9 (2026-12-29, shaped by the reviews pass in research/mini-golf)
The course is now 9 holes, par 28: Dojo, Bamboo, Koi, Castle, **Zen garden**, Water wheel, **Snow bridge**, **Torii path**, Ganryū.
- **Zen garden 枯山水 (5, par 3):** raked gravel (1.6x friction) with five rocks across the middle; moss round the edge. (Redesigned 2027-01-01, see below.)
  Straight through at full power threads a narrow lane between the rocks for an ace; a miss stalls in the gravel. The moss
  path is the safe, longer way. Rocks are drawn the same size the ball feels (reviews: unreadable obstacles feel like luck).
- **Snow bridge 雪橋 (7, par 4):** the bridge's middle has fallen into open water (red stubs either side); cross the ice on
  the right instead, which drifts you gently toward the water (the slope marks show it; the drift is weaker than the ice's
  friction, so a ball can still stop on it). A snowbank then sends you round to the cup tucked behind it. Snow falls.
- **Torii path 鳥居 (8, par 3):** an L of four torii; up the first leg through two, bank off the 45° corner, through the
  other two to the cup. Stone path (0.85 friction). Scenery: the path carries on past the cup as a tunnel of torii.

## Refinements from the reviews (2026-12-30)
- **Water drops you where you went in** (real mini golf's rule), not back at the shot: reviewers called the old way
  "truly disheartening". The drop is a breadcrumb the ball itself rolled over 0.15-0.3 m before the water, so it's
  always dry and on the course (tests/golf.ts checks every splash on every water hole). Koi pond went 3.97 → 3.48, pick-ups 8% → 3%.
- **The water answers back** (src/golf/splash.ts, looks only): droplets and a ripple ring; a frog hops out of ponds and the
  mill race to where your ball is dropped and croaks; on the beach a red crab scuttles off. The callout picks a line for the
  place (鯉 THE KOI SAY THANKS, 蟹 THE CRAB OBJECTS, 氷 THROUGH THE ICE, 池 PLOP...).
- **A cat on every hole:** black, red collar, sitting just off the course in a different spot each hole; its head follows
  the ball. `golf/?hole=N&cat=1` points the camera at it.
- **Snow bridge** tightened: the snowbank reaches further across (0.65 m gap) and the cup sits closer behind it.

| hole | par | bot avg | aces | pick-ups |
|---|---|---|---|---|
| 1 Dojo floor | 2 | 2.28 | 18% | 0 |
| 2 Bamboo grove | 3 | 3.43 | 5% | 3% |
| 4 Castle gate | 3 | 3.46 | ~0.5% | 5% (gate widened 0.76 → 0.92 m on 2026-12-30; was 3.80, 12%) |
| 4 Castle gate | 3 | 3.80 | 0 | 12% |
| 5 Zen garden | 3 | 2.85 | 8-17% | 0 |
| 6 Water wheel | 3 | 2.43 | 0 | 0 |
| 7 Snow bridge | 4 | 3.50 | 0 | 2% |
| 8 Torii path | 3 | 2.67 | 3% | 2% |
| 9 Ganryū Island | 4 | 4.25 | 0 | 3% |
Course par 28, bot average 28.7 (60 rounds; runs vary by a few tenths).

## Difficulty (scripts/golf-stats.ts, aim ±2.5°, power ±6%)
After tuning (60 rounds; `hole=N` runs just one): course par 18, bot average 19.7 (was 24.3).
| hole | par | bot avg | aces | pick-ups | change |
|---|---|---|---|---|---|
| 1 Dojo floor | 2 | 2.25 | 20% | 0 | 1.2 m more floor behind the cup |
| 2 Bamboo grove | 3 | 3.57 | 5% | 7% | inner corners cut (a straight gap), second leg shortened |
| 3 Koi pond bridge | 3 | 3.82 | 0 | 3% | bridge 0.52 → 0.6 m wide, cup in line with it |
| 4 Castle gate | 3 | 3.75 | 0 | 7% | ramp 1.5 → 0.8 and shorter, hole 1 m shorter, gate 0.76 m, faster stone |
| 5 Water wheel | 3 | 2.55 | 0 | 0 | bank wall in the corner, cup closer; the bot times the wheel perfectly, people won't |
| 6 Ganryū Island | 4 | 4.05 | 0 | 3% | softer sand (4 → 2.5), smaller middle pool, the far pool moved toward the shore |

Before tuning (40 rounds):
| hole | par | bot avg | aces | pick-ups | notes |
|---|---|---|---|---|---|
| 1 Dojo floor | 2 | 1.73 | 45% | 0 | far too easy: 1020 ace lines |
| 2 Bamboo grove | 3 | 4.85 | 0 | 8% | no ace possible |
| 3 Koi pond bridge | 3 | 3.70 | 0 | 15% | 0.8 splashes a round |
| 4 Castle gate | 3 | 5.67 | 0 | 25% | the uphill ramp rolls undershots back |
| 5 Water wheel | 3 | 2.52 | 0 | 0 | a bit easy |
| 6 Ganryū Island | 4 | 5.88 | 0 | 33% | too punishing (tide pools, sand) |
The bot plans one putt at a time, so it overrates difficulty somewhat; real play from logs/golf/ settles it.

## Hole design checklist (reference pass, 2026-12-29)
Sources: Walkabout Mini Golf's course principles (UploadVR, Don Carson), Golftacular's design write-up
(Xbox Wire), golf-architecture articles. Photos: `reference/golf/commons/` (Wikimedia Commons, free licences,
credits in its sources.json; gitignored like all reference).
- **An ace must be possible** (hard, but a real line exists). `tests/golf.ts` checks one exists on every par 3.
  Watch for full-power aces: power can't overshoot 1, so "slam it" aims have no power error at all.
- **A choice:** a safe long route and a risky short one (risk sits next to the reward). Punishment is not fun.
- **Readable from the tee:** the player sees the idea and where the cup is before the first putt.
- **One question per hole:** each obstacle asks something the shot answers. Golftacular's toolbox:
  *Thread the Needle* (precise aim = the direct route), *Wall Rides* (ramps: strength vs incline),
  *The Mixers* (moving things: skill + timing + some luck).
- **Steep uphills sparingly:** an undershot rolling back costs a turn and feels Sisyphean (we play at once,
  so it stalls only that player, but still).
- **Stroke limit** (real courses: 5 to 6; ours 8) keeps everyone moving.
- **Place:** an opening view that says where you are, one detail that surprises, one red thing.
- **Slopes:** golf games show them with moving dots/arrows on the green (PGA Tour grid, Shot Online's
  moving white dots). Power meters: two-press (Mario Golf), swing (PGA Tour), aim-line length (indie);
  players complain when the meter is hard to read or the line length doesn't map to power.

## No more currents; props; overview sheets (2027-01-01)
Players read blue as water, so the course no longer has currents (flat pushes): the mill race (6) is a real stone chute
rising 37 cm to the bucket wheel, the Snow bridge ice (7) a real 5% tilt toward the open water (its broken bridge now
spans bank to bank), and Ganryū's channel (9) a tidal flat. Real slopes show drifting downhill chevrons like currents did.
Blocks are drawn as what they are (`Block.kind`, src/golf/blocks.ts): castle walls (4), the thatched mill (6), the snowbank (7),
the beached boat with its oar and the memorial stone (9). `scripts/golf-overview.ts` writes a top-down sheet per hole with a key.
| hole | par | bot avg | aces |
|---|---|---|---|
| 6 Water wheel | 3 | 2.57 | 7% |
| 7 Snow bridge | 4 | 3.03 | 0 |
| 9 Ganryū Island | 4 | 3.52 | 0 |

## Design review pass: scorecard, Zen garden (2027-01-01)
An outside design review of the overview sheets (GPT) said the course has too many long rectangles, and that the Zen
garden was the weakest hole. What we took from it, in order: redesign 5, a second route on 3, break a rectangle on 4 or 7,
readability (bigger slope marks, a drop marker after water, the camera looking round 8's corner), end-of-round awards.
- **Scorecard:** the hole's kanji in brush (Yuji Boku) beside the title in Shippori Mincho (web fonts), a ± par column,
  the hole just played washed red, places as kanji seals. `golf/?card=demo|final` shows a made-up card.
- **Zen garden 枯山水 (5, par 3), redesigned:** a narrow tee box opens into a wide, lopsided garden. Three stones on a
  moss island (a low mound, 13 cm) block the middle, with the cup in a shallow hollow behind them. Three ways: round the
  left through the raked gravel and over a low ridge (safe, slow); thread the gap between the right stone and a small
  attendant stone; or the fast stone path up the right (behind a low kerb, leaning 3% toward the garden) and bank off
  the 45° far corner toward the cup. Bot 2.60 / par 3 (the old hole 2.67, but a rectangle of scattered rocks).
- **Loose walls:** the inside test (`plan.ts` `loopWalls`) now ignores wall pieces that aren't part of a closed loop. Hole 6's
  wall beside the mill stopped short, which hid the floor beside the tee box and made the bot's planner think that strip was
  off the course. Tested in tests/golf.ts.
- **Koi pond (3):** a curved shore leaves a gravel path round the left bank (slow, safe par); the arched bridge is 0.8 m wide
  (narrower, the bot picked up after repeated splashes). Bot 2.48.
- **Snow bridge (7):** a Z instead of a box: right bank, the wide frozen stream (ice tilting toward the open water), then a
  lane on the left through a chicane of two snowbanks. Bot 3.51 / par 4 (was 3.22).
- **Readability:** hill chevrons grow with the slope (up to 1.9x); after a splash a red ring pulses where the ball will be
  dropped (yours and everyone's); with no clear line to the cup the aim (and camera) points down the course, at the spot
  within 3 m that is the shortest walk to the cup, so corners are looked round (main.ts `aimDownCourse`).
- **Awards** on the final card of a round (scroll.ts `roundAwards`, two or more players): Sharpshooter (aces), Koi feeder
  (splashes, counted from the replays), Birdwatcher, Rough hole (the worst single hole, +2 or more), Strong finish (last 4
  holes), Unshakeable (fewest over par). Most wins, ties share, never one that everyone or nobody earned; four at most.
- **Dojo floor (1):** the pillars make an S (x -0.3 z 4.2, x +0.3 z 6.6), a waxed strip down the middle runs faster, and the
  floor dips 6 cm over the last 2 m toward the cup. Bot 2.04 / par 2 (was 2.26; real play had averaged 2.75).
- **Castle gate (4):** the gap in the castle wall is off-centre (x +0.35) with the stone lantern straight behind it and the
  cup to the left, so you come through the gate at an angle; smooth flagstones up the middle of the ramp run fast. Bot 2.60.
- **Torii path (8):** the inside corner is cut at 45°, a stone lantern stands on the outer bank to play off, and the ground
  falls 10 cm from the outer corner down the top lane toward the shrine, so a ball drifts round the bend. Bot 2.63 (was 3.04).

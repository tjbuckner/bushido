# Samurai mini-golf: plan

A second, smaller game for Friday nights: everyone putts at once (no waiting for turns), samurai
holes, the Chanbara look. Page: `golf/` (dev: http://localhost:5173/golf/, live: /bushido/golf/).

## The first-Friday version (keep it to this)
- 6 holes, 2-8 players in one party room, everyone plays the same hole at the same time.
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
Done: walls, bamboo posts, ramps (slopes), sand, ice, water (+1 stroke, back to where you putted).

| Hazard | What it does | Work |
|---|---|---|
| Stream | A current that carries the ball sideways (a slope zone, drawn as moving water) | tiny |
| Cliff edge | A side with no rail: roll off and it's +1, like water | tiny |
| Taiko drum bumper | A drum that bounces the ball off faster than it hit | small |
| Humps and bowls | Real bumps in the felt (a mound, a dip around the cup) | medium: the felt gets heights |
| Secret passage | Drop into a hole, pop out of another one further on | small |
| Shoji doors | Paper doors that slide open and shut across the path: time it | medium (moving) |
| Water wheel | Paddles turning through a gap | medium (moving) |
| Swinging lantern | A pendulum that knocks the ball away | medium (moving) |
| Wind | Gusts that push the ball (shown by blowing leaves), like Sunset Field | small |
| Falling bamboo | A stalk you hit sways and drops across the lane for the next shot | medium |
| Sleeping guard | Roll past too close and he wakes and kicks your ball back (a stealth hole) | medium-large |
| Crumbling bridge | Planks fall away after a ball rolls over them | medium |

Moving hazards run on the hole's clock, so every player online sees them in the same place.

## The course (picked 2026-12-29, grey-boxed in src/golf/holes.ts)
1. Dojo floor (par 2): fast polished wood, two pillars.
2. Bamboo grove (par 3): S-bend through the stalks.
3. Koi pond bridge (par 3): narrow arched bridge, no rails, pond both sides.
4. Castle gate (par 3): uphill ramp, a narrow gate, a stone lantern by the cup.
5. Water wheel (par 3): the wheel's paddles block the channel; time the putt. The tail race nudges toward the cup.
6. Ganryū Island (par 4): long beach hole, sand along the shore, tide pools, a beached boat.

`tests/golf.ts` searches for the best score on each (a good player can make par on all of them).

## Hole shortlist (the 9 we picked from)
| # | Hole | Idea | Par | New mechanic |
|---|---|---|---|---|
| 1 | Dojo floor 道場 | Straight, polished wood: learn power | 2 | none |
| 2 | Bamboo grove 竹林 | Thread a path between stalks | 3 | posts (done) |
| 3 | Koi pond bridge 鯉 | Narrow arched bridge, water both sides | 3 | water (done), a hump |
| 4 | Castle gate 城門 | Uphill ramp through the gate; too soft rolls back | 3 | slopes (done) |
| 5 | Zen garden 枯山水 | Raked sand slows you, rocks to bank off | 3 | sand (done) |
| 6 | Water wheel 水車 | Turning paddles block the gap: time it | 3 | moving obstacle |
| 7 | Snow bridge 雪 | Ice, and a broken bridge to go around | 4 | ice (done) |
| 8 | Torii path 鳥居 | A line of gates; banks through them are a shortcut | 3 | none |
| 9 | Ganryū Island 巌流島 | Beach and tide pools, a long finale | 4 | none |

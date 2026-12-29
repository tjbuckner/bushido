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
4. **Online:** the party room (src/net/party.ts) already does rooms, chat and up to 8 players. A shot is
   just (start, direction, power); every screen replays it with the same physics (pure maths, + - * / sqrt,
   so it ends in the same place everywhere). No rollback needed.
5. **Art pass:** scenery from the Chanbara stages, the film look (red flags), sounds, a samurai putting.
6. **Dry run, then Friday.**

## Controls and camera (decided for the prototype)
- **Camera:** behind the ball, low (third person), turning with your aim. Later: hold a key to see the
  whole hole from above, to plan a bank shot.
- **Aim:** left/right (arrows, A/D, mouse, stick); Shift for fine aim.
- **Power:** hold, watch the meter rise and fall, release (Space, mouse button, pad button). Later idea:
  a perfect "kiai" release, like the quick-draw.
- **Aim line:** dotted, short (up to 1.6 m at full power), follows the ball off walls, and does NOT bend
  for slopes, sand or ice: it helps with angles; reading the green is still the player's job.

## Hole shortlist (pick 6)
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

# Mini-golf research

Used for: samurai mini-golf (`golf/`, plan in `docs/golf.md`). Images: `reference/golf/`.

## Hole design
- **An ace should always be possible, but hard.** A real line exists on every hole (we test it).
- **Offer a choice:** a safe long route and a risky shortcut, with the risk right next to the reward.
  Punishing holes aren't fun; tempting ones are.
- **Readable from the tee:** the player sees the idea and the cup before the first putt.
- **One question per hole.** Golftacular's toolbox: *Thread the Needle* (precise aim is the direct route),
  *Wall Rides* (ramps: strength against incline), *The Mixers* (moving parts: skill, timing, some luck).
- **Steep uphills sparingly:** an undershot rolling back costs a turn and feels Sisyphean.
- **Stroke limit:** real courses use 5 to 6; it keeps everyone moving.
- **A sense of place:** an opening view that says where you are, and one detail that surprises.

## UI
- Slopes: moving dots or arrows on the green (PGA Tour's grid, Shot Online's drifting dots).
- Power: two-press meter (Mario Golf), swing (PGA Tour), aim-line length (many indies). Players complain
  when the meter is hard to read or the line length doesn't match the power.

## Learned building ours (numbers from `scripts/golf-stats.ts`)
- Measure before tuning: a bot that misses like a person (aim ±2.5°, power ±6%) plays each hole 40+ times.
  Aim for average ≈ par, a few % aces, near-zero pick-ups.
- Full-power shots have no power error (you can't go past 100%), so "slam it" aces are far too easy unless
  there's room behind the cup.
- Banks lose a lot of speed (our walls keep 72% of the bounce), so two-bank ace lines rarely reach.
- A long uphill can make the cup unreachable in one at full power: check reach before blaming the aim.

## Screenshot pass (2026-12-29, 51 shots in `reference/golf/games/<game>/`)
Everybody's Golf / Hot Shots (15), Mario Golf 64 to Super Rush (14), PGA Tour / Tiger Woods (8), Wii Sports (2),
one each of Golf With Your Friends, A Little Golf Journey, Golf Story, Neo Turf Masters, LINKS, Super Battle Golf;
6 unidentified.
- **Putting is its own mode.** Everybody's Golf switches to a putt view: a grid laid over the green whose
  lines bend with the slope, the slope as a number ("↓0.08 ft"), and a putt meter marked in *distance*
  (4 ft ... 40 ft), so power reads as "how far". Mario Golf Super Rush lays a red dotted grid on the green.
- **Hole badge, always top-left:** hole number, par, distance (Hot Shots' flag badge; Mario's "Hole 1 · Par 4").
- **Every player at a glance:** Super Rush's top strip shows each player's colour, name, stroke and score.
- **Callouts:** big stylised words for good moments ("NICE SHOT!", "Nice Approach!", "Great Shot!!", "BIRDIE",
  "SUPER SHOT!"), plus the distance left in a small line under them.
- **Spectators:** Hot Shots fills the green with caddies and other players standing round watching you putt.
- **Mini-golf look (Golf With Your Friends):** checkered turf, chunky wooden rails, a ring under the ball in the
  player's colour, the timer and par bottom-right. Close to ours already.
- **Cosy low-poly dioramas** (A Little Golf Journey): small floating course, warm vignette. Nearest in spirit to
  our PS1 look; Golf Story shows a top-down version with a dashed aim line.
- **Overhead map** of the hole in a corner (LINKS, Neo Turf Masters, Super Rush's round radar).

Ideas for ours (owner to pick):
1. Putt meter beside the ball marked in metres (1, 3, 6 m) instead of bare power.
2. Slopes as a grid on the green whose dots drift downhill, in place of (or as well as) the chevrons.
3. A hole badge (number, par, kanji) and a player strip (colour, strokes) instead of the one-line HUD.
4. Brush-lettered callouts: 見事 "Nice!", 一発 "Hole in one", par/birdie names.
5. Ghost samurai stand round the green watching whoever is still putting.
6. A coloured ring under each ball so ghosts read at a glance.

## Still to research
- Reviews and Steam/Reddit comments on Walkabout Mini Golf, Golf With Your Friends, Everybody's Golf,
  Mario Golf, Kirby's Dream Course: what people loved and what annoyed them (especially online play).
- Name the 6 unidentified shots in `reference/golf/games/_unidentified/` (the owner may know them).

## Sources
- [Principles of course design in Walkabout Mini Golf (UploadVR)](https://www.uploadvr.com/principles-of-course-design-in-walkabout-mini-golf/)
- [Hole in Zero: designing Golftacular (Xbox Wire)](https://news.xbox.com/en-us/2026/08/31/hole-in-zero/)
- [Golf hole design beginner's guide (Golf.com)](https://golf.com/travel/golf-hole-design-beginners-guide/)
- [DIY course design (GolfPass)](https://www.golfpass.com/travel-advisor/articles/cool-golf-thing-mini-golf-putting-halloween)
- [Visualizing risk and reward on the golf course](https://golfcoursewiki.substack.com/p/visualizing-risk-and-reward-on-the)
- [How to design a shortcut in a level](https://bugnet.io/blog/how-to-design-a-shortcut-in-a-level)
- [Planning your shot in Mario Golf: Super Rush (Nintendo)](https://nintendo.com/us/whatsnew/planning-your-shot-in-mario-golf-super-rush)
- [EA Sports PGA Tour gameplay deep dive](https://www.ea.com/en/games/ea-sports-pga-tour/pga-tour/news/ea-sports-pga-tour-gameplay-deep-dive)
- Photos: Wikimedia Commons categories Miniature_golf, Miniature_golf_courses, Bahn_golf (credits in
  `reference/golf/commons/sources.json`).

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

## Reviews pass (2026-12-29: Walkabout Mini Golf, Golf With Your Friends, Infinite Minigolf, Kirby's Dream Course)
What players praise:
- **Physics they trust.** Walkabout's top praise is that the ball "feels like the real thing", so the joy and the
  frustration both feel earned. Its one recurring complaint is the odd ball that flies off "in a weird direction";
  Infinite Minigolf's is balls bouncing on flat ground. A single unfair bounce costs more goodwill than a hard hole.
- **One strong theme per course, and a surprise on every hole.** Walkabout hides a tiny easter egg and a lost ball
  on each hole; reviewers mention them more than any single hole.
- **A harder remix of known holes** (Walkabout's night/hard versions: new lighting, extra obstacles, lower par),
  unlocked by playing well. Cheap extra content once the holes exist.
- **Comedy when it goes wrong** is "a huge part of the fun" with friends (GWYF): silly failures are a feature
  if the game reacts to them.
- **Social first:** "best played with friends"; sessions run long. Quick rooms, no waiting.

What annoys them:
- **Luck over skill.** GWYF's random ball shapes and "randomly placed, senseless" obstacles are the top complaint:
  losing to the dice, not the friend. Every hazard should be readable from the tee.
- **Pointless bends** that only add strokes (Candystand's right angles); **cruel holes** (Walkabout has a few).
- **Out of bounds sends you back to where you shot from** (GWYF): "truly disheartening". Real mini golf drops
  you where the ball went out, with a stroke penalty.
- Steep uphills that roll undershots back (Infinite Minigolf); glitches in water hazards (Golf Story).
- Kirby's Dream Course: loved for "abnormal" layouts and puzzle-like strategy, criticised for difficulty and controls.

Used in holes 7-9: readable hazards (rocks drawn at their real size, the ice's drift shown by slope marks and weaker
than its grip, so a ball can still stop), each hole one idea plus a shortcut, no blind bends.
Done 2026-12-30: drop at the water's edge (Koi pond pick-ups 8% → 3%), splashes answer back (frog, crab, a line
for the place), a hidden cat on every hole. Still for later: night versions of the course, funny lip-out reactions.

## Real places pass (2026-12-31: Ganryūjima, Japanese water wheels; photos in `reference/golf/places/`)
Why: the first themed holes and 9 mockups read as generic ("a beach", "a channel"). Each real place has one
striking real fact; build the hole's mechanic out of that fact so the theme and the play are the same thing.
- **Ganryūjima** today: a small, flat, uninhabited island (partly reclaimed land) in the Kanmon Strait, reached by a
  10-minute ferry to a pier; stone seawall round the edge, a promenade along the coast, a lawn and trees in the middle,
  a man-made beach with a boat on it (Musashi jumping ashore), a boat-shaped stone marker at the duel site, and the
  two duellists' statues facing each other on an observation square. Ships pass constantly (700-1,000 a day).
- **The Kanmon tide** reverses about every 6 hours and runs at up to 10 knots: ships must fight it or ride it.
  -> a current that turns on the hole clock: wait for it like Musashi arriving late (the legend: 2-3 hours late, on
  purpose, an oar carved into a sword longer than Kojirō's on the way; Kojirō paced the fine sand waiting).
- **Asakura triple water wheel** (Fukuoka, 1788, still turning): three wheels side by side in a stone/cobble-lined
  channel between concrete piers; buckets lift river water into troughs that feed the rice paddies (irrigation, not
  milling). -> a wheel whose bucket scoops the ball up onto a higher trough and terrace.
- **Daio Wasabi Farm** (Azumino): the thatched watermills on a clear, fast river built for Kurosawa's *Dreams*
  ("Village of the Watermills", 1990): long waterweeds streaming show which way and how fast the water runs.
  Fits our Kurosawa film look. -> show currents with streaming weeds, not just arrows.
- Old mill race words: headrace (pond to wheel), tailrace (wheel onward); some village mills cut a channel off the
  irrigation ditch where the ground dropped and ran the water *through* the house.
- Old millstones were a favourite for garden stepping stones (sawatobi), set irregularly, nearer one side.
- Mini-golf water as an active element, not only a hazard: river channels that carry the ball along (a Puttshack
  patent), holes played through a waterfall (Sayville Falls); "an ace must be feasible" again.

## Still to research
- Steam/Reddit comments on Everybody's Golf and Mario Golf (online play especially).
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
- [Walkabout Mini Golf review (UploadVR)](https://www.uploadvr.com/walkabout-mini-golf-review/)
- [Walkabout Mini Golf review (COGconnected)](https://cogconnected.com/review/walkabout-mini-golf-review/)
- [I thought I was over my gamer rage until I played Golf With Your Friends (TechRadar)](https://www.techradar.com/uk/gaming/i-thought-i-was-over-my-gamer-rage-until-i-played-golf-with-your-friends)
- [Golf With Your Friends review (The Xbox Hub)](https://www.thexboxhub.com/golf-with-your-friends-review/)
- [Golf With Your Friends reviews (OpenCritic)](https://opencritic.com/game/9467/golf-with-your-friends/reviews?order=asc)
- [Putt Day discussion (Tildes)](https://tildes.net/~games/1w06/putt_day_a_daily_hole_of_mini_golf)
- [Kirby's Dream Course (Wikipedia)](https://www.wikipedia.org/wiki/Kirby_Bowl)
- [Ganryū-jima (Wikipedia)](https://en.wikipedia.org/wiki/Ganry%C5%AB-jima), [Ganryūjima Island (MLIT)](https://www.mlit.go.jp/tagengo-db/common/001780943.docx), [Ganryu-jima (Atlas Obscura)](https://atlasobscura.com/places/ganryu-jima)
- [Sasaki Kojirō (Wikipedia)](https://EN.wikipedia.com/wiki/Sasaki_Kojiro), [Who was Sasaki Kojiro (Discovery UK)](https://www.discoveryuk.com/mysteries/who-was-sasaki-kojiro-and-what-happened-at-ganryu-island/)
- [Tides of the Kanmon Strait (MLIT)](https://www.mlit.go.jp/tagengo-db/en/R5-00689.html)
- [Asakura triple water wheel (Japan Times)](https://japantimes.co.jp/news/2017/08/02/national/kyushu-citys-historic-water-wheels-begin-turning-deluges), [Triple Water Wheel (Navitime)](https://travel.navitime.com/en/area/jp/spot/02301-13500309/)
- [Daio Wasabi Farm (Wikipedia)](https://en.wikipedia.org/wiki/Daio_Wasabi_Farm), [japan-guide](https://www.japan-guide.com/e/e6056.html)
- [Interactive pressurized water miniature golf course (patent)](https://patents.justia.com/patent/20150273300)
- Photos (looking only): Wikimedia Commons Funashima_island.jpg, Asakura_Triple_Water_Wheel_2023.JPG, Daio_wasabi_farm02c.jpg
- Photos: Wikimedia Commons categories Miniature_golf, Miniature_golf_courses, Bahn_golf (credits in
  `reference/golf/commons/sources.json`).

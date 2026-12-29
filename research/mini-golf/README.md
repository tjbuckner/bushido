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

## Still to research
- Reviews and Steam/Reddit comments on Walkabout Mini Golf, Golf With Your Friends, Everybody's Golf,
  Mario Golf, Kirby's Dream Course: what people loved and what annoyed them (especially online play).
- The owner is collecting game screenshots into `reference/golf/games/<game>/`.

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

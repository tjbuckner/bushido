# Fighting-game research

Used for: Chanbara Clash (the main game). Images: `reference/bb1`, `bb2`, `sfex`, `tekken`, `bushido`,
`kurosawa`, `film-grab`, `silhouette`, `sunset`.

## Takeaways (from building Chanbara Clash; details in CLAUDE.md and the code)
- **Bushido Blade 2:** no health bars; a clean hit to the head or torso kills, arm hits weaken or disarm.
  Stances (high/mid/low) and two attack buttons; clashes decided by stance and timing.
- **Nidhogg:** tug-of-war structure: win the duel, run toward your end, the loser respawns in your way.
- **PS1 look:** ~2k-triangle characters, small nearest-filtered textures, 4-bit-style palettes, affine warp,
  CRT; film look = black and white with only red kept.
- **Online:** rollback netcode (GGPO style) is what makes fighters playable across states; everything in
  the match must be deterministic.
- **Balance with data:** bot-vs-bot experiments (`npm run experiment`) decide rule switches, not guesses.

## Still to collect
- A pass over reviews and player threads for Bushido Blade 1/2, Nidhogg 1/2, Samurai Shodown, Divekick and
  Hellish Quart: what makes one-hit-kill duels feel fair, and what kills a friend group's interest.

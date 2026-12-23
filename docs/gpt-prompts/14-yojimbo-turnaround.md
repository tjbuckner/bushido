# 14 Yojimbo (Sanjuro homage): concept + turnaround

The third fighter, an affectionate homage to Kurosawa's nameless ronin. He has to read as "not
Musashi" from across the room, so lean on the silhouette:

(Corrected from the film screenshots: he **does** wear hakama, and carries two swords.)

- **All dark on top.** One baggy charcoal kimono with no vest, five small white crests (two on the chest,
  one mid-back, one on the back of each sleeve). Musashi reads cream + brown vest + bright blue hakama.
- **Faded, pale-grey hakama**, worn and slack, with the ties hanging at the front: light below, dark above
  (Musashi is the reverse: pale top, dark blue below).
- **Arms tucked inside the kimono** at rest, with one hand poking out at the collar to scratch his stubble.
- **Rounded, shrugging shoulders.**
- **A long, grown-out shaved crown and a loose topknot.** No headband (Musashi has one).
- Crest: a white ring around a five-lobed flower (see `ss-02`).

Gameplay identity: fights dirty, fastest draw from the scabbard. Katana plus a short wakizashi, both
with dark diamond-wrapped hilts and round guards.

Attach (local only, never post publicly) from `reference/yojimbo/`:
`ss-10-full-front-walk-two-swords-hakama-ties`, `ss-29-full-back-walk-town-a`,
`ss-17-full-side-leaning-post-sword`, `body-front-walk-dust-arms-in-kimono` and
`ss-02-crest-chest-closeup-face-three-quarter`, plus one current in-game screenshot of Musashi so the
style matches. (`ss-21`..`ss-25` show the hakama hem and straw sandals if it gets the feet wrong.)

Step 1, concept:
```
Original character concept for a 1v1 samurai duel game, late-1990s PlayStation low-poly style
(like Bushido Blade): a scruffy, sardonic wandering ronin in his thirties. Worn, baggy dark charcoal-grey
kimono with small white family crests (kamon) on the chest, sleeves and back, a pale
under-kimono collar showing, a thin dark obi with a katana and a short wakizashi tucked in, loose faded
pale-grey hakama to the ankles with the front ties hanging, straw sandals.
Unshaven: stubble, a grown-out shaved crown and a loose, messy topknot. Arms folded inside the
kimono, one hand out at the collar scratching his chin, shoulders hunched. Same art style and scale
as the attached character, but a clearly different silhouette (dark kimono over pale hakama, no vest, no headband). Full body,
plain background. Give 3 variations of the kimono colour and crest.
```

Step 2, once you like one (same rules as 07):
```
Make a clean character turnaround of this design for texturing: front / side (facing right) / back,
A-pose (arms out of the kimono, slightly away from the body), same scale and framing in each, each on
plain white at 1024x2048, FLAT LIGHTING (no shading, shadows or highlights), crisp colour areas,
crests as clean white shapes. Low-poly PlayStation-era proportions: slightly big head, hands and feet,
about 8 heads tall, matching the attached character's height.
```

Then: `art/blender/split_turnaround.py -- <sheet.png> reference/yojimbo ps1-ronin` and follow
`docs/character-template.md`.

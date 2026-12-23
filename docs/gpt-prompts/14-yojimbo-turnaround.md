# 14 Yojimbo (Sanjuro homage): concept + turnaround

The third fighter, an affectionate homage to Kurosawa's nameless ronin. He has to read as "not
Musashi" from across the room, so lean on the silhouette:

- **No hakama.** A single worn, dark kimono to mid-calf, so his legs look narrow where Musashi's hakama flares.
- **Arms tucked inside the kimono** at rest, with one hand poking out at the collar to scratch his stubble.
- **Rounded, shrugging shoulders.**
- **A long, grown-out shaved crown and a loose topknot.** No headband (Musashi has one).

Gameplay identity: one sword, fights dirty, fastest draw from the scabbard.

Attach (local only, never post publicly) from `reference/yojimbo/`: `body-front-walk-dust-arms-in-kimono`,
`body-front-standing-street`, `upper-back-three-quarter-crests-topknot` and `face-chin-scratch-crest-sword-at-hip`,
plus one current in-game screenshot of Musashi so the style matches.

Step 1, concept:
```
Original character concept for a 1v1 samurai duel game, late-1990s PlayStation low-poly style
(like Bushido Blade): a scruffy, sardonic wandering ronin in his thirties. Worn dark charcoal-grey
kimono to mid-calf with small white family crests (kamon) on the chest, sleeves and back, a pale
under-kimono collar showing, a thin dark obi with one katana tucked in, bare shins, straw sandals.
Unshaven: stubble, a grown-out shaved crown and a loose, messy topknot. Arms folded inside the
kimono, one hand out at the collar scratching his chin, shoulders hunched. Same art style and scale
as the attached character, but a clearly different silhouette (no hakama, no headband). Full body,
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

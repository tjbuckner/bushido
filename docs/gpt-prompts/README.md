# Image prompts for GPT (or Gemini)

Work through these in order: they're ranked by how much the game needs them. Each file says what to
attach (from `attach/`, or the local `reference/` folder), the prompt to paste, and what to ask for
if the first result is off.

When you get a result you like, save it in `reference/gpt/` (git-ignored, never published) as
`<file number>-<name>.png`, e.g. `reference/gpt/01-title.png`, and tell Claude. Claude builds the
screen or texture from it; the generated image itself isn't shipped as-is.

## Rules that apply to every prompt
- Ask for "an original design in the style of late-1990s PlayStation games". Don't name a specific
  game or ask for a game's logo, characters or screens: you'd get copies of someone else's work.
- The game runs 16:9 (1920x1080 or 1280x720). Mockups should be 16:9.
- The game's look: very low resolution 3D (240 lines), chunky pixels, dithered colour, a CRT glow,
  red / black / bone-white UI with brush-stroke Japanese kanji. Characters wear Edo-period dress.
- Text in a mockup only needs to be readable, not exact: Claude re-types it with the game's fonts.
- If GPT adds things that aren't in the game (extra menu items, health bars, a score counter), ask
  it to remove them: there are no health bars in this game.

## The list
| # | File | Why |
|---|------|-----|
| 01 | title screen | first thing anyone sees; still placeholder styling |
| 02 | main menu + options | the screens you spend the most time in |
| 03 | character select | sets the tone before every match |
| 04 | VS screen | the hype moment before a fight |
| 05 | fight HUD | name cards, stance ladder, button prompts |
| 06 | pause + results | finishing the menu set |
| 07 | Musashi flat-lit turnaround | the source paint for his texture: sharper face and clothes |
| 08 | Musashi face sheet | a cleaner face texture, front + profile |
| 09 | stage backdrops | painted horizons behind the 3D stages |
| 10 | logo | the wordmark for the title screen and site |
| 11 | VS portrait art | big painted portraits for the VS / select screens |
| 12 | second fighter (optional) | a rival concept + turnaround, if you want a second character |
| 13 | UI kit | frames, buttons, panels as one sheet, once 01-06 have settled the style |

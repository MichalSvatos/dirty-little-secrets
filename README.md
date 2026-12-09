![Dirty Little Secrets - it starts with a checkbox. Where it ends is up to you two.](docs/preview-header-dls.png)
***

# Dirty Little Secrets

> [!CAUTION]
> **🔞 18+ / Adult themes** - this project deals with sexual compatibility
> between consenting adults. The code itself is non-explicit, but
> `preferences.json` and the UI copy contain adult-themed items. The app
> shows an age-confirmation screen before any of it loads.

**Live version:** [dirtylittlesecrets.surge.sh](https://dirtylittlesecrets.surge.sh)

**A two-player game of sexual compatibility for one shared device:**

1. **Player One** checks preferences - and optionally takes the **dare**
   to unlock the deeper categories - then clicks **I'm in** → the app
   enters the **Hand it over** waiting state.
2. **Player Two** clicks **Continue**, checks preferences, and clicks
   **See what we've got**.
3. The app shows every **match** - exact, complementary, or `Give & take` -
   with each player's intensity (`🔥 Curious to try` or `❤️‍🔥 F*CK YEAH!`), and
   any hard `🚫 Not for me` answers to things the partner picked.

Features:

- **Choice flags** - each checked preference reveals up to three optional
  flags as extra parameters of the choice: `🔥 Curious to try` (a milder
  yes), `❤️‍🔥 F*CK YEAH!` (the enthusiastic one - mutually exclusive with
  curious), and `🚫 Not for me` (a hard no; checking it unchecks the
  preference, so it works on rows you didn't pick either).
- **Names** - each player can optionally enter a name, which is shown in
  the results in place of "Player 1" / "Player 2".
- 🔒 **The dare** - the deep-cut categories (Kinks and Niche) sit at the end
  of each list with their rows hidden behind a dare row under the
  category heading. Tapping it unfolds the list in place, right below
  the gate - each player dares independently, and re-locking never
  clears a pick (hiding is display-only).
- **"Spill" (the SEALED / SPILLED toggle)** - a player's flagged picks (`🔥 Curious to try` or
  `❤️‍🔥 F*CK YEAH!`) appear in the results as `X's secret` rows even when
  they don't match, grouped by category after that category's matches.
- **☢️ "Nuclear option" (the SAFE / ARMED toggle)** - every pick a player
  checked appears in the results as a `X's secret` row, flagged or not -
  the full reveal. Mutually exclusive with "Spill": checking one unchecks
  the other.
- **Three match types** - exact matches as `Both chose` rows;
  complementary opposites (e.g. giving ↔ receiving a massage) as
  `Complementary` rows; and when *both* players check *both* sides of an
  opposite pair, the pair collapses into a single `Give & take` row
  instead of a redundant `Complementary` row on top of two `Both chose` rows.
- **Flags in the results** - a flagged pick gets a badge on its match row
  (`{name} is curious to try`, `❤️‍🔥 {name}: F*CK YEAH!`), and a match
  where **both** players chose `🔥 F*CK YEAH!` gets a special visual
  treatment.
- **`🚫 Not for me` in the results** - a hard no that addresses a pick the
  partner made shows as its own **`🚫 {name}: Not for me`** row (the match
  itself stands); on a partner's spilled secret it softens to a
  **`{name} passed`** badge, and that secret then stays out of the
  challenge pool.
- **🎲 Pick a challenge** - after the reveal, a random challenge is drawn
  from this round's matches and un-refused spilled secrets
  (`"... - no excuses."`).
- **Installable PWA** - add it to your home screen (browser install prompt
  or "Add to Home Screen"); works offline once it's loaded.

## What it looks like
![Dirty Little Secrets - App showcase](docs/gh-showcase.png)

## Why I made this?

> Talking about what you actually want in bed is hard. Even in a long
relationship. People are shy, don't know how to start, don't know how
their partner will react - and where you come from, sex might be something
you don't talk about - or even let yourself think about. So nothing gets
said. And the silence tends to last for years ...

> So I wanted to make something that skips the awkward part: a game, not a
conversation. Checkboxes instead of confessions. It's funny, it's
low-pressure, and seeing your partner's list turns a scary talk into
something you do together. That's all this is trying to be - an icebreaker
that gets you to actually say the words out loud.

> **Because life is too short not to have fun just because you were too
scared to ask.**

## Tech stack

**Plain HTML + CSS + Vanilla JavaScript, no build step, no dependencies.**

## Run

```bash
cd this-folder
python3 -m http.server 8080
# open http://localhost:8080
```

Any static server works (`npx serve`, VS Code Live Server, …). Opening
`index.html` via `file://` does not, because the config is loaded with
`fetch`.

Served over HTTP(S), the app is also installable (browser install prompt or
"Add to Home Screen") and works offline: `sw.js` precaches the shell, while
`preferences.json` and `strings.json` are fetched network-first, so config
edits land on the next load.

Optional - verify the matching logic:

```bash
node matches.test.js
```

## Files

| File                 | Purpose                                             |
| -------------------- | --------------------------------------------------- |
| `index.html`         | The four screens (user 1, waiting, user 2, results) |
| `app.js`             | Config loading, screen flow, matching logic          |
| `styles.css`         | Plain CSS, no frameworks                             |
| `preferences.json`   | **All** preference options + complementary pairs + dare gates |
| `strings.json`       | **All** UI text (verdicts, badges, P.S. lines, …) - English only for now, i18n-ready |
| `manifest.webmanifest` | PWA manifest - name, icons, standalone display    |
| `sw.js`              | Service worker: precaches the shell (offline), JSON config network-first |
| `assets/`            | Fonts (vegan-style) + icons (favicon, PWA, iOS)     |
| `matches.test.js`    | Node smoke tests for the matching logic              |

## Config structure (`preferences.json`)

```json
{
  "dareGates": [
    {
      "category": "Kinks",                  // hide this category behind a dare
      "locked": "🔒 ...",                   // gate text while hidden
      "revealed": "🔓 Revealed. Nice."      // gate text once opened
    }
  ],
  "preferences": [
    {
      "id": "massage_give",                 // stable key used by the logic
      "label": "I like giving a massage",   // shown on the checkbox
      "category": "Affection",              // optional, groups the checkboxes
      "complements": ["massage_receive"]    // ids that form an opposite pair
    }
  ]
}
```

- **Standard match:** both users check the same `id` → match, automatically.
- **Complementary match:** user A checks an id whose `complements` contains
  what user B checked (or vice versa) → match. You can declare the pair in
  one direction or both; the matcher checks both directions and
  de-duplicates, so a single declaration is sufficient.

Adding a preference = appending one object. Making two options opposites =
listing each other's ids in `complements` (or just one side). No changes to
`app.js` are needed. The config is validated on load (unique ids, valid
complement references) and errors are shown in the UI.

Hiding a category behind a dare = listing it in `dareGates` with its
`locked` / `revealed` copy. The category leaves its original spot, and one
gate per entry is rendered at the end of the form, in config order. Each
player unlocks their own gates, and unlocking is display-only - picks
survive re-locking.

The rest of the UI text - verdict lines, match badges, P.S. variants,
challenge sentences - lives in `strings.json`: one block per locale
(English only for now), `{placeholder}` tokens for interpolation and
`.one` / `.other` key pairs for plurals. Adding a language is a new
top-level block, not a rewrite.

## Matching rules (`computeMatches`)

For every pair (a ∈ user 1's picks, b ∈ user 2's picks):

1. `a === b` → **standard** match
2. `a.complements` contains `b.id`, or `b.complements` contains `a.id` →
   **complementary** match (each unordered pair is counted at most once)
3. Both users picked **both ends** of an opposite pair → **give-take**
   match: the pair's two standard matches and its complementary match
   collapse into a single `Give & take` row

All three match types are computed, covered by `matches.test.js`, and shown
in the results (`Both chose`, `Complementary`, `Give & take`). Selections are
collected as `{ id, flag }` objects, where `flag` is the choice's flag
(`"curious"`, `"yeah"`, or `null`), plus a separate `nos` list of the
`🚫 Not for me` ids. Flags and nos are display-only: they never affect
matching. The dare gates are display-only too - they only control when a
category's checkboxes unfold on the form. "Spill" and the "Nuclear
option" are display-only as well: "Spill" lets a player's flagged
unmatched picks show up as `X's secret` rows, the "Nuclear option" lets
every unmatched pick, flagged or not (the two are mutually exclusive),
and a no only surfaces in the results when it addresses a pick the
partner actually made.

## TODO

Ideas, in no particular order, no promises:

- [x] **Code cleanup** - CSS (reusable components, more variables), HTML
  (the `user1` / `user2` screens duplicate each other's markup), JS
  (separate config file).
- [ ] **Multi-language support.**
- [ ] **Useful links** - curated resources (sexual health, consent, LGBTQ+
  safe spaces) somewhere around the footer.
- [ ] **Link sharing** - send a link to your partner instead of passing the
  device; the picks would be hashed into the URL so the encoded result
  isn't readable at a glance.

## Changelog

Versioning starts with PWA support (2026-11-26). The version is the `CACHE_VERSION` in `sw.js` as of that
commit.

### 1.5.10
- TWEAK - verdict: 8 rating bands (was 5) + new copy

### 1.5.9
- FIX - PWA banner Reload now actually loads the new shell (skipWaiting on request)
- FIX - `❤️‍🔥 F*CK YEAH!` icon is now visible again
- UPDATE - README

### 1.5.8
- NEW - results as a printable black-&-white to-do list (Save as PDF)

### 1.5.7
- UPDATE - all UI copy moved to strings.json (i18n-ready)

### 1.5.6
- UPDATE - player screens rendered from a single JS template
- FIX - doubled jump hint on user2 + missing radiation symbol
- TWEAK - jump hint only on the form screens

### 1.5.5
- FIX - PWA update banner position + visuals

### 1.5.4
- NEW - PWA update banner
- TWEAK - no-repeat challenge draws

### 1.5.3
- NEW - keyboard navigation support
- UPDATE - preferences (clarification)

### 1.5.2
- UPDATE - preferences (clarification)
- UPDATE - README (icons)

### 1.5.1
- small CSS refactor
- NEW - added rotating gradient to the "Nuclear option"

### 1.5.0
- NEW - added "Nuclear option" - reveals everything

### 1.4.0
- NEW - `strings.json` - contains the user-facing copy; preparation for a possible future multi-language support (i18n)

### 1.3.6
- FIX - pair marker strikes again ...

### 1.3.5
- NEW - current version in the footer
- TWEAK - pair marker restyled again ...
- FIX - `KINKS` and `NICHE` categories label's glow no longer clipped

### 1.3.4
- TWEAK - nicer animation for `❤️‍🔥 F*CK YEAH!` match row
- TWEAK - `.add-rotating-gradient` class adjusted
- TWEAK - pair marker restyled to just a 2px border
- TWEAK - changed copy of the user flow buttons `[Hand it over] -> [Continue (Player Two)] -> [Reveal]` to `[I'm in] -> [Continue (Player Two)] -> [See what we've got]`

### 1.3.3
- FIX - Tap/hover on refused match on mobile now displays which player refused (`Player X: Not for me`)
- TWEAK - Content gate card visual

### 1.3.2
- TWEAK - changed copy of the HONOR SYSTEM box
- TWEAK - bigger labels (48px) for touch screen devices
- TWEAK - "Spill my secrets" box simplified and refactored to visually match the rest (`<fieldset> + <legend>`); copy adjusted
- TWEAK - Adjusted user flow - HONOR SYSTEM hides also the name input field to avoid confusion; added "WAITING FOR THE HANDSHAKE ..." line
- TWEAK - fixed background
- TWEAK - copy adjustments (result screen, preferences - clarifications mostly)
- FIX - Zero match screen now wears the same verdict box as the 1+ match screens.
- FIX - `❤️‍🔥 F*CK YEAH!` icon on mobile is now visible
- FIX - Tap/hover on refused spilled secret on mobile now displays which player refused (`Player X passed`)

### 1.3.1
- FIX - Android PWA is now full screen. This time I mean it.

### 1.3.0
- NEW - "Dare gate" - KINKS and NICHE categories are now "secret" and must be revealed by the user to declutter the UI and hide potentially triggering content.
- TWEAK - Android PWA is now full screen
- TWEAK - tiny refactoring (CSS vars)

### 1.2.3
- NEW - new copy for the compatibility verdicts, styling

### 1.2.2
- NEW - added `X HOT MATCH` to the summary (both players choose `❤️‍🔥 F*CK YEAH!` for the same item)
- NEW - added horizontal gradient when only one player chooses `❤️‍🔥 F*CK YEAH!`

### 1.2.1
- NEW - Added new class and visuals when both players choose `❤️‍🔥 F*CK YEAH!`
- TWEAK - Changed wording from strong and maybe little kink-shamey `🚫 F*CK NO!` -> `🚫 Not for me` (Thx Kate again)

### 1.2.0
- NEW - Added two new choice parameters: `❤️‍🔥 F*CK YEAH!` and `🚫 F*CK NO!`. (Thx Kate for the feedback)

### 1.1.15
- TWEAK - Added a `TAP TO REVEAL ...` badge to the spilled-secret row to avoid confusion with paid apps. (Thx R✨ for pointing this out.)

### 1.1.14
- FIX - selection sparkles are no longer clipped by `overflow: hidden`
- FIX - increase spacing around the “curious to try” label for a better user experience

### 1.1.13
- NEW - added og:banner
- UPDATE - preferences (sorting, new items)

### 1.1.12
- NEW - added fun little gradient

### 1.1.11
- Cleaning 🧹🗑️

### 1.1.10
- UPDATE - added Github repo to the footer

### 1.1.9
- FIX - favicons

### 1.1.8
- UPDATE - README.md

### 1.1.7
- TWEAK - showing the badge name on tap on mobile

### 1.1.5
- NEW - Honor system ("anti-cheat")
- UPDATE - preferences

### 1.1.4
- FIX - showing a badge on the result page even if only 1 match was found

### 1.1.3
- NEW - Explanation in the footer
- FIX - spilled secrets on mobile are now showing the player's name properly

### 1.1.2
- FIX - reverting no `:hover` support, replaced with `:active`

### 1.1.1
- TWEAK - Spill mode copy + on/off state

### 1.1.0
- NEW - PWA support - favicons

### 1.0.0
- NEW - PWA support (WIP missing favicons)

## Like my work?️
Just **spread the word**. But if you feel like it, any donations are highly appreciated ❤️!

#### Monero
![Monero QR code](https://github.com/MichalSvatos/pi-hole-star-trek-picard/raw/main/imgs/qr-monero.png)
`82cdV2a1RU34pnv7x4tQtV4pTv1wgM5DjFEM1SQz8keF2z6ZidSbpNq51p8S3NMdYwh5PecSRBuSkAthbEmJUisoHVj6W8o`

#### Ko-fi
[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/N4N01UB2M9)

## License

Released under the [MIT License](./LICENSE).

### Third-party assets

The **Vegan Style** display font (© Billy Argel) is free for
personal, non-commercial use only and is **not covered by the MIT
license**. For commercial use, replace the fonts in `assets/fonts/`
or buy a [commercial license](https://billyargel.com/product/vegan-style/)
from the author.

# Preference Match (POC)

A tiny two-user preference-matching demo:

1. **User 1** checks preferences and clicks **Next** → the app enters a
   waiting state.
2. **User 2** clicks **Continue**, checks preferences, and clicks **Finish**.
3. The app shows every **exact match** (both players picked the same
   preference), and notes which players are merely *curious to try* it.

Each checked preference reveals an optional **"curious to try"** sub-checkbox
as an extra parameter of the choice. Each player can optionally enter a
**name**, which is shown in the results in place of "Player 1"/"Player 2".
Complementary opposites (e.g. giving ↔ receiving a massage) are still
detected by the matching logic, but are not shown in the results — only
exact matches are listed.

## Tech stack

**Plain HTML + CSS + Vanilla JavaScript, no build step, no dependencies.**

Why not React? React pays for itself when state is complex or components
are shared across a large app. This POC has four static screens and
one-way, trivially serializable state (user1 → waiting → user2 → results).
A framework would add a build pipeline and dependencies just to replace
~150 lines of DOM calls. Vanilla JS + `fetch` keeps the whole app to five
small files that any static server can serve. If this grows into a real
product (pairing across devices/accounts, server-side matching), *that*
is when a framework and a real backend start earning their keep.

## Run

```bash
cd this-folder
python3 -m http.server 8080
# open http://localhost:8080
```

Any static server works (`npx serve`, VS Code Live Server, …). Opening
`index.html` via `file://` does not, because the config is loaded with
`fetch`.

Optional — verify the matching logic:

```bash
node matches.test.js
```

## Files

| File                 | Purpose                                             |
| -------------------- | --------------------------------------------------- |
| `index.html`         | The four screens (user 1, waiting, user 2, results) |
| `app.js`             | Config loading, screen flow, matching logic          |
| `styles.css`         | Plain CSS, no frameworks                             |
| `preferences.json`   | **All** preference options + complementary pairs    |
| `matches.test.js`    | Node smoke tests for the matching logic              |

## Config structure (`preferences.json`)

```json
{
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

## Matching rules (`computeMatches`)

For every pair (a ∈ user 1's picks, b ∈ user 2's picks):

1. `a === b` → **standard** match
2. `a.complements` contains `b.id`, or `b.complements` contains `a.id` →
   **complementary** match (each unordered pair is counted at most once,
   even if both users selected both ends of the pair)

Both match types are computed and covered by `matches.test.js`, but the
results screen currently displays standard matches only (complementary
matches are hidden). Selections are collected as
`{ id, curious }` objects, where `curious` is the "curious to try" flag;
the flag is display-only and does not affect matching.

/* ============================================================
 * Preference Match - two-user matching POC
 * Plain HTML + vanilla JS. No frameworks, no build step.
 *
 * All preference options and their complementary pairings live
 * in preferences.json. Edit that file to change what is asked;
 * nothing in this file needs to change.
 * ============================================================ */

/* Content gate - the age-confirmation modal shown on entry.
   Set to false to skip it while developing. */
const CONTENT_GATE = true;

/* ------------------------------------------------------------
 * Matching logic - pure functions, no DOM access, so the same
 * code can be smoke-tested from Node (see matches.test.js).
 * ------------------------------------------------------------ */

/**
 * Two preferences form a complementary pair if either one lists the
 * other in its "complements" array. Config authors may declare the
 * pair in one direction or both; the check is symmetric.
 */
function isComplementaryPair(a, b) {
  return (a.complements || []).includes(b.id) ||
         (b.complements || []).includes(a.id);
}

/**
 * Compute every match between two selections.
 *
 * @param {string[]} user1Ids ids selected by user 1
 * @param {string[]} user2Ids ids selected by user 2
 * @param {Map<string, object>} byId preference id -> definition
 * @returns {Array<{type: 'standard'|'complementary'|'give-take', preferences: object[]}>}
 *   - standard:      both users picked the same preference
 *   - complementary: the users picked a configured opposite pair
 *   - give-take:     both users picked BOTH sides of an opposite pair;
 *                    the pair's standard + complementary matches collapse
 *                    into this single row
 */
function computeMatches(user1Ids, user2Ids, byId) {
  const user1Set = new Set(user1Ids);
  const user2Set = new Set(user2Ids);
  const matches = [];
  const seenPairs = new Set(); // dedupes pairs declared in both directions
  const giveTakePairs = []; // [pref, pref2] - both users picked both sides

  for (const id of user1Ids) {
    const pref = byId.get(id);
    if (!pref) continue; // defensive: unknown id in a selection

    // Standard match: both users picked the same preference.
    if (user2Set.has(id)) {
      matches.push({ type: 'standard', preferences: [pref] });
    }

    // Complementary match: this preference pairs with one user 2 picked.
    for (const id2 of user2Ids) {
      if (id2 === id) continue;
      const pairKey = [id, id2].sort().join('|');
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const pref2 = byId.get(id2);
      if (!pref2 || !isComplementaryPair(pref, pref2)) continue;

      // Give & take: both users picked both sides of the pair, so the
      // pair's two standard matches are implied - collapse the whole
      // pair into one row instead.
      if (user1Set.has(id2) && user2Set.has(id)) {
        giveTakePairs.push([pref, pref2]);
      } else {
        matches.push({
          type: 'complementary',
          preferences: [pref, pref2],
        });
      }
    }
  }

  if (giveTakePairs.length > 0) {
    const giveTakeIds = new Set();
    for (const [a, b] of giveTakePairs) {
      giveTakeIds.add(a.id);
      giveTakeIds.add(b.id);
    }
    const kept = matches.filter(
      (m) => !(m.type === 'standard' && giveTakeIds.has(m.preferences[0].id))
    );
    for (const [a, b] of giveTakePairs) {
      kept.push({ type: 'give-take', preferences: [a, b] });
    }
    return kept;
  }
  return matches;
}

/* ------------------------------------------------------------
 * Config loading
 * ------------------------------------------------------------ */

async function loadConfig() {
  const res = await fetch('preferences.json');
  if (!res.ok) {
    throw new Error('HTTP ' + res.status + ' loading preferences.json');
  }
  const config = await res.json();
  if (!config || !Array.isArray(config.preferences)) {
    throw new Error('preferences.json must be an object with a "preferences" array');
  }

  const byId = new Map();
  for (const p of config.preferences) {
    if (!p.id || !p.label) {
      throw new Error('Every preference needs an "id" and a "label"');
    }
    if (byId.has(p.id)) {
      throw new Error('Duplicate preference id: ' + p.id);
    }
    byId.set(p.id, p);
  }
  for (const p of config.preferences) {
    for (const c of p.complements || []) {
      if (!byId.has(c)) {
        throw new Error('"' + p.id + '" lists complement "' + c +
                        '" which does not exist');
      }
    }
  }
  return { config, byId };
}

/* ------------------------------------------------------------
 * App state + screens
 * ------------------------------------------------------------ */

// Each player: { name: string|null, spill: boolean,
//                selections: [{ id, flag: 'curious'|'yeah'|null }],
//                nos: [id] }
const state = { byId: new Map(), dareGates: [], user1: null, user2: null, challengePool: [] };

const SCREENS = ['user1', 'waiting', 'user2', 'results'];

function showScreen(name) {
  for (const s of SCREENS) {
    document.getElementById('screen-' + s)
      .classList.toggle('hidden', s !== name);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** Build the checkbox form from config, grouped by category. */
function renderPreferenceForm(formId) {
  const form = document.getElementById(formId);
  const groups = new Map();
  for (const p of state.byId.values()) {
    const category = p.category || 'General';
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(p);
  }

  // Complementary pairing is symmetric (mirrors isComplementaryPair) and
  // self-references don't count. Within each pair, the item that appears
  // FIRST in the config gets "-start", the other "-end" - declaration
  // direction alone can't tell the sides apart (pairs are declared in
  // both directions).
  const partnersOf = new Map(); // id -> Set of partner ids
  for (const p of state.byId.values()) {
    for (const c of p.complements || []) {
      if (c === p.id) continue;
      if (!partnersOf.has(p.id)) partnersOf.set(p.id, new Set());
      if (!partnersOf.has(c)) partnersOf.set(c, new Set());
      partnersOf.get(p.id).add(c);
      partnersOf.get(c).add(p.id);
    }
  }
  const compClass = new Map(); // id -> 'start' | 'end' (config order)
  for (const p of state.byId.values()) {
    const partners = partnersOf.get(p.id);
    if (!partners) continue;
    compClass.set(p.id, [...partners].some((q) => compClass.has(q)) ? 'end' : 'start');
  }

  /** One category's fieldset - shared by the regular categories and the
   *  dare gates below (identical rows, flag wiring and all). With a gate,
   *  the fieldset itself stays visible (legend + gate row) and only the
   *  rows collapse, right under the gate. */
  const buildFieldset = (category, prefs, gate) => {
    const fieldset = document.createElement('fieldset');
    fieldset.innerHTML = '<legend>' + escapeHtml(category) + '</legend>';

    let rowParent = fieldset;
    if (gate) {
      // Gate row + wink live inside the fieldset, after the legend, so a
      // dare category looks like every other one - only its content is
      // hidden. The locked ↔ revealed label swap is pure CSS via :has.
      const label = document.createElement('label');
      label.className = 'dare';
      label.innerHTML =
        '<input type="checkbox" class="dare-toggle"> ' +
        '<span class="dare-locked">' + escapeHtml(gate.locked) + '</span>' +
        '<span class="dare-revealed">' + escapeHtml(gate.revealed) + '</span>';
      fieldset.appendChild(label);

      // The wink: a one-liner shown while the gate is open (CSS-only).
      const wink = document.createElement('span');
      wink.className = 'dare-wink badge curious';
      wink.textContent = "+1 bravery";
      fieldset.appendChild(wink);

      const reveal = document.createElement('div');
      reveal.className = 'dare-reveal';
      const inner = document.createElement('div');
      inner.className = 'dare-reveal-inner';
      reveal.appendChild(inner);
      fieldset.appendChild(reveal);
      rowParent = inner;
    }

    for (const p of prefs) {
      const row = document.createElement('div');
      row.className = 'pref-row';
      if (compClass.has(p.id)) {
        row.classList.add('pref-row--complementary-' + compClass.get(p.id));
      }

      const label = document.createElement('label');
      label.className = 'pref';
      label.innerHTML =
        '<input type="checkbox" value="' + escapeHtml(p.id) + '"> ' +
        '<span class="sparkles"></span><span class="text">' + escapeHtml(p.label) + '</span>';

      // "Curious to try" / "FUCK YEAH!" - revealed only after the
      // preference is checked; two intensities of the same yes, so
      // mutually exclusive with each other.
      const curious = document.createElement('label');
      curious.className = 'curious hidden not-selected';
      curious.dataset.curiousFor = p.id;
      curious.innerHTML =
        '<input type="checkbox"> ' +
        '<span>Curious to try</span>';

      const yeah = document.createElement('label');
      yeah.className = 'yeah hidden not-selected';
      yeah.dataset.yeahFor = p.id;
      yeah.innerHTML =
        '<input type="checkbox"> ' +
        '<span>FUCK YEAH!</span>';

      // "Not for me!" - a hard no, exclusive with the pick and with both
      // yes-flavors. Revealed with the other flags once the row is picked;
      // a CHECKED no keeps itself visible (it holds the row's state) even
      // though the pick is off.
      const no = document.createElement('label');
      no.className = 'no hidden not-selected';
      no.dataset.noFor = p.id;
      no.innerHTML =
        '<input type="checkbox"> ' +
        '<span>Not for me</span>';

      // The three flag chips, grouped so CSS can lay them out as one unit.
      const flags = document.createElement('div');
      flags.className = 'pref-flags';

      const main = label.querySelector('input');
      const curiousInput = curious.querySelector('input');
      const yeahInput = yeah.querySelector('input');
      const noInput = no.querySelector('input');

      const hideYesFlags = () => {
        curiousInput.checked = false;
        yeahInput.checked = false;
        curious.classList.add('hidden');
        yeah.classList.add('hidden');
      };

      // While all three flag labels are hidden, the wrapper carries
      // .hidden so CSS can hide the empty flag box.
      const syncFlagsHidden = () =>
        flags.classList.toggle(
          'hidden',
          curious.classList.contains('hidden') &&
            yeah.classList.contains('hidden') &&
            no.classList.contains('hidden')
        );

      // Reflect each flag's checkbox state on its label so CSS can style
      // selected chips. Any handler that changes a checked state (including
      // programmatically, which doesn't fire change events) re-syncs.
      const syncSelection = () => {
        for (const [input, el] of [
          [curiousInput, curious],
          [yeahInput, yeah],
          [noInput, no],
        ]) {
          el.classList.toggle('is-selected', input.checked);
          el.classList.toggle('not-selected', !input.checked);
        }
      };

      main.addEventListener('change', () => {
        if (main.checked) {
          noInput.checked = false;
          curious.classList.remove('hidden');
          yeah.classList.remove('hidden');
          no.classList.remove('hidden');
        } else {
          hideYesFlags();
          if (!noInput.checked) no.classList.add('hidden');
        }
        syncFlagsHidden();
        syncSelection();
      });
      noInput.addEventListener('change', () => {
        if (noInput.checked) {
          main.checked = false;
          hideYesFlags();
        } else {
          // The pick is off here (a checked no always implies it), so the
          // row returns to its blank state.
          no.classList.add('hidden');
        }
        syncFlagsHidden();
        syncSelection();
      });
      curiousInput.addEventListener('change', () => {
        if (curiousInput.checked) yeahInput.checked = false;
        syncSelection();
      });
      yeahInput.addEventListener('change', () => {
        if (yeahInput.checked) curiousInput.checked = false;
        syncSelection();
      });

      // Rows start blank, so the flag box starts hidden too.
      syncFlagsHidden();

      row.appendChild(label);
      flags.appendChild(yeah);
      flags.appendChild(curious);
      flags.appendChild(no);
      row.appendChild(flags);
      rowParent.appendChild(row);
    }
    return fieldset;
  };

  form.innerHTML = '';
  const dareCategories = new Set(state.dareGates.map((g) => g.category));
  for (const [category, prefs] of groups) {
    if (dareCategories.has(category)) continue;
    form.appendChild(buildFieldset(category, prefs));
  }

  // Dare gates: each category renders as a normal fieldset (legend
  // always visible) with a gate row under the legend; only the rows
  // collapse behind the gate. Rendered after the regular categories, so
  // both gates sit at the end of the form - just above "Spill my
  // secrets". Display-only: hiding never clears picks, and form.reset()
  // re-locks by unchecking the toggles.
  for (const gate of state.dareGates) {
    const prefs = groups.get(gate.category);
    if (!prefs) continue;

    const group = document.createElement('div');
    group.className = 'dare-group';
    group.appendChild(buildFieldset(gate.category, prefs, gate));
    form.appendChild(group);
  }
}

/** @returns {Array<{id: string, flag: 'curious'|'yeah'|null}>} */
function collectSelection(formId) {
  const form = document.getElementById(formId);
  const selections = [];
  for (const main of form.querySelectorAll('label.pref input')) {
    if (!main.checked) continue;
    const curiousBox = form.querySelector(
      'label.curious[data-curious-for="' + main.value + '"] input'
    );
    const yeahBox = form.querySelector(
      'label.yeah[data-yeah-for="' + main.value + '"] input'
    );
    selections.push({
      id: main.value,
      flag: yeahBox && yeahBox.checked
        ? 'yeah'
        : curiousBox && curiousBox.checked ? 'curious' : null,
    });
  }
  return selections;
}

/** @returns {string[]} The "Not for me!" ids - independent of the picks. */
function collectNos(formId) {
  const form = document.getElementById(formId);
  const nos = [];
  for (const box of form.querySelectorAll('label.no input')) {
    if (box.checked) nos.push(box.closest('label.no').dataset.noFor);
  }
  return nos;
}

/** Read the optional player-name input. Empty -> null. */
function readName(inputId) {
  const input = document.getElementById(inputId);
  const name = input ? input.value.trim() : '';
  return name === '' ? null : name;
}

function resetForms() {
  for (const [formId, nameInputId, spillId, honorId] of [
    ['user1-form', 'user1-name', 'user1-spill', 'user1-honor'],
    ['user2-form', 'user2-name', 'user2-spill', 'user2-honor'],
  ]) {
    const form = document.getElementById(formId);
    form.reset();
    // The name input, spill toggle and honor checkbox live outside the
    // forms, so clear them explicitly.
    document.getElementById(nameInputId).value = '';
    document.getElementById(spillId).checked = false;
    // Re-arm the honor gate for the next round.
    document.getElementById(honorId).checked = false;
    // form.reset() leaves revealed flag rows visible - hide them again.
    // (A checked "Not for me!" also implies its row was revealed.)
    form.querySelectorAll('label.curious, label.yeah, label.no').forEach((el) => {
      el.classList.add('hidden');
      el.classList.remove('is-selected');
      el.classList.add('not-selected');
    });
    // Every flag box is empty again, so hide them too.
    form.querySelectorAll('.pref-flags').forEach((el) => {
      el.classList.add('hidden');
    });
  }
}

function renderResults(matches, user1, user2) {
  const list = document.getElementById('match-list');
  const summary = document.getElementById('match-summary');
  const verdict = document.getElementById('compat-verdict');
  const challengeCard = document.getElementById('challenge-card');
  const challengeBtn = document.getElementById('btn-challenge');
  list.innerHTML = '';
  // Fresh round: verdict + card hidden; each outcome below sets its state.
  verdict.classList.add('hidden');
  challengeCard.classList.add('hidden');

  const sel1 = new Map(user1.selections.map((s) => [s.id, s]));
  const sel2 = new Map(user2.selections.map((s) => [s.id, s]));
  const name1 = user1.name || 'Player 1';
  const name2 = user2.name || 'Player 2';

  // Spilled secrets: for each player who opted in, every flagged
  // ("curious to try" / "FUCK YEAH!") pick that did NOT produce a match
  // becomes its own row in the list.
  const matchedIds = new Set();
  for (const m of matches) for (const p of m.preferences) matchedIds.add(p.id);
  const spills = [];
  for (const [user, name, player] of [
    [user1, name1, 'player1'],
    [user2, name2, 'player2'],
  ]) {
    if (!user.spill) continue;
    for (const s of user.selections) {
      if (!s.flag || matchedIds.has(s.id)) continue;
      const pref = state.byId.get(s.id);
      if (!pref) continue;
      spills.push({ pref, name, player, flag: s.flag });
    }
  }

  // "Not for me" rows: a hard no on a preference the partner DID pick.
  // One-sided plain picks stay invisible, so a no only surfaces when it
  // actually addresses the other player's pick. A no on the opposite side
  // of a matched pair (e.g. "no to giving" while the pair matched on
  // "getting") gets its own row here - the match stands, the boundary
  // still gets a visible response. A no on a spilled secret already shows
  // as the "passed" badge on the spill row, so spill ids are excluded.
  const spillIds = new Set(spills.map((sp) => sp.pref.id));
  const noRows = [];
  for (const [user, partner, name, player] of [
    [user1, user2, name1, 'player1'],
    [user2, user1, name2, 'player2'],
  ]) {
    for (const id of user.nos || []) {
      if (!partner.selections.some((s) => s.id === id)) continue;
      if (spillIds.has(id)) continue;
      const pref = state.byId.get(id);
      if (pref) noRows.push({ pref, name, player });
    }
  }

  if (matches.length === 0 && spills.length === 0 && noRows.length === 0) {
    summary.textContent = 'Zero matches.';
    // Same verdict box as every other results screen - the zero case
    // just gets its own two-liner.
    verdict.textContent = 'Surprisingly different tastes. At least you both showed up.';
    const psLine = document.createElement('span');
    psLine.className = 'verdict-ps';
    psLine.textContent = 'P.S. - Next round, spill your flagged picks - a fine conversation starter.';
    verdict.appendChild(psLine);
    verdict.classList.remove('hidden');
    challengeBtn.disabled = true;
    state.challengePool = [];
    return;
  }

  // Every row in the list: real matches first, spilled secrets then,
  // "Not for me" rows last.
  const rows = [
    ...matches.map((m) => ({ kind: 'match', m })),
    ...spills.map((sp) => ({ kind: 'spill', ...sp })),
    ...noRows.map((nr) => ({ kind: 'no', ...nr })),
  ];

  // Grouped by category (config order); within a category: exact matches
  // first, complementary pairs after, give & take, spilled secrets,
  // then "Not for me" rows.
  const rank = { standard: 0, complementary: 1, 'give-take': 2, spill: 3, no: 4 };
  const categoryOf = (r) =>
    (r.kind === 'match' ? r.m.preferences[0] : r.pref).category || 'General';
  const rankOf = (r) => (r.kind === 'match' ? rank[r.m.type] : rank[r.kind]);

  // Category order follows the config; falls back to first-seen order.
  const configCats = [];
  for (const p of state.byId.values()) {
    const cat = p.category || 'General';
    if (!configCats.includes(cat)) configCats.push(cat);
  }
  if (configCats.length === 0) {
    for (const r of rows) {
      const cat = categoryOf(r);
      if (!configCats.includes(cat)) configCats.push(cat);
    }
  }
  const ordered = configCats
    .filter((cat) => rows.some((r) => categoryOf(r) === cat))
    .flatMap((cat) =>
      rows.filter((r) => categoryOf(r) === cat)
          .sort((a, b) => rankOf(a) - rankOf(b))
    );

  // Each category gets its own header + <ul> (see .match-group).
  let lastCat = null;
  let group = null;

  // Flag badge per player. For complementary and give-take matches each
  // player's flag belongs to their own side(s) of the pair; give-take
  // counts if either of a player's sides is flagged.
  const flagOf = (m, sel, side) => {
    if (m.type === 'give-take') {
      for (const p of m.preferences) {
        const s = sel.get(p.id);
        if (s && s.flag) return s.flag;
      }
      return null;
    }
    // Complementary: side 0 is player 1's pick, side 1 player 2's.
    const standard = m.type === 'standard';
    const s = sel.get(standard ? m.preferences[0].id : m.preferences[side].id);
    return s && s.flag ? s.flag : null;
  };

  const counts = { standard: 0, complementary: 0, 'give-take': 0 };
  for (const m of matches) counts[m.type]++;

  // "N matches - [X exact], [Y complementary], [Z Give & take]" - the
  // breakdown reuses the row badges. Omitted only when every match is
  // "exact" ("10 matches" already says that); a lone complementary or
  // Give & take match isn't self-evident, so it keeps its badge.
  const badgeDefs = [
    [counts.standard, 'both-chose', ' exact'],
    [counts.complementary, 'complementary', ' complementary'],
    [counts['give-take'], 'give-take', ' Give & take'],
  ].filter(([n]) => n > 0);

  // Spill counts: "{name} spilled N secrets" for each player who spilled.
  const spillCounts = [
    [name1, spills.filter((s) => s.player === 'player1').length],
    [name2, spills.filter((s) => s.player === 'player2').length],
  ].filter(([, n]) => n > 0);

  // "HOT MATCH" count: matches where both players flagged F*CK YEAH! -
  // the same rule as the match--yeah class on the rows.
  const hotCount = matches.filter(
    (m) => flagOf(m, sel1, 0) === 'yeah' && flagOf(m, sel2, 1) === 'yeah'
  ).length;

  // All summary badges in order: hot match count, match-type badges,
  // then spill counts.
  // The breakdown is omitted only when every match is "exact" (an
  // "N matches - N exact" tail would just repeat the count); a lone
  // complementary or Give & take match gets its badge too.
  const showBreakdown =
    badgeDefs.length > 1 ||
    (badgeDefs.length === 1 && badgeDefs[0][1] !== 'both-chose');

  const badges = [];
  if (hotCount > 0) {
    badges.push(() => {
      const badge = document.createElement('span');
      badge.className = 'badge yeah';
      badge.textContent =
        '❤️‍🔥 ' + hotCount + (hotCount === 1 ? ' HOT MATCH' : ' HOT MATCHES');
      return badge;
    });
  }
  if (showBreakdown) {
    for (const [n, cls, suffix] of badgeDefs) {
      badges.push(() => {
        const badge = document.createElement('span');
        badge.className = 'badge ' + cls;
        badge.textContent = n + suffix;
        return badge;
      });
    }
  }
  for (const [name, n] of spillCounts) {
    badges.push(() => {
      const badge = document.createElement('span');
      // Curious-tag structure (icon + text): the ≤767px rule hides the
      // labels of plain badges, so without this it'd be an empty pill.
      badge.className = 'badge spilled curious';
      badge.innerHTML =
        '<span>🔥</span> ' + escapeHtml(name) +
        ' spilled ' + n + (n === 1 ? ' secret' : ' secrets');
      return badge;
    });
  }

  if (matches.length > 0) {
    summary.textContent =
      matches.length + (matches.length === 1 ? ' match' : ' matches') +
      (badges.length > 0 ? ' - ' : '');
  } else {
    // "Zero matches - …" when badges follow, otherwise the period.
    summary.textContent = 'Zero matches' + (badges.length > 0 ? ' - ' : '.');
  }
  badges.forEach((build, i) => {
    if (i > 0) summary.appendChild(document.createTextNode(', '));
    summary.appendChild(build());
  });

  // Compatibility verdict: share of the union of both lists that matched.
  // Two lines - the stat with a short punch, then a randomized P.S. so a
  // second reveal with the same lists isn't a repeat performance.
  const union = new Set([
    ...user1.selections.map((s) => s.id),
    ...user2.selections.map((s) => s.id),
  ]);
  const pct = Math.round((matchedIds.size / union.size) * 100);
  const rest = 100 - pct;
  // Tiers: [min pct, line-one tail, P.S. variants]. "rest" is the
  // unshared share, interpolated into the P.S. lines.
  const tiers = [
    [100, 'every single one. Nothing left to negotiate - only to schedule.', [
      'Nobody left anything hidden. Bold. Efficient. We respect it.',
      'A perfect score. The app is legally required to be proud.',
      'Statistically, you two are one person with two accounts.',
    ]],
    [75, 'that’s the percentage where eye contact in public stops being a coincidence.', [
      `The other ${rest}% is where the plot twist lives.`,
      'Deadly enough to be a problem. Keep going.',
      `The other ${rest}%? Classified. Next round, maybe.`,
    ]],
    [50, 'at least half. The rest is the dare.', [
      `The other ${rest}% is the homework.`,
      'Good stories start on solid ground.',
      'Enough to be dangerous. Enough to be interesting.',
    ]],
    [25, 'a fine foundation for a very long, interesting argument.', [
      'Different, apparently. That’s a feature, not a bug.',
      `The ${rest}% gap is where the banter lives.`,
      'Low overlap, high stakes. It works in your favor.',
    ]],
    [0, 'you clearly went to different lives. Good taste in games, apparently shared.', [
      'Next round, spill your flagged picks - curiosity compounds.',
      'The unshared part isn’t a problem. It’s a to-do list.',
      `The ${rest}% gap is not a problem. It’s a playlist.`,
    ]],
  ];
  const tier = tiers.find(([min]) => pct >= min);
  const ps = tier[2][Math.floor(Math.random() * tier[2].length)];
  verdict.textContent = 'You share ' + pct + '% of your secrets - ' + tier[1];
  const psLine = document.createElement('span');
  psLine.className = 'verdict-ps';
  psLine.textContent = 'P.S. - ' + ps;
  verdict.appendChild(psLine);
  verdict.classList.remove('hidden');

  // Challenge pool: one entry per rendered row (matches + spilled secrets).
  const challengePool = [];
  state.challengePool = challengePool;
  challengeBtn.disabled = false;

  for (const r of ordered) {
    const cat = categoryOf(r);
    if (cat !== lastCat) {
      // New category: header + its own <ul>.
      const header = document.createElement('h3');
      header.className = 'match-category';
      header.textContent = cat;
      list.appendChild(header);

      group = document.createElement('ul');
      group.className = 'match-group';
      list.appendChild(group);
      lastCat = cat;
    }

    const li = document.createElement('li');
    li.className = 'match';

    if (r.kind === 'spill') {
      // Spilled secret: the label + a badge naming the player who shared it.
      li.classList.add('match--spill');
      // The partner's hard no on this secret - softened to a "pass". A
      // passed-on secret is not a challenge, so it stays out of the pool.
      const other = r.player === 'player1' ? user2 : user1;
      const otherName = r.player === 'player1' ? name2 : name1;
      const passed = (other.nos || []).includes(r.pref.id);
      if (!passed) challengePool.push(r.name + ' tries ' + r.pref.label);
      const head = document.createElement('div');
      head.className = 'match-head';
      const text = document.createElement('span');
      text.className = 'match-text';
      text.textContent = r.pref.label;
      const badge = document.createElement('span');
      badge.className = 'badge spilled';
      // Static structure + escaped name - safe for innerHTML.
      badge.innerHTML =
        '<span class="arrow">🔥</span> <span>' +
        escapeHtml(r.name) + '&rsquo;s secret</span>';
      head.appendChild(text);
      head.appendChild(badge);
      // A "FUCK YEAH!" spill keeps the secret badge; the yeah rides along
      // as an extra badge.
      if (r.flag === 'yeah') {
        const yeah = document.createElement('span');
        yeah.className = 'badge yeah';
        yeah.innerHTML = '<span class="arrow">❤️‍🔥</span> <span>FUCK YEAH!</span>';
        head.appendChild(yeah);
      }
      if (passed) {
        const refused = document.createElement('span');
        refused.className = 'badge refused';
        refused.innerHTML =
          '<span class="arrow">🚫</span> <span>' +
          escapeHtml(otherName) + ' passed</span>';
        head.appendChild(refused);
      }
      li.appendChild(head);
      group.appendChild(li);
      continue;
    }

    if (r.kind === 'no') {
      // "Not for me" on a preference the partner picked. Never a challenge,
      // so it stays out of the pool.
      li.classList.add('match--no');
      const head = document.createElement('div');
      head.className = 'match-head';
      const text = document.createElement('span');
      text.className = 'match-text';
      text.textContent = r.pref.label;
      const badge = document.createElement('span');
      badge.className = 'badge no';
      // Static structure + escaped name - safe for innerHTML.
      badge.innerHTML =
        '<span class="arrow">🚫</span> <span>' +
        escapeHtml(r.name) + ': Not for me</span>';
      head.appendChild(text);
      head.appendChild(badge);
      li.appendChild(head);
      group.appendChild(li);
      continue;
    }

    const m = r.m;
    const standard = m.type === 'standard';
    // Same modifier the row badge uses (standard is called "both-chose"
    // there), so every .match carries its type as a class.
    li.classList.add('match--' + (standard ? 'both-chose' : m.type));
    challengePool.push(
      standard
        ? m.preferences[0].label
        : m.preferences[0].label + ' + ' + m.preferences[1].label
    );

    // Head row: badge + the match text.
    const head = document.createElement('div');
    head.className = 'match-head';

    const badgeKind = {
      standard: { className: 'both-chose', label: 'Both chose' },
      complementary: { className: 'complementary', label: 'Complementary' },
      'give-take': { className: 'give-take', label: 'Give &amp; take' },
    }[m.type];

    const badge = document.createElement('span');
    badge.className = 'badge ' + badgeKind.className;
    // Static markup (arrow icon + label) - no user data, so innerHTML is safe.
    if (badgeKind.className === 'give-take') {
      badge.innerHTML =
        '<span class="arrow">&#8635; &#8634;</span> <span>' + badgeKind.label + '</span>';

    } else {
      badge.innerHTML =
        '<span class="arrow">&#8596;</span> <span>' + badgeKind.label + '</span>';

    }

    const text = document.createElement('span');
    text.className = 'match-text';
    if (standard) {
      text.textContent = m.preferences[0].label;
    }

    if (standard) {
      head.appendChild(text);
      head.appendChild(badge);
      head.appendChild(text.cloneNode(true));

    } else {
      const player1 = document.createElement('span');
      player1.className = 'match-text';
      const player2 = document.createElement('span');
      player2.className = 'match-text';
      player1.textContent = m.preferences[0].label;
      player2.textContent = m.preferences[1].label;

      head.appendChild(player1);
      head.appendChild(badge);
      head.appendChild(player2);

    }
    li.appendChild(head);

    const flagged = [];
    const flag1 = flagOf(m, sel1, 0);
    const flag2 = flagOf(m, sel2, 1);
    if (flag1) flagged.push({ flag: flag1, name: name1, player: 'player1' });
    if (flag2) flagged.push({ flag: flag2, name: name2, player: 'player2' });
    // Both players flagged this match "FUCK YEAH!" - added on top of the
    // type class (match--both-chose / -complementary / -give-take), never
    // replacing it. Mirrors the badges: only yeah+yeah qualifies.
    if (flag1 === 'yeah' && flag2 === 'yeah') li.classList.add('match--yeah');
    // Hard nos never ride a match row: a no is exclusive with a pick, so
    // it can only land on the partner's side of a pair - which doesn't
    // address this match (it'd read as the player contradicting their
    // own flagged side). Those nos get their own "Not for me" rows instead.

    if (flagged.length > 0) {
      const tagRow = document.createElement('div');
      tagRow.className = 'match-tags';
      for (const f of flagged) {
        const tag = document.createElement('span');
        // Name is user input - escape it before interpolating into innerHTML.
        if (f.flag === 'curious') {
          tag.className = 'badge curious ' + f.player;
          tag.innerHTML = '<span class="arrow">🔥</span> ' + escapeHtml(f.name) + ' is curious to try';
        } else {
          tag.className = 'badge yeah ' + f.player;
          tag.innerHTML = '<span class="arrow">❤️‍🔥</span> ' + escapeHtml(f.name) + ': FUCK YEAH!';
        }
        tagRow.appendChild(tag);
      }
      li.appendChild(tagRow);
    }

    group.appendChild(li);
  }
}

/* ------------------------------------------------------------
 * Wiring
 * ------------------------------------------------------------ */

function wireUp() {
  // User 1: pick preferences, then "I'm in" -> waiting state.
  document.getElementById('user1-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user1 = {
      name: readName('user1-name'),
      spill: document.getElementById('user1-spill').checked,
      selections: collectSelection('user1-form'),
      nos: collectNos('user1-form'),
    };
    showScreen('waiting');
  });

  // Waiting: User 2 joins via "Continue".
  document.getElementById('btn-continue').addEventListener('click', () => {
    showScreen('user2');
  });

  // User 2: pick preferences, then "See what we've got" -> compute + show results.
  document.getElementById('user2-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user2 = {
      name: readName('user2-name'),
      spill: document.getElementById('user2-spill').checked,
      selections: collectSelection('user2-form'),
      nos: collectNos('user2-form'),
    };
    renderResults(
      computeMatches(
        state.user1.selections.map((s) => s.id),
        state.user2.selections.map((s) => s.id),
        state.byId
      ),
      state.user1,
      state.user2
    );
    showScreen('results');
    // Results replace the long form below the fold - jump back to the top.
    window.scrollTo(0, 0);
  });

  // Results: start over.
  document.getElementById('btn-restart').addEventListener('click', () => {
    state.user1 = null;
    state.user2 = null;
    resetForms();
    showScreen('user1');
    window.scrollTo(0, 0);
  });

  // Results: random challenge from this round's rows.
  document.getElementById('btn-challenge').addEventListener('click', () => {
    const pool = state.challengePool;
    if (pool.length === 0) return;
    const text = pool[Math.floor(Math.random() * pool.length)];
    const card = document.getElementById('challenge-card');
    card.querySelector('.challenge-text').textContent = text + ' - no excuses.';
    card.classList.remove('hidden');
  });

  // Easter egg
  const heart = document.querySelector('.sld');
  let heartTaps = 0;
  heart.addEventListener('click', () => {
    if (++heartTaps % 7 !== 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('span');
      s.className = 'sld-sparkle';
      s.textContent = '✨';
      const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.5;
      const dist = 22 + Math.random() * 47;
      s.style.setProperty('--tx', Math.cos(angle) * dist + 'px');
      s.style.setProperty('--ty', Math.sin(angle) * dist + 'px');
      s.style.animationDelay = Math.random() * 150 + 'ms';
      s.addEventListener('animationend', () => s.remove());
      heart.appendChild(s);
    }
  });
}

function init() {
  // Footer year - set on boot so it never goes stale.
  document.getElementById('year').textContent = new Date().getFullYear();

  // Footer version - read from sw.js so the number lives in one
  // place; the static "Changelog" link stays when it can't be read
  // (e.g. file:// dev).
  fetch('sw.js')
    .then((r) => (r.ok ? r.text() : Promise.reject()))
    .then((t) => {
      const m = t.match(/CACHE_VERSION\s*=\s*'([^']+)'/);
      if (m) document.querySelector('#version a').textContent = m[1];
    })
    .catch(() => {});

  // Content gate: confirm everyone at the device is of age before the
  // app unlocks. "Not of age" exits to the footer's site link.
  if (CONTENT_GATE) {
    const gate = document.getElementById('content-gate');
    gate.classList.remove('hidden');
    const gateYes = document.getElementById('btn-gate-yes');
    gateYes.addEventListener('click', () => gate.classList.add('hidden'));
    document.getElementById('btn-gate-no').addEventListener('click', () => {
      window.location.replace('https://spaceplace.nasa.gov/menu/play/games/');
    });
    gateYes.focus();
  }

  loadConfig()
    .then(({ config, byId }) => {
      state.byId = byId;
      state.dareGates = Array.isArray(config.dareGates) ? config.dareGates : [];
      renderPreferenceForm('user1-form');
      renderPreferenceForm('user2-form');
      wireUp();
      showScreen('user1');
    })
    .catch((err) => {
      const el = document.getElementById('load-error');
      el.textContent =
        'Could not load preferences: ' + err.message +
        '. Serve this folder over HTTP (e.g. `python3 -m http.server`) and reload.';
      el.classList.remove('hidden');
    });
}

/* Boot in the browser; expose pure logic for Node-based tests. */
if (typeof document !== 'undefined') {
  init();
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { computeMatches, isComplementaryPair };
}

/* ============================================================
 * Preference Match — two-user matching POC
 * Plain HTML + vanilla JS. No frameworks, no build step.
 *
 * All preference options and their complementary pairings live
 * in preferences.json. Edit that file to change what is asked;
 * nothing in this file needs to change.
 * ============================================================ */

/* ------------------------------------------------------------
 * Matching logic — pure functions, no DOM access, so the same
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
 * @returns {Array<{type: 'standard'|'complementary', preferences: object[]}>}
 *   - standard:      both users picked the same preference
 *   - complementary: the users picked a configured opposite pair
 */
function computeMatches(user1Ids, user2Ids, byId) {
  const user2Set = new Set(user2Ids);
  const matches = [];
  const seenPairs = new Set(); // dedupes pairs declared in both directions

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
      if (pref2 && isComplementaryPair(pref, pref2)) {
        matches.push({
          type: 'complementary',
          preferences: [pref, pref2],
        });
      }
    }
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

// Each player: { name: string|null, selections: [{ id, curious }] }
const state = { byId: new Map(), user1: null, user2: null };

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

  form.innerHTML = '';
  for (const [category, prefs] of groups) {
    const fieldset = document.createElement('fieldset');
    fieldset.innerHTML = '<legend>' + escapeHtml(category) + '</legend>';
    for (const p of prefs) {
      const row = document.createElement('div');
      row.className = 'pref-row';

      const label = document.createElement('label');
      label.className = 'pref';
      label.innerHTML =
        '<input type="checkbox" value="' + escapeHtml(p.id) + '"> ' +
        '<span class="sparkles"></span><span class="text">' + escapeHtml(p.label) + '</span>';

      // "Curious to try" — revealed only after the preference is checked.
      const curious = document.createElement('label');
      curious.className = 'curious hidden';
      curious.dataset.curiousFor = p.id;
      curious.innerHTML =
        '<input type="checkbox"> ' +
        '<span>Curious to try</span>';

      const main = label.querySelector('input');
      main.addEventListener('change', () => {
        curious.classList.toggle('hidden', !main.checked);
        if (!main.checked) {
          curious.querySelector('input').checked = false;
        }
      });

      row.appendChild(label);
      row.appendChild(curious);
      fieldset.appendChild(row);
    }
    form.appendChild(fieldset);
  }
}

/** @returns {Array<{id: string, curious: boolean}>} */
function collectSelection(formId) {
  const form = document.getElementById(formId);
  const selections = [];
  for (const main of form.querySelectorAll('label.pref input')) {
    if (!main.checked) continue;
    const curiousBox = form.querySelector(
      'label.curious[data-curious-for="' + main.value + '"] input'
    );
    selections.push({
      id: main.value,
      curious: !!(curiousBox && curiousBox.checked),
    });
  }
  return selections;
}

/** Read the optional player-name input. Empty -> null. */
function readName(inputId) {
  const input = document.getElementById(inputId);
  const name = input ? input.value.trim() : '';
  return name === '' ? null : name;
}

function resetForms() {
  for (const [formId, nameInputId] of [
    ['user1-form', 'user1-name'],
    ['user2-form', 'user2-name'],
  ]) {
    const form = document.getElementById(formId);
    form.reset();
    // The name inputs live outside the forms, so clear them explicitly.
    document.getElementById(nameInputId).value = '';
    // form.reset() leaves revealed "curious" rows visible — hide them again.
    form.querySelectorAll('label.curious').forEach((el) => {
      el.classList.add('hidden');
    });
  }
}

function renderResults(matches, user1, user2) {
  const list = document.getElementById('match-list');
  const summary = document.getElementById('match-summary');
  list.innerHTML = '';

  const sel1 = new Map(user1.selections.map((s) => [s.id, s]));
  const sel2 = new Map(user2.selections.map((s) => [s.id, s]));
  const name1 = user1.name || 'Player 1';
  const name2 = user2.name || 'Player 2';

  if (matches.length === 0) {
    summary.textContent = 'No matches this time.';
    const li = document.createElement('li');
    li.className = 'no-matches';
    li.textContent = 'Nothing in common. Try again!';
    list.appendChild(li);
    return;
  }

  // Exact matches first, complementary pairs after.
  const ordered = [...matches].sort(
    (a, b) => (a.type === 'standard' ? 0 : 1) - (b.type === 'standard' ? 0 : 1)
  );

  const exactCount = matches.filter((m) => m.type === 'standard').length;
  const compCount = matches.length - exactCount;
  summary.textContent =
    matches.length + (matches.length === 1 ? ' match' : ' matches') +
    (compCount > 0
      ? ' — ' + exactCount + ' exact, ' + compCount + ' complementary'
      : '');

  for (const m of ordered) {
    const standard = m.type === 'standard';
    const li = document.createElement('li');
    li.className = 'match';

    // Head row: badge + the match text.
    const head = document.createElement('div');
    head.className = 'match-head';

    const badge = document.createElement('span');
    badge.className = 'badge ' + (standard ? 'both-chose' : 'complementary');
    // Static markup (arrow icon + label) — no user data, so innerHTML is safe.
    badge.innerHTML =
      '<span class="arrow">&#8596;</span> <span>' +
      (standard ? 'Both chose' : 'Complementary') +
      '</span>';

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

    // "Curious to try" badge per player. For complementary matches each
    // player's flag belongs to their own side of the pair.
    const s1 = sel1.get(m.preferences[0].id);
    const s2 = sel2.get(standard ? m.preferences[0].id : m.preferences[1].id);
    const curious = [];
    if (s1 && s1.curious) curious.push({ name: name1, player: 'player1' });
    if (s2 && s2.curious) curious.push({ name: name2, player: 'player2' });
    if (curious.length > 0) {
      const tagRow = document.createElement('div');
      tagRow.className = 'match-tags';
      for (const c of curious) {
        const tag = document.createElement('span');
        tag.className = 'badge curious ' + c.player;
        // Name is user input — escape it before interpolating into innerHTML.
        tag.innerHTML = '<span>🔥</span> ' + escapeHtml(c.name) + ' is curious to try';
        tagRow.appendChild(tag);
      }
      li.appendChild(tagRow);
    }

    list.appendChild(li);
  }
}

/* ------------------------------------------------------------
 * Wiring
 * ------------------------------------------------------------ */

function wireUp() {
  // User 1: pick preferences, then "Next" -> waiting state.
  document.getElementById('user1-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user1 = {
      name: readName('user1-name'),
      selections: collectSelection('user1-form'),
    };
    showScreen('waiting');
  });

  // Waiting: User 2 joins via "Continue".
  document.getElementById('btn-continue').addEventListener('click', () => {
    showScreen('user2');
  });

  // User 2: pick preferences, then "Finish" -> compute + show results.
  document.getElementById('user2-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user2 = {
      name: readName('user2-name'),
      selections: collectSelection('user2-form'),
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
  });

  // Results: start over.
  document.getElementById('btn-restart').addEventListener('click', () => {
    state.user1 = null;
    state.user2 = null;
    resetForms();
    showScreen('user1');
  });
}

function init() {
  loadConfig()
    .then(({ byId }) => {
      state.byId = byId;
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

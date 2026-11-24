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
      const label = document.createElement('label');
      label.className = 'pref';
      label.innerHTML =
        '<input type="checkbox" value="' + escapeHtml(p.id) + '"> ' +
        '<span>' + escapeHtml(p.label) + '</span>';
      fieldset.appendChild(label);
    }
    form.appendChild(fieldset);
  }
}

function collectSelection(formId) {
  return Array.from(
    document.querySelectorAll('#' + formId + ' input[type="checkbox"]:checked')
  ).map((cb) => cb.value);
}

function resetForms() {
  for (const formId of ['user1-form', 'user2-form']) {
    document.getElementById(formId).reset();
  }
}

function renderResults(matches) {
  const list = document.getElementById('match-list');
  const summary = document.getElementById('match-summary');
  list.innerHTML = '';

  const standardCount = matches.filter((m) => m.type === 'standard').length;
  const complementaryCount =
    matches.length - standardCount;

  if (matches.length === 0) {
    summary.textContent = 'No matches this time.';
    const li = document.createElement('li');
    li.className = 'no-matches';
    li.textContent =
      'Nothing in common — or opposites that never met. Try again!';
    list.appendChild(li);
    return;
  }

  summary.textContent =
    matches.length + (matches.length === 1 ? ' match' : ' matches') +
    ' — ' + standardCount + ' standard, ' +
    complementaryCount + ' complementary';

  for (const m of matches) {
    const li = document.createElement('li');
    li.className = 'match ' + m.type;

    const badge = document.createElement('span');
    badge.className = 'badge ' + m.type;
    badge.textContent = m.type === 'standard' ? 'Standard' : 'Complementary';

    const text = document.createElement('span');
    text.className = 'match-text';
    text.innerHTML = m.type === 'standard'
      ? 'Both chose: ' + escapeHtml(m.preferences[0].label)
      : escapeHtml(m.preferences[0].label) +
        ' <span class="arrow">&#8596;</span> ' +
        escapeHtml(m.preferences[1].label);

    li.appendChild(badge);
    li.appendChild(text);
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
    state.user1 = collectSelection('user1-form');
    showScreen('waiting');
  });

  // Waiting: User 2 joins via "Continue".
  document.getElementById('btn-continue').addEventListener('click', () => {
    showScreen('user2');
  });

  // User 2: pick preferences, then "Finish" -> compute + show results.
  document.getElementById('user2-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user2 = collectSelection('user2-form');
    renderResults(computeMatches(state.user1, state.user2, state.byId));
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

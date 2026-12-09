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
 * i18n
 * ------------------------------------------------------------ */

// All user-facing strings live in strings.json, keyed per locale.
// Only "en" ships for now; the { locale: {...} } shape and the en
// fallback below are what a later language plugs into.
let STRINGS = { en: {} };
const LOCALE = 'en';

/** Fills {placeholders}; unknown placeholders are left as-is. */
function interpolate(s, params) {
  if (!params) return s;
  return String(s).replace(/\{(\w+)\}/g, (m, k) =>
    k in params ? String(params[k]) : m);
}

function lookup(key) {
  return (STRINGS[LOCALE] || {})[key] || STRINGS.en[key] || key;
}

/** String key -> text with {placeholders} filled in. A missing key
 *  degrades to the key itself, so a typo is visible. */
function t(key, params) {
  return interpolate(lookup(key), params);
}

/** Array key (the verdict P.S. variants) -> one random variant,
 *  then {placeholders} filled in. */
function pickT(key, params) {
  const v = lookup(key);
  const s = Array.isArray(v) ? v[Math.floor(Math.random() * v.length)] : v;
  return interpolate(s, params);
}

/** One pass over the static markup: [data-i18n] -> textContent,
 *  [data-i18n-html] -> innerHTML (trusted strings only - no user
 *  input ever reaches these). Strings may carry small decorative
 *  fragments (<br>, <kbd>, <strong>, emoji); functional markup
 *  (badges, buttons, inputs) stays in the template. The HTML keeps
 *  the English text as the no-JS fallback. */
function applyI18n() {
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-html]')) {
    el.innerHTML = t(el.dataset.i18nHtml);
  }
}

/* Fisher-Yates: shuffle in place, return the array. */
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Draw the next challenge: pop from the shuffled queue; when the queue
 *  runs dry, re-shuffle the full pool and start a new cycle. Returns
 *  { text, queue }; null on an empty pool. No draw repeats until every
 *  row in the pool has been drawn once. */
function drawChallenge(pool, queue) {
  if (pool.length === 0) return null;
  if (queue.length === 0) queue = shuffle([...pool]);
  const text = queue.pop();
  return { text, queue };
}

/* ------------------------------------------------------------
 * Config loading
 * ------------------------------------------------------------ */

async function loadConfig() {
  const [prefRes, strRes] = await Promise.all([
    fetch('preferences.json'),
    fetch('strings.json'),
  ]);
  if (!prefRes.ok) {
    throw new Error('HTTP ' + prefRes.status + ' loading preferences.json');
  }
  if (!strRes.ok) {
    throw new Error('HTTP ' + strRes.status + ' loading strings.json');
  }
  const config = await prefRes.json();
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

  const strings = await strRes.json();
  if (!strings || typeof strings !== 'object' || !strings.en) {
    throw new Error('strings.json must be an object with an "en" block');
  }
  return { config, byId, strings };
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

/** Move focus to the top of a screen (its heading, else first control).
    Called on real transitions: when the button that led here goes
    display:none, focus would otherwise drop to <body> and keyboard /
    screen-reader users would be stranded at the top of the document. */
function focusScreen(name) {
  const screen = document.getElementById('screen-' + name);
  const target =
    screen.querySelector('h1, h2') ||
    screen.querySelector('button, input, select, a');
  if (target) target.focus();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* One template for both player screens - the two differ only in the
   player number (ids, heading, placeholder, submit label). All copy
   comes from strings.json; the badge spans inside the spill
   descriptions are UI chrome, so they're built here and slotted in as
   {curious}/{yeah} placeholders - translators only reorder tokens.
   The spill / nuclear / honor rows live OUTSIDE the form on purpose:
   they're per-player flags, not preferences, so the form's submit/
   reset must not treat them as one. The name input stays outside the
   form too: pressing Enter in a text input only submits its own form,
   so the name can't trigger an early submit. */
function renderPlayerScreen(sectionId, player) {
  const n = String(player);
  const which = player === 1 ? 'one' : 'two';
  const name = t('player.name.' + which);
  const curious =
    '<span class="badge curious spilled">' + t('form.flag.curious') + '</span>';
  const yeah =
    '<span class="badge yeah">❤️‍🔥 ' + t('form.flag.yeah') + '</span>';
  document.getElementById(sectionId).innerHTML = `
    <h2 tabindex="-1">${t('form.heading', { name })}</h2>
    <form id="user${n}-form"></form>
    <fieldset class="row row--spill">
      <legend>${t('form.spill.legend')}</legend>
      <label>
        <input id="user${n}-spill" type="checkbox">
        <span class="row__icon">🔥</span>
        <span data-state="off">${t('form.spill.off')}</span>
        <span data-state="on">${t('form.spill.on')}</span>
      </label>
      <span class="row__desc">
        <span data-state="off">${t('form.spill.descOff', { curious, yeah })}</span>
        <span data-state="on">${t('form.spill.descOn', { curious, yeah })}</span>
      </span>
    </fieldset>
    <fieldset class="row row--nuclear add-rotating-gradient add-rotating-gradient--nuclear">
      <div class="radiation-symbol"></div>
      <legend><span>${t('form.nuclear.legend')}</span></legend>
      <label>
        <input id="user${n}-nuclear" type="checkbox">
        <span class="row__icon">☢️</span>
        <span data-state="off">${t('form.nuclear.off')}</span>
        <span data-state="on">${t('form.nuclear.on')}</span>
      </label>
      <span class="row__desc">
        <span data-state="off">${t('form.nuclear.descOff')}</span>
        <span data-state="on">${t('form.nuclear.descOn')}</span>
      </span>
    </fieldset>
    <fieldset class="row row--honor">
      <legend>${t('form.honor.legend')}</legend>
      <label>
        <input id="user${n}-honor" class="honor" type="checkbox">
        <span class="row__icon">🤝</span>
        ${t('form.honor.label')}
      </label>
      <div class="row__desc">${t('form.honor.desc')}</div>
    </fieldset>
    <div class="waiting-line">${t('form.handshake')}<span class="dot">.</span><span class="dot">.</span><span class="dot">.</span></div>
    <div class="name-row">
      <label for="user${n}-name">${t('form.name.prompt')} <span class="optional">${t('form.name.optional')}</span></label>
      <input id="user${n}-name" data-player-name type="text" maxlength="40"
             placeholder="${name}" autocomplete="off">
    </div>
    <div class="actions">
      <button type="submit" form="user${n}-form" class="btn primary add-rotating-gradient">${t('form.submit.' + which)}</button>
    </div>
  `;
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
    // tabindex="-1": a focus target for section-jump (keys 1-5),
    // never reachable by Tab.
    fieldset.querySelector('legend').setAttribute('tabindex', '-1');

    let rowParent = fieldset;
    if (gate) {
      // Gate row + wink live inside the fieldset, after the legend, so a
      // dare category looks like every other one - only its content is
      // hidden. The locked ↔ revealed label swap is pure CSS via :has.
      const label = document.createElement('label');
      label.className = 'dare';
      label.innerHTML =
        '<input type="checkbox" class="dare-toggle sr-only"> ' +
        '<span class="dare-locked">' + escapeHtml(gate.locked) + '</span>' +
        '<span class="dare-revealed">' + escapeHtml(gate.revealed) + '</span>';
      fieldset.appendChild(label);

      // The wink: a one-liner shown while the gate is open (CSS-only).
      const wink = document.createElement('span');
      wink.className = 'dare-wink badge curious';
      wink.textContent = t('form.dare.bravery');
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
      curious.className = 'curious flag hidden not-selected';
      curious.dataset.curiousFor = p.id;
      curious.innerHTML =
        '<input type="checkbox" class="sr-only"> ' +
        '<span>' + t('form.flag.curious') + '</span>';

      const yeah = document.createElement('label');
      yeah.className = 'yeah flag hidden not-selected';
      yeah.dataset.yeahFor = p.id;
      yeah.innerHTML =
        '<input type="checkbox" class="sr-only"> ' +
        '<span>' + t('form.flag.yeah') + '</span>';

      // "Not for me!" - a hard no, exclusive with the pick and with both
      // yes-flavors. Revealed with the other flags once the row is picked;
      // a CHECKED no keeps itself visible (it holds the row's state) even
      // though the pick is off.
      const no = document.createElement('label');
      no.className = 'no flag hidden not-selected';
      no.dataset.noFor = p.id;
      no.innerHTML =
        '<input type="checkbox" class="sr-only"> ' +
        '<span>' + t('form.flag.no') + '</span>';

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
  for (const [formId, nameInputId, spillId, nuclearId, honorId] of [
    ['user1-form', 'user1-name', 'user1-spill', 'user1-nuclear', 'user1-honor'],
    ['user2-form', 'user2-name', 'user2-spill', 'user2-nuclear', 'user2-honor'],
  ]) {
    const form = document.getElementById(formId);
    form.reset();
    // The name input, spill toggle, nuclear toggle and honor checkbox
    // live outside the forms, so clear them explicitly.
    document.getElementById(nameInputId).value = '';
    document.getElementById(spillId).checked = false;
    document.getElementById(nuclearId).checked = false;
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

/** Easter-egg P.S. overrides. Return a P.S. body (without the "P.S. - "
 *  prefix) when one of the hidden triggers fires, else null so the caller
 *  falls through to the random tier pool. Priority: same name, then "fuck"
 *  in either name, then the small-hours window (00:00-04:59 local). */
function specialPs(name1, name2, rest) {
  const a = name1.trim().toLowerCase();
  const b = name2.trim().toLowerCase();
  if (a && a === b) {
    return t('verdict.ps.sameName', { name: name1.trim() });
  }
  if (a.includes('fuck') || b.includes('fuck')) {
    return t('verdict.ps.fuckName');
  }
  if (new Date().getHours() < 5) {
    return t('verdict.ps.midnight', { rest });
  }
  return null;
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
  const name1 = user1.name || t('player.one');
  const name2 = user2.name || t('player.two');

  // Spilled secrets: for each player who opted in, picks that did NOT
  // produce a match become their own rows in the list. "Secrets" spills
  // the flagged ones ("curious to try" / "FUCK YEAH!"); the "Nuclear
  // option" spills everything, flagged or not.
  const matchedIds = new Set();
  for (const m of matches) for (const p of m.preferences) matchedIds.add(p.id);
  const spills = [];
  for (const [user, name, player] of [
    [user1, name1, 'player1'],
    [user2, name2, 'player2'],
  ]) {
    if (!user.spill && !user.nuclear) continue;
    for (const s of user.selections) {
      if (matchedIds.has(s.id)) continue;
      if (!user.nuclear && !s.flag) continue;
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

  // The form as a fishing net: every single option checked. The round is
  // void - no percentage, no list, no dare. Detection is strict "all of
  // them" (see below), which a human can only reach with both dare gates
  // open, since gated rows can't be ticked while locked.
  const total = state.byId.size;
  const cheat1 = user1.selections.length === total;
  const cheat2 = user2.selections.length === total;
  if (cheat1 || cheat2) {
    summary.textContent = t('summary.voided');
    // The screen is shared, so the attribution is public on purpose.
    verdict.textContent = cheat1 && cheat2
      ? t('verdict.cheat.both', { n: total })
      : t('verdict.cheat.one', { name: cheat1 ? name1 : name2, n: total });
    const psLine = document.createElement('span');
    psLine.className = 'verdict-ps';
    psLine.textContent = t('verdict.psPrefix') + t('verdict.cheat.one.ps');
    verdict.appendChild(psLine);
    verdict.classList.remove('hidden');

    const line = document.createElement('p');
    line.className = 'withheld';
    line.textContent = t('list.withheld');
    list.appendChild(line);

    challengeBtn.disabled = true;
    state.challengePool = [];
    // Nothing to print: the list is withheld. Clear the sheet and hide
    // the button so a stale list can't leak into a manual print.
    document.getElementById('btn-print').classList.add('hidden');
    document.getElementById('print-sheet').innerHTML = '';
    return;
  }

  if (matches.length === 0 && spills.length === 0 && noRows.length === 0) {
    summary.textContent = t('summary.zero') + '.';
    // Same verdict box as every other results screen - the zero case
    // just gets its own two-liner.
    verdict.textContent = t('verdict.zero.main');
    const psLine = document.createElement('span');
    psLine.className = 'verdict-ps';
    // The easter-egg P.S. rides this slot too (rest = 100: nothing shared).
    psLine.textContent =
      t('verdict.psPrefix') +
      (specialPs(name1, name2, 100) || t('verdict.zero.ps'));
    verdict.appendChild(psLine);
    verdict.classList.remove('hidden');
    challengeBtn.disabled = true;
    state.challengePool = [];
    // Nothing to tick off - same as the voided case above.
    document.getElementById('btn-print').classList.add('hidden');
    document.getElementById('print-sheet').innerHTML = '';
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
    [counts.standard, 'both-chose', 'summary.exact'],
    [counts.complementary, 'complementary', 'summary.complementary'],
    [counts['give-take'], 'give-take', 'summary.giveTake'],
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
      badge.textContent = t(
        hotCount === 1 ? 'summary.hot.one' : 'summary.hot.other',
        { n: hotCount }
      );
      return badge;
    });
  }
  if (showBreakdown) {
    for (const [n, cls, key] of badgeDefs) {
      badges.push(() => {
        const badge = document.createElement('span');
        badge.className = 'badge ' + cls;
        badge.textContent = t(key, { n });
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
        '<span>🔥</span> ' +
        t(n === 1 ? 'summary.spill.one' : 'summary.spill.other', {
          name: escapeHtml(name),
          n,
        });
      return badge;
    });
  }

  if (matches.length > 0) {
    summary.textContent =
      t(matches.length === 1 ? 'summary.count.one' : 'summary.count.other',
        { n: matches.length }) +
      (badges.length > 0 ? ' - ' : '');
  } else {
    // "Zero matches - …" when badges follow, otherwise the period.
    summary.textContent = t('summary.zero') + (badges.length > 0 ? ' - ' : '.');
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
  // Tiers: [min pct, line-one tail key, P.S. variants key]. "rest" is the
  // unshared share, interpolated into the P.S. lines.
  const tiers = [
    [100, 'verdict.tier100', 'verdict.ps.tier100'],
    [80, 'verdict.tier80', 'verdict.ps.tier80'],
    [60, 'verdict.tier60', 'verdict.ps.tier60'],
    [40, 'verdict.tier40', 'verdict.ps.tier40'],
    [25, 'verdict.tier25', 'verdict.ps.tier25'],
    [10, 'verdict.tier10', 'verdict.ps.tier10'],
    [1, 'verdict.tier1', 'verdict.ps.tier1'],
    [0, 'verdict.tier0', 'verdict.ps.tier0'],
  ];
  const tier = tiers.find(([min]) => pct >= min);
  // An easter-egg P.S. (if one fired) beats the random pick.
  const ps = specialPs(name1, name2, rest) || pickT(tier[2], { rest });
  verdict.textContent = t('verdict.share', { pct, tail: t(tier[1]) });
  const psLine = document.createElement('span');
  psLine.className = 'verdict-ps';
  psLine.textContent = t('verdict.psPrefix') + ps;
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
      if (!passed) {
        challengePool.push(
          t('challenge.spill', { name: r.name, label: r.pref.label })
        );
      }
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
        t('row.secret', { name: escapeHtml(r.name) }) + '</span>';
      head.appendChild(text);
      head.appendChild(badge);
      // A "FUCK YEAH!" spill keeps the secret badge; the yeah rides along
      // as an extra badge.
      if (r.flag === 'yeah') {
        const yeah = document.createElement('span');
        yeah.className = 'badge yeah';
        yeah.innerHTML =
          '<span class="arrow">❤️‍🔥</span> <span>' +
          t('row.yeahBadge') + '</span>';
        head.appendChild(yeah);
      }
      if (passed) {
        const refused = document.createElement('span');
        refused.className = 'badge refused';
        refused.innerHTML =
          '<span class="arrow">🚫</span> <span>' +
          t('row.passed', { name: escapeHtml(otherName) }) + '</span>';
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
        t('row.notForMe', { name: escapeHtml(r.name) }) + '</span>';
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
        : t('challenge.pair', {
            a: m.preferences[0].label,
            b: m.preferences[1].label,
          })
    );

    // Head row: badge + the match text.
    const head = document.createElement('div');
    head.className = 'match-head';

    const badgeKind = {
      standard: { className: 'both-chose', key: 'row.badge.bothChose' },
      complementary: { className: 'complementary', key: 'row.badge.complementary' },
      'give-take': { className: 'give-take', key: 'row.badge.giveTake' },
    }[m.type];

    const badge = document.createElement('span');
    badge.className = 'badge ' + badgeKind.className;
    // Static markup (arrow icon + label) - no user data, so innerHTML is safe.
    if (badgeKind.className === 'give-take') {
      badge.innerHTML =
        '<span class="arrow">&#8635; &#8634;</span> <span>' +
        t(badgeKind.key) + '</span>';

    } else {
      badge.innerHTML =
        '<span class="arrow">&#8596;</span> <span>' +
        t(badgeKind.key) + '</span>';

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
          tag.innerHTML =
            '<span class="arrow">🔥</span> ' +
            t('row.tag.curious', { name: escapeHtml(f.name) });
        } else {
          tag.className = 'badge yeah ' + f.player;
          tag.innerHTML =
            '<span class="arrow">❤️‍🔥</span> ' +
            t('row.tag.yeah', { name: escapeHtml(f.name) });
        }
        tagRow.appendChild(tag);
      }
      li.appendChild(tagRow);
    }

    group.appendChild(li);
  }

  // Print sheet: the same rows as a black-and-white "to-do list" for
  // window.print() -> "Save as PDF" (styles.css @media print flips the
  // page to it). Only the normal path builds one - the voided/zero
  // branches above cleared it, so a stale list can't leak into a
  // manual print.
  const sheet = document.getElementById('print-sheet');
  document.getElementById('btn-print').classList.remove('hidden');
  sheet.innerHTML = '';
  const psTitle = document.createElement('h2');
  psTitle.className = 'ps-title';
  // Brand - deliberately not localized.
  psTitle.textContent = 'Dirty Little Todo List';
  sheet.appendChild(psTitle);
  const psSub = document.createElement('p');
  psSub.className = 'ps-sub';
  psSub.textContent = t('print.sub', {
    name1,
    name2,
    date: new Date().toLocaleDateString(undefined, {
      year: 'numeric', month: 'long', day: 'numeric',
    }),
  });
  sheet.appendChild(psSub);
  // Verdict: the stat line + the P.S., as composed on screen.
  const psVerdict = document.createElement('p');
  psVerdict.className = 'ps-verdict';
  psVerdict.textContent =
    verdict.firstChild ? verdict.firstChild.textContent : '';
  sheet.appendChild(psVerdict);
  const psPs = verdict.querySelector('.verdict-ps');
  if (psPs) {
    const psPsLine = document.createElement('p');
    psPsLine.className = 'ps-ps';
    psPsLine.textContent = psPs.textContent;
    sheet.appendChild(psPsLine);
  }
  // The to-do rows, grouped by category exactly like the screen.
  let psCat = null;
  let psList = null;
  for (const r of ordered) {
    const cat = categoryOf(r);
    if (cat !== psCat) {
      const h = document.createElement('h3');
      h.className = 'ps-cat';
      h.textContent = cat;
      sheet.appendChild(h);
      psList = document.createElement('ul');
      psList.className = 'ps-list';
      sheet.appendChild(psList);
      psCat = cat;
    }
    const li = document.createElement('li');
    if (r.kind === 'no') {
      // A boundary, not a to-do: no box, set apart in italics.
      li.className = 'ps-item ps-item--no';
      li.textContent = r.pref.label + ' — ' + t('row.notForMe', { name: r.name });
    } else {
      li.className = 'ps-item';
      const box = document.createElement('span');
      box.className = 'ps-box';
      li.appendChild(box);
      const txt = document.createElement('span');
      if (r.kind === 'match' && r.m.type === 'standard') {
        txt.textContent = r.m.preferences[0].label;
      } else if (r.kind === 'match') {
        if (r.m.type === 'give-take') {
          // Both players picked BOTH sides of the pair - no side
          // belongs to one player, so nothing to attribute.
          txt.textContent = t('print.giveTake', {
            a: r.m.preferences[0].label,
            b: r.m.preferences[1].label,
          });
        } else {
          // Complementary: the match loop iterates user 1's ids, so
          // side 0 is player 1's pick, side 1 player 2's.
          txt.textContent = t('print.pair', {
            a: r.m.preferences[0].label, p1: name1,
            b: r.m.preferences[1].label, p2: name2,
          });
        }
      } else {
        // Spilled secret: the label + who spilled it (+ the pass, if any).
        const other = r.player === 'player1' ? user2 : user1;
        const otherName = r.player === 'player1' ? name2 : name1;
        const passed = (other.nos || []).includes(r.pref.id);
        txt.textContent =
          r.pref.label + ' — ' + t('row.secret', { name: r.name }) +
          (passed ? ' (' + t('row.passed', { name: otherName }) + ')' : '');
      }
      li.appendChild(txt);
    }
    psList.appendChild(li);
  }
  const psFoot = document.createElement('p');
  psFoot.className = 'ps-foot';
  psFoot.textContent = t('print.foot');
  sheet.appendChild(psFoot);

  // Draw order: a shuffled copy of the pool, so consecutive draws don't
  // repeat a challenge until every row has been drawn; the click handler
  // re-shuffles from the full pool when the queue runs dry.
  state.challengeQueue = shuffle([...challengePool]);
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
      nuclear: document.getElementById('user1-nuclear').checked,
      selections: collectSelection('user1-form'),
      nos: collectNos('user1-form'),
    };
    showScreen('waiting');
    focusScreen('waiting');
  });

  // Waiting: User 2 joins via "Continue".
  document.getElementById('btn-continue').addEventListener('click', () => {
    showScreen('user2');
    focusScreen('user2');
  });

  // Nuclear option and Secrets are mutually exclusive: checking one
  // unchecks the other. (State logic, like the curious/yeah chips; the
  // Safe/Armed and Sealed/Spilled swaps stay CSS-only. Programmatic
  // unchecking fires no event, so there's no recursion.)
  for (const prefix of ['user1', 'user2']) {
    const spill = document.getElementById(prefix + '-spill');
    const nuclear = document.getElementById(prefix + '-nuclear');
    spill.addEventListener('change', () => {
      if (spill.checked) nuclear.checked = false;
    });
    nuclear.addEventListener('change', () => {
      if (nuclear.checked) spill.checked = false;
    });
  }

  // Section jump: keys 1-5 skip to the nth category of the visible
  // form (visual order, dare sections included). A one-off scroll +
  // focus effect; everything else about the jump stays CSS. Guarded
  // so it never fires while typing a name, behind the content gate,
  // or on a screen without a form.
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const n = Number(e.key);
    if (!Number.isInteger(n) || n < 1 || n > 5) return;
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && (active.type || 'text') === 'text') return;
    const screen = document.getElementById('screen-user1').classList.contains('hidden')
      ? document.getElementById('screen-user2')
      : document.getElementById('screen-user1');
    if (screen.classList.contains('hidden')) return;
    if (!document.getElementById('content-gate').classList.contains('hidden')) return;
    const form = document.getElementById(screen.id.replace('screen-', '') + '-form');
    const group = form.querySelectorAll('fieldset')[n - 1];
    const legend = group ? group.querySelector('legend') : null;
    if (!legend) return;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    legend.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    legend.focus({ preventScroll: true });
  });

  // User 2: pick preferences, then "See what we've got" -> compute + show results.
  document.getElementById('user2-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.user2 = {
      name: readName('user2-name'),
      spill: document.getElementById('user2-spill').checked,
      nuclear: document.getElementById('user2-nuclear').checked,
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
    focusScreen('results');
    // Results replace the long form below the fold - jump back to the top.
    window.scrollTo(0, 0);
  });

  // Results: start over. The sheet is cleared with the round, so a
  // manual print mid-new-round can't leak the last list.
  document.getElementById('btn-restart').addEventListener('click', () => {
    state.user1 = null;
    state.user2 = null;
    resetForms();
    document.getElementById('btn-print').classList.add('hidden');
    document.getElementById('print-sheet').innerHTML = '';
    showScreen('user1');
    focusScreen('user1');
    window.scrollTo(0, 0);
  });

  // Results: a challenge from this round's rows, no repeats until every
  // row has been drawn (see drawChallenge).
  document.getElementById('btn-challenge').addEventListener('click', () => {
    const pool = state.challengePool;
    if (pool.length === 0) return;
    const drawn = drawChallenge(pool, state.challengeQueue);
    state.challengeQueue = drawn.queue;
    const card = document.getElementById('challenge-card');
    card.querySelector('.challenge-text').textContent = drawn.text + t('challenge.suffix');
    card.classList.remove('hidden');
  });

  // Results: the list as a printable "to-do" - the browser's print
  // dialog does the PDF ("Save as PDF"); the sheet itself is built in
  // renderResults (see #print-sheet + the @media print block in CSS).
  const btnPrint = document.getElementById('btn-print');
  btnPrint.title = t('print.hint');
  btnPrint.addEventListener('click', () => window.print());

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

/* PWA: register the service worker (the offline shell). No-op on file://
   and in browsers without service-worker support. When a NEW version of
   the shell installs while the old one still controls the page, offer the
   reload instead of stranding installed users on the old shell. */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  document.getElementById('sw-update-reload').addEventListener('click', () => {
    // A plain reload isn't enough: the OLD worker still controls this
    // page, so it would serve the old shell again and the banner would
    // come right back. Ask the waiting worker to take over first (sw.js
    // answers SKIP_WAITING), and only reload once it really does.
    const tookOver = new Promise((resolve) => {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        resolve,
        { once: true }
      );
      setTimeout(resolve, 1000); // fallback if the event never fires
    });
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (reg && reg.waiting) reg.waiting.postMessage('SKIP_WAITING');
    });
    tookOver.then(() => window.location.reload());
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const banner = document.getElementById('sw-update');
      const show = () => banner.classList.remove('hidden');
      // An update that installed during a PREVIOUS visit is still waiting:
      // this page is old, offer the reload.
      if (reg.waiting) show();
      // An update installing NOW: this page is already controlled by the
      // old worker, so "installed" means a new version is waiting.
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) show();
        });
      });
    }).catch(() => {});
  });
}

function init() {
  // PWA: offline shell + "new version available" banner.
  registerServiceWorker();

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
    // aria-modal is a claim; inert makes it a fact — the background is
    // out of the Tab order while the gate is up. The gate is a sibling
    // of <main>, so it stays focusable.
    const backdrop = [document.querySelector('main'), document.querySelector('footer')];
    backdrop.forEach((el) => { el.inert = true; });
    const gateYes = document.getElementById('btn-gate-yes');
    gateYes.addEventListener('click', () => {
      gate.classList.add('hidden');
      backdrop.forEach((el) => { el.inert = false; });
      focusScreen('user1');
    });
    document.getElementById('btn-gate-no').addEventListener('click', () => {
      window.location.replace('https://spaceplace.nasa.gov/menu/play/games/');
    });
    gateYes.focus();
  }

  loadConfig()
    .then(({ config, byId, strings }) => {
      state.byId = byId;
      STRINGS = strings;
      state.dareGates = Array.isArray(config.dareGates) ? config.dareGates : [];
      // Static screens (gate, how-to, waiting, results, footer,
      // toast): text via the data-i18n attributes. The waiting
      // screen's two strings take the player's name, so they're
      // set explicitly here.
      applyI18n();
      const playerTwo = t('player.name.two');
      document.querySelector('#screen-waiting .waiting-line').innerHTML =
        t('waiting.line', { name: '<strong>' + playerTwo + '</strong>' }) +
        '<span class="dot">.</span>'.repeat(3);
      document.getElementById('btn-continue').textContent =
        t('waiting.button', { name: playerTwo });
      renderPlayerScreen('screen-user1', 1);
      renderPlayerScreen('screen-user2', 2);
      renderPreferenceForm('user1-form');
      renderPreferenceForm('user2-form');
      wireUp();
      showScreen('user1');

      // Console easter egg: sass first, then the whole config for the
      // curious. Public data only - never a player's picks.
      console.log(
        '%cYou opened DevTools in a sex game.\n%cWe expected more from you.',
        'font-size: 24px; font-weight: bold; color: hotpink;',
        'font-size: 12px; color: #888;'
      );
      console.log(
        '%cHere\'s the whole config anyway. You\'re welcome.',
        'font-size: 11px; color: #888;'
      );
      console.table(
        config.preferences.map((p) => ({
          id: p.id,
          label: p.label,
          category: p.category || 'General',
          complements: (p.complements || []).join(', ') || '—',
        }))
      );
    })
    .catch((err) => {
      const el = document.getElementById('load-error');
      el.textContent = t('error.load', { message: err.message });
      el.classList.remove('hidden');
    });
}

/* Boot in the browser; expose pure logic for Node-based tests. */
if (typeof document !== 'undefined') {
  init();
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { computeMatches, isComplementaryPair, shuffle, drawChallenge };
}

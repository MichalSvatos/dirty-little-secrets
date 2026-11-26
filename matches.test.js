/* Smoke test for the matching logic. Run: node matches.test.js */
const assert = require('node:assert');
const { computeMatches, isComplementaryPair } = require('./app.js');

const defs = [
  { id: 'massage_give',    label: 'I like giving a massage',    complements: ['massage_receive'] },
  { id: 'massage_receive', label: 'I like receiving a massage', complements: ['massage_give'] },
  { id: 'cooker',          label: 'I love cooking at home',     complements: [] },
  { id: 'early_bird',      label: "I'm an early bird",          complements: ['night_owl'] },
  { id: 'night_owl',       label: "I'm a night owl",            complements: [] }, // one-sided declaration
];
const byId = new Map(defs.map((p) => [p.id, p]));

const types = (matches) => matches.map((m) => m.type).sort();

// 1. Standard match: both pick the same preference.
assert.deepStrictEqual(
  types(computeMatches(['cooker'], ['cooker'], byId)),
  ['standard'],
  'same id both sides -> one standard match'
);

// 2. Complementary match (forward direction).
let m = computeMatches(['massage_give'], ['massage_receive'], byId);
assert.strictEqual(m.length, 1);
assert.strictEqual(m[0].type, 'complementary');
assert.deepStrictEqual(
  m[0].preferences.map((p) => p.id),
  ['massage_give', 'massage_receive']
);

// 3. Complementary match (reverse direction).
m = computeMatches(['massage_receive'], ['massage_give'], byId);
assert.deepStrictEqual(types(m), ['complementary'], 'reverse direction also matches');

// 4. One-sided complement declaration still matches.
m = computeMatches(['early_bird'], ['night_owl'], byId);
assert.deepStrictEqual(types(m), ['complementary']);
m = computeMatches(['night_owl'], ['early_bird'], byId);
assert.deepStrictEqual(types(m), ['complementary']);

// 5. Both pick both ends of a pair: one "give-take" match — the pair's
//    two standards + its complementary collapse into a single row.
m = computeMatches(['massage_give', 'massage_receive'], ['massage_give', 'massage_receive'], byId);
assert.deepStrictEqual(types(m), ['give-take']);
assert.deepStrictEqual(
  m[0].preferences.map((p) => p.id),
  ['massage_give', 'massage_receive']
);

// 5b. Only ONE player picks both ends -> still standard + complementary.
m = computeMatches(['massage_give', 'massage_receive'], ['massage_give'], byId);
assert.deepStrictEqual(types(m).sort(), ['complementary', 'standard']);
m = computeMatches(['massage_give'], ['massage_give', 'massage_receive'], byId);
assert.deepStrictEqual(types(m).sort(), ['complementary', 'standard']);

// 5c. Give-take coexists with unrelated matches.
m = computeMatches(
  ['massage_give', 'massage_receive', 'cooker'],
  ['massage_give', 'massage_receive', 'cooker'],
  byId
);
assert.deepStrictEqual(types(m).sort(), ['give-take', 'standard']);

// 5d. Two give-take pairs at once.
m = computeMatches(
  ['massage_give', 'massage_receive', 'early_bird', 'night_owl'],
  ['massage_give', 'massage_receive', 'early_bird', 'night_owl'],
  byId
);
assert.deepStrictEqual(types(m).sort(), ['give-take', 'give-take']);

// 6. No overlap -> no matches.
assert.strictEqual(computeMatches(['cooker'], ['early_bird'], byId).length, 0);

// 7. Empty selections -> no matches.
assert.strictEqual(computeMatches([], [], byId).length, 0);

// 8. Helper is symmetric.
assert.ok(isComplementaryPair(byId.get('massage_give'), byId.get('massage_receive')));
assert.ok(isComplementaryPair(byId.get('massage_receive'), byId.get('massage_give')));
assert.ok(!isComplementaryPair(byId.get('cooker'), byId.get('early_bird')));

// 9. A self-referencing complement (config typo) never creates a
//    complementary match on its own — only the standard overlap counts.
const selfc = { id: 'selfc', label: 'Self', complements: ['selfc'] };
assert.deepStrictEqual(
  types(computeMatches(['selfc'], ['selfc'], new Map([['selfc', selfc]]))),
  ['standard']
);

console.log('All matching tests passed.');

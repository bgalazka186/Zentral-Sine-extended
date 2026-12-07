'use strict';
/* VQ-4.3: "A running queue no longer blocks ↪. It calls `queueAdd(..., {where:'next'})`. Add a second small icon
 * \"add to end\". Existing player and queue keep playing."
 *
 * WHAT THE OLD RULE COST: `canContinue` refused whenever a queue existed or a player held the card -- two of VQ-4.1's
 * fifteen codes. So the owner watching a queue and seeing a video worth keeping had exactly two options: stop the queue,
 * or lose the video. Neither is what "put this in my queue" means, and the ↪ button (VQ-4.2) was telling them "the
 * playlist is already playing" as if that were a reason to skip it.
 *
 * The rule now: a running queue changes WHERE the entry goes, never WHETHER. ↪ inserts right after the playing entry
 * (`where:'next'`, the queue's own insert) so it is what plays next; the second icon appends (`where:'end'`) so nothing
 * about the current order moves. In both cases the playing video keeps playing and the queue keeps its marks.
 *
 * Two things this file is careful about, because they are how such a change goes wrong:
 *   - the CARD half of `whyNoHandoff` must stop refusing for those two codes, or the button stays dimmed with a reason
 *     that is no longer a reason;
 *   - `busy` must still refuse. Two transfers at once is a real collision and VQ-4.1 named it deliberately.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const preview = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const sidebar = fs.readFileSync(path.join(root, 'additional/video/controllers/ZentralVideoSidebar.js'), 'utf8');
const { document } = require('./helpers/fake-dom.cjs')();

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

const bodyOf = (name) => {
  const at = preview.indexOf('function ' + name + '(');
  assert.ok(at > 0, name + ' is still in the module');
  let depth = 0;
  for (let i = preview.indexOf('{', preview.indexOf(')', at)); i < preview.length; i += 1) {
    if (preview[i] === '{') depth += 1;
    else if (preview[i] === '}') { depth -= 1; if (depth === 0) return preview.slice(at, i + 1); }
  }
  throw new Error(name + ' has no end');
};

// The real function, driven with plain facts: it is pure apart from its default argument.
const plan = vm.runInNewContext(
  bodyOf('planHandoffAdd') + '\n({ planHandoffAdd })',
  { Object, Number, Boolean },
).planHandoffAdd;

// ---- 1. the three answers, and only one of them refuses ---------------------------------------
test('VQ-4.3: a running queue means "insert next", not "no"', () => {
  // Fields, not `deepEqual`: an object built inside `vm.runInNewContext` has that realm's Object.prototype, and
  // `deepEqual` compares prototypes. The test failed on a value that printed as identical, which is the trap.
  const shape = (facts) => { const out = plan(facts); return [out.mode, out.where, out.reason]; };
  assert.deepEqual(shape({ busy: false, queueItems: 0, playerHeld: false }), ['start', undefined, undefined],
    'a free card still starts a queue');
  assert.deepEqual(shape({ busy: false, queueItems: 3, playerHeld: false }), ['queue', 'next', undefined],
    'a queue that is playing gets the entry right after the current one');
  assert.deepEqual(shape({ busy: false, queueItems: 0, playerHeld: true }), ['queue', 'next', undefined],
    'and so does a player that holds the card without a queue');
  // The one refusal that survives: a transfer already in flight. Adding to it would interleave two handoffs.
  assert.deepEqual(shape({ busy: true, queueItems: 2, playerHeld: true }), ['refuse', undefined, 'busy']);
});

// ---- 2. the card half of the reason table no longer refuses for a queue -------------------------
test('VQ-4.3: the button is not dimmed for a queue any more, and the source reasons are untouched', () => {
  // An arrow const, not a `function`: sliced by its own line.
  const from = preview.indexOf('const handoffReason = (s) =>');
  const body = preview.slice(from, preview.indexOf('\n', from));
  assert.match(body, /queueItems: 0, playerHeld: false/,
    'the two card facts are zeroed before the reason is asked, so neither can refuse');
  assert.match(body, /\.\.\.cardHandoffFacts\(\)/,
    'everything else -- including `busy` -- still comes from the card');
  // And the table itself is unchanged: the codes and their sentences still exist, they are simply not a refusal now.
  assert.match(preview, /'queue-running': "The playlist is already playing"/, 'the code still has its words');
  assert.match(preview, /'player-held': "Another player is using the card"/);
});

// ---- 3. the insert is the queue's own, never a rebuild ----------------------------------------
test('VQ-4.3: the entry goes in through queueAdd, with the where the plan chose', () => {
  const body = bodyOf('handoffAdd');
  assert.match(body, /watchQueue\.add\?\.\(\[made\.entry\], \{ where \}\)/,
    'the queue\'s own insert, with one entry and the chosen place');
  assert.ok(!/watchQueue\.start/.test(body), 'nothing here restarts the list -- that is what would stop the playing video');
  assert.match(body, /handoffReason\(s\)/, 'and a source that is genuinely unusable still says why');
  assert.match(body, /where === 'end' \? t\("Added to the end of the queue"\) : t\("Plays next"\)/,
    'the notice says WHERE it went, because the two icons differ only by that word');
});

// ---- 4. continueHere routes instead of refusing -----------------------------------------------
test('VQ-4.3: the card\'s handoff asks the plan, and only a free card takes the replacing path', () => {
  const body = bodyOf('continueHere');
  assert.match(body, /const mode = planHandoffAdd\(\)/, 'one question');
  assert.match(body, /if \(mode\.mode === 'refuse'\) return false;/, 'busy still refuses');
  assert.match(body, /if \(mode\.mode === 'queue'\) return handoffAdd\(mode\.where\);/,
    'a running queue goes to the insert, not to the old "the playlist is running" refusal');
  // The replacing path is what `start()` does, so it must be unreachable while a queue exists. Its old guard was
  // `watchItems.length || window.ZentralMediaPlayer.current` inside the loop condition; the plan now answers first.
  assert.ok(body.indexOf('planHandoffAdd()') < body.indexOf('watchItems=[entry]'),
    'the plan is asked before anything is assigned');
});

// ---- 5. the second icon ------------------------------------------------------------------------
test('VQ-4.3: a second icon appends to the end, with the same gate and its own words', () => {
  assert.match(sidebar, /const addEnd=document\.createElement\("button"\); addEnd\.type="button"; addEnd\.textContent="⇥";/,
    'the second icon exists');
  assert.match(sidebar, /bar\.append\(handoff, addEnd\);/, 'and it is in the row, next to ↪');
  assert.match(sidebar, /deps\.addToEnd\?\.\(\)/, 'its press is the module\'s own add-to-end, not a second decision');
  assert.match(sidebar, /addEnd\.hidden = !offered && !deps\.current;/,
    'it appears and hides with ↪: same source, same reason');
  assert.match(sidebar, /const addLabel = reason \|\| t\("Add to the end of the queue"\);/,
    'and it is dimmed with the same sentence when the source is refused');
  assert.match(preview, /addToEnd: \(\) => handoffAdd\('end'\)/, 'which is the same function, one argument apart');
  // The tooltip of ↪ says what the press does while a queue is up.
  assert.match(sidebar, /queued \? t\("Plays next"\) :/, 'and ↪ says "plays next" when a queue is up');
});

// ---- 6. the card still builds both, and the row still has one of each --------------------------
test('VQ-4.3: the button is built once and reachable, and the aria gate covers both icons', () => {
  assert.equal((sidebar.match(/addEnd=document\.createElement\("button"\)/g) || []).length, 1,
    'one node, not one per render');
  const created = [...sidebar.matchAll(/(\w+)\s*=\s*document\.createElement\("button"\)/g)].map((m) => m[1]);
  assert.ok(created.includes('addEnd'), 'the builder creates it where the other controls are created');
  assert.match(sidebar, /addEnd\.setAttribute\("aria-disabled", reason \? "true" : "false"\)/,
    'aria-disabled, like ↪: the tooltip is the reason and a native disabled button would eat it');
});

console.log('\nvideo-queue-add-next (' + passed + ' passed)');

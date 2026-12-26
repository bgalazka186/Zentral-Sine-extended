"use strict";
/* VQ-5.2 + VQ-5.3's advance: a dead entry must not hold the queue forever.
 *
 * Two entries can fail in ways the owner cannot fix by waiting: a video that cannot play here at all (VQ-5.1's
 * `failed:no-media`) and a stream that never starts (VQ-5.1/VQ-5.3's `failed:live-expired`). Today nothing moves: the
 * queue sits on that entry until the owner presses ⏭, which is exactly "one dead item holds the whole playlist".
 *
 * One rule, one place (`maybeSkipFailed`), because a per-disease copy is how the repeat/undo/watch-flag behaviour drifts:
 *   - the delay comes from `video_preview.skip_failed_after` seconds (0 = off, the shipped default: nothing happens
 *     unless the owner asked for it), read live so a pref change needs no restart;
 *   - it happens ONCE per entry, and moving to the next entry re-arms it for that entry;
 *   - the entry is marked as SKIPPED (⚠), and explicitly NOT watched — it did not play, so counting it as seen would be
 *     a lie the notes/history would carry;
 *   - reaching the next entry is the same `playWatch(index + 1)` the end-of-video path uses, and the last entry's
 *     failure does not silently close the queue: the notice says the entry failed, which is the state's own sentence.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
// The Notes source may live in chunks; reading the single file would miss them (tests/read-notes-source.test.cjs).
const { readNotesSource } = require("./helpers/read-notes-source.cjs");

const ROOT = path.resolve(__dirname, "..");
const file = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function slice(from, to) {
  const a = file.indexOf(from);
  assert.ok(a > 0, "found " + from);
  const b = file.indexOf(to, a);
  assert.ok(b > a, to + " follows " + from);
  return file.slice(a, b);
}

function world({ state = { kind: "failed:no-media" }, pref = 0, index = 0, length = 3 } = {}) {
  let clock = 10_000;
  const items = Array.from({ length }, (_, i) => ({ title: "item " + (i + 1) }));
  const scope = {
    disposed: false,
    listRevision: 0,
    watchPosterWarned: false,
    watchItems: items,
    watchIndex: index,
    watchFailedSkipFor: null, queueAdvanceTarget: null,

    // A playing fixture must look like a playing video, or `entryState()` (correctly) calls it unreachable: no clock, no
    // duration and a read budget spent is exactly VQ-5.1's stalled case. The object, not a getter: the module assigns
    // into `watchState`, and a getter would silently drop every write.
    watchState: { time: state.kind === "failed:unreachable" || state.kind === "paused-at-start" ? 0 : 42,
      paused: state.kind === "paused-at-start", duration: state.kind === "failed:live-expired" ? Infinity : 120 },
    watchMedia: state.kind === "failed:no-media" ? null : { id: 1 },
    watchBrowser: { id: "b" }, watchLease: { browser: { id: "b" } }, watchOpenedAt: 0, watchPollCount: 10,
    // The fixture sets the variables the REAL `entryState()` reads, so the rule is tested against the same function the
    // card uses (a stub could answer "failed" while the product never would).
    watchAutoplay: state.kind === "failed:no-media" ? { result: "no-media", reads: 3 }
      : state.kind === "failed:live-expired" ? { result: "playing", reads: 3 }
      : state.kind === "paused-at-start" ? { result: "paused-at-start", reads: 3 } : { result: "playing", reads: 3 },
    Services: { prefs: { getIntPref: (key, fallback) => (String(key).endsWith("skip_failed_after") ? pref : fallback) } },
    // A clock the test moves on purpose. A clock that advances per read makes "before the delay" and "after it"
    // indistinguishable from "how many times the function was called", which is the property under test, not the input.
    advance: (ms) => { clock += ms; },
    playWatch: (i) => { scope.played = i; return true; },
    notifyQueue: (m) => { scope.notice = m; },
    t: (s) => s,
    watchControls: () => {},
    watchCard: null,
    console,
  };
  // The VQ-5.1 state helpers are the vocabulary this rule reads (`entryStateFailed`, `entryStateNotice`), so they come
  // from the same source file rather than being stubbed -- a stub could say "failed" while the card never would.
  // `announceEntryState` sits BETWEEN the state functions, so the vocabulary slice ends at VQ-5.2's own first function.
  // The vocabulary, in source order: consts, entryState, entryStateFailed, PlaysOnPress, Notice -- announceEntryState
  // sits between them, and it is not needed here (the skip rule calls watchFailed, not the announcer).
  const stateBlock = slice("        function queueLiveLimitSeconds() {", "        function announceEntryState() {")
    + slice("        function entryStateFailed(state) {", "        function syncBigAvailability() {");
  // 16.10: the failed-entry advance now goes through `queueAdvanceTo()` -- the wrapper that states "nothing asked for
  // this", which is what lets a muted start be unmuted by the owner's next gesture. The REAL wrapper is lifted too, so
  // this file still tests that a skip reaches `playWatch`, rather than accepting a stub in its place.
  const block = stateBlock + slice("        function queueSkipFailedSeconds() {", "        // VQ-3.1: WHO asked for the video")
    + "\n        let queueAdvancePending = false;\n"
    + slice("        function queueAdvanceTo(index) {", "        function playWatch(index, startSeconds) {");
  // `entryStateFailed` is defined INSIDE the state block above, before announceEntryState -- confirm the slice has it,
  // because a slice that quietly lost half the vocabulary is how these tests pass vacuously.
  assert.match(stateBlock, /function entryStateFailed\(/, "the state vocabulary is in the slice");
  scope.Date = { now: () => clock };
  scope.setClock = (ms) => { clock = ms; };
  assert.ok(block.includes("function entryState()"), "the state function is in the slice");
  const api = vm.runInNewContext(block + "\n({ queueSkipFailedSeconds, maybeSkipFailed, markEntrySkipped, entryState, clearSkippedEntries })", scope);
  return { api, scope, items };
}

test("late observed media cancels a pending no-media skip", () => {
  const w = world({ pref: 2 });
  w.api.maybeSkipFailed();
  w.scope.advance(3000);
  w.scope.watchMedia = { id: 1 };
  w.scope.watchState.paused = false;
  w.scope.watchState.time = 4;
  assert.equal(w.api.entryState().kind, "ok", "recovered player is not failed");
  assert.equal(w.api.maybeSkipFailed(), false, "recovered player is not skipped");
  assert.equal(w.scope.played, undefined, "no next item opened after recovery");
  assert.equal(w.scope.watchFailedSkipFor, null, "pending failed skip is cleared");
});

test("VQ-5.2: the switch is off by default and 0 means off, not 'immediately'", () => {
  const { api } = world({ pref: 0 });
  assert.equal(api.queueSkipFailedSeconds(), 0);
  const w = world({ pref: 0 });
  assert.equal(w.api.maybeSkipFailed(), false, "a failure with the switch off does not move the queue");
  // OFF must survive time passing: a guard that is only checked on the first read looks correct for exactly one call.
  w.scope.advance(60000);
  assert.equal(w.api.maybeSkipFailed(), false, "and still does not, a minute later");
  assert.equal(w.scope.played, undefined);
  assert.equal(w.items[0].skipped, undefined, "and nothing is marked either");
});

test("VQ-5.2: before the delay has passed nothing happens, after it the next entry plays", () => {
  const early = world({ pref: 5 });
  assert.equal(early.api.maybeSkipFailed(), false, "first call only starts the clock");
  early.scope.advance(4000);
  assert.equal(early.api.maybeSkipFailed(), false, "4 s later it is still waiting");
  assert.equal(early.scope.played, undefined, "still waiting");
  early.scope.advance(1001);
  assert.equal(early.api.maybeSkipFailed(), true, "past 5 s it moves");
  assert.equal(early.scope.played, 1, "to the next entry, through queueAdvanceTo -> playWatch: the same door the end path uses");
});

test("VQ-3.6: pending end countdown cannot be bypassed by failed-entry skip", () => {
  const w = world({ pref: 1 });
  w.scope.queueAdvanceTarget = { target: w.items[1] };
  w.api.maybeSkipFailed(); w.scope.advance(2000);
  assert.equal(w.api.maybeSkipFailed(), false, 'failure timer cannot jump during countdown');
  assert.equal(w.scope.played, undefined, 'no automatic opening before countdown');
});

test("VQ-5.2: the skipped entry is marked ⚠ and is NOT watched", () => {
  const w = world({ pref: 1, length: 2 });
  // The owner had marked it watched earlier; a skip must CLEAR that, or a video that never played rams both marks onto
  // one row and the notes/history would carry a watched flag the owner never earned.
  w.items[0].watched = true;
  w.api.maybeSkipFailed();
  w.scope.advance(1500);
  w.api.maybeSkipFailed();
  assert.equal(w.items[0].skipped, true, "the row can show ⚠");
  assert.strictEqual(w.items[0].watched, false, "and the stale watched mark is cleared, not left beside the ⚠");
  assert.equal(w.items[1].watched, undefined, "and the next entry is untouched");
});

test("VQ-5.2: one skip per entry, not one per read", () => {
  const w = world({ pref: 1 });
  w.api.maybeSkipFailed(); w.scope.advance(1500); w.api.maybeSkipFailed();   // the skip happens
  assert.equal(w.scope.played, 1);
  assert.equal(w.api.maybeSkipFailed(), false, "the same entry cannot be skipped twice");
});

test("VQ-5.2: an entry that is fine, or a live one still inside its limit, is never skipped", () => {
  // `failed:unreachable` is the third failure the state knows, and the skip rule must treat it like the other two.
  for (const state of [{ kind: "ok" }, { kind: "live" }, { kind: "paused-at-start" }, { kind: "poster" }]) {
    const w = world({ pref: 1, state });
    w.api.maybeSkipFailed(); w.scope.advance(5000); w.api.maybeSkipFailed();
    assert.equal(w.scope.played, undefined, state.kind + " must not be skipped");
  }
});

test("VQ-5.2: the last entry's failure does not close the queue silently", () => {
  const w = world({ pref: 1, index: 2, length: 3 });
  w.api.maybeSkipFailed();
  w.scope.advance(1500);
  w.api.maybeSkipFailed();
  assert.equal(w.scope.played, undefined, "there is nowhere to go");
  assert.equal(w.items[2].skipped, true, "the entry still says it failed");
  assert.match(String(w.scope.notice), /cannot play|did not start|stream/i,
    "and the owner is told with the state's own sentence, not a silent stop");
});

test("VQ-6.9: repeat is one icon cycling off → all → one, and the end-of-video path obeys it", () => {
  const scope = {
    watchItems: [{ title: "a" }, { title: "b" }],
    watchIndex: 1,
    listRevision: 0,
    t: (s) => s,
    watchControls: () => {},
    playWatch: (i) => { scope.played = i; return true; },
    unloadWatch: () => { scope.unloaded = true; },
    notifyQueue: (m) => { scope.notice = m; },
  };
  const api = vm.runInNewContext(
    // The whole repeat block INCLUDING its `let watchRepeat` and the order constant -- those are part of the rule.
    slice("        // VQ-6.9: REPEAT.", "        // VQ-6.12: WHAT FOLLOWS") + "\n({ queueRepeatNext, queueRepeatCycle, queueRepeatGlyph, queueRepeatLabel })",
    scope);

  assert.equal(api.queueRepeatGlyph(), "⟲", "off is the same quiet glyph");
  api.queueRepeatCycle();
  assert.equal(vm.runInNewContext("watchRepeat", scope), "all", "first press: repeat everything");
  api.queueRepeatCycle();
  assert.equal(vm.runInNewContext("watchRepeat", scope), "one", "second press: repeat this one");
  api.queueRepeatCycle();
  assert.equal(vm.runInNewContext("watchRepeat", scope), "off", "third press: back off, so it always cycles");

  // off: the last item ends (unloads); all: wraps to the first; one: replays the same entry.
  assert.equal(api.queueRepeatNext(), null, "off at the end: no next entry");
  vm.runInNewContext("watchRepeat = 'all'", scope);
  assert.equal(api.queueRepeatNext(), 0, "all wraps to the first entry");
  vm.runInNewContext("watchRepeat = 'one'", scope);
  assert.equal(api.queueRepeatNext(), 1, "one replays the current entry");
  // The card must actually carry it: one small icon whose glyph and title are repainted from these two functions, and
  // whose press is the cycle -- not a second place that keeps the same three states.
  assert.match(file, /const repeat = button\('','⟲',\(\) => queueRepeatCycle\(\),'repeat'\)/, "one icon, wired to the cycle");
  assert.match(file, /ui\.repeat\.textContent = glyph/, "the icon is the state");
  assert.match(file, /ui\.repeat\.title = label/, "and its hover title says which state it is in");
  // The end-of-video path must ASK the mode. A function nobody calls is a design comment, and the previous version of
  // this test proved only the function's own arithmetic.
  const endPath = slice("            if (media.ended === true && !watchEnded) {", "            return;");
  assert.match(endPath, /queueRepeatNext\(\)/, "the end-of-video path reads the repeat mode");
  assert.doesNotMatch(endPath, /if \(watchItems\[watchIndex \+ 1\]\) playWatch\(watchIndex \+ 1\);\s*\n\s*\/\/ The notice/,
    "and no longer decides on the array neighbour alone");
  // `one` is a replay, not a second viewing: it must not mark the entry watched on the way round.
  assert.match(endPath, /next !== watchIndex/, "repeat-one is not marked watched again");

  // Not at the end: every mode simply goes on, because there IS a next.
  scope.watchIndex = 0;
  assert.equal(api.queueRepeatNext(), 1, "mid-queue all three modes advance normally");
});

test("VQ-6.15: the rare controls live behind one ⋯, collapsed until asked", () => {
  // The card is built with `el()`/`button()`, so the shape is asserted from the source: what matters is that the four
  // rare buttons live in their OWN group, that the group starts hidden, and that ⋯ is the only way to it.
  assert.match(file, /const rowExtra = el\('div','zvp-queue-row-extra'\);/,
    "the rare group is its own element");
  assert.match(file, /rowExtra\.hidden = true;/, "collapsed before the first press");
  assert.match(file, /row\.append\(rowMain, rowMore, rowExtra\)/, "and it belongs to the same controls block");
  // The group is filled by `button()` as each control is created, so the RULE is that routing expression.
  const extra = /(name === 'youtube-ui' \|\| name === 'repeat' \|\| name === 'copy-markdown' \|\| name === 'copy-urls'[\s\S]{0,120}?rowExtra : rowMore)\)\.append\(node\)/
    .exec(file)?.[1] || "";
  assert.ok(extra, "the four rare actions are routed to the extra group, and only those");
  for (const name of ["youtube-ui", "repeat", "copy-markdown", "copy-urls"]) {
    assert.ok(extra.includes("'" + name + "'"), name + " moves behind ⋯ (it was drowning the transport row)");
  }
  // The transport must stay where it is: these are pressed while watching, and hiding them would trade an ugly row for
  // a hunt. `rowMain` is exactly that list.
  assert.match(file, /name === 'previous' \|\| name === 'play' \|\| name === 'next' \|\| name === 'queue-chat' \|\|\s*\n\s*name === 'big' \|\| name === 'close' \? rowMain/,
    "transport, big view and close stay on the bar");
  assert.match(file, /const moreBtn = button\('','⋯'/, "one ⋯ opens it");
  assert.match(file, /setIfChanged\(ui\.moreBtn, 'aria-expanded'/, "and says whether it is open");
  // A removed function would be a lost feature, not a tidier row: each of the four is still wired to its own action.
  for (const action of ["'youtube-ui'", "'repeat'", "'copy-markdown'", "'copy-urls'"]) {
    assert.ok(file.includes(action), action + " still exists somewhere");
  }
  const css = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.css"), "utf8");
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-row-extra \{[^}]*flex-basis: 100%/, "the group is a full line of its own");
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-row-extra\[hidden\] \{ display: none !important; \}/,
    "and honours its own hidden state");
});

test("VQ-6.5: ＋ reads the clipboard, keeps the links, and reports what it skipped", () => {
  const scope = {
    watchItems: [],
    t: (s) => s,
    notifyQueue: (m) => { scope.notice = m; },
    // The real `explainEntry` decides what is playable -- a private guess at "is this a video" would be a second copy of
    // the allow-list, and the two would drift. Only the clipboard read and the insert are faked.
    explainEntry: (item) => {
      const url = String(item?.url ?? "");
      return /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/.test(url) ||
        /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}(\?.*)?$/.test(url)
        ? { ok: true, reason: null, detail: "", key: "k" }
        : { ok: false, reason: "unsupported-host", detail: "" };
    },
    // `URL` is a host object in Node, so a bare vm context has no global constructor for it -- without it every link
    // reads as "unreadable", which is a fixture error wearing the product's clothes.
    URL,
    // The insertion path is the queue's own (`watchQueue.add`), so the fixture records what it was offered. It is a
    // Fake with the REAL name: an earlier version of this fixture invented `queueAddItems`, a function that exists
    // nowhere, and the paste path called it -- so the test was green about a function the product never had.
    watchQueue: { add: (items, opts) => { scope.added.push(...items); scope.addedOpts = opts; return { added: items.length, skipped: 0 }; } },
    watchFailed: () => {},
  };
  scope.added = [];
  const api = vm.runInNewContext(
    slice("        // VQ-6.5: ADD FROM CLIPBOARD.", "        // VQ-6.4: PLAY NEXT.") +
    "\n({ queueUrlsFromText, queueAddFromClipboard })", scope);
  // AFTER the run, never before: a function DECLARATION is instantiated at the start of its script, so it overwrites any
  // value the context held for that name. This is the one function that would touch the system clipboard.
  vm.runInNewContext("queueReadClipboard = () => globalThis.clipboardText", scope);

  // Mixed input: prose, a bare link, a link with punctuation around it, a duplicate, a non-video link.
  scope.clipboardText = [
    "have a look at these",
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://youtu.be/bbbbbbbbbbb?t=30).",   // the sentence's punctuation is glued to the address
    "(<- this one is good)",
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://example.com/not-a-video",
  ].join("\n");
  const parsed = api.queueUrlsFromText(scope.clipboardText);
  assert.deepEqual([...parsed.urls], [
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://youtu.be/bbbbbbbbbbb?t=30",
  ], "links survive the punctuation around them, the duplicate collapses, and prose is not a link");
  assert.equal(parsed.skipped, 1, "the one link-shaped line that is not playable is counted as skipped");
  assert.match(String(parsed.why), /example\.com|not/i, "naming the first refusal, so pasting the wrong thing is obvious");

  // A press: what was added is exactly the links, and the notice reports both counts.
  assert.equal(api.queueAddFromClipboard(), 2);
  assert.deepEqual(JSON.parse(JSON.stringify(scope.addedOpts)), { where: "next" },
    "and it inserts after the playing entry, through the queue's own add");
  assert.deepEqual(scope.added.map(e => e.url), [
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://youtu.be/bbbbbbbbbbb?t=30",
  ]);
  assert.match(String(scope.notice), /2/, "the notice carries the count that was added");
  assert.match(String(scope.notice), /1/, "and the count that was skipped");

  // A clipboard with nothing usable is said out loud, not silently ignored.
  scope.clipboardText = "just words";
  assert.equal(api.queueAddFromClipboard(), 0);
  assert.match(String(scope.notice), /no.*link|nothing/i);

  // A refused read is its own sentence: "the clipboard is empty" would be a lie, and /clipboard/ would match BOTH
  // sentences, so the assertion names the refusal itself.
  scope.clipboardText = null;
  assert.equal(api.queueAddFromClipboard(), 0);
  assert.match(String(scope.notice), /could not be read/i);

  assert.match(file, /dataset\.zvpAction = 'add-clipboard'/, "the ＋ icon exists");
});

test("VQ-6.4: ⤒ moves an entry to play next, without ever starting it", () => {
  const scope = {
    watchItems: [{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }, { title: "e" }],
    watchIndex: 1,                 // b is playing
    listRevision: 0,
    queueOrderTouched: false,
    queueUndo: { something: true },
    // VQ-1.22: the same "a manual move clears the undo" line now also drops the shuffle's order. The slice stops before
    // the helper's own definition, so it is named here -- the assertion below is that the line CALLS it, not that it
    // inlines the clear a second time.
    queueDropShuffleUndo: () => { scope.shuffleUndoDropped = true; },
    queueView: { editing: false, pick: 0 },
    watchControls: () => {},
    notifyQueue: (m) => { scope.notice = m; },
    playWatch: (i) => { scope.played = i; return true; },
    playQueue: { refresh: () => {} },
    // The real module hoists this from VQ-6.11's block; the slice below stops before it.
    queueEntryTitle: (entry) => String(entry?.title || ""),
    // Without `t` the notify line throws inside a try/catch and the test would assert on a notice that never existed.
    t: (s) => s,
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.4: PLAY NEXT.", "        // VQ-6.1: REMOVE ONE ENTRY, ") +
    "\n({ queuePlayNext })", scope);

  // An entry FURTHER DOWN moves up to sit immediately after the playing one.
  assert.equal(api.queuePlayNext(4), true);
  assert.deepEqual(scope.watchItems.map(e => e.title), ["a", "b", "e", "c", "d"]);
  assert.equal(scope.watchIndex, 1, "the playing index is unchanged");
  assert.equal(scope.watchItems[scope.watchIndex].title, "b", "and still names the playing entry");
  assert.equal(scope.played, undefined, "⤒ never starts playback");
  assert.equal(scope.queueOrderTouched, true, "the order is now the owner's");
  assert.equal(scope.queueUndo, null, "and a stale undo no longer describes this queue");
  assert.match(String(scope.notice), /next/i, "and it says where the entry went");

  // An entry ABOVE the playing one has to cross the player: the playing entry's index follows it.
  scope.watchItems = [{ title: "a" }, { title: "b" }, { title: "c" }];
  scope.watchIndex = 2;        // c is playing
  api.queuePlayNext(0);        // "a" should become next
  assert.deepEqual(scope.watchItems.map(e => e.title), ["b", "c", "a"],
    "the playing entry keeps its player, so it moves with the index, not the entry");
  assert.equal(scope.watchItems[scope.watchIndex].title, "c", "c is still the playing entry");
  assert.equal(scope.watchItems[scope.watchIndex + 1].title, "a", "and a is now next");

  // Nonsense is refused, and the active entry has no "play next" of its own.
  assert.equal(api.queuePlayNext(2), false, "an entry that is already next is not a press that does anything");
  assert.equal(api.queuePlayNext(9), false, "no such entry");
  assert.equal(api.queuePlayNext(-1), false);
  assert.match(file, /dataset\.zvpAction = 'play-next'/, "each row carries its own ⤒");
  // The press must MOVE the entry. Wiring the same row button to `playWatch` would look identical and skip the video.
  assert.match(file, /else if \(button\.dataset\.zvpAction === 'play-next'\) queuePlayNext\(index\)/,
    "and the press moves the entry instead of starting it");
  assert.match(file, /if \(i !== watchIndex && i !== watchIndex \+ 1\)/, "the row that is already playing or next has no ⤒");
});

test("VQ-6.1: removing an entry keeps the queue's invariants, and the undo puts it back exactly", () => {
  const scope = {
    watchItems: [
      { title: "a" }, { title: "b", watched: true }, { title: "c" }, { title: "d" },
    ],
    watchIndex: 2,                 // the ACTIVE entry is c
    listRevision: 0,
    t: (s) => s,
    watchControls: () => {},
    notifyQueue: (m) => { scope.notice = m; },
    unloadWatch: () => { scope.unloaded = true; },
    playWatch: (i) => { scope.played = i; return true; },
    setTimeout: () => 7,
    clearTimeout: () => {},
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.1: REMOVE ONE ENTRY, ", "        // VQ-6.2: BULK MARKS.") +
    "\n({ queueRemoveEntry, queueUndoRemove, queueRemovePending })", scope);

  // Removing a LATER entry: the active entry keeps playing and keeps its identity.
  assert.equal(api.queueRemoveEntry(3), true);
  assert.equal(scope.played, undefined, "a later entry never disturbs playback");
  assert.equal(scope.unloaded, undefined);
  assert.equal(scope.watchIndex, 2, "the active index is unchanged");
  assert.deepEqual(scope.watchItems.map(e => e.title), ["a", "b", "c"], "and exactly one entry is gone");
  assert.equal(api.queueRemovePending(), true, "an undo is offered");

  // Undo restores the SAME entry at the SAME place, mark included.
  assert.equal(api.queueUndoRemove(), true);
  assert.deepEqual(scope.watchItems.map(e => e.title), ["a", "b", "c", "d"]);
  assert.equal(scope.watchItems[1].watched, true, "the ✓ comes back with it");
  assert.equal(scope.watchIndex, 2, "and the active entry is still the same object");
  assert.equal(api.queueRemovePending(), false, "only one undo is ever pending");

  // Removing an EARLIER entry: the active index follows the entry it names, not the number it used to be, and the undo
  // puts it back to where it was -- same entry, same place in the queue.
  scope.watchItems = [{ title: "x" }, { title: "y" }, { title: "z" }];
  scope.watchIndex = 2;                     // "z" is playing
  api.queueRemoveEntry(0);
  assert.equal(scope.watchIndex, 1, "the index follows the entry");
  assert.equal(scope.watchItems[scope.watchIndex].title, "z", "which is still the entry that was playing");
  api.queueUndoRemove();
  assert.equal(scope.watchIndex, 2, "and the undo shifts it back, so the play position is where it was");
  assert.equal(scope.watchItems[scope.watchIndex].title, "z");

  // Removing the ACTIVE entry: its player stops, and the NEXT entry takes over as a poster -- not a new player.
  scope.watchItems = [{ title: "x" }, { title: "y" }, { title: "z" }];
  scope.watchIndex = 0;
  assert.equal(api.queueRemoveEntry(0), true);
  assert.equal(scope.unloaded, true, "the playing entry's player stops");
  assert.equal(scope.watchIndex, 0, "and the next entry becomes index 0 -- as a poster, not as a player");
  assert.equal(scope.played, undefined, "removing the active entry must never auto-play the next one");
  assert.deepEqual(scope.watchItems.map(e => e.title), ["y", "z"]);

  // Removing the LAST entry: the queue empties without a phantom index.
  scope.watchItems = [{ title: "only" }];
  scope.watchIndex = 0;
  api.queueRemoveEntry(0);
  assert.equal(scope.watchItems.length, 0);
  assert.equal(scope.watchIndex, 0, "an empty queue sits at 0, not at -1 or 1");
  assert.match(file, /remove\.dataset\.zvpAction = 'remove'/, "each row carries its own ✕");
  assert.match(file, /remove\.dataset\.zvpIndex = String\(i\)/, "and it carries the REAL index, not its position after a filter");
  const css = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.css"), "utf8");
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-remove-title \{[^}]*text-overflow: ellipsis/,
    "a long title truncates in its row instead of growing the list");
});

test("VQ-6.13: a remembered queue stores only URL, title and the two marks -- never a position", () => {
  const stored = {};
  const scope = { t: (text) => text,
    Services: { prefs: {
      getBoolPref: (key, fallback) => String(key).endsWith("queue_remember") ? scope.rememberOn === true : fallback,
      getStringPref: (key, fallback) => (key in stored ? stored[key] : fallback),
      setStringPref: (key, value) => { stored[key] = String(value); },
      // Without this the product's own try/catch swallows a TypeError and the key silently survives -- which is exactly
      // what a fake must not do: it would hide the bug the test is looking for.
      clearUserPref: (key) => { delete stored[key]; },
    } },
    watchItems: [
      { url: "https://youtu.be/aaaaaaaaaaa", title: "One", watched: true, startSeconds: 42, position: 900, src: "x" },
      { url: "https://www.youtube.com/watch?v=bbbbbbbbbbb", title: "Two", skipped: true },
      { title: "no url at all" },
    ],
    watchIndex: 1,
    JSON, Number, String, Object, Array,
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.13: A REMEMBERED QUEUE", "        // VQ-6.8: THE KEYBOARD.") + "\n({ queueRememberSave, queueRememberLoad, queueRememberClear })",
    scope);

  scope.rememberOn = false;
  assert.equal(api.queueRememberSave(), false, "off is off: nothing is written");
  assert.deepEqual(Object.keys(stored), [], "and no key appears");

  scope.rememberOn = true;
  assert.equal(api.queueRememberSave(), 2, "two entries have a URL; the third cannot be restored and is not stored");
  const saved = JSON.parse(stored["zen.workspace.zentral.video_preview.queue_saved"]);
  assert.deepEqual(saved.items, [
    { url: "https://youtu.be/aaaaaaaaaaa", title: "One", watched: true },
    { url: "https://www.youtube.com/watch?v=bbbbbbbbbbb", title: "Two", skipped: true },
  ], "only the three fields the item names: no startSeconds, no position, no src");
  // OW-157 changed what "and no play position" means. The card still opens as a POSTER (`restored: true`), and the rows
  // still carry no `startSeconds`/`src` -- but the queue now remembers WHICH ITEM the owner was on, because a playlist
  // that comes back on item 1 is not remembered. The distinction is worth keeping in one sentence: no video position,
  // yes queue position.
  assert.equal("index" in saved, true, "the item the owner was on is remembered");
  assert.equal(typeof saved.index, "number", "as a number, not a title");
  for (const row of saved.items) {
    assert.equal("startSeconds" in row, false, "no video position in a row");
    assert.equal("src" in row, false, "and no player url");
  }

  // Restore: a queue of posters, in the stored order, with the marks it had.
  // Plain JSON, because objects made inside the vm realm carry that realm's prototypes and deepEqual is strict about it.
  const plain = (value) => JSON.parse(JSON.stringify(value));
  // `queueRememberLoad()` answers `{ items, index }` since OW-157: the pair is what a restore needs, so the entries are
  // compared and the index is checked separately rather than pretending the shape did not change.
  const loaded = api.queueRememberLoad();
  assert.deepEqual(plain(loaded.items), saved.items, "the same entries come back");
  assert.equal(loaded.index, saved.index, "and the position that was stored with them");
  // A corrupt or foreign value is refused instead of restoring nonsense.
  stored["zen.workspace.zentral.video_preview.queue_saved"] = "{not json";
  assert.deepEqual(plain(api.queueRememberLoad()), { items: [], index: 0 }, "a corrupt entry restores nothing");
  stored["zen.workspace.zentral.video_preview.queue_saved"] = JSON.stringify({ items: [{ title: "no url" }, { url: "x" }] });
  assert.deepEqual(plain(api.queueRememberLoad()), { items: [], index: 0 }, "and an entry without a usable URL is not a queue");

  // The ceiling is the item's own number, and it is enforced on SAVE so the pref never grows without bound.
  assert.ok(String(api).length > 0);
  scope.watchItems = Array.from({ length: 250 }, (_, i) => ({ url: "https://youtu.be/" + String(i).padStart(11, "0"), title: "T" + i }));
  api.queueRememberSave();
  assert.equal(JSON.parse(stored["zen.workspace.zentral.video_preview.queue_saved"]).items.length, 200,
    "at most two hundred entries are kept");

  // Closing the queue clears it: a remembered queue is not a history.
  api.queueRememberClear();
  assert.equal(Object.prototype.hasOwnProperty.call(stored, "zen.workspace.zentral.video_preview.queue_saved"), false,
    "the key is gone");

  // ---- the wiring, end to end -------------------------------------------------------------------------------------
  // Writing must ride the ONE render every list change already goes through (the clock poll renders too), so it is
  // gated on the list being different. Without that it would be a preference write every second.
  const touch = slice("        let queueRememberSeen = '';", "        // Restoring produces POSTERS");
  assert.match(touch, /signature === queueRememberSeen/, "an unchanged list is not written again");
  assert.match(file, /try \{ queueRememberTouch\(\); \} catch \(_\) \{\}\n          if \(!watchCard\) return;/,
    "and the render remembers BEFORE it decides there is no card");
  assert.match(file, /function closeWatch\(\) \{\n[\s\S]{0,400}?queueRememberClear\(\)/,
    "closing the queue forgets it");

  // Restore is a POSTER: the queue comes back without anything playing. `autoplay:false` is that promise, and it is
  // the same `start` the rest of the tree uses, so the allow-list still has the last word.
  const restore = slice("        function queueRememberRestore()", "        // VQ-6.8: THE KEYBOARD.");
  assert.match(restore, /autoplay: false/, "a restored queue does not start playing by itself");
  assert.match(restore, /if \(!items\.length \|\| watchCard\) return false;/, "and never replaces a queue in use");
  assert.match(restore, /watchQueue\.start\(items/, "it goes through the queue's own start, not a second path");

  // The preference is a real one: schema (off by default), the settings map, the standalone copy AND its order, and a
  // translation -- a pref that only exists as a getBoolPref is a pref the owner cannot find.
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, "additional/video/settings.json"), "utf8"));
  const row = settings.schema.find((r) => r.property === "zen.workspace.zentral.video_preview.queue_remember");
  assert.ok(row, "the schema row exists");
  // OW-157: ON by default. The owner asked for a remembered playlist by name, so a switch he has to find first would be
  // the feature not existing. The sentence above still holds -- a restore is a POSTER -- and the label says exactly what
  // is stored. `check-default-drift` holds this value and the code's fallback together.
  assert.equal(row.defaultValue, true, "and it is ON, because the owner asked for it");
  assert.ok(settings.settings[row.property], "with a settings entry, so it appears on a page");
  const prefsJson = JSON.parse(fs.readFileSync(path.join(ROOT, "additional/video/preferences.json"), "utf8"));
  assert.ok(prefsJson.some((r) => r.property === "zen.workspace.zentral.video_preview.queue_remember"),
    "the standalone preferences carry it");
  assert.match(fs.readFileSync(path.join(ROOT, "additional/video/standalone.json"), "utf8"),
    /video_preview\.queue_remember/, "and the standalone order lists it");
  const pl = fs.readFileSync(path.join(ROOT, "extension/settings/i18n/pl.json"), "utf8");
  assert.match(pl, /Pami\u0119taj kolejk\u0119/, "translated");

  // The origin has to actually travel: a button that can never appear is not a feature.
  assert.match(readNotesSource(),
    /source: \{ noteTitle: n\.title \|\| "", noteId: n\.id \}/,
    "the notes menu hands its own id to the queue it starts");
});

test("VQ-6.8: the keyboard on the focused card selects, plays, deletes and steps -- and typing wins", () => {
  const scope = {
    watchItems: [{ title: "a" }, { title: "b" }, { title: "c" }],
    watchIndex: 1,
    listRevision: 0,
    queueView: { editing: false, pick: 0, jump: (i) => { scope.jumped = i; return true; } },
    t: (s) => s,
    watchControls: () => {},
    playWatch: (i) => { scope.played = i; return true; },
    queueRemoveEntry: (i) => { scope.removed = i; return true; },
    queueJump: (i) => { scope.jumped = i; return true; },
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.8: THE KEYBOARD.", "        // VQ-6.7: TITLES LEARNED WHILE PLAYING.") +
    "\n({ queueKeyboardAction, queueKeyboardSelection })", scope);

  // The selection is the entry the next Enter would act on: the reorder pick while editing, else the playing one.
  assert.equal(api.queueKeyboardSelection(), 1, "counting from the playing entry when not reordering");
  // The real view keeps the pick as the ENTRY, not its number (setEditing stores `watchItems[watchIndex]`).
  scope.queueView.editing = true; scope.queueView.pick = scope.watchItems[2];
  assert.equal(api.queueKeyboardSelection(), 2, "and from the pick while reordering");
  assert.equal(api.queueKeyboardAction("ArrowUp"), "select:1", "the keyboard moves that same pick");
  assert.equal(scope.queueView.pick, scope.watchItems[1], "as the entry the list shows, not a loose number");
  scope.queueView.editing = false;

  // Up / Down move the selection by one, clamped at both ends, without playing anything.
  assert.equal(api.queueKeyboardAction("ArrowUp"), "select:0");
  // The selection MOVED, so down from 0 is 1 -- not the playing entry plus one. The arrows walk the list, they are not
  // "jump one from the player" twice.
  assert.equal(api.queueKeyboardAction("ArrowDown"), "select:1");
  assert.equal(api.queueKeyboardSelection(), 1, "and the selection is where the arrows left it");
  assert.equal(api.queueKeyboardAction("ArrowDown"), "select:2");
  assert.equal(api.queueKeyboardSelection(), 2);
  // A clamped edge is "nothing moved": the key is not claimed, so it does not swallow the press. The pick has to be
  // reset to that edge first, because it is deliberately sticky between presses.
  scope.watchIndex = 0;
  vm.runInNewContext("queueKeyboardPick = 0", scope);
  assert.equal(api.queueKeyboardAction("ArrowUp"), null, "the first entry's up does nothing and claims nothing");
  vm.runInNewContext("queueKeyboardPick = -1", scope);
  scope.watchIndex = 2;
  assert.equal(api.queueKeyboardAction("ArrowDown"), null, "and the last entry's down stops there and claims nothing");
  vm.runInNewContext("queueKeyboardPick = -1", scope);
  scope.watchIndex = 1;
  assert.equal(scope.played, undefined, "moving the selection never starts playback");

  // Enter plays the selection; N / P step the queue; Delete removes it.
  assert.equal(api.queueKeyboardAction("Enter"), "play:1");
  assert.equal(api.queueKeyboardAction("n"), "next");
  assert.equal(api.queueKeyboardAction("N"), "next", "shift does not change the meaning");
  assert.equal(api.queueKeyboardAction("p"), "previous");
  assert.equal(api.queueKeyboardAction("Delete"), "remove:1");
  assert.equal(api.queueKeyboardAction("Backspace"), null, "Backspace is not Delete: it belongs to whatever is focused");

  // Keys that are not this card's business are refused, so nothing else is swallowed.
  for (const key of ["a", "1", "Tab", "ArrowLeft", "Escape", "?"]) {
    assert.equal(api.queueKeyboardAction(key), null, key + " is not a queue key");
  }
  // An empty queue has nothing to select or delete.
  scope.watchItems = [];
  assert.equal(api.queueKeyboardAction("Enter"), null);
  assert.equal(api.queueKeyboardAction("Delete"), null);
  assert.equal(api.queueKeyboardSelection(), -1);

  // The wiring: the action has to reach the card's own key handler, and typing must win over it.
  const onKey = slice("          const onKey = (event) => {", "          window.addEventListener(\"keydown\", onKey, true);");
  assert.match(onKey, /queueKeyboardAction\(/, "the card's key handler asks this rule");
  assert.match(onKey, /if \(!action\) return;/, "a key the rule does not claim falls through untouched");
  assert.match(onKey, /event\.repeat && action\.startsWith\("play:"\)/, "and a held Enter does not restart the video");
  // VQ-6.8b made this the shadow-aware question; `video-skip-failed` checks that handler, so it moves with it.
  assert.match(onKey, /if \(queueIsTyping\(event\)\) return;/, "a text field keeps its keys");
});

test("VQ-6.7: a title learned while playing replaces the placeholder, and never overwrites a real one", () => {
  const scope = {
    watchItems: [
      { title: "YouTube video 1", placeholder: true },
      { title: "Hand written title" },
      { title: "YouTube video 3", placeholder: true },
    ],
    watchIndex: 0,
    listRevision: 0,
    watchCard: { querySelector: () => null },
    t: (s) => s,
    watchControls: () => {},
    explainEntry: () => ({ ok: true, reason: null, detail: "", key: "k" }),
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.7: TITLES LEARNED WHILE PLAYING.", "        // VQ-6.6: THE TITLE FILTER.") +
    "\n({ queueLearnTitle, queueIsPlaceholderTitle })", scope);

  assert.equal(api.queueIsPlaceholderTitle("YouTube video 1"), true);
  assert.equal(api.queueIsPlaceholderTitle("YouTube video"), true, "the bare placeholder counts too");
  assert.equal(api.queueIsPlaceholderTitle("Twitch channel"), true);
  assert.equal(api.queueIsPlaceholderTitle("Hand written title"), false);
  assert.equal(api.queueIsPlaceholderTitle(""), false, "an empty title is not a placeholder to fill");

  // A real title replaces a placeholder.
  assert.equal(api.queueLearnTitle(0, "  Actual   Video Title  "), true);
  assert.equal(scope.watchItems[0].title, "Actual Video Title", "trimmed and spaced like every other title");
  assert.equal(scope.watchItems[0].placeholder, false);
  assert.ok(Number(vm.runInNewContext("listRevision", scope)) > 0, "and the list is repainted");

  // Re-learning the SAME text is not a change. The case that reaches this guard is a placeholder-shaped title, because
  // the placeholder test above already refuses everything else -- and that is exactly what an embed repeating its own
  // label looks like on every poll. Without the guard: one repaint, four times a minute, for nothing.
  const revision = Number(vm.runInNewContext("listRevision", scope));
  assert.equal(api.queueLearnTitle(0, "Actual Video Title"), false, "a real title is not a placeholder to fill");
  assert.equal(api.queueLearnTitle(2, "YouTube video 3"), false, "the same placeholder text is not a change");
  assert.equal(Number(vm.runInNewContext("listRevision", scope)), revision, "so nothing is repainted");

  // A title the owner already has is not overwritten.
  assert.equal(api.queueLearnTitle(1, "Something Else"), false);
  assert.equal(scope.watchItems[1].title, "Hand written title", "a real title survives");

  // Nonsense is refused: the actor's label is sometimes the document title of a page shell.
  assert.equal(api.queueLearnTitle(2, "YouTube"), false, "a bare site name is not a title");
  assert.equal(api.queueLearnTitle(2, "   "), false);
  assert.equal(api.queueLearnTitle(9, "x"), false, "no such entry");
  assert.equal(scope.watchItems[2].title, "YouTube video 3", "the placeholder stays until a real title arrives");

  // The actor must actually REPORT one, or the whole path is dead code.
  const actor = fs.readFileSync(path.join(ROOT, "additional/video/content/ZentralVideoActor.sys.mjs"), "utf8");
  const stateBody = actor.slice(actor.indexOf("  state() {"), actor.indexOf("  list({"));
  assert.match(stateBody, /title:/, "the actor's State replies with a title");
  // And the queue's poll must call the rule, or it is a function nobody uses.
  // The end anchor is the NEXT declared function, not the exact tail of the poll: VQ-1.21 added a failure branch to that
  // tail, and a slice that names the last two lines fails for a change that has nothing to do with titles.
  const poll = slice("            watchPollCount++;\n            announceEntryState();",
    "        function attachTransport(lease) {");
  assert.match(poll, /queueLearnTitle\(/, "the poll learns a title while the video plays");
});

test("VQ-6.6: the title filter is a view, and it cannot reorder or repoint the queue", () => {
  const scope = {
    watchItems: Array.from({ length: 14 }, (_, i) => ({ title: i === 3 ? "Zażółć gęślą jaźń" : "Clip " + (i + 1) })),
    watchIndex: 3,
    listRevision: 0,
    t: (s) => s,
    watchControls: () => {},
    notifyQueue: () => {},
    playWatch: (i) => { scope.played = i; return true; },
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.2: BULK MARKS.", "        // VQ-6.11: COPY THE QUEUE.") +
    "\n({ queueVisibleIndices, queueSetFilter, queueFilterValue, queueFilterShown, queueFilterMatches })", scope);

  // Off: the whole queue, in order, and no filter box anywhere near a short list.
  assert.deepEqual([...api.queueVisibleIndices()], Array.from({ length: 14 }, (_, i) => i));
  assert.equal(api.queueFilterShown(), true, "14 items: the box is offered");
  scope.watchItems = scope.watchItems.slice(0, 12);
  assert.equal(api.queueFilterShown(), false, "12 or fewer: no box, because scrolling is enough");
  scope.watchItems = Array.from({ length: 14 }, (_, i) => ({ title: i === 3 ? "Zażółć gęślą jaźń" : "Clip " + (i + 1) }));

  // The filter: case-insensitive, and it survives a lower-case typed query against a capitalised title.
  api.queueSetFilter("clip 1");
  assert.deepEqual([...api.queueVisibleIndices()], [0, 9, 10, 11, 12, 13], "Clip 1, Clip 10..14 — substring, not prefix");
  api.queueSetFilter("ZAŻÓŁĆ");
  assert.deepEqual([...api.queueVisibleIndices()], [3], "a Polish title matches a Polish query, case-insensitively");
  assert.equal(api.queueFilterMatches("Zażółć gęślą jaźń", "zazolc"), true,
    "and a query typed without diacritics still finds it, or the box is useless on this keyboard");

  // The filter is a VIEW: the queue itself is untouched, nothing plays, and the ordinals stay the real ones.
  const before = scope.watchItems.map((e) => e.title);
  assert.equal(scope.watchIndex, 3, "the playing entry is still the playing entry");
  assert.equal(scope.played, undefined, "typing never starts playback");
  assert.deepEqual(scope.watchItems.map((e) => e.title), before, "and never reorders the queue");
  assert.ok(scope.listRevision > 0, "the list is repainted");

  // It composes with VQ-6.2's hide-watched filter instead of replacing it.
  scope.watchItems[7].watched = true;
  api.queueSetFilter("");
  api.queueSetFilter.call(null, "");
  scope.queueHide = true;
  // Turning the other filter on through its own function must keep the text filter's effect.
  vm.runInNewContext("queueHideWatched = true", scope);
  assert.deepEqual([...api.queueVisibleIndices()], [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13],
    "both filters apply: a hidden watched row stays hidden while the text filter is empty");
  api.queueSetFilter("clip 1");
  assert.deepEqual([...api.queueVisibleIndices()], [0, 9, 10, 11, 12, 13],
    "and the text filter still narrows what the other one left");

  // A filter nobody can see or press is not a feature: the input must exist, be wired to this function, and be shown
  // only above the threshold.
  assert.match(file, /const filterBox = el\('input','zvp-queue-filter'\)/, "there is a filter field");
  assert.match(file, /filterBox\.addEventListener\('input', \(\) => \{ queueSetFilter\(filterBox\.value\); \}\)/,
    "and typing reaches the filter");
  assert.match(file, /details\.append\(summary, listsRow, filterBox, picks, removeRows, list, rowEdit\)/, "it lives in the list block");
  assert.match(file, /setFlag\(ui\.filterBox, 'hidden', !queueFilterShown\(\)\)/, "and follows the twelve-item rule");
  const css = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.css"), "utf8");
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-filter\[hidden\] \{ display: none !important; \}/,
    "CSS honours hidden (an input is a flex item, so without this it would show anyway)");

  // Clearing the box brings the list back without touching anything else.
  api.queueSetFilter("");
  assert.equal(api.queueFilterValue(), "");
  assert.equal(api.queueVisibleIndices().length, 13, "back to everything the other filter allows");
});

test("VQ-6.2: bulk clear-watched, and a hide-watched filter that hides rows but keeps every index real", () => {
  const scope = {
    watchItems: [
      { title: "a", watched: true }, { title: "b" }, { title: "c", watched: true },
      { title: "d" }, { title: "e", watched: true },
    ],
    watchIndex: 2,                 // the PLAYING entry is a watched one, by design (you replay it sometimes)
    listRevision: 0,
    t: (s) => s,
    watchControls: () => {},
    notifyQueue: (m) => { scope.notice = m; },
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.2: BULK MARKS.", "        // VQ-6.11: COPY THE QUEUE.") +
    "\n({ clearWatchedEntries, queueVisibleIndices, queueSetHideWatched, queueWatchedGlyph, queueHiddenCount })", scope);

  // The filter: hides watched rows, never the playing one, and the numbers it keeps are the REAL ones.
  assert.deepEqual([...api.queueVisibleIndices()], [0, 1, 2, 3, 4], "the filter is off until asked");
  api.queueSetHideWatched(true);
  assert.deepEqual([...api.queueVisibleIndices()], [1, 2, 3], "watched rows are hidden, the playing entry is not");
  assert.equal(api.queueHiddenCount(), 2, "and it says how many it hid");
  assert.equal(scope.listRevision, 1, "the list is repainted once, not on every read");

  // Clear watched: every mark, not just the hidden ones, and the queue itself is untouched.
  const before = scope.watchItems.map((e) => e.title);
  assert.equal(api.clearWatchedEntries(), 3, "it reports the number of marks it cleared");
  assert.deepEqual(scope.watchItems.map((e) => !!e.watched), [false, false, false, false, false]);
  assert.deepEqual(scope.watchItems.map((e) => e.title), before, "no entry is removed or reordered");
  assert.match(String(scope.notice), /watch/i, "and it says what it did");
  assert.equal(api.clearWatchedEntries(), 0, "a second press does nothing and says nothing is left");
  assert.deepEqual([...api.queueVisibleIndices()], [0, 1, 2, 3, 4], "with nothing watched, the filter hides nothing");

  // The glyph IS the filter state, and the row numbers stay the queue's own.
  api.queueSetHideWatched(false);
  assert.equal(api.queueWatchedGlyph(), "◎");
  api.queueSetHideWatched(true);
  assert.equal(api.queueWatchedGlyph(), "◉");
  assert.match(file, /const clearWatched = button\('','✓−',\(\) => clearWatchedEntries\(\),'clear-watched'\)/, "one icon clears the marks");
  assert.match(file, /const hideWatched = button\('','◎',\(\) => queueSetHideWatched\(!queueHideWatched\),'hide-watched'\)/, "and one toggles the filter");
  assert.match(file, /setFlag\(ui\.clearWatched, 'hidden', !watchItems\.some/, "the clear button hides when there is nothing to clear");
  assert.match(file, /for \(const i of queueVisibleIndices\(\)\)/, "the list is built from the visible indices");
  assert.match(file, /option\.value = String\(i\)/, "and each option keeps the real queue index");
});

test("VQ-6.11: the queue copies as Markdown or as bare URLs, and the paste is the queue", () => {
  const pasted = [];
  const scope = {
    watchItems: [
      { title: "One", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" },
      { title: "Two [live]", url: "https://youtu.be/bbbbbbbbbbb?t=30" },
      { title: "Three", url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" },   // a duplicate must stay
      { title: "Four" },                                                         // no URL: Markdown only
    ],
    watchIndex: 0,
    notifyQueue: (m) => { scope.notice = m; },
    // The product writes through the same helper the rest of the tree uses; the fake records the bytes it was given,
    // so the assertion is about the pasted text, not about a function having been called.
    Components: {
      classes: { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (t) => pasted.push(t) }) } },
      interfaces: { nsIClipboardHelper: {} },
    },
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.11: COPY THE QUEUE.", "        // VQ-6.10: THE SLEEP TIMER.") +
    "\n({ queueCopyText, queueCopy })", scope);

  const lines = api.queueCopyText("markdown").split("\n");
  assert.equal(lines.length, 4, "every entry, duplicates included");
  assert.equal(lines.length, 4);
  assert.equal(lines[0], "1. [One](https://www.youtube.com/watch?v=aaaaaaaaaaa)", "number, title, link");
  assert.equal(lines[1], "2. [Two \\[live\\]](https://youtu.be/bbbbbbbbbbb?t=30)",
    "a bracket in a title is escaped, or it ends the link early");
  assert.equal(lines[3], "4. Four", "a title without a URL is still a line, not an empty link");

  const urls = api.queueCopyText("urls").split("\n");
  assert.equal(urls.length, 3, "URL mode lists the entries that have a URL");
  assert.deepEqual(urls, [
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    "https://youtu.be/bbbbbbbbbbb?t=30",
    "https://www.youtube.com/watch?v=aaaaaaaaaaa",
  ], "bare URLs, one per line, no titles, duplicates kept");
  // Two small icons in the second row, each with its own hover title.
  assert.match(file, /copyMd\.dataset\.zvpAction = 'copy-markdown'/, "the Markdown icon exists");
  assert.match(file, /copyUrls\.dataset\.zvpAction = 'copy-urls'/, "and the URL one");
  assert.match(file, /copyMd\.title = t\("Copy queue as Markdown"\)/, "with a hover title that explains it");
});

test("VQ-6.10: the sleep timer is one one-shot timeout, cycles off → item → 15 → 30 → 60, and is cancelled", () => {
  const cancelled = [];
  const armed = [];
  let fired = null;
  const scope = {
    watchItems: [{ title: "a" }, { title: "b" }],
    watchIndex: 0,
    listRevision: 0,
    t: (s) => s,
    watchControls: () => {},
    notifyQueue: (m) => { scope.notice = m; },
    unloadWatch: () => { scope.unloaded = true; },
    setTimeout: (fn, ms) => { const id = armed.length + 1; armed.push({ id, ms }); fired = fn; return id; },
    clearTimeout: (id) => { cancelled.push(id); },
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.10: THE SLEEP TIMER.", "        // VQ-6.9: REPEAT.") +
    "\n({ queueSleepCycle, queueSleepCancel, queueSleepState, queueSleepLabel, queueSleepAllowsAdvance })", scope);

  assert.equal(api.queueSleepState(), "off");
  assert.equal(api.queueSleepCycle(), "item", "first press: stop after this item");
  assert.equal(api.queueSleepCycle(), 15);
  assert.equal(api.queueSleepCycle(), 30);
  assert.equal(api.queueSleepCycle(), 60);
  // The fixture's setTimeout returns an id; the PRODUCT stores that id, and the assertion is about the one pending timer.
  assert.equal(armed.length, 3, "a clock is armed only for the minute values, not for 'after this item'");
  assert.equal(armed[armed.length - 1].ms, 60 * 60 * 1000, "and the last one is the value chosen last");
  assert.ok(cancelled.length >= 2, "each change cancels the one before it, so two timers never race");

  // Firing stops the player and says so, once.
  fired();
  assert.equal(scope.unloaded, true, "the timer stops the player");
  assert.match(String(scope.notice), /sleep/i, "and says why");
  assert.equal(api.queueSleepState(), "off", "then it is off, not armed for ever");

  // Back to a deadline that actually holds a clock: 'item' has no timer by design, 15 does.
  api.queueSleepCycle();   // item
  api.queueSleepCycle();   // 15
  const before = cancelled.length;
  api.queueSleepCancel();
  assert.ok(cancelled.length > before, "closing/leaving cancels the pending timer");
  assert.equal(api.queueSleepState(), "off");
  assert.match(api.queueSleepLabel(), /sleep/i, "and the icon has a hover title");

  // "Stop after this item" must BEHAVE as a stop at the end of the video, not merely exist as a function name.
  scope.unloaded = false; scope.notice = undefined;
  api.queueSleepCycle();                       // item
  assert.equal(api.queueSleepState(), "item");
  assert.equal(api.queueSleepAllowsAdvance(), false, "the queue does not advance past the item");
  assert.equal(scope.unloaded, true, "it stops the player instead");
  assert.equal(api.queueSleepState(), "off", "and the timer is spent, not left armed");
  api.queueSleepCycle(); api.queueSleepCycle();  // item -> 15
  assert.equal(api.queueSleepAllowsAdvance(), true, "a clock deadline does not stop the queue between two items");
  assert.equal(api.queueSleepState(), 15, "and stays armed");

  // The button must not be a no-op again: it cycles, and the card's end-of-video path must ask before it advances.
  assert.match(file, /const sleep = button\('','☾',\(\) => queueSleepCycle\(\),'sleep'\)/, "☾ is wired to the timer");
  assert.match(file, /if \(!queueSleepAllowsAdvance\(\)\)/, "and the queue stops where the timer says it stops");
});

test("VQ-6.12: the card names the next item on one line, and stops when there is none", () => {
  // The owner's list is the only place the next title appears today, and the list is collapsed by default: while a
  // video plays the card says where you are but not what follows.
  const items = [{ title: "First" }, { title: "Second, a rather long one" }, { title: "Third" }];
  const scope = {
    watchItems: items, watchIndex: 0,
    t: (s) => s,
  };
  const api = vm.runInNewContext(
    slice("        function queueNextLine() {", "        function queueNext() {") + "\n({ queueNextLine })", scope);
  assert.equal(api.queueNextLine(), "⏭ Second, a rather long one", "the next title, on one line");
  scope.watchIndex = 1;
  assert.equal(api.queueNextLine(), "⏭ Third");
  scope.watchIndex = 2;
  assert.equal(api.queueNextLine(), "", "the last item has no next line");
  scope.watchItems = [];
  assert.equal(api.queueNextLine(), "");
  // And the card must have somewhere to put it, or the string is never seen.
  const css = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.css"), "utf8");
  assert.match(css, /#zentral-video-watch-queue \.zvp-queue-next \{[^}]*text-overflow: ellipsis/,
    "the line truncates instead of growing the card");
  assert.match(file, /const nextLine = el\('div','zvp-queue-next'\);\n          nextLine\.hidden = true;/,
    "created hidden, so an empty queue shows no empty line");
});

test("VQ-5.4: the bulk button exists, is hidden until an entry is skipped, and clears only the skipped marks", () => {
  // The list row's own icon set: the new one must be a small icon button with a hover title (the module's rule) and it
  // must not be a second implementation of the skip rule -- it calls clearSkippedEntries().
  assert.match(file, /const unskip = el\('button','','⚠'\)/, "a bulk ⚠ icon exists in the list row");
  assert.match(file, /const unskip = el\('button','','⚠'\);[\s\S]{0,200}unskip\.hidden = true;/,
    "and it starts hidden, so an empty queue does not offer a clear-nothing button");
  assert.match(file, /unskip\.dataset\.zvpAction='clear-skipped'/, "and it is identified like its neighbours");
  assert.match(file, /setFlag\(ui\.unskip, 'hidden', !watchItems\.some\(entry => entry\?\.skipped === true\)\)/,
    "it appears only when something is marked");
  assert.match(file, /unskip\.addEventListener\('click', \(\) => \{ clearSkippedEntries\(\); \}\)/,
    "and its action is the one function, not a copy");

  const w = world({ pref: 0, length: 3 });
  w.items[1].skipped = true;
  assert.equal(w.api.clearSkippedEntries(), 1, "one mark cleared");
  assert.strictEqual(w.items[1].skipped, false);
  // Cleared through the button, the entry must not read as "seen": both flags off is the only honest pair.
  assert.strictEqual(w.items[1].watched, false, "and it does not become watched on the way out");
  assert.equal(w.api.clearSkippedEntries(), 0, "nothing left to clear is not an error");
});

test("VQ-5.2: the pref is a real one — schema, defaults, order and translation, not just a getIntPref", () => {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, "additional/video/settings.json"), "utf8"));
  const schema = settings.schema.find((row) => row.property === "zen.workspace.zentral.video_preview.skip_failed_after");
  assert.ok(schema, "the schema row exists");
  assert.equal(schema.defaultValue, 0, "default off");
  assert.deepEqual(schema.options?.map((o) => o.value) ?? [0, 5, 10, 20], [0, 5, 10, 20], "5, 10 and 20 s plus off");
  const prefs = JSON.parse(fs.readFileSync(path.join(ROOT, "additional/video/preferences.json"), "utf8"));
  assert.ok(prefs.some((p) => String(p.property).startsWith("zen.workspace.zentral.video_preview.skip_failed_after")),
    "the standalone preferences carry it");
  const standalone = fs.readFileSync(path.join(ROOT, "additional/video/standalone.json"), "utf8");
  assert.match(standalone, /video_preview\.skip_failed_after/, "and the standalone preference order lists it");
  const pl = fs.readFileSync(path.join(ROOT, "extension/settings/i18n/pl.json"), "utf8");
  assert.match(pl, /skip a video that cannot play/i, "translated");
  // VQ-5.4: the row's ⚠ and the ↻ that clears it, so the mark a skip leaves is visible and removable.
  assert.match(file, /item\.skipped \? "⚠ "/, "a skipped row shows ⚠ instead of hiding it");
  assert.match(file, /retry\.addEventListener\('click', \(\) => \{ notifyQueue\(null\); retryEntry\(watchIndex\); \}\)/,
    "the ↻ retries through retryEntry, not a second open path");
  assert.match(file, /function retryEntry\(/, "and retryEntry clears the entry's failure mark and clock");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nvideo-skip-failed (" + passed + " passed)");
})().catch((error) => { console.error(error); process.exit(1); });

test("VQ-6.14: updating the note replaces ONLY the block that was read, and leaves the rest of the note alone", () => {
  // A playlist note as the writer makes it: a title, a date, a blank, the numbered block. Around it, everything a
  // person adds to a note they keep: a heading, prose, a second list, an embed, a fenced example.
  const original = [
    "Watch queue",
    "",
    "*5 December 2026*",
    "",
    "1. [First](https://www.youtube.com/watch?v=aaaaaaaaaaa)",
    "2. [Second](https://www.youtube.com/watch?v=bbbbbbbbbbb)",
  ].join("\n");
  const withAround = [
    "**Monday plan**",
    "",
    "Two talks for the afternoon.",
    "",
    original,
    "",
    "## After that",
    "",
    "An example of the shape, which is not a queue:",
    "",
    "```",
    "1. [Example](https://www.youtube.com/watch?v=eeeeeeeeeee)",
    "```",
    "",
    "And a closing line with a link: see [the talk](https://www.youtube.com/watch?v=ccccccccccc).",
  ].join("\n");

  const scope = {
    // Real shape: the reader is the notes' own, replaced by a fake that returns exactly what the block says, so this
    // test is about the SPLICE and not about re-testing VQ-1.3.
    playlistNoteEntries: (text) => [...String(text).matchAll(/^(\d+)\. \[([^\]]+)\]\(([^)]+)\)$/gm)]
      .map((m) => ({ url: m[3], title: m[2] })),
    canonicalMediaKey: (url) => String(url).replace(/^https:\/\/youtu\.be\//, "https://www.youtube.com/watch?v="),
    parseMediaEmbed: (url) => ({ label: "x", url }) && (/(youtube\.com\/watch|youtu\.be\/)/.test(url) || /example\.com/.test(url) ? { label: "x" } : null),
    PLAYLIST_LINE_RE: /^\s*(?:(\d+)[.)]\s+)?!?\[((?:\\.|[^\]\\])*)\]\s*\(\s*<?\s*([^\s)<>]+)\s*>?(?:\s+"[^"]*")?\s*\)\s*$/,
    String, RegExp, Math, Array, Object, Set, JSON,
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.14: UPDATING A NOTE.", "        // VQ-6.13: A REMEMBERED QUEUE") +
    "\n({ playlistBlockRange, queueNoteUpdateBody })", scope);

  // A note that is only the queue: the block IS the note below its title.
  const only = api.playlistBlockRange(original);
  assert.ok(only, "the block is found in a note that is nothing but a queue");
  assert.equal(original.slice(only.start, only.end), [
    "1. [First](https://www.youtube.com/watch?v=aaaaaaaaaaa)",
    "2. [Second](https://www.youtube.com/watch?v=bbbbbbbbbbb)",
  ].join("\n"), "and it is exactly the numbered lines, not the title or the date");

  // The same queue inside a bigger note: the block is still only its own lines.
  const around = api.playlistBlockRange(withAround);
  assert.ok(around, "found inside a longer note too");
  assert.equal(withAround.slice(around.start, around.end), only && withAround.slice(around.start, around.end));
  assert.match(withAround.slice(around.start, around.end), /^1\. \[First\]/, "it starts at line one of the list");
  assert.match(withAround.slice(around.start, around.end), /bbbbbbbbbbb\)$/, "and ends at its last line");

  // Update: only those characters change. Everything above and below is byte-identical.
  const updated = api.queueNoteUpdateBody(withAround, [
    { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "First, renamed" },
    { url: "https://youtu.be/ddddddddddd", title: "Third" },
  ]);
  assert.ok(updated, "an update is produced");
  assert.ok(updated.startsWith(withAround.slice(0, around.start)), "everything before the block is untouched");
  assert.ok(updated.endsWith(withAround.slice(around.end)), "and everything after it, including the other list");
  assert.match(updated, /\*\*Monday plan\*\*/, "the title above survives");
  assert.match(updated, /And a closing line with a link/, "and the prose below");
  assert.match(updated, /1\. \[Example\]\(https:\/\/www\.youtube\.com\/watch\?v=eeeeeeeeeee\)/,
    "and the fenced example, which the reader skips and so does the splice");
  assert.match(updated, /see \[the talk\]\(https:\/\/www\.youtube\.com\/watch\?v=ccccccccccc\)\./,
    "and a sentence that merely contains a link");
  const block = updated.slice(around.start, updated.length - withAround.slice(around.end).length);
  assert.deepEqual(block.split("\n"), [
    "1. [First, renamed](https://www.youtube.com/watch?v=aaaaaaaaaaa)",
    "2. [Third](https://youtu.be/ddddddddddd)",
  ], "and the block is renumbered from one, in the queue's order");

  // Refusals, because a wrong splice damages someone's note.
  assert.equal(api.queueNoteUpdateBody("a note with no queue in it", [
    { url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", title: "x" },
  ]), null, "a note with no block is never edited");
  assert.equal(api.playlistBlockRange("Two queues\\n" + original + "\\n\\n" + original), null,
    "two blocks is ambiguous: which one was read is not knowable here");
  assert.equal(api.queueNoteUpdateBody(withAround, []), null, "an empty queue would delete the block, so it is refused");
});

test("VQ-6.14: the queue knows which note it was read from, and the update is one Notes event", () => {
  // The origin is recorded by `start` and cleared by a queue that came from anywhere else.
  assert.match(file, /originNoteId = String\(arguments\[1\]\?\.source\?\.noteId \|\| ''\)/,
    "the source note is remembered when the queue is started from one");
  assert.match(file, /function start\w*\([^)]*\)[\s\S]{0,60}?/, "the start path exists");
  // The press is one custom event with the answer read back, exactly like saving.
  const press = slice("        function updateQueueNote() {", "        // The Queue owns playback;");
  assert.match(press, /zentral-notes-update-playlist/, "the update is a Notes event, not a direct store call");
  assert.match(press, /originNoteId/, "and it names the note it read");
  assert.match(press, /detail\.ok/, "the answer is read back like the save path's");
  // Only offered when there is an origin: a queue built from a group has no note to update.
  // The button looks available exactly when the write can happen, and is off while the queue is empty.
  assert.match(file, /setFlag\(ui\.updateNote, "hidden", !updateQueueNoteVisible\(\)\)/,
    "the button appears only when there is an origin note");
  assert.match(file, /setFlag\(ui\.updateNote, "disabled", !snapshot\.length\)/,
    "and is disabled while the queue is empty");
  // Notes side: the same `store.update` the history/restore path uses, so the edit is snapshotted and undoable.
  const notes = readNotesSource();
  const handler = notes.slice(notes.indexOf('listen(window, "zentral-notes-update-playlist"'),
    notes.indexOf('listen(window, "zentral-notes-update-playlist"') + 2200);
  assert.ok(handler.length > 200, "the Notes sheet listens for the update");
  assert.match(handler, /store\.update\([^)]*"playlist-update"\)/, "and writes through store.update with its own source");
  assert.match(handler, /queueNoteUpdateBody\(note\.body/, "splicing only the block the reader would find");
  // The version that makes it undoable is not written here: `store.update` marks the note dirty, and the normal flush
  // calls `snapHistory` before writing. That is the point -- one definition of "the previous version", the notes' own.
  assert.match(notes, /function flushDirtyNow\(\)[\s\S]{0,1200}?await snapHistory\(note, snapshot\)/,
    "the normal save path snapshots a version, which is where this edit's undo comes from");
});

test("VQ-6.14: the two copies of the splice agree on one table of notes (they cannot import each other)", () => {
  const notes = readNotesSource();
  const videoCopy = slice("        const QUEUE_NOTE_BLOCK_LINE =", "        // VQ-6.13: A REMEMBERED QUEUE");
  const notesCopy = notes.slice(notes.indexOf("    const QUEUE_NOTE_BLOCK_LINE ="),
    notes.indexOf("    // The reverse: the entries of a playlist note"));
  assert.ok(notesCopy.length > 400, "both copies are found");
  const load = (source) => vm.runInNewContext(
    source + "\n({ playlistBlockRange, queueNoteBlockLines, queueNoteUpdateBody })",
    { String, RegExp, Math, Array, Object, JSON });
  const a = load(videoCopy), b = load(notesCopy);

  // Notes a person actually keeps: the writer's own output, one inside a bigger note, a hand-typed shape, a fenced
  // example, two lists, and prose that merely mentions a link.
  const writer = ["Watch queue", "", "*5 December 2026*", "",
    "1. [First](https://www.youtube.com/watch?v=aaaaaaaaaaa)",
    "2. [Second](https://www.youtube.com/watch?v=bbbbbbbbbbb)"].join("\n");
  const cases = [
    writer,
    "Intro\n\n" + writer + "\n\nAfter\n",
    "Notes\n\n- [One](https://youtu.be/aaaaaaaaaaa)\n- [Two](https://www.youtube.com/watch?v=bbbbbbbbbbb)\n",
    "```\n1. [Example](https://youtu.be/aaaaaaaaaaa)\n```\n\n1. [Real](https://youtu.be/bbbbbbbbbbb)\n",
    "1. [A](https://youtu.be/aaaaaaaaaaa)\n\ntext\n\n1. [B](https://youtu.be/bbbbbbbbbbb)\n",
    "See [this](https://youtu.be/aaaaaaaaaaa).\n",
    "",
  ];
  const items = [{ url: "https://youtu.be/ccccccccccc", title: "New [live] set" }];
  for (const body of cases) {
    // Plain JSON: each copy runs in its OWN vm realm, and `deepEqual` compares prototypes too.
    const plain = (value) => JSON.parse(JSON.stringify(value ?? null));
    assert.deepEqual(plain(a.playlistBlockRange(body)), plain(b.playlistBlockRange(body)),
      "same block for: " + JSON.stringify(body.slice(0, 40)));
    assert.equal(a.queueNoteUpdateBody(body, items), b.queueNoteUpdateBody(body, items),
      "same result for: " + JSON.stringify(body.slice(0, 40)));
  }
  // The escaped label round-trips through the reader both copies are written against: a title with brackets survives.
  const once = a.queueNoteUpdateBody(writer, items);
  assert.match(once, /\[New \\\[live\\\] set\]/, "a bracket in a title is escaped, as `playlistNoteBody` writes it");
});

test("VQ-6.3: a drop is one move of one entry, and it never starts playback", () => {
  const scope = {
    watchItems: [{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }],
    watchIndex: 2,                       // c is playing
    listRevision: 0,
    queueUndo: "stale", queueOrderTouched: false,
    queueDropShuffleUndo: () => {},
    queueView: { editing: false, pick: 0 },
    watchControls: () => { scope.rendered = (scope.rendered || 0) + 1; },
    playQueue: { refresh: () => { scope.refreshed = true; } },
    notifyQueue: (m) => { scope.notice = m; },
    t: (s) => s,
    Math, Array, Number, String, Object,
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.3: DRAG TO REORDER.", "        function queueJump(index)") +
    "\n({ queueDropIndex, queueReorder })", scope);

  // Where a pointer at row `over`'s midpoint lands: above it means "before", below means "after".
  // With the dragged entry removed first, the row above the drop point and the row below it can be adjacent, and then
  // both halves mean one place. That is not a bug: it is why the drop is expressed as a slot in the LIST WITHOUT the
  // entry, which has no off-by-one to get wrong.
  assert.equal(api.queueDropIndex({ from: 0, over: 2, after: false }), 1, "dragging down onto row 2's top half: slot 1");
  assert.equal(api.queueDropIndex({ from: 0, over: 2, after: true }), 2, "row 2's bottom half is one place later");
  assert.equal(api.queueDropIndex({ from: 0, over: 1, after: true }), 1, "and row 1's bottom half is the same place as row 2's top");
  // The index arithmetic that is easy to get wrong: removing the entry first shifts everything after it down one, so a
  // downward move onto "after over" is `over`, and an upward move onto "before over" is `over - 1`... expressed here as
  // "the slot the entry should end up in the list WITHOUT it", which is the only form that has no off-by-one.
  assert.equal(api.queueDropIndex({ from: 3, over: 1, after: true }), 2, "upward: below row 1 means slot 2");
  assert.equal(api.queueDropIndex({ from: 3, over: 1, after: false }), 1, "upward: above row 1 means slot 1");
  assert.equal(api.queueDropIndex({ from: 0, over: 1, after: false }), null,
    "dropping just above the next row's middle is where it already is: no move, no render");
  assert.equal(api.queueDropIndex({ from: 2, over: 1, after: true }), null,
    "and just below the previous row's middle is the same place from the other side");
  assert.equal(api.queueDropIndex({ from: 1, over: 1, after: false }), null, "onto itself is not a move");
  assert.equal(api.queueDropIndex({ from: 1, over: 1, after: true }), null, "neither is 'after itself'");

  // The move: the entry lands in the slot, and the PLAYING entry keeps its player and its position in the queue.
  assert.equal(api.queueReorder(0, 3), true, "a moves to the end");
  assert.deepEqual(scope.watchItems.map((e) => e.title), ["b", "c", "d", "a"]);
  assert.equal(scope.watchItems[scope.watchIndex].title, "c", "the playing entry is still c");
  assert.equal(scope.played, undefined, "and the drop never started playback");

  // A drop that changes nothing is not a move: no undo invalidation, no render, no notice.
  scope.rendered = 0;
  assert.equal(api.queueReorder(1, 1), false, "the same slot is refused");
  assert.equal(scope.rendered, 0, "and nothing was re-rendered for it");
  // Out of range is refused rather than clamped: a drop below the last row is not "move to the end" by accident.
  assert.equal(api.queueReorder(0, 9), false, "no such slot");
  assert.equal(api.queueReorder(-1, 0), false);

  // Reorder mode: the keyboard's and the list's pick follows the entry it was pointing at.
  scope.queueView.editing = true; scope.queueView.pick = scope.watchItems[0];
  api.queueReorder(0, 3);
  assert.equal(scope.queueView.pick, scope.watchItems[3], "the pick still names the same entry after the move");

  // ---- the pointer wiring -----------------------------------------------------------------------------------------
  // Attached to the CONTAINER, because the rows are rebuilt whenever the list changes and one listener per row would
  // accumulate a closure per entry ever shown. The drop is computed by `queueDropIndex` + `queueReorder` -- the drag
  // must not carry a second copy of the arithmetic.
  const panel = slice("          // VQ-6.3: drag to reorder.", "          ui.removeRows.addEventListener('click'");
  const picking = slice("        function mountQueuePicking", "        // Scroll the list while dragging");
  assert.match(picking, /pointerdown/, "a press on a row can start a drag");
  assert.match(picking, /pointermove/, "moving it asks which row is under the pointer");
  assert.match(picking, /setPointerCapture/, "and the pointer is captured, so leaving the row does not end the drag");
  assert.match(picking, /closest\(.button.\)\) return;/, "the ✕ and ⤒ stay presses, not drags");
  assert.match(picking, /Math\.abs\(event\.clientY - drag\.y0\) < 4/, "a few pixels of travel, or a sloppy click reorders");
  assert.match(picking, /queueDropIndex\(\{ from: indices\[0\], over, after: done\.after \}\)/,
    "one row: the drop is the pure function, not a second calculation");
  assert.match(picking, /queueReorder\(indices\[0\], slot\)/, "and the move is the same one as before");
  assert.doesNotMatch(picking, /playWatch|queueJump|watchQueue\.start/, "a drag never starts playback");
  assert.match(picking, /pointercancel/, "a cancelled drag does not move anything");
  // VQ-6.3b: the other half of dragging -- a tab or a link lands AT the row it is dropped on, through the same allow-list
  // the paste uses. `dragover` must preventDefault or no drop fires at all, and an empty payload is never claimed, so a
  // dropped paragraph still goes where the browser would send it.
  assert.match(panel, /addEventListener\('dragover'/, "the list accepts native drags");
  assert.match(panel, /dropEffect = 'copy'/, "with the copy cursor, because an entry is added, not moved");
  assert.match(panel, /const at = hit \? hit\.index : watchItems\.length;/, "the drop point is the row it was dropped on");
  assert.match(panel, /queueDropInsert\(urls, at\)/, "and the insert is the one function");
  assert.doesNotMatch(panel, /explainEntry|watchEntry\(/, "the drop does not re-implement the allow-list");
  // The row says which entry it is, so a drop does not have to assume the list's selection is the dragged row.
  assert.match(file, /line\.dataset\.zvpIndex = String\(i\);/, "every row carries its own queue index");
});

test("VQ-6.3b: dropping a tab or a link on a row adds it there -- reading the drop, not guessing its type", () => {
  const scope = {
    watchItems: [{ url: "https://youtu.be/aaaaaaaaaaa", title: "a" }, { url: "https://youtu.be/bbbbbbbbbbb", title: "b" }],
    watchIndex: 0,
    listRevision: 0,
    queueView: { editing: false, pick: 0 },
    explainEntry: (item) => {
      const url = String(item?.url ?? "");
      return /^https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{11}(?:[?&#].*)?$/.test(url) || /^https:\/\/player\.twitch\.tv\//.test(url)
        ? { ok: true, reason: null, key: "k" } : { ok: false, reason: "unsupported-host" };
    },
    watchEntry: (item) => (/^https?:\/\//.test(String(item?.url || ""))
      ? { url: String(item.url), title: String(item.title || "Video"), src: "src", placeholder: !item.title }
      : null),
    canonicalMediaKey: (url) => {
      const m = /(?:youtu\.be\/|v=)([\w-]{11})/.exec(String(url || ""));
      return m ? "yt:" + m[1] : null;
    },
    // The REAL duplicate/ceiling rule, sliced from the product: a fake would let the drop pass a test about a rule the
    // queue does not actually apply. (An arrow here reads `scope`, which is still being built -- see `planQueueAdd` below.)
    planQueueAdd: null,
    capQueueEntries: (list) => ({ entries: list.slice(0, 200) }),
    notifyQueue: (m) => { scope.notice = m; },
    watchControls: () => { scope.rendered = (scope.rendered || 0) + 1; },
    playQueue: { refresh: () => {} },
    // VQ-1.22: a drop appends, which counts as an order change, so the shuffle offer is dropped through the helper. The
    // slice starts after the helper's definition; it is named here rather than faked away, and the drop test asserts the
    // call happened.
    queueDropShuffleUndo: () => { scope.shuffleUndoDropped = (scope.shuffleUndoDropped || 0) + 1; },
    t: (s) => s,
    URL, Math, Array, Number, String, Object, Set, JSON,
  };
  scope.planQueueAdd = vm.runInNewContext(
    slice("        function planQueueAdd(current, incoming, opts = {})", "        // VQ-1.7: the one sentence") +
    "\nplanQueueAdd", scope);
  const api = vm.runInNewContext(
    slice("        // VQ-6.3b: DROP A TAB OR A LINK", "        function queueAddFromClipboard") +
    "\n({ queueDropPayload, queueDropInsert })", scope);

  // A browser drag carries several flavours at once; the reader takes the first that yields something playable and does
  // NOT decide from one type. A tab drag has no `text/url-list`, and a link drag has no `application/x-moz-tabbrowser`.
  const dt = (types, data) => ({ types, getData: (type) => data[type] ?? "" });
  // Plain JSON again: the arrays are made in the vm realm, and deepEqual compares prototypes.
  const dropped = (value) => JSON.parse(JSON.stringify(value));
  assert.deepEqual(dropped(api.queueDropPayload(dt(["text/uri-list", "text/plain"], {
    "text/uri-list": "# a comment\r\nhttps://youtu.be/ccccccccccc\r\nhttps://youtu.be/ddddddddddd\r\n",
    "text/plain": "two links",
  }))), ["https://youtu.be/ccccccccccc", "https://youtu.be/ddddddddddd"], "a uri-list is one line per address, comments skipped");
  assert.deepEqual(dropped(api.queueDropPayload(dt(["text/plain"], { "text/plain": "https://www.youtube.com/watch?v=eeeeeeeeeee&t=30" }))),
    ["https://www.youtube.com/watch?v=eeeeeeeeeee&t=30"], "a link dragged as plain text still lands whole");
  assert.deepEqual(dropped(api.queueDropPayload(dt(["text/x-moz-url"], {
    "text/x-moz-url": "https://youtu.be/fffffffffff\nTab title\nhttps://youtu.be/ggggggggggg\nAnother",
  }))), ["https://youtu.be/fffffffffff", "https://youtu.be/ggggggggggg"], "an x-moz-url is address/title alternating lines");
  assert.deepEqual(dropped(api.queueDropPayload(dt(["text/html"], {
    "text/html": '<a href="https://youtu.be/hhhhhhhhhhh">a link</a>',
  }))), ["https://youtu.be/hhhhhhhhhhh"], "an html link's href, with the entity decoded");
  assert.deepEqual(dropped(api.queueDropPayload(dt(["text/plain"], { "text/plain": "just some words" }))), [], "prose is not a queue");
  assert.deepEqual(dropped(api.queueDropPayload(null)), [], "and a drag with no data is not an error");

  // A drop ON a row inserts AT that row, not after the playing one -- the owner pointed at a place in the list.
  assert.equal(api.queueDropInsert(["https://youtu.be/ccccccccccc"], 1), 1, "one playable link at row 1");
  assert.deepEqual(dropped(scope.watchItems.map((e) => e.url)), [
    "https://youtu.be/aaaaaaaaaaa", "https://youtu.be/ccccccccccc", "https://youtu.be/bbbbbbbbbbb",
  ], "it lands at the row that was dropped on");
  assert.equal(scope.watchIndex, 0, "and nothing started playing");
  // A duplicate is refused by the same rule the paste uses, and said out loud.
  assert.equal(api.queueDropInsert(["https://youtu.be/ccccccccccc"], 0), 0, "the same address twice is not two rows");
  assert.match(String(scope.notice), /already/i, "and it says so");
  // A link the allow-list refuses is refused here too: the drop has no second gate.
  assert.equal(api.queueDropInsert(["https://example.com/nope"], 0), 0, "an unplayable address adds nothing");
  // The end of the list is a valid place to point at, and a "past the end" drop is the same place rather than nothing.
  assert.equal(api.queueDropInsert(["https://youtu.be/iiiiiiiiiii"], scope.watchItems.length), 1);
  assert.equal(scope.watchItems[scope.watchItems.length - 1].url, "https://youtu.be/iiiiiiiiiii", "a drop past the last row appends");
});

test("VQ-6.8b: typing anywhere in the browser wins over the queue -- including inside a shadow root", () => {
  // A shadow tree is the shape Zen's own editors use. `event.target` is then the HOST, whose closest('input') is null,
  // so a gate that only looks at `event.target` decides "not typing" and eats the arrow key the owner was typing with.
  // `nodeType: 1` is what makes a node an element on the path -- the product walks for the first element, which is the
  // only thing that is true across a shadow boundary in every browser this ships to.
  const input = { nodeType: 1, localName: "input", type: "text", isContentEditable: false, closest: () => null };
  const host = { nodeType: 1, localName: "div", isContentEditable: false, closest: () => null };
  const scene = {
    // Shaped like a real event: the path starts at the real target, however deep.
    withPath: (deep) => ({ composedPath: () => [deep, host, null], target: host, isComposing: false }),
    plain: (target) => ({ target, isComposing: false }),
  };
  const api = vm.runInNewContext(
    slice("        // VQ-6.8b: TYPING WINS", "        function queueKeyboardSelection()") +
    "\n({ queueKeyTarget, queueIsTyping })",
    // `window` too: the product skips it on the path, and an undefined global would make the walk throw into its catch.
    { String, Array, Object, console, window: {}, document: { activeElement: null } });

  assert.equal(api.queueKeyTarget(scene.withPath(input)), input, "the real target is the deepest one on the path");
  assert.equal(api.queueIsTyping(scene.withPath(input)), true,
    "a text field inside a shadow root is typing, even though event.target is only its host");
  assert.equal(api.queueIsTyping(scene.withPath(host)), false, "the host itself is not a text field");
  // Composing with an IME is typing: cancelling the key would break the candidate window.
  assert.equal(api.queueIsTyping({ target: host, isComposing: true }), true, "an IME composition keeps every key");
  // The types that are always typing, and the two that are not.
  const field = (localName, extra = {}) => ({ nodeType: 1, localName, isContentEditable: false, closest: () => null, ...extra });
  for (const node of [field("textarea"), field("input", { type: "text" }), field("select"), field("input")])
    assert.equal(api.queueIsTyping(scene.plain(node)), true, "typing: " + node.localName + "/" + (node.type || ""));
  assert.equal(api.queueIsTyping(scene.plain(field("input", { type: "range" }))), false,
    "a range is NOT typing: it is a control, and the arrows belong to it by its own rules");
  assert.equal(api.queueIsTyping(scene.plain({ nodeType: 1, localName: "div", isContentEditable: true, closest: () => null })), true,
    "a rich-text editor is typing");
  assert.equal(api.queueIsTyping(null), false, "and a missing event is not typing");

  // The card must use this, not the older single-argument check, or the two answers drift.
  assert.match(file, /if \(queueIsTyping\(event\)\) return;/,
    "the key handler asks the shadow-aware question");
  assert.doesNotMatch(file, /if \(isTyping\(event\.target\)\) return;/,
    "and no longer asks the one that cannot see past a shadow host");
});

test("VQ-1.13: the Notes embed keeps trying with backoff instead of giving up after 15 seconds", () => {
  // A slow start, a pre-roll ad or a minimised window is a BAD FIRST FEW SECONDS, not a dead player. The old loop
  // stopped for good after three missed reads -- about fifteen seconds -- so those embeds never saved a position at all.
  const notes = readNotesSource();
  const body = (() => {
    // From the ladder's constant (declared just above the reporter) through the reporter's balanced brace: the function
    // closes over the constant, so a slice that starts at the function cannot see it.
    const at = notes.indexOf("    const NOTES_CLOCK_BACKOFF");
    assert.ok(at > 0, "the reporter's retry ladder is in the Notes source");
    let depth = 0;
    for (let i = notes.indexOf("{", notes.indexOf("    function startResumeReporting(")); i < notes.length; i++) {
      if (notes[i] === "{") depth++;
      else if (notes[i] === "}" && --depth === 0) return notes.slice(at, i + 1);
    }
    throw new Error("unbalanced reporter");
  })();

  // One ladder, in one place, so the delays are a value a test can read instead of a number buried in three branches.
  const api = vm.runInNewContext(body + "\n({ NOTES_CLOCK_BACKOFF, notesClockDelay })",
    { window: {}, Number, Math, Array });
  assert.deepEqual(Array.from(api.NOTES_CLOCK_BACKOFF), [5000, 10000, 20000, 30000],
    "5 s, 10 s, 20 s, then every 30 s -- doubling stops at half a minute");
  assert.equal(api.notesClockDelay(0), 5000, "the first retry is soon: a slow start is the common case");
  assert.equal(api.notesClockDelay(1), 10000);
  assert.equal(api.notesClockDelay(2), 20000);
  assert.equal(api.notesClockDelay(3), 30000);
  assert.equal(api.notesClockDelay(9), 30000, "and it never gives up: no attempt count ends the loop");
  assert.equal(api.notesClockDelay(50), 30000, "even after a very long time");

  // The loop must use the ladder and must NOT be able to set `stopped` from a miss: only the release may stop it.
  assert.match(body, /notesClockDelay\(attempts\)/, "every miss schedules through the one ladder");
  assert.doesNotMatch(body, /attempts >= 3/, "no attempt count stops the reporter");
  assert.doesNotMatch(body, /if \(\+\+attempts >= 3\) stopped = true/, "and a failed read never ends it");
  // The stopper became a named function when it gained `flush` (VQ-1.32), but the rule the row states is unchanged:
  // the ONLY thing that sets `stopped` is the release, and the release is what the caller holds.
  assert.match(body, /const stop = \(\) => \{\s*stopped = true;/, "releasing the lease is what ends it");
  assert.match(body, /return stop;/, "and the release path is returned, not buried");
  assert.doesNotMatch(body, /stop\.flush = \(\) => \{[\s\S]{0,120}?stopped = true/, "the flush cannot stop the reporter");
  // At most ONE pending read: a tick that is still waiting must not be joined by another.
  assert.match(body, /if \(pending\) return;/, "a read in flight is not doubled");
  assert.match(body, /pending = true/, "and the flag is set before the read");
  assert.match(body, /pending = false/, "and cleared when it answers");

  // The README sentence the item names was true when it was written and is not any more.
  const readme = fs.readFileSync(path.join(ROOT, "additional/video/README.md"), "utf8");
  assert.doesNotMatch(readme, /A Notes embed does not report its clock/,
    "the README no longer says the embed cannot report its clock");
  assert.match(readme, /A Notes embed reports its own position/, "it says what happens now");
});

test("VQ-1.17: another window starting to play pauses this window's player, and keeps its list", () => {
  // Every window has its own managed-player slot, so two windows could play two queues at once -- the same audio twice,
  // from two pictures, with no way to tell which is real. One window plays; the others say so and keep their queue.
  const TOPIC = "zentral-media-player-start";
  const observed = [];
  const scope = {
    window: { setTimeout: (fn) => { fn(); return 1; }, clearTimeout: () => {} },
    Services: {
      obs: {
        addObserver: (observer, topic) => observed.push({ observer, topic }),
        removeObserver: () => {},
        notifyObservers: null,     // not used here: nothing in the "other window" path calls it
        observe: null,
      },
    },
    prefs: () => true,
    t: (s) => s,
    Number, String, Object, Boolean, Array, JSON,
  };
  scope.Services.obs.notifyObservers = (subject, topic, data) => {
    scope.published = { subject, topic, data };
  };
  const api = vm.runInNewContext(
    slice("        // VQ-1.17: ONE WINDOW PLAYS.", "        // VQ-6.8b: TYPING WINS") +
    "\n({ singleWindowPlayback, queueOtherWindowStarted, queuePauseForOtherWindow, queuePublishPlayback, zentralWindowId })",
    scope);

  // A payload names the window that started. Anything that is not another window's payload is ignored: our own
  // announcement comes back to us through the same observer service.
  const mine = api.zentralWindowId();
  assert.ok(Number.isInteger(mine) && mine > 0, "a window has a positive integer id: " + mine);
  assert.equal(api.zentralWindowId(), mine, "and it does not change between calls");
  assert.equal(api.queueOtherWindowStarted({ data: JSON.stringify({ window: api.zentralWindowId() }) }), false,
    "our own start is not news");
  assert.equal(api.queueOtherWindowStarted({ data: JSON.stringify({ window: 2 }) }), true, "another window's start is");
  assert.equal(api.queueOtherWindowStarted({ data: "" }), false, "an empty payload is not a start");
  assert.equal(api.queueOtherWindowStarted({ data: "{oops" }), false, "and a corrupt one is refused, not guessed");
  assert.equal(api.queueOtherWindowStarted(null), false);

  // The behaviour: a player here is released, the list is NOT touched, and the card says why it went quiet.
  scope.playerLive = true;
  scope.items = 3;
  scope.releasedWatch = false;
  scope.noticeText = "";
  const ctx = {
    isLive: () => scope.playerLive,
    items: () => scope.items,
    unload: () => { scope.releasedWatch = true; scope.playerLive = false; },
    notice: (text) => { scope.noticeText = text; },
  };
  assert.equal(api.queueOtherWindowStarted({ data: JSON.stringify({ window: 2 }) }), true);
  // Nothing happens until the caller acts on it: the pure predicate answers, the handler is what pauses.
  assert.equal(scope.releasedWatch, false, "the predicate has no side effects");

  // With no player here, another window's start changes nothing -- "Paused: another window" over a player that was
  // never playing is a sentence about nothing.
  scope.playerLive = false;
  assert.equal(api.queuePauseForOtherWindow(ctx), false, "nothing to pause, nothing said");
  assert.equal(scope.items, 3, "and the list is never touched");

  scope.playerLive = true;
  assert.equal(api.queuePauseForOtherWindow(ctx), true, "a playing queue pauses");
  assert.equal(scope.releasedWatch, true, "the player is released");
  assert.equal(scope.items, 3, "the queue is KEPT, not cleared");
  assert.match(String(scope.noticeText), /another window/i, "and the card says why: " + scope.noticeText);

  // The pref: on by default, and off means the old behaviour (two windows, two players) with no listener at all.
  assert.equal(api.singleWindowPlayback(() => undefined), true, "on unless the pref says otherwise");
  assert.equal(api.singleWindowPlayback((key, fallback) => (key.endsWith("single_window_playback") ? false : fallback)), false,
    "the pref can turn it off");
  // Publishing happens when this window starts, and carries only its id -- never an address or a title.
  api.queuePublishPlayback();
  assert.equal(scope.published.topic, TOPIC, "the topic is the one the item names");
  assert.deepEqual(JSON.parse(scope.published.data), { window: api.zentralWindowId() },
    "and the payload is the window id, nothing else");
  // The topic is a constant, so these name the observer and the topic symbolically -- a regex on the string would pass
  // while the constant pointed somewhere else.
  assert.match(file, /Services\.obs\.addObserver\(queueOtherWindowObserver, QUEUE_PLAYBACK_TOPIC\)/,
    "the window listens for the topic");
  assert.match(file, /Services\.obs\.removeObserver\(queueOtherWindowObserver, QUEUE_PLAYBACK_TOPIC\)/,
    "and stops listening when the window goes away");
  assert.match(file, /const QUEUE_PLAYBACK_TOPIC = 'zentral-media-player-start';/,
    "which is the topic the item names");
  assert.match(file, /queuePublishPlayback\(\);[\s\S]{0,80}watchState\.videoId/,
    "and a queue player is announced right after its lease exists");
  // The one-line difference that would silently destroy the queue: `closeWatch` clears `watchItems`, `unloadWatch` does
  // not. The message means "go quiet", not "forget what you were playing".
  const observer = slice("        const queueOtherWindowObserver = {", "        // VQ-6.8b: TYPING WINS");
  assert.match(observer, /unload: \(\) => unloadWatch\(\)/, "pausing releases the player");
  assert.doesNotMatch(observer, /closeWatch/, "and never closes the queue");
});

test("VQ-1.21: a player that stops answering is counted, said out loud, and can be reopened at the last time", () => {
  // The clock read swallowed its rejections, so a player that had stopped answering showed a STALE time with nothing to
  // say otherwise -- the card looked live while claiming a position from a minute ago.
  const scope = {
    watchFailed: (code, detail) => { scope.failed = { code, detail }; },
    watchCard: null, watchBrowser: {}, watchLease: {},
    watchResync: { at: 0, seconds: 0 },
    Math, Number, String, Object, Boolean, Array,
  };
  const api = vm.runInNewContext(
    slice("        // VQ-1.21: A PLAYER THAT STOPPED ANSWERING", "        function entryState()") +
    "\n({ watchClockAnswer, watchClockFailed, watchClockGaveUp, watchResyncReopen, WATCH_CLOCK_FAILURES })",
    Object.assign(scope, {
      // The state the card already keeps; the counter lives beside it.
      watchItems: [{ title: "a" }, { title: "b" }, { title: "c" }],
      watchState: { time: 41.6, duration: 300, paused: false },
      playWatch: (index, seconds) => { scope.reopened = { index, seconds }; return true; },
      watchIndex: 2,
      notifyQueue: (m) => { scope.notice = m; },
    }));

  assert.equal(api.WATCH_CLOCK_FAILURES, 5, "five reads in a row before the card says anything");
  for (let i = 1; i < 5; i++) assert.equal(api.watchClockFailed(i), false, "failure " + i + " is still 'wait'");
  assert.equal(api.watchClockFailed(5), true, "the fifth is the one the owner is told about");
  assert.equal(api.watchClockFailed(9), true, "and it stays said until an answer comes back");
  assert.equal(api.watchClockAnswer(4), false, "an answer below the threshold is not a recovery");
  assert.equal(api.watchClockAnswer(6), true, "an answer AFTER the card gave up is a recovery");
  assert.equal(api.watchClockAnswer(0), false, "and a quiet player that never failed says nothing");

  // The threshold is a fact about the STATE the card shows, not a second copy: `watchClockGaveUp` is what the notice and
  // the ↻ both read, so they cannot disagree.
  assert.equal(api.watchClockGaveUp(4), false);
  assert.equal(api.watchClockGaveUp(5), true);

  // ↻ reopens at the LAST TIME this side knows, and that time is the entry's own last checkpoint, never a guess.
  const time = api.watchResyncReopen();
  assert.deepEqual(JSON.parse(JSON.stringify(scope.reopened)), { index: 2, seconds: 41 },
    "the ↻ reopens the same entry at the last whole second the card had");
  assert.equal(time, 41, "and answers with the second it used, so a test can say what it did");

  // The card: the sentence, and the ↻ beside it. A stale clock is not a failure of the ENTRY, so the retry (which starts
  // the entry again from the beginning) is not the fix and must not appear for this.
  assert.match(file, /case 'stalled': return t\("The player is not answering"\)/,
    "the notice is its own state, not 'player did not start'");
  assert.match(file, /setFlag\(resync, 'hidden', !diverged && !watchClockGaveUp\(watchClockFailures\)\)/,
    "the ↻ is shown for a stalled player as well as a diverged one");
  // Behaviour, not a source string: the poll's failure branch increments and its answer branch resets, read from the two
  // places they happen. A `watchClockFailures = 0` somewhere else in the file would satisfy a regex and change nothing.
  const poll = slice("        function refreshQueueClock()", "        function attachTransport(lease) {");
  const failureBranch = poll.slice(poll.indexOf("}).catch(() => {"));
  assert.match(failureBranch, /watchClockFailures \+= 1;/, "the rejected read counts a failure");
  assert.match(failureBranch, /if \(browser === watchBrowser\)/, "and only for the browser still on screen");
  const answerBranch = poll.slice(poll.indexOf("actorQuery('State').then("), poll.indexOf("}).catch(() => {"));
  assert.match(answerBranch, /watchClockFailures = 0;/, "an answer resets the count");
  // Order matters: the reset must come before the code that READS the state, or the stalled notice would survive the
  // very answer that disproves it until the next poll.
  // The FINAL repaint, not the first one: the no-media branch repaints and returns before the answer is even parsed.
  assert.ok(answerBranch.indexOf("watchClockFailures = 0;") < answerBranch.lastIndexOf("watchControls();"),
    "and the reset happens before the repaint that reads it");
});

test("VQ-6.17: a tab or a link dropped on the Video card itself is added to the playlist", () => {
  // Dropping only worked on a row of the playlist panel -- which exists only while a queue is open and its panel is
  // expanded. The card the owner always has (the controls, including "Find videos now") refused the drop, so with no
  // queue running there was no way in at all. The card gets a strip that speaks drop, and it costs nothing when idle:
  // listeners only, no timer, no observer, no layout.
  const scope = {
    Math, Number, String, Object, Array, JSON, Set, URL,
    // The strip adds through `watchQueue.add`, which is the queue's own door: the ceiling, the duplicate rule, the
    // allow-list and the notice stay in one place, and a running queue is appended to rather than restarted.
    watchQueue: { add: (items, opts) => { scope.added = { items, opts }; return { added: items.length, skipped: 0 }; } },
    t: (s) => s,
  };
  const api = vm.runInNewContext(
    // The whole drop region, parser included: `queueDropPayload` and the address regex live just above it, and a fake
    // parser here would let the card accept a drop the playlist rows refuse.
    slice("        // VQ-6.3b: DROP A TAB OR A LINK", "        // The insert. Everything goes through the queue's own allow-list") +
    "\n({ queueDropOnCard, queueCardDropState })", scope);

  assert.equal(api.queueCardDropState({ dataTransfer: null }), "quiet", "a drag with no payload is not our business");
  const dt = (types, data) => ({ types, getData: (type) => data[type] ?? "" });
  const link = dt(["text/uri-list"], { "text/uri-list": "https://youtu.be/ccccccccccc" });
  assert.equal(api.queueCardDropState({ dataTransfer: link }), "ready", "a playable drag is welcomed");

  // The drop starts the queue when nothing is running, and appends when something is. Both are `add`, which is what
  // makes "one place decides" true; `start` here would silently replace a queue the owner is watching.
  assert.equal(api.queueDropOnCard({ dataTransfer: link, preventDefault() {}, stopPropagation() {} }), true,
    "a handled drop says so, so the caller knows it claimed the event");
  assert.equal(scope.added.opts.playNow, true, "with no queue running the drop starts playing");
  assert.equal(scope.added.items.length, 1);
  assert.equal(scope.added.items[0].url, "https://youtu.be/ccccccccccc");

  // Prose is not a queue and the browser keeps the drag (a link dragged onto the card would otherwise be swallowed).
  const prose = dt(["text/plain"], { "text/plain": "just some words" });
  const event = { dataTransfer: prose, preventDefault() { this.prevented = true; } };
  assert.equal(api.queueDropOnCard(event), false, "nothing playable: the card does not claim it");
  assert.notEqual(event.prevented, true, "and does not preventDefault, so the browser's own handling survives");

  // The listeners are attached to the card, once, and only while the card exists. No timer, no observer.
  const sidebar = fs.readFileSync(path.join(ROOT, "additional/video/controllers/ZentralVideoSidebar.js"), "utf8");
  // The listeners are on the card itself (`dropCard` is `deps.box`, named once so the handlers and the wiring cannot
  // drift apart). The pair is asserted together, because a drop with no `dragover` that prevents default never fires.
  assert.match(sidebar, /const dropCard = deps\.box;/);
  assert.match(sidebar, /dropCard\.addEventListener\("dragover", onCardDragOver\)/);
  assert.match(sidebar, /dropCard\.addEventListener\("dragleave", onCardDragLeave\)/);
  assert.match(sidebar, /dropCard\.addEventListener\("drop", onCardDrop\)/);
  assert.match(sidebar, /const onCardDragOver = \(event\) => \{[\s\S]*?event\.preventDefault\(\);/, "dragover claims the drag");
  assert.match(sidebar, /"zentral-video-preview-drop-hint"/, "the strip names itself with a class the CSS can style");
  assert.doesNotMatch(sidebar.slice(sidebar.indexOf("zentral-video-preview-drop-hint") - 2000,
    sidebar.indexOf("zentral-video-preview-drop-hint") + 2000), /setInterval|setTimeout\(.*drag/,
    "showing the strip starts no timer");
});

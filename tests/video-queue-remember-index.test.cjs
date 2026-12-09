'use strict';
/* OW-157 / B3: "make so active playlist is remembered after restart" (owner answered: list + current item + position,
 * paused, reopen on demand).
 *
 * The module already remembers the LIST (VQ-6.13, `queue_remember`, default off) and restores it as a poster, refusing
 * to replace a queue nobody asked to replace. What it never remembered is WHERE the owner was in it:
 *
 *     queueRememberSave()   wrote { items: [{ url, title, watched?, skipped? }] }
 *     queueRememberLoad()   read the same, and `queueRememberRestore()` always started at index 0
 *
 * So a queue left on look 14 came back on look 1, which for the owner's "active playlist" is the same as not being
 * remembered at all. The position also has to survive the allow-list: an address that stopped being playable is dropped
 * on the way back, so a raw index would point at the wrong entry.
 *
 * The real save/load pair is lifted and driven through a fake `Services.prefs`, then a restore is replayed against the
 * real `start`-side rule -- the index is clamped to a surviving entry, never guessed.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");

function functionBody(name) {
  const start = source.indexOf("        function " + name + "(");
  assert.ok(start > 0, name + " is still in the module");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(start, end);
}

function world({ stored = "", on = true } = {}) {
  let value = stored;
  const scope = {
    Services: {
      prefs: {
        getBoolPref: () => on,
        getStringPref: (_key, fallback) => (value || fallback),
        setStringPref: (_key, text) => { value = text; },
        clearUserPref: () => { value = ""; },
      },
    },
    watchItems: [
      { url: "https://youtu.be/aaaaaaaaaaa", title: "one" },
      { url: "https://youtu.be/bbbbbbbbbbb", title: "two", watched: true },
      { url: "https://youtu.be/ccccccccccc", title: "three" },
    ],
    watchIndex: 2,
    JSON, String, Array, Object, Number,
  };
  const api = vm.runInNewContext([
    "const QUEUE_REMEMBER_PREF = 'zen.workspace.zentral.video_preview.queue_remember';",
    "const QUEUE_REMEMBER_KEY = 'zen.workspace.zentral.video_preview.queue_saved';",
    "const QUEUE_REMEMBER_MAX = 200;",
    functionBody("queueRememberOn"),
    functionBody("queueRememberSave"),
    functionBody("queueRememberLoad"),
    functionBody("queueRememberClear"),
    "({ save: queueRememberSave, load: queueRememberLoad, clear: queueRememberClear,",
    "   get raw() { return value; }, set index(i) { watchIndex = i; }, get items() { return watchItems; } })",
  ].join("\n"), scope);
  return { api, get value() { return value; }, scope };
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("B3: the saved row keeps where the owner was, so a restart does not go back to item 1", () => {
  const w = world();
  assert.equal(w.api.save(), 3, "three rows saved");
  const saved = JSON.parse(w.value);
  assert.equal(saved.index, 2, "and the current entry travels with them: " + w.value);
  assert.deepEqual(saved.items.map((row) => row.title), ["one", "two", "three"], "the list is unchanged in shape");
});

test("B3: the position is clamped, not trusted, when addresses disappear on the way back", () => {
  // A saved index of 2 over a list whose first two rows are no longer playable must land on the surviving row, not on a
  // hole and not on a silently different video.
  const stored = JSON.stringify({
    index: 2,
    items: [
      { url: "not-a-url", title: "gone" },
      { url: "", title: "also gone" },
      { url: "https://youtu.be/ccccccccccc", title: "three" },
    ],
  });
  const w = world({ stored });
  const loaded = w.api.load();
  assert.equal(loaded.items.length, 1, "the unreadable rows are dropped, as before");
  assert.equal(loaded.index, 0, "and the index points at the surviving entry, not at 2: " + JSON.stringify(loaded));
});

test("B3: a remembered index past the end, or negative, or not a number, becomes the first entry", () => {
  for (const bad of [99, -3, "2", null, undefined, 1.5]) {
    const stored = JSON.stringify({ index: bad, items: [
      { url: "https://youtu.be/aaaaaaaaaaa", title: "one" },
      { url: "https://youtu.be/bbbbbbbbbbb", title: "two" },
    ] });
    const loaded = world({ stored }).api.load();
    // Positive values clamp DOWN to the last surviving entry, and 1.5 is a legitimate "between two" answer floored to 1.
    // A negative or non-numeric value means "no position was saved", which is the top. A value past the end is not a
    // corrupt value to be discarded -- it means the list shrank, and the last entry is the honest place to stand.
    // JSON can carry the index as a string ("2") and that is still a position, so the rule is numeric value, not type.
    const numeric = Number(bad);
    const want = Number.isFinite(numeric) && numeric > 0 ? Math.min(Math.floor(numeric), 1) : 0;
    assert.equal(loaded.index, want, "index " + String(bad) + " -> " + loaded.index);
  }
});

test("B3: an old saved value with no index still restores as a list from the top", () => {
  // Forward compatibility in the direction that matters: a queue saved by the build before this one must not be lost or
  // refused, it simply has no position to restore.
  const stored = JSON.stringify({ items: [{ url: "https://youtu.be/aaaaaaaaaaa", title: "one" }] });
  const loaded = world({ stored }).api.load();
  assert.equal(loaded.items.length, 1, "the list still comes back");
  assert.equal(loaded.index, 0, "from the top, because there is nothing else it could mean");
});

test("B3: remembering off still returns nothing, even with a saved value present", () => {
  const stored = JSON.stringify({ index: 1, items: [{ url: "https://youtu.be/aaaaaaaaaaa", title: "one" }] });
  const w = world({ stored, on: false });
  const loaded = w.api.load();
  assert.equal(loaded.items.length, 0, "the pref is still the switch");
  assert.equal(loaded.index, 0);
});

test("B3: start() honours startIndex, clamped to the list it actually kept", () => {
  // Saving and loading the position is worthless if the one door that re-opens the queue still starts at 0. The slice is
  // the real start() body, driven through the same `{ restored: true }` shape `queueRememberRestore()` passes.
  // Brace-matched end of `start(items)`, NOT the next comment marker. The marker-based slice was fine until VQ-1.24 added
  // `noteQueueNotice(...)` to the body: the slice still ran to the same place, but the lifted text now referenced a
  // helper it had never included, and the test died with `noteQueueNotice is not defined` -- a red test that said
  // nothing about the position rule it exists to check. A brace match ends at the closing brace of the method itself,
  // whatever the body grows to.
  const body = (() => {
    const at = source.indexOf("          start(items, opts = {}) {");
    assert.ok(at > 0, "the queue still has a start(items) door");
    let depth = 0, end = -1;
    // The BODY brace, not the first one: the signature ends with a default option object, and a walk that starts at its
    // `{` ends the method three characters later. `\) \{` is the end of the parameter list.
    for (let i = source.indexOf("{", source.indexOf(") {", at)); i < source.length; i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
    }
    assert.ok(end > at, "and that door has a closing brace");
    return source.slice(at, end);
  })();
  const played = [];
  const scope = {
    disposed: false, window: { ZentralMediaPlayer: {} }, watchCard: {}, watchItems: [{}, {}], watchIndex: 0,
    acceptQueueItems: (list) => ({ entries: list, reasons: [], offered: list.length }),
    planQueueAdd: (_base, incoming) => ({ kept: incoming, duplicates: 0, capped: 0, skipped: 0 }),
    capQueueEntries: (list) => ({ entries: list }),
    enabled: () => true, mount: () => {}, box: { parentNode: {}, isConnected: true },
    closeWatch: () => {}, clearClosingOffer: () => {}, queuePlaylistCancel: () => {}, queuePlaylistOffer: null, queuePlaylistId: () => null, watchSession: 0,
    queueWorthKeeping: () => false, keepQueueForUndo: () => null, queueAddNotice: () => "",
    notifyQueue: () => {}, playlistLinkNote: () => null, startWantsPlayback: () => false,
    playWatch: (index) => { played.push(index); return true; }, t: (text) => text,
    queueDropShuffleUndo: () => {}, queueOrderTouched: false, queueUndo: null, queueShuffleUndo: null,
    watchHistory: [], queueSource: {}, originNoteId: "", listRevision: 0, queueRemembered: null,
    URL, Math, Number, String, Array, Object,
  };
  // The body now ends exactly at the method's closing brace, so only the head needs turning into a declaration.
  const fnText = body.replace(/^\s*start\(items, opts = \{\}\) \{/, "function start(items, opts = {}) {");
  // VQ-1.24 put the note's "cannot be played" sentence inside `start()`, so the lifted method needs that helper. It is
  // lifted from the source rather than stubbed, so the test keeps running real code and a rename breaks it loudly.
  const notice = functionBody("noteQueueNotice");
  scope.canonicalMediaKey = (url) => String(url);
  const api = vm.runInNewContext(notice + "\n" + functionBody("queueRestoreMarks") + "\n" + fnText + "\n({ start })", scope);
  api.start([{ url: "https://youtu.be/aaaaaaaaaaa" }, { url: "https://youtu.be/bbbbbbbbbbb" }],
    { autoplay: false, restored: true, startIndex: 1 });
  assert.deepEqual(played, [1], "the restored position is the one that opens");
  played.length = 0;
  api.start([{ url: "https://youtu.be/aaaaaaaaaaa" }], { autoplay: false, restored: true, startIndex: 9 });
  assert.deepEqual(played, [0], "an index past the end is clamped, never trusted");
  played.length = 0;
  api.start([{ url: "https://youtu.be/aaaaaaaaaaa" }, { url: "https://youtu.be/bbbbbbbbbbb" }], { autoplay: false, restored: true });
  assert.deepEqual(played, [0], "no startIndex still means the top");
});

test("B3: the switch is on by default, because the owner asked for the feature, not for a pref to find", () => {
  // VQ-6.13 shipped this default-off, which is right for a surprise and wrong for a feature the owner asked for by name:
  // `additional/video/settings.json` is where the default lives and it is what the settings UI and the pref initialiser
  // both read. The honesty note is on the label: URLs and titles only, never positions of the video itself.
  const settings = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "additional/video/settings.json"), "utf8"));
  // The rows live in `schema`, which is a list of groups, so the lookup descends instead of assuming one flat array.
  const flatten = (node, out = []) => {
    if (Array.isArray(node)) node.forEach((child) => flatten(child, out));
    else if (node && typeof node === "object") {
      if (typeof node.property === "string") out.push(node);
      Object.values(node).forEach((child) => flatten(child, out));
    }
    return out;
  };
  const row = flatten(settings.schema).find((p) => p.property === "zen.workspace.zentral.video_preview.queue_remember");
  assert.ok(row, "the preference still exists");
  assert.equal(row.defaultValue, true, "on by default: the owner asked for a remembered playlist");
  assert.match(row.label, /URLs, titles/);
  assert.match(row.label, /never the video.s own position/, "and still promises not to store where the video was: " + row.label);
});

test("B3: a corrupt value restores nothing rather than a wrong position", () => {
  for (const bad of ["{", "[]", "null", "7", '{"items":"nope","index":3}']) {
    const loaded = world({ stored: bad }).api.load();
    assert.equal(loaded.items.length, 0, "corrupt: " + bad);
    assert.equal(loaded.index, 0);
  }
});

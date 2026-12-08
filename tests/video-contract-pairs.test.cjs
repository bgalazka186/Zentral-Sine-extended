'use strict';
/* EVERY PAIR OF FILES THAT TALKS IS CHECKED AS A PAIR (docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md §10.2).
 *
 * Almost every video bug this round had the same shape: two halves, each tested alone, and the
 * contract between them written down nowhere. The ones already fixed, now pinned:
 *
 *   parent → actor   kinds and payload fields          (capture-channel, transport-lease-payload)
 *   actor  → parent  the `Ready`/`Preview` fingerprints (video-build-contract)
 *   actor  ⇄ frame   the same renderer in both         (frame-bridge-availability)
 *
 * This file covers the pairs that were still only checked one-way or not at all. Each section
 * reads BOTH sides out of the real sources and compares them. Where a shared module exists
 * (`ZentralVideoCaptionLayout.js`) the pair must use the SAME one, not two copies.
 *
 * A finding here is a real defect, not a style note: every assertion below names the owner
 * symptom it would cause. Fixing what it finds is a separate, red-first change.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const OF = {
  preview: 'additional/video/ZentralVideoPreview.uc.js',
  transport: 'additional/video/controllers/ZentralVideoTransport.js',
  sidebar: 'additional/video/controllers/ZentralVideoSidebar.js',
  rendering: 'additional/video/controllers/ZentralVideoRendering.js',
  diagnostics: 'additional/video/controllers/ZentralVideoDiagnostics.js',
  actor: 'additional/video/content/ZentralVideoActor.sys.mjs',
  frame: 'additional/video/content/ZentralVideoFrame.js',
  layout: 'additional/video/controllers/ZentralVideoCaptionLayout.js',
};
const text = Object.fromEntries(Object.entries(OF).map(([key, rel]) => [key, read(rel)]));

let passed = 0;
const ok = (name) => { passed++; console.log('ok -', name); };

/** The kinds a helper answers, from its own switch. */
function kinds(src) {
  return new Set([...src.matchAll(/message\.name === "([A-Za-z]+)"/g)].map((m) => m[1]));
}
/** The action strings a `Control` handler switches on, inside its own function. */
function controlActions(src, signature) {
  const at = src.indexOf(signature);
  assert.ok(at > 0, 'no ' + signature);
  const block = src.slice(at, src.indexOf("\n  }", at));
  return new Set([...block.matchAll(/case "([A-Za-z]+)":/g)].map((m) => m[1]));
}
/** `action: "x"` literals anywhere in a file (the callers). */
function sentActions(src) {
  return new Set([...src.matchAll(/action: "([A-Za-z]+)"/g)].map((m) => m[1]));
}
/** The payload a `Preview` request really carries, from the call site in Rendering. */
function previewPayload(src) {
  const at = src.indexOf('deps.playerQuery(browser, mode, "Preview", {');
  assert.ok(at > 0, 'no Preview call site');
  const block = src.slice(at, src.indexOf("\n          });", at));
  return new Set([...block.matchAll(/^\s{12}([A-Za-z]+):/gm)].map((m) => m[1]));
}
/** The fields a `start()` answer returns, matched between the two renderers.
 *  The actor's copy is indented four spaces deeper than the frame helper's, so the key pattern
 *  is indent-agnostic and the object ends at its own closing `};`. */
function startReplyFields(src) {
  const match = /return \{\n\s+ok: true,\n\s+mode,\n([\s\S]*?)\n\s*\};/.exec(src);
  assert.ok(match, 'no Preview reply object');
  return [...match[1].matchAll(/^\s*([A-Za-z]+):/gm)].map((m) => m[1]);
}
/** A health reply's OWN keys: brace depth is tracked so a nested `tracks: [{...}]` entry cannot be
 *  mistaken for a field of the reply, and a key whose value spans lines is still counted. An earlier
 *  version only counted lines that ENDED at depth 0 and lost `tracks` in the frame copy, which this
 *  test then reported as a source difference -- the reader was the bug, not the helper. */
function healthFields(src) {
  const at = src.indexOf("health() {");
  assert.ok(at > 0, 'no health()');
  const block = src.slice(at);
  const open = /return \{\n(\s+)ok,\n/.exec(block);
  assert.ok(open, 'health() has a reply object');
  const keys = ["ok"];
  let depth = 0;
  for (const line of block.slice(open.index + open[0].length).split("\n")) {
    // A field of the reply is a line that STARTS at depth 0 and names `key:` or `key,`.
    if (depth === 0) {
      const key = /^\s*([A-Za-z]+)[,:]/.exec(line);
      if (key) keys.push(key[1]);
    }
    for (const char of line) {
      if (char === "{" || char === "[") depth++;
      else if (char === "}" || char === "]") depth--;
    }
    if (depth < 0) break; // the reply closed
  }
  return keys;
}

// ---- 1. parent → actor: the `Preview` payload is one the actor destructures -------------
{
  const sent = previewPayload(text.rendering);
  const at = text.actor.indexOf("  async start({");
  const accepted = new Set([...text.actor.slice(at, text.actor.indexOf("} = {})", at))
    .matchAll(/^\s{4}([A-Za-z]+)(?: =|,)/gm)].map((m) => m[1]));
  const unbounded = [];
  for (const field of sent) {
    if (accepted.has(field)) continue;
    // The actor ends its destructuring with `...message.data` (sameDocument + the lease), so a
    // field it does not name is not lost -- but it is also not honoured, which is how a payload
    // field can be sent for a whole round and do nothing. Name every such field here.
    unbounded.push(field);
  }
  assert.deepEqual(unbounded.sort(), [],
    "fields the parent sends that the actor never destructures have no effect at all " +
      "(the reply looks fine, the mode silently ignores the setting): " + unbounded.join(", "));
  ok("the parent's Preview payload is destructured by the actor, field by field");
}

// ---- 2. callers → actor: `Control` actions, both sides of the wire ---------------------
{
  const actorActions = controlActions(text.actor, "  control({ id, action, value");
  // The sidebar's own calls are the literal `control("x")` arguments.
  const sidebarActions = new Set([...text.sidebar.matchAll(/control\("([A-Za-z]+)"/g)].map((m) => m[1]));
  // The queue funnels everything through `queueControl(kind)` into `sendTransport`, so its
  // actions are the string literals in those two functions.
  const start = text.preview.indexOf("function queueControl(kind, value)");
  assert.ok(start > 0, 'the queue has one control funnel');
  const quest = text.preview.slice(start, text.preview.indexOf("function queueMedia()", start));
  const queueActions = new Set([...quest.matchAll(/action:\s*['"]([A-Za-z]+)['"]/g)].map((m) => m[1]));
  queueActions.add("seek"); // `queueControl('seekRelative')` sends `action: 'seek'`, asserted below
  const asked = new Set([...sidebarActions, ...queueActions]);
  assert.ok(asked.size >= 6, 'the callers really ask for several actions: ' + [...asked].sort().join(', '));
  const missing = [...asked].filter((action) => !actorActions.has(action));
  assert.deepEqual(missing, [],
    'the parent sends Control actions the actor cannot answer (it returns null and the press does ' +
      'nothing, which is the round-11 Pause bug in another action): ' + missing.join(', '));
  // The funnel itself: `seekRelative` must arrive as `seek`, because the actor's `seek` takes the
  // absolute second. A `seekRelative` action value would be ignored by the actor.
  assert.match(quest, /if \(kind === 'seekRelative'\)[\s\S]*?action: 'seek'/,
    'seekRelative is converted to an absolute seek before it is sent');
  ok('every Control action the sidebar and the queue send (' + [...asked].sort().join(', ') +
    ') is answered by the actor');
}

// ---- 3. actor → parent: the two fingerprints every reply must carry --------------------
{
  // The parent compares `deps.BUILD`/`deps.EXPERIMENT_HELPER_ID` against the helper's own values
  // in three separate places. Those comparisons only work if the replies carry the values.
  for (const [key, buildName] of [["actor", "EXPERIMENT_BUILD"], ["frame", "EXPERIMENT_BUILD"]]) {
    const src = text[key];
    const ready = /if \(message\.name === "Ready"\)\s*\n\s*(?:result =|return) \{([\s\S]*?)\};/.exec(src);
    const readyByKind = /if \(kind === "Ready"\)\s*\n\s*(?:result =|return) \{([\s\S]*?)\};/.exec(src);
    assert.ok(ready || readyByKind, key + " answers Ready");
    const body = (ready || readyByKind)[1];
    assert.match(body, /build: EXPERIMENT_BUILD/, key + "'s Ready carries the build");
    assert.match(body, /helperId: EXPERIMENT_HELPER_ID/, key + "'s Ready carries the helper id");
    assert.ok(src.includes("build: " + buildName), key + " reports its build in more than Ready");
  }
  // The PREVIEW reply is compared at Rendering:392, so it must carry both too.
  for (const key of ["actor", "frame"]) {
    const reply = startReplyFields(text[key]);
    assert.ok(reply.includes("build") && reply.includes("helperId"),
      key + "'s Preview reply must carry build+helperId: the parent refuses it otherwise");
  }
  ok("both helpers put the build and the helper id in Ready and in the Preview reply the parent compares");
}

// ---- 4. actor ⇄ frame: one renderer, two transports -----------------------------------
{
  const replies = {
    actor: [...startReplyFields(text.actor)].sort(),
    frame: [...startReplyFields(text.frame)].sort(),
  };
  assert.deepEqual(replies.actor, replies.frame,
    "the two renderers answer Preview with the same fields, or a mode only works on one channel");
  const health = { actor: healthFields(text.actor).sort(), frame: healthFields(text.frame).sort() };
  assert.deepEqual(health.actor, health.frame,
    "and health() reports the same fields from both, which is what the paint loop reads");
  // The paint loop's own read: `health.targetRect` must exist in both, or native previews can
  // never prove presentation on that channel.
  assert.ok(health.actor.includes("targetRect") && health.frame.includes("targetRect"),
    "targetRect is the presentation evidence Rendering:451 reads");
  ok("the actor's renderer and the frame's renderer answer with the same fields");
}

// ---- 5. the shared caption layout stays on the parent side of the data: boundary -------
{
  // `ZentralVideoCaptionLayout.js` is a controller: the card owns the caption node and lays it out
  // in the sidebar. The two content helpers report caption TEXT (`captionText`, `WatchCaption`)
  // and never place it, so a second copy of the layout on their side would be dead code that
  // could drift from the one that is drawn. Assert the split, in both directions.
  const layoutUsers = [text.sidebar, text.preview, text.rendering].filter((src) => /captionLayout/.test(src));
  assert.ok(layoutUsers.length >= 1, "the caption layout is used by the card that draws captions");
  for (const key of ["actor", "frame"]) {
    assert.ok(!/captionLayout|CUE_LAYOUT/.test(text[key]),
      key + " must not carry a second copy of the parent's caption layout");
    assert.ok(/captionText|WatchCaption/.test(text[key]),
      key + " reports caption text, which is its half of the pair");
  }
  ok('caption text comes from the helpers, caption layout only from the card (one copy, not two)');
}

// ---- 6. pref ⇄ settings.json: every video pref read has a declared owner ---------------
{
  // The build refuses this per module (build-standalone.cjs:295), which is why it is already
  // impossible to ship a module reading an undeclared pref. Widening it here catches the
  // controllers, which are embedded into that same build step but read by the PARENT's prefs.
  const owned = new Set();
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ["node_modules", ".git", "tests", "docs"].includes(entry.name) ? [] : walk(full);
    return [full];
  });
  for (const file of walk(root).filter((f) => /settings\.json$/.test(f) && !f.includes("standalone"))) {
    let data;
    try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { continue; }
    if (Array.isArray(data.schema)) for (const item of data.schema) if (item.property) owned.add(item.property);
  }
  const manifest = JSON.parse(read("additional/video/standalone.json"));
  for (const pref of manifest.externalPrefs || []) owned.add(pref);
  const local = JSON.parse(read("additional/video/preferences.json"));
  for (const item of local) if (item.property) owned.add(item.property);

  const videoSources = [text.preview, text.transport, text.rendering, text.sidebar, text.diagnostics,
    text.actor, text.frame, text.layout];
  const used = new Set(videoSources.flatMap((src) =>
    [...src.matchAll(/["'`](zen\.workspace\.zentral\.video_preview\.[A-Za-z0-9_.]+)["'`]/g)].map((m) => m[1])));
  const orphans = [...used].filter((pref) => !owned.has(pref));
  assert.deepEqual(orphans.sort(), [],
    "video preferences read by code but declared nowhere (the Settings row cannot exist): " +
      orphans.join(", "));
  ok("all " + used.size + " video preferences the code reads have a declared owner");
}

console.log(`\nvideo-contract-pairs (${passed} passed)`);

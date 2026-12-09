"use strict";
/* The fullscreen CPU probe (owner's report, 2026-12-05) must be safe to paste and honest about what it measured.
 *
 * It is a Browser Console tool, so it cannot be run here. What CAN be asserted: it uses no tab, no file, no preference;
 * it names every surface instead of printing a bare number; it measures the whole process tree the way
 * `watch-queue-cost.js` does; it tells the owner the exact order to run the three phases; and it carries the clipboard
 * prelude so the report arrives without selecting text.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(root, "tools/console/fullscreen-cost.js"), "utf8");
let passed = 0;
const sync = (name, fn) => { fn(); passed++; console.log("ok -", name); };
// An async test must finish before the summary line, or a failure would print after "N passed".
const pending = [];
const test = (name, fn) => {
  const result = fn();
  if (result && typeof result.then === "function") { pending.push(result.then(() => { passed++; console.log("ok -", name); })); return; }
  passed++; console.log("ok -", name);
};
const finishWhenIdle = async () => { await Promise.all(pending); };

test("it is a probe: no tab is opened, selected, unloaded or reloaded", () => {
  for (const forbidden of ["gBrowser.addTab(", ".loadURI(", "SessionStore.", "gBrowser.removeTab(", ".reload(",
    "browser.loadURI("]) assert.ok(!src.includes(forbidden), "must not call " + forbidden);
});

test("it writes nothing: no pref, no file, no I/O", () => {
  for (const forbidden of ["setBoolPref", "setIntPref", "setStringPref", "saveURI", "writeFile", "IOUtils.",
    "PathUtils."]) assert.ok(!src.includes(forbidden), "must not call " + forbidden);
});

test("it measures the whole process tree, the same way watch-queue-cost does", () => {
  assert.match(src, /ChromeUtils\.requestProcInfo\(\)/);
  assert.match(src, /p\.children \|\| \[\]/, "children are included, not just the parent");
  assert.match(src, /cpuTime/, "CPU comes from cpuTime deltas");
  assert.match(src, /\/ 10000/, "ns per sample window to a percentage of one core");
});

test("it names each surface rather than counting them", () => {
  for (const name of ["lease", "browsers", "visibleBrowsers", "cardBig", "cardFullscreen", "queueAudioOnly",
    "documentFullScreen", "cloneSize"]) assert.match(src, new RegExp(name + ":"), name + " is reported");
  assert.match(src, /cloneSize/, "the clone's own frame size is reported: a still-decoding clone is the suspect");
});

test("it says when two pictures are the answer instead of a fullscreen cost", () => {
  assert.match(src, /OW-154/, "the report cross-references the one-slot rule");
  assert.match(src, /browsers` is 2|browsers\} is 2|is 2 or `visible`/, "and says what number would mean that");
});

test("the three phases are stated, in order, with the wait between them", () => {
  const order = ["fullscreenCost('big')", "fullscreenCost('fullscreen')", "fullscreenCost('after')"];
  const positions = order.map((call) => src.indexOf(call));
  assert.ok(positions.every((p) => p > 0), "all three are named");
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, "in the order they must be run");
  assert.match(src, /36 s|~36/, "the owner is told how long one phase takes");
});

test("each sample records which picture is decoding, so V1 and V2 are told apart by the paste", () => {
  // The owner's run showed CPU tripling with every surface attribute unchanged, so the next paste has to say WHICH
  // picture grew: one renderer presenting a bigger surface (V1, genuine fullscreen) or a second decoder that the
  // transition started (V2). Both are read-only: sizes, paused flags, and the preview's own report.
  assert.match(src, /documentVisible:/, "the document's visibility is recorded per sample");
  assert.match(src, /preview: \(\(\) => \{/, "the preview's own mode/picture report is recorded");
  assert.match(src, /media: \(\(\) => \{/, "every media element and its layout box is recorded");
  assert.match(src, /box: box \? \{ w: Math\.round\(box\.width\)/, "a decoded size without a visible box is the V2 signature");
  // And it must stay read-only: a phase that turns pages, prefs or players would change what it measures.
  assert.ok(!/requestFullscreen|setFullScreen|=\s*window\.fullScreen/.test(src), "the probe never enters or leaves fullscreen itself");
});

test("it reads BOTH elements that can be enlarged, and says which one is", () => {
  // The owner's three runs all reported cardBig:false with no other enlarge signal, because this probe read only the
  // queue card. `data-enlarged` is set on the *preview* box by video/enlarge (ZentralVideoEnlarge.js:220,:410) and the
  // queue card carries its own for the big-picture view; a probe that reads one of them can label a real state wrongly.
  assert.match(src, /enlargedOn: \[/, "the report names which element is enlarged");
  assert.match(src, /preview\?\.hasAttribute\('data-enlarged'\)/, "the preview box is checked");
  assert.match(src, /card\?\.hasAttribute\('data-enlarged'\)/, "the queue card is checked");
  assert.match(src, /previewBox:/, "the preview's own box is reported, so open-but-0x0 differs from closed");
  assert.match(src, /enlargeUi:/, "the card's own fullscreen control is reported, separately from YouTube's `f`");
  // VQ-3b.4: the queue card's own fullscreen is read from the CARD, with its button's state, and the phase refuses
  // itself when only the document (YouTube's `f`) or only the preview card was fullscreen.
  assert.match(src, /queueFullscreen: \(\(\) => \{/, "the queue card's own fullscreen state is recorded per sample");
  assert.match(src, /card\.querySelector\('\.zvp-queue-fullscreen'\)/, "and its button, which is a different element");
  assert.match(src, /the queue card's own fullscreen \(data-enlarged-fullscreen\) was on in/, "the verdict names it");
});

test("a phase that measured the wrong state refuses itself", () => {
  // Numbers from the wrong state are worse than no numbers: the owner's three 'big' runs were the sidebar baseline and
  // looked like a data point about big picture. The report now carries a verdict that has to be ok: for use.
  assert.match(src, /verdict: \(\(\) => \{/);
  assert.match(src, /REFUSED \(measured, not usable\): no picture is enlarged/);
  assert.match(src, /if \(phase === "after" && fs > 0\)/);
});

test("the verdict replays: no enlarge = REFUSED, preview enlarged = ok, still fullscreen after = REFUSED", async () => {
  // Red-first, against the real one-line probe: with only the preview carrying `data-enlarged` (the real code path,
  // ZentralVideoEnlarge.js:410) the "big" phase must be usable, and an empty window must refuse itself. The earlier
  // version of this probe read only the queue card, which is how three real runs got labelled as the wrong state.
  const { runProbe } = require("./helpers/console-probe-harness.cjs");
  const none = await runProbe({ phase: "big" });
  assert.equal(none.during.enlargedOn, "none");
  assert.match(none.verdict, /REFUSED/);
  const preview = await runProbe({ phase: "big", previewEnlarged: true });
  assert.equal(preview.during.enlargedOn, "preview");
  assert.match(preview.verdict, /^ok:/);
  // VQ-3b.4: the `fullscreen` phase is the big QUEUE card's fullscreen, so it must be the card that carries the
  // attribute. A run where only the preview or the document was fullscreen is refused -- that state is YouTube's own
  // `f` or the preview card, and calling it the queue card's would be the same mislabelling this probe already suffered.
  const previewOnly = await runProbe({ phase: "fullscreen", previewEnlarged: true, documentFullScreen: true });
  assert.match(previewOnly.verdict, /REFUSED/, "the preview being fullscreen is not the queue card's fullscreen");
  const fullscreen = await runProbe({ phase: "fullscreen", cardEnlarged: true, cardFullscreen: true, documentFullScreen: true });
  assert.equal(fullscreen.during.queueFullscreen.attribute, true, "the card's own state is read");
  assert.match(fullscreen.verdict, /^ok:/);
  const after = await runProbe({ phase: "after", cardEnlarged: true, cardFullscreen: true, documentFullScreen: true });
  assert.match(after.verdict, /REFUSED/);
});

test("mixed or wrong big/fullscreen states are refused instead of called one state", async () => {
  const { startProbe, runProbe } = require("./helpers/console-probe-harness.cjs");
  const bigFullscreen = await runProbe({ phase: "big", cardEnlarged: true, documentFullScreen: true });
  assert.match(bigFullscreen.verdict, /REFUSED/, "big is the pre-fullscreen phase");
  const afterClosed = await runProbe({ phase: "after" });
  assert.match(afterClosed.verdict, /REFUSED/, "after must still be enlarged");
  const mixed = startProbe({ phase: "big", cardEnlarged: true });
  let reads = 0;
  // Change surface after some real samples, without modifying the probe.
  const has = mixed.cardAttrs;
  const original = mixed.win.document.getElementById;
  mixed.win.document.getElementById = id => {
    if (id === "zentral-video-watch-queue" && ++reads === 5) delete has["data-enlarged"];
    return original(id);
  };
  const report = await mixed.settle();
  assert.match(report.verdict, /REFUSED/, "a phase with enlargement disappearing is not one state");
});

test("the instructions are held OFF the clipboard until a phase actually runs", () => {
  // The owner's failure: the prelude copied the four install lines and the clipboard held a manual instead of a report.
  // The rule the tool must follow: stay held, and copy explicitly when a phase finishes.
  const lines = src.split("\n");
  const at = (needle) => lines.findIndex((line) => line.includes(needle));
  const installHold = at('__pasteLog.hold("still setting up")');
  const installLog = at('console.log("[fullscreen cost] installed');
  assert.ok(installHold > 0 && installLog > installHold, "held before the first instruction line");
  const copyNow = at("__pasteLog.copyNow();");
  const done = at('phase + " done');
  assert.ok(copyNow > done, "the copy happens right after the report is printed");
  // And never a timer-based release: that copied the instructions 1.2 s after a phase began.
  assert.ok(at("__pasteLog.release()") < 0, "no automatic release anywhere in this tool");
});

test("with no await, the report still prints and still copies", () => {
  // `run.then(...)` is what makes `fullscreenCost('big')` work in a console without top-level await.
  assert.match(src, /run\.then\(report => \{/);
  assert.match(src, /console\.log\("\[fullscreen cost\] " \+ phase \+ " done/);
  assert.match(src, /copyNow\(\)/);
});

test("the clipboard prelude is inlined verbatim, so the report copies itself", () => {
  assert.match(src, /zentral-clipboard-prelude:start/);
  assert.match(src, /__zentralAutoClipboard/);
  assert.ok(src.indexOf("var __pasteLog = __zentralAutoClipboard();") > 0, "and it is actually installed");
});

test("the prelude copies are still in sync with the tool", () => {
  require("node:child_process").execFileSync(process.execPath,
    [path.join(root, "tools/apply-console-clipboard.cjs"), "--check"], { stdio: "pipe" });
});

finishWhenIdle().then(() => console.log(`\nconsole-fullscreen-cost (${passed} passed)`));

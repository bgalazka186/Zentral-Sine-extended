"use strict";
/* A6 — "the video feature holds two content processes while idle" (docs/perf-probe-2026-12-02.md:49).
 *
 * That sentence is an OBSERVATION with no owner attached: the probe counted 4 content processes with Video on and 2
 * with it off, and could not say which elements lived in the two extra ones. It is not a defect claim and this file
 * does not treat it as one. What it does instead is make the observation falsifiable in one paste
 * (`tools/console/video-receiver-processes.js`), and pin the code facts that decide what the paste will show:
 *
 *   1. the module creates exactly ONE receiver `<browser>`, in ONE place, and marks it with one class;
 *   2. that receiver is REMOVED when the preview is disposed — so a hidden card that keeps a process is a bug in the
 *      disposal path, not a second element nobody knew about;
 *   3. the "suspend while hidden" preference both exists (default on) and is the thing that triggers disposal, so a
 *      user who turns it off is choosing the process, not hitting a bug;
 *   4. the probe can see the receiver and the process it is in, and writes nothing.
 *
 * If 1-4 hold and the owner's paste still shows a receiver in the tree while the card is hidden, THEN this becomes a
 * task with a failing test (the disposal path). The test below is that decision written down.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const rendering = read("additional/video/controllers/ZentralVideoRendering.js");
const preview = read("additional/video/ZentralVideoPreview.uc.js");
void preview;
const probe = read("tools/console/video-receiver-processes.js");
const perf = read("docs/perf-probe-2026-12-02.md");
const settings = JSON.parse(read("additional/video/settings.json"));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the module creates exactly one receiver <browser>, in one place, with one marker class", () => {
  const created = [...rendering.matchAll(/createXULElement\("browser"\)/g)];
  assert.equal(created.length, 1, "one creation site in the rendering controller");
  // The standalone bundle is the same code flattened; it must not have grown a second site.
  const standalone = read("additional/video/ZentralVideoPreview.standalone.uc.js");
  assert.ok([...standalone.matchAll(/createXULElement\("browser"\)/g)].length <= 1,
    "the standalone bundle is a copy, not a second implementation");
  assert.match(rendering, /browser\.setAttribute\("class", "zentral-video-preview-player"\)/,
    "the receiver carries the class the probe looks for");
  assert.match(probe, /zentral-video-preview-player/, "the probe looks for exactly that class");
});

test("the receiver is removed when the preview is disposed, and disposal is what 'hidden' triggers", () => {
  const dispose = rendering.slice(rendering.indexOf("function disposePlayer("), rendering.indexOf("function resetRendering("));
  assert.match(dispose, /deps\.releaseBridge\(browser\);/, "the bridge is released first");
  assert.match(dispose, /browser\.remove\(\);/, "the element is removed from the tree, which is what frees the process");
  assert.match(dispose, /deps\.previewBrowser = null;/, "the module forgets it only after removing it");

  // The function lives in the sidebar controller (the preview file only re-exports it through deps).
  const sidebar = read("additional/video/controllers/ZentralVideoSidebar.js");
  const suspend = sidebar.slice(sidebar.indexOf("function suspendHiddenReceiver()"), sidebar.indexOf("function wakePaint()"));
  assert.match(suspend, /deps\.powerOn\(deps\.SUSPEND_HIDDEN_PREF\)/, "the preference is the gate");
  assert.match(suspend, /if \(deps\.previewBrowser \|\| deps\.renderBusy\) deps\.resetRendering\(\);/, "and it disposes");
});

test("the suspend preference exists, default on, so 'off' is a choice and not a silent process leak", () => {
  const row = settings.schema.find((item) => item.property === "zen.workspace.zentral.video_preview.suspend_hidden_preview");
  assert.ok(row, "the preference is declared");
  assert.equal(row.defaultValue, true, "default on: the process is released by default");
  assert.match(row.label, /hidden/i, "the label says what it does");
});

test("the observation is still recorded as an observation, with the probe that would settle it", () => {
  assert.match(perf, /holding two content processes while idle/);
  assert.match(perf, /an observation for the next audit|belongs\s+in a video audit/i,
    "the document itself says it is not a defect yet");
  assert.ok(fs.existsSync(path.join(root, "tools/console/video-receiver-processes.js")),
    "the probe named here exists");
  // The probe must be read-only: no element created, no attribute written, no timer, no preference. The clipboard
  // prelude every console tool starts with is stripped first: its single timer is what copies the report, it is
  // installed `quiet: false` in this file (no timer at all) and it is tested on its own.
  const own = probe
    .replace(/\/\* zentral-clipboard-prelude:start[\s\S]*?zentral-clipboard-prelude:end \*\//, "")
    .replace(/^var __pasteLog = .*$/m, "");
  assert.doesNotMatch(own, /createElement|createXULElement|setAttribute\(|removeAttribute|appendChild/);
  assert.doesNotMatch(own, /setTimeout|setInterval|requestAnimationFrame/);
  assert.match(probe, /__zentralAutoClipboard\(\{ quiet: false \}\)/, "this one installs the prelude without a timer");
  assert.doesNotMatch(probe, /prefs\.set|Services\.prefs\.set/);
  // And it must parse as the expression the Browser Console evaluates.
  const body = probe.slice(probe.indexOf("(() => {"));
  assert.doesNotThrow(() => new Function("Services", "return " + body.trim()), "the probe is valid JavaScript");
});

test("the probe reads the process per element, which is the part the old probe could not report", () => {
  assert.match(probe, /frameLoader\?\.remoteTabId/, "it asks the element's own frame loader");
  assert.match(probe, /distinctProcesses/, "it reports the number of distinct processes");
  assert.match(probe, /receiversInTree/, "and how many of them are receivers");
  assert.match(probe, /unavailable/, "an API the build does not expose is reported, not guessed");
});

console.log(`\nvideo-receiver-processes (${passed} passed)`);

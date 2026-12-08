"use strict";
/* §10.9 — the frame-script audit (`docs/frame-script-audit.md`) must keep describing THIS tree.
 *
 * The audit is diagnosis only: it deletes and gates nothing. What it claims is checkable, so it is checked:
 *
 *   A. the video transport asks the ACTOR first and only falls back to a frame script when a frame channel
 *      exists — and a current build has none, which is why the fallback cannot run;
 *   B. the CSS bridge returns `null` exactly where the audit says, so the feature is inert without a word;
 *   C. the live channel is a JSWindowActor and is not in the same group.
 *
 * A doc that drifts from the code teaches the next reader a tree that does not exist, which is the failure this file
 * exists to prevent.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const audit = read("docs/frame-script-audit.md");
const transport = read("additional/video/controllers/ZentralVideoTransport.js");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the audit says it changes nothing, and names what it audits", () => {
  assert.match(audit, /Diagnosis only\. Nothing is deleted/);
  for (const file of ["ZentralVideoTransport.js", "ZentralVideoFrame.js", "ZentralVideoBasicFrame.js",
    "ZentralPanelStyles.uc.js", "ZentralVideoDiagnostics.js"]) assert.ok(audit.includes(file), file + " is audited");
});

test("A: the actor is asked first, and the frame fallback needs a channel that current builds do not have", () => {
  // The order the audit describes, read from the real function.
  const from = transport.indexOf("function query(browser, kind, data = {}) {");
  const to = transport.indexOf("function legacyQuery(", from);
  const body = transport.slice(from, to);
  assert.ok(from > 0 && to > from);
  assert.match(body, /const global = actorFor\(browser\)/, "the actor is resolved first");
  assert.ok(body.indexOf("actorBridge(browser).send(") < body.indexOf("legacyQuery(browser, kind, data)"),
    "the actor is used before the frame path");
  assert.match(body, /hasFrameChannel\(browser\)/, "the frame path is gated on a real frame channel");
  // The channel test is a capability check, not an assumption.
  assert.match(transport, /typeof browser\?\.messageManager\?\.loadFrameScript === "function"/);
  // The audit's claim that the "No content document" retry is gated on the same condition.
  const retry = body.slice(body.indexOf('"No content document"'));
  assert.match(retry, /hasFrameChannel\(browser\)/, "the retry is gated too (a real actor error must not be replaced)");
});

test("B: the CSS bridge returns null where the audit says it does, so the feature is inert", () => {
  const from = styles.indexOf("function ensureZenCssBridge(browser, { replace = false } = {}) {");
  const body = styles.slice(from, styles.indexOf("\n    }", from));
  assert.ok(from > 0);
  assert.match(body, /manager = browser\.messageManager/, "it reads the message manager");
  assert.match(body, /if \(!manager\?\.loadFrameScript \|\| !manager\?\.sendAsyncMessage\) return null;/,
    "and returns null when there is none — the exact line the audit cites");
  // No second mechanism: the file must not quietly apply CSS another way (that would make the audit wrong).
  assert.equal(/ContentStyles|injectSheet|contentStyleSheet/.test(styles), false,
    "the frame script is the only path this file has for panel CSS");
});

test("C: the live channel is a JSWindowActor and is not part of the group", () => {
  const actor = read("additional/video/content/ZentralVideoActor.sys.mjs");
  assert.match(actor, /extends JSWindowActorChild/);
  assert.match(audit, /JSWindowActor/, "the audit says so");
  assert.match(audit, /sendQuery.*not.*sendAsyncMessage|is not\s+`sendAsyncMessage`/, "and explains the difference");
});

test("D: the flag the audit proposed is now wired in the two places it named, and only there", () => {
  // RULE CHANGED, on the record: `docs/frame-script-audit.md` §D proposed the flag and this test pinned "not wired yet"
  // while §10.9 was diagnosis only. `docs/archive/todo-2026-12-08/TODO_OPEN_ITEMS.md` §12 (and §D itself) then asked for the flag, so the state this
  // assertion describes is now the opposite one. The guarantee is identical in strength: the flag is read in exactly the
  // places the audit names, no more and no fewer -- a third reader would mean the flag means two things.
  const flag = "post_frame_script_paths";
  assert.ok(audit.includes(flag), "the audit names the flag");
  const shipped = ["additional/video/controllers/ZentralVideoTransport.js",
    "additional/video/ZentralVideoPreview.uc.js", "extension/panels/styling/ZentralPanelStyles.uc.js"]
    .filter((rel) => read(rel).includes(flag));
  assert.deepEqual(shipped.sort(), [
    "additional/video/controllers/ZentralVideoTransport.js",
    "extension/panels/styling/ZentralPanelStyles.uc.js",
  ].sort(), "the flag is read where the audit said it would be: " + shipped.join(", "));
  // And it is still reversible: nothing was deleted to make the gate work.
  assert.match(read("additional/video/controllers/ZentralVideoTransport.js"), /function legacyQuery\(/);
});

test("E: every line reference the audit gives still lands on the code it describes", () => {
  // Spot-check the citations that carry the argument, so a moved line cannot silently make the doc wrong.
  const citations = [
    ["additional/video/controllers/ZentralVideoTransport.js", 293, /frame-script channel is gone/],
    ["loader/ZentralMediaPlayer.js", 10, /frame-script listener that used to fill this map/],
    ["extension/panels/styling/ZentralPanelStyles.uc.js", 672, /loadFrameScript/],
  ];
  for (const [rel, line, pattern] of citations) {
    const lines = read(rel).split("\n");
    // A few lines of tolerance: a comment above can shift without changing the claim.
    const window = lines.slice(line - 4, line + 3).join("\n");
    assert.match(window, pattern, rel + " around line " + line + " still says what the audit cites");
  }
});

console.log(`\nframe-script-audit (${passed} passed)`);

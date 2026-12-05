"use strict";
/* The measured truth about `browser.messageManager` on Zen 1.25b, and the claims it corrects.
 *
 * `docs/message-manager-measurement.md` records one owner paste (2026-12-05): `hasMM: true` and
 * `loadFrameScript: "function"` on all three panel browsers, on 1.25b. Four documents in this tree build on the
 * opposite sentence, and one plan (option 1) was re-drawn around it. A correction that is only prose drifts back, so
 * this test pins three things:
 *
 *   1. the documents still SAY they were corrected, and the measurement file still has the numbers;
 *   2. the code that claims the capability is missing is now annotated as a symptom, not a platform fact;
 *   3. the probe can no longer be misread the same way: it reports the parent global separately from the child.
 *
 * It deliberately does NOT assert "the frame script works" — nobody has shown that yet. That is what 12.1b measures.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const measurement = read("docs/message-manager-measurement.md");
const plan = read("docs/zen-internet-panel-css.md");
const audit = read("docs/frame-script-audit.md");
const todo = read("TODO_OPEN_ITEMS.md");
const probe = read("tools/console/zen-css-probe.js");
const steps = read("tools/console/zen-css-bridge-steps.js");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the measurement is recorded with the numbers, not as a memory", () => {
  assert.match(measurement, /1\.25b/, "the build is named");
  assert.match(measurement, /"hasMM":true/, "the field and its value are quoted verbatim");
  assert.match(measurement, /"loadFrameScript":"function"/, "the capability that decides it is quoted");
  assert.match(measurement, /panel browsers = 3/, "the sample size is there");
  // And it says what it is: a correction, not a new hypothesis.
  assert.match(measurement, /was \*\*measured\*\*[\s\S]{0,80}\*\*false\*\*|is \*\*false\*\*/);
});

test("the plan no longer rests on the premise, and says so where a reader starts", () => {
  assert.match(plan, /## 0\.1 The measurement, and the premise it kills/, "its own section, before the fork");
  assert.match(plan, /`browser\.messageManager` \*\*is not undefined\*\*/, "the corrected sentence is explicit");
  assert.match(plan, /12\.1b/, "the re-sequenced next step exists");
  assert.match(plan, /not a stop/i, "the old stop/go line is marked as re-answered");
  // The stale stop line must be visibly retracted, not silently deleted: the strikethrough plus the word "Retracted"
  // is the record of which way the plan pointed before the measurement.
  assert.match(plan, /~~`getActor` throws, or `hasMM` is `true` on the owner's build → \*\*stop\*\*[\s\S]{0,120}?\*\*Retracted by the/,
    "the old stop line is struck through and retracted, in that order");
  assert.doesNotMatch(plan, /^- `getActor` throws, or `hasMM` is `true`[^~]*→ \*\*stop\*\*: option 2 is correct\s*\n\s*and the report/,
    "and it is not left standing as live guidance");
});

test("the audit's §B is annotated where it asserts the capability is missing", () => {
  assert.match(audit, /What changed since this section was written/);
  assert.match(audit, /gate sits \*before\* the `:669` bail/);
  assert.match(audit, /not wired into the parent yet/, "the actor is not claimed as live");
});

test("the console probe can no longer be misread: parent global and child global are separate lines", () => {
  assert.match(probe, /getActorParentProbe/, "the parent-side answer is named as parent-side");
  assert.match(probe, /WindowGlobalParent/, "the probe says which class it read");
  assert.match(probe, /childActorSupported/, "and reports the child side separately");
  assert.match(probe, /Answered 2026-12-05: yes/, "the header keeps the measurement next to the question");
  // It must still be read-only and still parse as the expression the console evaluates.
  assert.doesNotMatch(probe, /\.setAttribute\(|appendChild|\.remove\(/);
  const body = probe.slice(probe.indexOf("(() => {"));
  assert.doesNotThrow(() => new Function("Services", "return " + body.trim()), "the probe is valid JavaScript");
});

test("the next step's probe measures the five steps and writes nothing to the shipping path", () => {
  for (const step of ["zenCssEnabled", "frameScriptPathsEnabled", "loadFrameScript", "alive", "lastAckAt"]) {
    assert.ok(steps.includes(step), "the probe measures " + step);
  }
  assert.match(steps, /no throw/, "the install result is reported, not thrown away");
  assert.match(steps, /ZentralZenCssStepProbe/, "it uses its own message name so it cannot be mistaken for the bridge");
  assert.doesNotMatch(steps, /prefs\.set|setBoolPref|setIntPref|setStringPref/, "no preference is written");
  const body = steps.slice(steps.indexOf("(() => {"));
  assert.doesNotThrow(() => new Function("Services", "return " + body.trim()), "the probe is valid JavaScript");
});

test("the module now records its own failure instead of only logging it", () => {
  assert.match(styles, /function zenCssDebugState\(\)/);
  assert.match(styles, /lastInstallError/, "an install failure survives the record's disposal");
  assert.match(styles, /record\.lastAckAt = Date\.now\(\)/);
  assert.match(styles, /record\.lastReadyAt = Date\.now\(\)/);
  // The six silent rejects in `onAck` are now six named reasons, which is what turns "no styles" into a diagnosis.
  assert.match(styles, /const reject = \(reason\) => \{/);
  for (const reason of ["sequence", "url", "window-id-missing", "window-id-stale", "not-applied", "length"]) {
    assert.ok(styles.includes(`reject("${reason}")`), "the " + reason + " reject is named");
  }
  assert.match(styles, /lastReject: record \? String\(record\.lastReject \|\| ""\) : ""/);
  // Both are published to the panel context, which is how a probe reads them without a new mechanism.
  assert.match(styles, /zenCssDebugState: \{ configurable: true, get: \(\) => zenCssDebugState \}/);
  assert.match(styles, /zenCssFrameURI: \{ configurable: true, get: \(\) => zenCssFrameURI \}/);
  // Read-only by construction: the debug state builds new objects and copies fields.
  const debug = styles.slice(styles.indexOf("function zenCssDebugState()"), styles.indexOf("function requestZenCssDocument"));
  assert.doesNotMatch(debug, /record\.\w+\s*=(?!=)/, "it never writes a record it reads");
});

test("the TODO carries the correction on the rows that made the claim", () => {
  // Every row that made the claim now points at the correction, so nobody re-reads the old sentence as current.
  assert.match(todo, /docs\/message-manager-measurement\.md/, "the correction file is reachable from the TODO");
  for (const row of ["### 10.9", "### 10.11", "#### 12.1"]) {
    const at = todo.indexOf(row);
    assert.ok(at > 0, row + " exists");
    const block = todo.slice(at, at + 2600);
    assert.match(block, /message-manager-measurement|measured|hasMM/,
      row + " carries the correction");
  }
});

console.log(`\nmessage-manager-measurement (${passed} passed)`);

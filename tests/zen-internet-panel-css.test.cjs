"use strict";
/* §12 — the option-1 plan (`docs/zen-internet-panel-css.md`) and its phase record.
 *
 * The owner asked for a deep dive with 2 (leave as is) and 3 (delete) kept reachable, and for changes to be tracked.
 * A plan that drifts from the tree, or a phase marked done that did not happen, is worse than no plan: it is the
 * "already tried" that stops the next attempt. So this file checks three things and nothing else:
 *
 *   1. every mechanism the plan names is real (the actor registration the tree uses, the four call sites, the acks);
 *   2. the stop/go lines name a measurement that a tool in this tree can actually produce;
 *   3. phase state and the TODO row agree — a phase marked done in one and not the other is red.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const plan = read("docs/zen-internet-panel-css.md");
const todo = read("TODO_OPEN_ITEMS.md");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");
const transport = read("additional/video/controllers/ZentralVideoTransport.js");
const probe = read("tools/console/zen-css-probe.js");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the plan is a plan: status, the owner's three options, and no claim of a fix", () => {
  // Rule change recorded in the plan (§12.2): the status names the phases that are DONE, not a fixed number.
  assert.match(plan, /\*\*Status: phases 12\.1 and 12\.2 done; the 12\.1 measurement arrived/);
  assert.match(plan, /The parent does not call the actor yet|the parent does not call it yet/, "12.3 is not claimed");
  for (const option of [/option 1/i, /option 2/i, /option 3/i]) assert.match(plan, option);
  assert.match(plan, /no tab activation, ever/, "it keeps the constraint the owner's account revealed");
});

test("the one fork the plan hinges on is the actor path, and the tree really uses it", () => {
  // The mechanism the plan proposes must be the one the video module already proves.
  assert.match(transport, /ChromeUtils\.registerWindowActor\(deps\.ACTOR, \{[\s\S]{0,160}safeForUntrustedWebProcess: true/);
  assert.match(transport, /currentWindowGlobal[\s\S]{0,200}getActor\(deps\.ACTOR\)/);
  assert.match(read("additional/video/content/ZentralVideoActor.sys.mjs"), /extends JSWindowActorChild/);
  // And the dead alternative must still be the dead one.
  assert.match(styles, /if \(!manager\?\.loadFrameScript \|\| !manager\?\.sendAsyncMessage\) return null;/);
  assert.ok(plan.includes("browser.messageManager.loadFrameScript"));
});

test("the probe measures the fork, and the plan points the owner at it", () => {
  assert.match(probe, /registerWindowActor/);
  assert.match(probe, /ZentralZenCssProbeMissingActor/, "it asks for a name that cannot exist");
  assert.ok(plan.includes("tools/console/zen-css-probe.js"), "the plan names the probe");
  assert.match(plan, /getActor` answers[\s\S]{0,120}go to 12\.2/);
  assert.match(plan, /getActor` throws[\s\S]{0,160}stop/);
});

test("the ack the plan promises to keep is the ack the parent validates", () => {
  const ack = styles.slice(styles.indexOf("sendAsyncMessage(channel + \":ack\""), styles.indexOf("const onProbe"));
  for (const field of ["applied", "expectedLength", "injectedLength", "nativeLength", "documentURL"]) {
    assert.ok(ack.includes(field), "the content side still sends " + field);
    assert.ok(plan.includes(field), "the plan promises " + field + " survives");
  }
  assert.match(styles, /function zenCssBrowserHealthy\(browser\)/);
  assert.match(plan, /zenCssBrowserHealthy/);
});

test("the budget names limits the idle audit and the probe can actually test", () => {
  // Every measurement the budget mentions must exist as a tool in this tree.
  for (const tool of ["tools/audit-idle.cjs", "tools/console/measure-idle.js", "tools/console/zen-css-probe.js"]) {
    assert.ok(fs.existsSync(path.join(root, tool)), tool + " exists");
    assert.ok(plan.includes(tool), "the plan names " + tool);
  }
  // The shape it forbids is a real finding kind in the audit, not a phrase invented for the document.
  assert.match(read("tools/audit-idle.cjs"), /observer-writes-its-own-tree/);
  assert.match(plan, /observer-writes-its-own-tree/);
  // The current bridge appends to the tree it observes: that is why the budget says "never".
  assert.match(styles, /current\.headObserver = new doc\.defaultView\.MutationObserver/);
  assert.match(styles, /current\.head\?\.appendChild\(current\.style\)/);
});

test("phase state is one story in the plan and in the TODO row", () => {
  for (const phase of ["12.1", "12.2", "12.3", "12.4", "12.5"]) {
    assert.ok(plan.includes(phase), "the plan lists " + phase);
    assert.ok(todo.includes(phase), "the TODO row lists " + phase);
  }
  // The done phases are named one by one, and every later one is still not started.
  assert.match(plan, /\*\*12\.1\*\* \| probe \+ capability check \+ phase-0 baseline \| \*\*done in this chunk\*\*/);
  // Rule change recorded in the plan §0.1: the 12.1 measurement (2026-12-05) showed `messageManager` is PRESENT on
  // 1.25b, so 12.2 is "done, and now a fallback" rather than the plan. The row must still say it is done; the marker
  // changed because the truth about its role changed.
  assert.match(plan, /\*\*12\.2\*\* \| the actor[^\n]*\| \*\*done, and now a fallback/);
  assert.match(plan, /\*\*12\.1b\*\* \| \*\*the real failure\*\*/, "the re-sequenced next step exists");
  for (const later of ["12.3", "12.4", "12.5"]) {
    assert.match(plan, new RegExp("\\*\\*" + later.replace(".", "\\.") + "\\*\\*[^\\n]*\\| not started"), later + " is not claimed");
  }
  assert.match(todo, /#### 12\.1 Probe and phase-0 record/);
  assert.match(todo, /#### 12\.1[^\n]*\[done, `(?:[0-9a-f]{7}|PHASE0)`\]/);
});

test("the rollback path to option 2 or 3 is written as a trigger, not a mood", () => {
  assert.match(plan, /\*\*→ option 2\*\* if/);
  assert.match(plan, /\*\*→ option 3\*\* if/);
  assert.match(plan, /nothing is deleted before the owner says so/);
  assert.match(todo, /we have to be ready for it \(track changes\)/);
});

console.log(`\nzen-internet-panel-css (${passed} passed)`);

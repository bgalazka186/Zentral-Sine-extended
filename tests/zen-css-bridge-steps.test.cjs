"use strict";
/* 12.1b's tool: the probe that finds WHERE the bridge stops, checked against the module it measures.
 *
 * The probe is only useful if it measures the real thing. The failure mode this test exists to catch is a probe that
 * quietly measures its own stand-in: a `data:` script that succeeds while the module's script fails would "prove" the
 * channel works and point the fix at the wrong file. So:
 *
 *   - it must ask the module for the real frame URI and the real channel, and say which it used;
 *   - it must not write a preference, a file, or a record;
 *   - its verdict lines must cover the three outcomes, because "no throw" and "worked" are different facts;
 *   - the module must keep publishing what the probe reads (`zenCssFrameURI`, `zenCssChannel`, `zenCssDebugState`).
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const probe = read("tools/console/zen-css-bridge-steps.js");
const styles = read("extension/panels/styling/ZentralPanelStyles.uc.js");
const plan = read("docs/zen-internet-panel-css.md");
const todo = read("TODO_OPEN_ITEMS.md");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("the probe parses as the expression a console evaluates", () => {
  const body = probe.slice(probe.indexOf("(() => {")).trim();
  assert.ok(body.length > 1000);
  assert.doesNotThrow(() => new Function("Services", "return " + body), "the paste is valid JavaScript");
  assert.ok(body.trim().endsWith("})()"), "and it is a single evaluated expression");
});

test("it measures the module's own URI and channel, and says when it had to substitute", () => {
  assert.match(probe, /part\?\.zenCssFrameURI\?\.\(\)/, "it asks the module for the frame URI");
  assert.match(probe, /part\?\.zenCssChannel\?\.\(\)/, "and for the channel");
  assert.match(probe, /a probe script is used instead/, "a substitution is reported, not silent");
  assert.match(probe, /a listener on the real channel is skipped/, "and so is a missing channel");
  // The fallback script must be inert: one announce, nothing else.
  const fallback = probe.slice(probe.indexOf("const probeScript ="), probe.indexOf("for (const [index, browser]"));
  assert.match(fallback, /ZentralZenCssStepProbe:alive/);
  assert.doesNotMatch(fallback, /textContent|appendChild|setAttribute|document\./, "no page mutation");
});

test("it listens for the real bridge's own messages, so step 4 is measured and not inferred", () => {
  assert.match(probe, /manager\?\.addMessageListener\?\.\(channel \+ ":ready", onReady\)/);
  assert.match(probe, /manager\?\.addMessageListener\?\.\(channel \+ ":ack", onReady\)/);
  assert.match(probe, /row\.aliveMessages = alive/);
  assert.match(probe, /row\.channelMessages = ready/);
  // And it removes both listeners again: a probe must not leave a leak behind in the owner's window.
  assert.match(probe, /removeMessageListener\?\.\(channel \+ ":ready", onReady\)/);
  assert.match(probe, /removeMessageListener\?\.\(`ZentralZenCssStepProbe:\$\{index\}:alive`, onAlive\)/);
});

test("it writes nothing it is not allowed to write", () => {
  assert.doesNotMatch(probe, /setBoolPref|setIntPref|setStringPref|setCharPref/, "no preference is written");
  assert.doesNotMatch(probe, /writeFile|OS\.File|PathUtils\.write|IOUtils\.write/, "no file is written");
  // The one exception is opt-in and inert by default: the quiet run must not call the module's own work path, and the
  // switch that would is a literal `false` in the source, not a pref.
  assert.match(probe, /const DRIVE = false;/, "the drive switch is off in the committed paste");
  assert.match(probe, /if \(DRIVE && typeof part\?\.updateZenCssBrowser === "function"\)/,
    "the module's own work path is only reached behind that switch");
  // Installing the frame script is the measurement itself, so it is allowed — and it says so in the header.
  assert.match(probe, /\*\*does not remove it\*\*, by design/);
  assert.match(probe, /a frame script cannot be\s*\* unloaded from a running content process/);
});

test("its verdict covers the three outcomes, because 'no throw' is not 'worked'", () => {
  assert.match(probe, /no throw \+ aliveMessages>0/);
  assert.match(probe, /no throw \+ aliveMessages 0/);
  assert.match(probe, /THREW\s+→ the install is the failure/);
});

test("the module still publishes everything the probe reads", () => {
  for (const getter of ["zenCssFrameURI", "zenCssChannel", "zenCssDebugState", "zenCssBrowserHealthy", "zenCssEnabled"]) {
    // Published either on one line or as a two-line block; both are the same getter to the panel context.
    const oneLine = new RegExp(`${getter}: \\{ configurable: true, get: \\(\\) => ${getter} \\}`);
    const block = new RegExp(`${getter}: \\{\\s*configurable: true,\\s*get: \\(\\) => ${getter},\\s*\\}`);
    assert.ok(oneLine.test(styles) || block.test(styles), getter + " is published on the panel context");
  }
  // The channel getter returns the module's real channel, not a copy or a new one.
  const fn = styles.slice(styles.indexOf("function zenCssChannel()"), styles.indexOf("function zenCssFrameURI()"));
  assert.match(fn, /return ZEN_CSS_CHANNEL;/);
  // The frame URI getter prefers the context's constant and falls back to the module's own.
  const uri = styles.slice(styles.indexOf("function zenCssFrameURI()"), styles.indexOf("function zenCssDebugState()"));
  assert.match(uri, /ctx\.ZEN_CSS_FRAME_URI \|\| ZEN_CSS_FRAME_URI/);
});

test("the plan and the TODO both name this file as the next step, not a re-implementation", () => {
  assert.match(plan, /\*\*12\.1b\*\* \| \*\*the real failure\*\*/);
  assert.match(plan, /12\.1b[^\n]*zen-css-bridge-steps|zen-css-bridge-steps[^\n]*12\.1b/);
  const row = todo.slice(todo.indexOf("#### 12.1 Probe and phase-0 record"));
  assert.match(row, /12\.1b/);
});

console.log(`\nzen-css-bridge-steps (${passed} passed)`);

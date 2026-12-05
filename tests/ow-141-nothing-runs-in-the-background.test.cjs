"use strict";
/* OW-141 — nothing added for measuring may cost a window that is not measuring.
 *
 * The probes and the harness exist to be pasted into a Browser Console. Every timer, rAF loop and observer they install
 * has to be owned by the measurement and gone when it ends, or the tool that is supposed to prove the window is quiet
 * becomes part of why it is not. The owner asked for this explicitly after three rounds of probes:
 *
 *   "make sure that nothing that was needed for tests doesnt run in background non stop, and we dont loose performence"
 *
 * The rule is checked as source structure, because that is what a test in Node can decide: the only timers in the
 * harness are inside the one measurement function, and every one of them is released in the same function's cleanup.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
    console.log("ok - " + name);
  } catch (error) {
    console.log("not ok - " + name);
    console.log(error && error.stack || error);
    process.exitCode = 1;
  }
};

const HARNESS = read("extension/performance/ZentralPerfHarness.uc.js");
const IDLE_PROBE = read("tools/console/measure-idle.js");
const FEATURE_PROBE = read("tools/console/probe-feature-cost.js");

// The body of a named function, from its declaration to the next one at the same indent.
function bodyOf(source, name) {
  const start = source.search(new RegExp("(?:async )?function " + name + "\\b|const " + name + " = "));
  assert.ok(start >= 0, "the harness no longer defines " + name);
  return source.slice(start);
}

test("the measurement harness installs no timer until a measurement is asked for", () => {
  const timers = [...HARNESS.matchAll(/^\s*(?:[A-Za-z_$][\w$]*\s*=\s*)?(?:raw\.)?(setInterval|setTimeout|requestAnimationFrame)\s*\(/gm)];
  assert.ok(timers.length > 0, "the harness still measures something");
  // Every one of them must sit inside `measureRow`: the only entry point that a person or a probe calls.
  const measureStart = HARNESS.indexOf("const measureRow = ");
  const measureEnd = HARNESS.indexOf("/* ---------------------------------------------------------- one series", measureStart);
  const inside = HARNESS.slice(measureStart, measureEnd > measureStart ? measureEnd : undefined);
  const insideCount = [...inside.matchAll(/(?:raw\.)?(?:setInterval|setTimeout|requestAnimationFrame)\s*\(/g)].length;
  assert.equal(
    insideCount,
    timers.length,
    "a timer was installed outside measureRow: the harness would cost a window that is not measuring",
  );
});

test("every timer the measurement installs is released when it ends", () => {
  const measureStart = HARNESS.indexOf("const measureRow = ");
  const body = HARNESS.slice(measureStart, HARNESS.indexOf("/* ---------------------------------------------------------- one series", measureStart));
  for (const [open, close] of [
    ["requestAnimationFrame", "cancelAnimationFrame"],
    ["setInterval", "clearInterval"],
  ]) {
    if (!new RegExp("raw\\." + open).test(body)) continue;
    assert.match(
      body,
      new RegExp("raw\\." + close + "\\("),
      "raw." + open + " is installed but never released with " + close,
    );
  }
  // And the release runs on the failure path too, not only on success.
  const finallyStart = body.indexOf("} finally {");
  assert.ok(finallyStart > 0, "the measurement still releases in a finally block");
  assert.match(body.slice(finallyStart), /clearInterval|cancelAnimationFrame/, "the finally block is what releases");
});

test("both console probes disconnect and stop their own timers, on every exit", () => {
  for (const [name, source] of [["measure-idle.js", IDLE_PROBE], ["probe-feature-cost.js", FEATURE_PROBE]]) {
    assert.match(source, /\.disconnect\(\)/, name + " leaves its MutationObserver connected");
    assert.match(source, /cancelAnimationFrame|clearTimeout|clearInterval/, name + " leaves a timer running");
    // A probe that only cleans up on the happy path is a probe that costs the window after it threw.
    assert.match(source, /finally\s*\{/, name + " has no finally, so an error skips its cleanup");
  }
});

test("nothing in the probe or harness files is referenced by the shipped runtime", () => {
  // They are pasted into a console or copied by the build; nothing loads them at startup.
  const walk = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(rel));
      else if (/\.(uc\.js|js|json)$/.test(entry.name)) out.push(rel);
    }
    return out;
  };
  const runtime = [...walk("loader"), ...walk("extension"), ...walk("additional"), ...walk("zentral")].filter(
    (rel) => !rel.includes("standalone"),
  );
  for (const rel of runtime) {
    const source = read(rel);
    assert.doesNotMatch(
      source,
      /measure-idle\.js|probe-feature-cost\.js|tests-baseline\.cjs/,
      rel + " reads a probe or the baseline tool; those must not be part of the running window",
    );
  }
});

test("the widgets module installs no interval of its own", () => {
  // Its scheduler is widget-driven and stopped by the tray being hidden; a stray setInterval here would be a
  // background cost that no probe row would attribute to a feature.
  const widgets = read("additional/widgets/ZentralWidgets.uc.js");
  assert.doesNotMatch(widgets, /\bwindow\.setInterval\(|\bsetInterval\(/, "a setInterval appeared in the widgets module");
});

test("the read-only doctor writes nothing and leaves nothing running", () => {
  // It is pasted while working in the window, so it must not be one of the things that changes it. No timer, no
  // observer, no attribute or preference write, no node insertion: the only side effect is its own clipboard report.
  // The clipboard prelude it starts with is shared by every console tool and is checked on its own (read-only, one
  // timer that is cleared as soon as the console goes quiet) — it is removed here so this test still measures the
  // doctor, which is the file whose behaviour it is about.
  const doctor = read("tools/console/doctor.js")
    .replace(/\/\* zentral-clipboard-prelude:start[\s\S]*?zentral-clipboard-prelude:end \*\//, "")
    .replace(/^var __pasteLog = .*$/m, "");
  for (const forbidden of [
    /\bsetInterval\s*\(/,
    /\bsetTimeout\s*\(/,
    /new\s+MutationObserver/,
    /new\s+ResizeObserver/,
    /requestAnimationFrame/,
    /\.setAttribute\s*\(/,
    /\.removeAttribute\s*\(/,
    /appendChild|insertBefore|\bremove\s*\(\s*\)/,
    /setIntPref|setBoolPref|setStringPref|clearUserPref/,
  ]) {
    assert.doesNotMatch(doctor, forbidden, "doctor.js does a write or starts a loop: " + forbidden);
  }
  // And it must still be a real diagnostic.
  assert.match(doctor, /snapshot\?\.\(\)/, "it reads the feature snapshot");
  assert.match(doctor, /ZentralSkippedWindow/, "it reports whether this window was skipped");
});

console.log(`\now-141-nothing-runs-in-the-background (${passed} passed)`);

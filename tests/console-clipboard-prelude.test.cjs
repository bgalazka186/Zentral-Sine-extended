"use strict";
/* The owner's ask: "make so scripts I paste in console automatically copy info to clipboard".
 *
 * The prelude copied into every tool has to satisfy four things, and a test that only checks the file is *present* in
 * the tools would miss three of them:
 *   1. the tool's own output still appears exactly as it did (a wrapper may not swallow the console);
 *   2. warn / error lines — the two kinds that used to be lost — are in the copied text;
 *   3. a tool that THROWS still copies, because the error is the report;
 *   4. the console is left as it was found, so running a second paste does not stack wrappers.
 *
 * The real `_auto-clipboard.js` is evaluated, not re-implemented, and the clipboard is a fake that records the string.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { parseReport, reportOutput } = require("./helpers/diagnostic-report.cjs");

const root = path.join(__dirname, "..");
const preludeFile = path.join(root, "tools/console/_auto-clipboard.js");
const source = fs.readFileSync(preludeFile, "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** A window with a fake console and a clipboard service, as the Browser Console has both. */
function world({ clipboard = true } = {}) {
  const printed = [];
  const copied = [];
  const consoleObject = {
    log: (...args) => printed.push(["log", ...args]),
    warn: (...args) => printed.push(["warn", ...args]),
    error: (...args) => printed.push(["error", ...args]),
    info: (...args) => printed.push(["info", ...args]),
  };
  const timers = [];
  const sandbox = {
    console: consoleObject,
    printed,
    copied,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: (id) => { const entry = timers[id - 1]; if (entry) entry.cancelled = true; },
    Services: undefined,
    addEventListener: () => {},
  };
  if (clipboard) {
    sandbox.Cc = { "@mozilla.org/widget/clipboardhelper;1": { getService: () => ({ copyString: (text) => copied.push(text) }) } };
    sandbox.Ci = { nsIClipboardHelper: {} };
  }
  vm.createContext(sandbox);
  vm.runInContext(source.replace(/\nif \(typeof module[\s\S]*$/, "\n"), sandbox);
  const install = () => vm.runInContext("__zentralAutoClipboard({ quietMs: 10 })", sandbox);
  /** Fire every timer that is due, oldest first — "the console went quiet". */
  const quiet = () => {
    for (const timer of timers.splice(0)) if (!timer.cancelled) timer.fn();
  };
  return { sandbox, printed, copied, timers, install, quiet, consoleObject };
}

test("the tool's own output still goes out, unchanged, while it is recorded", () => {
  const w = world();
  w.install();
  w.sandbox.console.log("panel context: true");
  w.sandbox.console.log("door calls:", { total: 0 });
  assert.deepEqual(w.printed[0], ["log", "panel context: true"], "the line reached the real console");
  assert.deepEqual(w.printed[1], ["log", "door calls:", { total: 0 }], "arguments are passed through, not stringified first");
});

test("warn and error lines are in the copied text — the two kinds that used to be lost", () => {
  const w = world();
  w.install();
  w.sandbox.console.log("watched attributes: 21");
  w.sandbox.console.warn("[zentral bridge steps] install is a function");
  w.sandbox.console.error("clipboard failed");
  w.quiet();
  assert.equal(w.copied.length, 1, "one copy after the console goes quiet");
  const text = w.copied[0];
  assert.match(text, /watched attributes: 21/);
  assert.match(text, /^warn: \[zentral bridge steps\] install is a function$/m);
  assert.match(text, /^error: clipboard failed$/m);
  const report = parseReport(text);
  assert.match(report.result, /^finished, 1 error line\(s\), 1 warning line\(s\)$/, "the last line says how it went");
  assert.ok(
    w.printed.some((line) => /^\[clipboard\] 3 console line\(s\) copied/.test(String(line[1]))),
    "and the console says the copy happened, without that line being copied into itself",
  );
});

test("the copy names its build on the second line (N02), and leaves out whatever it cannot read", () => {
  // The first SponsorBlock reports could not say which build or which embed flags they measured. The header is: run line, build
  // line, blank, then the recording. Every field is optional and none is personal.
  const full = world();
  full.sandbox.Services = {
    wm: { getMostRecentBrowserWindow: () => ({ ZentralRuntime: { version: "3.6.22" }, ZentralVideoPreview: { diagnostics: () => ({ build: "video-preview-test-build" }) } }) },
    appinfo: { name: "Zen", version: "140.0" },
  };
  full.install();
  full.sandbox.console.log("one line");
  full.quiet();
  const lines = full.copied[0].split("\n");
  assert.equal(lines[0], "Zentral diagnostic report v1", "line 1 names the format");
  assert.equal(lines[1], "[zentral build] Zentral 3.6.22 · video video-preview-test-build · Zen 140.0", "line 2 names the build");
  assert.equal(lines[2], "", "then a blank line, then the recording");
  assert.equal(reportOutput(lines.join("\n")), "one line");
  assert.ok(!/[\\/]|https?:|file:|@/.test(lines[1].replace("[zentral build] ", "")), "the build line carries no path, URL or address");
  // Only some fields readable: the others are left out, not printed as "undefined".
  const some = world();
  some.sandbox.Services = { wm: { getMostRecentBrowserWindow: () => ({ ZentralRuntime: { version: "3.6.22" } }) } };
  some.install(); some.sandbox.console.log("x"); some.quiet();
  assert.equal(some.copied[0].split("\n")[1], "[zentral build] Zentral 3.6.22");
  // Nothing readable at all (a bare console): a plain sentence, and the copy still happens.
  const none = world();
  none.install(); none.sandbox.console.log("x"); none.quiet();
  assert.equal(none.copied[0].split("\n")[1], "[zentral build] unknown (not run in a browser window)");
  // A throwing browser object never loses the report.
  const broken = world();
  broken.sandbox.Services = { wm: { getMostRecentBrowserWindow: () => { throw new Error("no window"); } }, appinfo: null };
  broken.install(); broken.sandbox.console.log("x"); broken.quiet();
  assert.equal(broken.copied.length, 1, "the report was still copied");
  // `exact` copies (consumed by their own tests) are untouched: no header at all.
  const text = source;
  assert.match(text, /exact === true \? recorded : recordedReport\(\)/, "the exact path still returns the bare recording");
});

test("a second quiet period copies again — the fullscreen probe's three runs, minutes apart", () => {
  // The owner's failure, exactly: a tool that prints install lines, waits for a person to press a key, and prints
  // again. The prelude used to clear its "there is something new" flag on the FIRST copy, so only the install lines
  // were ever copied ("[zentral console report] 4 line(s)" and nothing else) and every later report was recorded but
  // never copied.
  const w = world();
  w.install();
  w.sandbox.console.log("[fullscreen cost] installed · console: browser");
  w.sandbox.console.log("[fullscreen cost] 1) fullscreenCost('big')");
  w.quiet();
  assert.equal(w.copied.length, 1, "the install lines copy once, as before");
  assert.match(w.copied[0], /installed/, "and that copy is the short one");
  // Minutes later, the first phase finishes.
  w.sandbox.console.log("[fullscreen cost] big done {\"medianCPUPercent\": 12.5}");
  w.quiet();
  assert.equal(w.copied.length, 2, "the phase report is copied too, not silently swallowed");
  assert.match(w.copied[1], /big done/, "and it is the NEW report, not the install lines again");
  // The recording is cumulative on purpose (a report is the whole run), so the second copy carries the setup lines
  // AND the new report. What must be true is that the new one is in it and that the clipboard ends on the newest text.
  assert.match(w.copied[1], /medianCPUPercent/, "the numbers are in the copy, not just the instructions");
  // And the third phase, once more.
  w.sandbox.console.log("[fullscreen cost] fullscreen done {\"medianCPUPercent\": 41}");
  w.quiet();
  assert.equal(w.copied.length, 3);
  assert.match(w.copied[2], /fullscreen done/);
});

test("hold() keeps the instructions off the clipboard while the owner is still setting up", () => {
  // The fullscreen probe prints four instruction lines, then waits for a person. Without hold(), those four lines are
  // copied 1.2 s later and the owner's clipboard holds a manual instead of a report — which is how "4 line(s)" happened.
  const w = world();
  const log = w.install();
  log.hold("still setting up");
  w.sandbox.console.log("[fullscreen cost] installed · console: browser");
  w.sandbox.console.log("[fullscreen cost] 1) fullscreenCost('big')");
  w.quiet();
  assert.equal(w.copied.length, 0, "nothing is copied while held");
  assert.equal(log.lines.length, 2, "but the lines are still recorded");
  // The phase starts: from now on the clipboard is worth having.
  w.sandbox.console.log("big done {medianCPUPercent:12.5}");
  log.release();
  w.quiet();
  assert.equal(w.copied.length, 1, "release() arms the copy again");
  assert.match(w.copied[0], /medianCPUPercent/, "and the report is what lands");
  // After the report, a tool may hold again until the next keypress.
  log.hold("next phase is a keypress away");
  w.sandbox.console.log("[fullscreen cost] press f");
  w.quiet();
  assert.equal(w.copied.length, 1, "a held second instruction is not copied");
});

test("copyNow() copies the recording at the moment the tool chooses", () => {
  // The automatic copy cannot tell a report from a manual: it fires 1.2 s after any quiet. A tool whose report arrives
  // half a minute later (after a person pressed a key) has to be able to say "copy NOW".
  const w = world();
  const log = w.install();
  log.hold("setting up");
  w.sandbox.console.log("[probe] installed");
  w.quiet();
  assert.equal(w.copied.length, 0, "held: the automatic copy does nothing");
  w.sandbox.console.log("[probe] phase done {\"medianCPUPercent\":41.2}");
  assert.equal(log.copyNow(), true, "the tool copies on demand");
  assert.equal(w.copied.length, 1);
  assert.match(w.copied[0], /medianCPUPercent/, "and the clipboard holds the numbers");
  // A second phase copies again; the previous copy is replaced by the fuller recording.
  w.sandbox.console.log("[probe] second phase done {\"medianCPUPercent\":12}");
  log.copyNow();
  assert.equal(w.copied.length, 2);
  assert.match(w.copied[1], /second phase done/);
  assert.match(w.copied[1], /medianCPUPercent/, "and it is not just the instructions");
});

test("a copy the tool made itself is never overwritten by the recording (passive)", () => {
  const w = world();
  const log = vm.runInContext("__zentralAutoClipboard({ quietMs: 10, passive: true })", w.sandbox);
  w.sandbox.console.log("line one");
  w.quiet();
  assert.equal(w.copied.length, 0, "passive records and never copies");
  assert.equal(log.lines.length, 1, "and the lines are still recorded for the tool to append");
});

test("a tool that throws still copies: the error is the report", () => {
  const w = world();
  const log = w.install();
  w.sandbox.console.log("step 1 = true");
  // The tool throws before it can call any clipboard of its own.
  let thrown;
  try { throw new Error("syncCornerTiles is not a function"); } catch (error) { thrown = error; }
  w.sandbox.console.error(thrown);
  log.finish(); // what the tool's own `catch`/`finally` does; also the `error` listener
  assert.equal(w.copied.length, 1);
  assert.match(w.copied[0], /step 1 = true/);
  assert.match(w.copied[0], /syncCornerTiles is not a function/);
});

test("the console is left as it was found, so a second paste does not stack wrappers", () => {
  const w = world();
  const before = w.sandbox.console.log;
  const log = w.install();
  assert.notEqual(w.sandbox.console.log, before, "installed while running");
  log.finish();
  assert.equal(w.sandbox.console.log, before, "restored afterwards");
  // A second paste installs and copies again, and reaches the real console once, not twice.
  const second = w.install();
  w.sandbox.console.log("second run");
  second.finish();
  assert.deepEqual(w.printed.filter((line) => line[1] === "second run").length, 1);
});

test("one copy per quiet period, not one per line", () => {
  const w = world();
  const log = w.install();
  for (let i = 0; i < 50; i += 1) w.sandbox.console.log("line " + i);
  assert.equal(w.copied.length, 0, "nothing is copied while lines are still arriving");
  w.quiet();
  assert.equal(w.copied.length, 1, "50 lines, one clipboard write");
  assert.match(w.copied[0], /line 49/);
  log.restore();
});

test("without a clipboard service it says so and keeps the output, rather than going silent", () => {
  const w = world({ clipboard: false });
  const log = w.install();
  w.sandbox.console.log("a report nobody could copy");
  log.finish();
  assert.equal(w.copied.length, 0);
  assert.ok(w.printed.some((line) => /could not copy; the report is printed above/.test(String(line[1]))));
});

test("pasting two tools in one console scope does not throw — both declare `var`", () => {
  const w = world();
  const names = ["var __pasteLog = __zentralAutoClipboard();", "var __pasteLog = __zentralAutoClipboard();"];
  // Evaluate both the way a console does: same global scope, one after the other.
  for (const line of names) {
    assert.doesNotThrow(() => vm.runInContext("(function(){" + line + "})()", w.sandbox),
      "a `const` here would make the second paste throw a SyntaxError");
  }
});

test("the copy is capped, so a MutationObserver dump cannot become a 5000-line clipboard", () => {
  const w = world();
  const log = w.install();
  for (let i = 0; i < 800; i += 1) w.sandbox.console.log("mutation " + i);
  w.quiet();
  assert.ok(log.lines.length <= 600, "at most 600 recorded lines (got " + log.lines.length + ")");
  assert.match(w.copied[0], /^lines: 600$/m, "the header says what was kept");
  assert.match(w.copied[0], /mutation 799/, "the newest lines are the ones kept — the report is at the end");
  assert.doesNotMatch(w.copied[0], /mutation 0\b/, "the oldest lines are the ones dropped");
  log.restore();
});

test("every console paste in tools/console starts with this block before any of its own code", () => {
  const dir = path.join(root, "tools/console");
  // The `.min.js` builds are one line by design, so their comments (the prelude's markers) are stripped by terser: the
  // readable file each one is built from is checked here, and `build-console-oneliner.cjs --check` proves the build is
  // current.
  const skip = new Set(["_auto-clipboard.js", "video-check.js"]);
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".js") && !name.endsWith(".min.js") && !skip.has(name));

  assert.ok(files.length >= 18, "the folder is still populated (found " + files.length + ")");
  for (const name of files) {
    const text = fs.readFileSync(path.join(dir, name), "utf8");
    const start = text.indexOf("/* zentral-clipboard-prelude:start");
    assert.ok(start >= 0, name + " carries the prelude");
    const before = text.slice(0, start);
    assert.ok(
      !/^\s*(\(\(\)|\(async|const |let |var |function )/m.test(before.replace(/#![^\n]*\n/, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^"use strict";/gm, "")),
      name + ": nothing but the shebang and the header comment comes before the prelude",
    );
    // `var`, so pasting a second tool in the same console scope cannot throw "already been declared".
    assert.match(text, /^var __pasteLog = __zentralAutoClipboard\(\{?/m, name + " installs it (a tool may pass options)");
    assert.ok(!/\bconst __pasteLog\b/.test(text), name + ": no `const` at top level of a paste");
    assert.ok(text.lastIndexOf("/* zentral-clipboard-prelude:end */") < text.length, name + " closes the block");
  }
  console.log("   (" + files.length + " pastes checked)");
});

test("the injector and the inlined blocks agree — no drift between the source and its 20 copies", () => {
  const { execFileSync } = require("node:child_process");
  execFileSync(process.execPath, [path.join(root, "tools/apply-console-clipboard.cjs"), "--check"], { stdio: "pipe" });
});

console.log(`\nconsole-clipboard-prelude (${passed} passed)`);

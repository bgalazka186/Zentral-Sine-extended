"use strict";
/* The module loader times every file it evaluates, so "Copy diagnostics" can name the slowest (the number the lazy-Notes
 * work starts from). `ms` is the whole time of a file including the files it loads in turn; `selfMs` is its own code.
 * The real loader runs in a vm with a fake clock; each fake source advances the clock and may load a child. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const src = fs.readFileSync(path.join(root, "loader/Zentral.uc.js"), "utf8");
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

function boot(plan) {
  let clock = 1000;
  const window = { addEventListener() {}, dispatchEvent() {} };
  const Services = {
    io: { newURI: (rel) => ({ spec: rel === "../" ? "chrome://sine/content/zentral/" : rel }) },
    scriptloader: {
      loadSubScript(url) {
        const file = String(url).replace(/^.*zentral\//, "");
        const step = plan[file];
        if (!step) throw new Error("no such source " + file);
        clock += step.before || 0;
        for (const child of step.loads || []) window.ZentralModuleLoader.load(child, { optional: true });
        clock += step.after || 0;
        if (step.throws) throw new Error("boom");
      },
    },
  };
  const ctx = vm.createContext({ window, Services, performance: { now: () => clock }, Components: { stack: { filename: "chrome://sine/content/zentral/loader/Zentral.uc.js" } },
    console: { error() {}, warn() {}, log() {} }, CustomEvent: class {}, document: {}, globalThis: null });
  ctx.globalThis = ctx;
  vm.runInContext(src, ctx);
  return window.ZentralModuleLoader;
}
const rows = (loader) => Object.fromEntries(loader.sources().map((r) => [r.file, r]));

test("a file's own time excludes the files it loads; its whole time includes them", () => {
  const loader = boot({
    "loader/ZentralRuntime.js": { before: 5, loads: ["additional/notes/ZentralNotes.uc.js"], after: 2 },
    "additional/notes/ZentralNotes.uc.js": { before: 40, loads: ["additional/notes/i18n/pl.js", "additional/notes/i18n/de.js"], after: 0 },
    "additional/notes/i18n/pl.js": { before: 10 },
    "additional/notes/i18n/de.js": { before: 6 },
  });
  const r = rows(loader);
  assert.equal(r["additional/notes/i18n/pl.js"].ms, 10);
  assert.equal(r["additional/notes/i18n/pl.js"].selfMs, 10);
  assert.equal(r["additional/notes/ZentralNotes.uc.js"].ms, 56, "40 own + 10 + 6 children");
  assert.equal(r["additional/notes/ZentralNotes.uc.js"].selfMs, 40);
  assert.equal(r["loader/ZentralRuntime.js"].ms, 63);
  assert.equal(r["loader/ZentralRuntime.js"].selfMs, 7, "5 + 2, none of Notes' 56");
});
test("a file that throws is still timed, and its failure does not leak into the next file's own time", () => {
  const loader = boot({
    "loader/ZentralRuntime.js": { before: 1, loads: ["additional/a.js", "additional/b.js"] },
    "additional/a.js": { before: 30, throws: true },
    "additional/b.js": { before: 4 },
  });
  const r = rows(loader);
  assert.equal(r["additional/a.js"].state, "failed");
  assert.equal(r["additional/a.js"].ms, 30);
  assert.equal(r["additional/b.js"].selfMs, 4);
  assert.equal(r["loader/ZentralRuntime.js"].selfMs, 1);
});
test("the diagnostics report lists the slowest files and the total", () => {
  const rt = fs.readFileSync(path.join(root, "loader/ZentralRuntime.js"), "utf8");
  assert.match(rt, /== Slowest files to load \(ms: whole \/ own code\) ==/);
  assert.match(rt, /\.sort\(\(a, b\) => b\.selfMs - a\.selfMs\)\s*\.slice\(0, 12\)/);
  assert.match(rt, /All files, own code: /);
});
console.log(`\n${passed} passed`);

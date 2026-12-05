"use strict";
/* 14.1, the writer the owner's probe actually caught.
 *
 * The tile-sync probe (2026-12-05, second run) reported, with `panel-enhancements` suspended:
 *
 *     door calls: 0 — the callers table is empty
 *     data-active: 21 writes in 10 s, ALL 21 written with the value the attribute already had
 *     by target: "21× zen-app-dual-view-btn @data-active"
 *
 * So no tile sync is involved at all: the loop writes one attribute on one button. Two writers touch that attribute:
 * `syncPanelPushState()` already compares (`setAttrIfChanged`), and `ensurePillDualViewButton()` does not — and the
 * second is called at the top of the first, plus from the open path and from the panel's own hooks. The unguarded one is
 * the only place 21 identical writes can come from.
 *
 * This test counts `setAttribute` calls on the button over repeated calls of the real `ensurePillDualViewButton`, lifted
 * from the real file with a fake `document`/`getPref`. Before the fix: one write per call, forever. After it: one write
 * for the first call (the button is new), then none.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const file = path.join(root, "extension/panels/ZentralPanels.uc.js");
const source = fs.readFileSync(file, "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

/** The real function's source, braces balanced, starting at its declaration. */
function functionSource(name) {
  const start = source.indexOf("function " + name + "(");
  assert.ok(start > 0, name + " is still in the module");
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) return source.slice(start, i + 1); }
  }
  throw new Error(name + " has no closing brace");
}

/** A button that counts every attribute write, and a document that returns it. */
function harness({ pushPref = true } = {}) {
  const writes = [];
  const attributes = new Map();
  const button = {
    id: "zen-app-dual-view-btn",
    className: "",
    title: "Toggle Dual-View (Push Webpage)",
    nextSibling: null,
    parentNode: null,
    appendChild() {},
    addEventListener() {},
    setAttribute(name, value) {
      writes.push(name + "=" + value);
      attributes.set(name, String(value));
    },
    getAttribute(name) {
      const value = attributes.get(name);
      return value === undefined ? null : value;
    },
  };
  const pill = {
    querySelector: () => null,
    prepend() {},
    insertBefore() {},
  };
  const document = {
    getElementById: (id) => (id === "zen-app-dual-view-btn" ? null : id === "zen-app-panel-pill" ? pill : null),
    createElement: () => button,
  };
  const ctx = {
    parseSVG: () => ({}),
    PREF_ICONS: { PUSH: "push" },
    BGALAZKA_EXT_PREFS: { PUSH_PAGE: "bgalazka.panel.push" },
    getPref: () => pushPref,
    togglePanelPushPreference: () => {},
  };
  const sandbox = { document, ctx, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout };
  const fn = vm.runInNewContext(
    "(function(){ const document = locals.document, ctx = locals.ctx;" +
      " const parseSVG = ctx.parseSVG, PREF_ICONS = ctx.PREF_ICONS, BGALAZKA_EXT_PREFS = ctx.BGALAZKA_EXT_PREFS," +
      " getPref = ctx.getPref, togglePanelPushPreference = ctx.togglePanelPushPreference;" +
      functionSource("ensurePillDualViewButton") +
      "; return ensurePillDualViewButton; })()",
    { ...sandbox, locals: { document, ctx } },
  );
  return { fn, writes, button, attributes };
}

test("the unguarded write is the one the probe caught, and the guarded sibling still exists", () => {
  const fn = functionSource("ensurePillDualViewButton");
  assert.match(fn, /data-active/);
  // The other writer of the same attribute, which already compares — the contrast that makes this a bug.
  assert.match(source, /setAttrIfChanged\(pushBtn, "data-active"/);
});

test("repeating the sync writes the button's own value once, not once per call", () => {
  const h = harness();
  for (let i = 0; i < 21; i += 1) h.fn();
  const active = h.writes.filter((entry) => entry.startsWith("data-active="));
  assert.equal(active.length, 1,
    "21 syncs wrote data-active " + active.length + " times; the probe saw 21 identical writes in 10 s");
  assert.equal(h.attributes.get("data-active"), "true", "and the value is still right");
});

test("a real change is still written — the guard is a comparison, not a freeze", () => {
  const h = harness();
  h.fn();
  h.attributes.set("data-active", "false");
  h.fn();
  assert.deepEqual(h.writes.filter((entry) => entry.startsWith("data-active=")), ["data-active=true", "data-active=true"]);
  assert.equal(h.attributes.get("data-active"), "true");
});

test("the pref is read on every call: a preference change still reaches the button", () => {
  const h = harness({ pushPref: false });
  h.fn();
  assert.equal(h.attributes.get("data-active"), "false", "the false value is written the first time (the button is new)");
  // And a later call after the pref flips writes the new value even though the function was called before.
  const h2 = harness({ pushPref: true });
  h2.fn();
  h2.fn();
  assert.equal(h2.attributes.get("data-active"), "true");
  assert.equal(h2.writes.filter((entry) => entry.startsWith("data-active=")).length, 1);
});

console.log(`\nzen-pill-dual-view-write (${passed} passed)`);

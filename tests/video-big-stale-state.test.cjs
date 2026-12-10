'use strict';
/* OW-159: "＋ does nothing, like it got bugged in limbo", and two big-picture players interfere and leave a bare frame.
 *
 * THE STATE THE TREE ALLOWS. `queueBigAdopt()` (OW-155) decides by the card's PARENT, and `queueBigReturn()` refuses when
 * nothing was recorded. So the attributes can describe a window that does not exist:
 *
 *     data-enlarged   popover="manual"   parent = the sidebar      ← adopted? no. "already enlarged"? yes.
 *
 * That combination happens when the card is put back by another path (the sidebar rebuilding itself, a close, a second
 * surface enlarging) without going through `setQueueBig(false)`. From then on `setQueueBig(true)` sees `data-enlarged`
 * already set, `queueBigAdopt()` sees a parent that is not the host, and the card is a top-layer element positioned by the
 * big-view variables while its stage and grips belong to a window nobody placed. The owner sees a border and a button that
 * does not react -- exactly what he described -- and `＋` is the press that lands on that frame.
 *
 * The repair is one function and one rule: **the attributes may only describe the DOM that exists.** `queueBigNormalize()`
 * fixes every stale combination in one pass, and `setQueueBig` runs it both before and after it changes anything.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "additional/video", "ZentralVideoPreview.uc.js"), "utf8");

function functionBody(name) {
  const start = source.indexOf("        function " + name + "(");
  assert.ok(start > 0, name + " is still in the module");
  let depth = 0, end = -1;
  for (let i = source.indexOf("{", start); i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(start, end);
}

function card(init = {}) {
  const attrs = new Map(Object.entries(init));
  const el = {
    id: "zentral-video-watch-queue", parentNode: null, isConnected: true,
    getAttribute: (k) => attrs.get(k) ?? null,
    hasAttribute: (k) => attrs.has(k),
    setAttribute: (k, v) => { attrs.set(k, v); },
    removeAttribute: (k) => { attrs.delete(k); },
    get attrs() { return Object.fromEntries(attrs); },
  };
  return el;
}

function world(el, hostParentId = null) {
  const host = { id: "zentral-video-big-host", contains: (n) => n.parentNode === host };
  el.parentNode = hostParentId ? host : { id: "sidebar-inner", contains: (n) => n.parentNode?.id === "sidebar-inner" };
  const scope = {
    watchCard: el, watchCardHome: null,
    queueBigHost: () => host,
    queueBigReturn: () => true,
    queueTopLayer: (on) => { if (on) el.setAttribute("popover", "manual"); else el.removeAttribute("popover"); return true; },
    queueExitFullscreen: () => {},
    Math, Object, String, Number, Array,
  };
  const api = vm.runInNewContext([
    "let watchCard = __card, watchCardHome = null;",
    functionBody("queueBigNormalize"),
    "({ normalize: queueBigNormalize, get card() { return watchCard; } })",
  ].join("\n"), { ...scope, __card: el });
  return { api, host, el };
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("OW-159: enlarged + popover + still in the sidebar is repaired, not trusted", () => {
  const { api, el } = world(card({ "data-enlarged": "true", popover: "manual" }));
  assert.equal(api.normalize(), true, "something was wrong, and it was repaired");
  assert.equal(el.getAttribute("data-enlarged"), null, "the card is not enlarged if it never left the sidebar");
  assert.equal(el.getAttribute("popover"), null, "and it is not in the top layer either");
});

test("OW-159: a card in the host keeps its enlargement (the healthy state is left alone)", () => {
  const { api, el } = world(card({ "data-enlarged": "true", popover: "manual" }), "host");
  assert.equal(api.normalize(), false, "nothing to repair");
  assert.equal(el.getAttribute("data-enlarged"), "true", "still enlarged");
});

test("OW-159: an enlarged card that is NOT a popover is put back into the top layer, not un-enlarged", () => {
  // The other direction of the same rule: `setQueueTopLayer` can fail (or a stale close can strip the attribute) while the
  // card is genuinely adopted. The window exists; only its top-layer membership is missing.
  const { api, el } = world(card({ "data-enlarged": "true" }), "host");
  assert.equal(api.normalize(), true);
  assert.equal(el.getAttribute("popover"), "manual", "the window it already is gets its top layer back");
  assert.equal(el.getAttribute("data-enlarged"), "true");
});

test("OW-159: a popover with no enlargement at all is closed", () => {
  const { api, el } = world(card({ popover: "manual" }));
  assert.equal(api.normalize(), true);
  assert.equal(el.getAttribute("popover"), null, "a top-layer card that is not a big window is a stray layer");
});

test("OW-159: setQueueBig normalises before AND after, so no press can walk into the stale state", () => {
  const body = source.slice(source.indexOf("        function setQueueBig(on) {"));
  const end = body.indexOf("\n        }\n") + 10;
  const fn = body.slice(0, end);
  const first = fn.indexOf("queueBigNormalize(");
  const last = fn.lastIndexOf("queueBigNormalize(");
  assert.ok(first > 0, "setQueueBig normalises at all");
  assert.notEqual(first, last, "at least twice: a stale state before the press and a half-built one after it");
  assert.ok(/if \(big\)[\s\S]*queueBigNormalize\(/.test(fn), "the early `enterBigPreview` return path is covered too");
});
test('VCL-1: sidebar does not retain Big layout flags', () => {
  const {api,el}=world(card({'data-big-aux':'side','data-big-wide':'true'}));
  assert.equal(api.normalize(),true);assert.equal(el.getAttribute('data-big-aux'),null);assert.equal(el.getAttribute('data-big-wide'),null);
});

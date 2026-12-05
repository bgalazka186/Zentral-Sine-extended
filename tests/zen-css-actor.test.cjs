"use strict";
/* §12.2 / A2 — THE ACTOR'S BROWSER-SIDE HALF, RUN IN NODE.
 *
 * `ZentralZenCssActor.sys.mjs` has exactly one Gecko-only line group: the `JSWindowActorChild` subclass at the
 * bottom. Everything above it is plain data in, plain data out, and that is deliberate: a panel can be the one place
 * where a mistake shows up as "styles applied to some sites, some of the time", which is the report this whole
 * effort started from. So the applying logic is exercised here against a small fake document that behaves like a
 * `document` in the ways this module uses, and the three things the feature is judged by are asserted:
 *
 *   1. the stylesheet actually lands in `<head>`, once, and the ack tells the truth about it;
 *   2. a second apply is not a second stylesheet (that is the "one `<style>`, 3 observers" budget);
 *   3. `clear` removes ours and leaves the add-on's alone, and `probe` never writes.
 *
 * The fake is deliberately strict: `insertBefore`/`remove` keep `parentNode` and `isConnected` honest, because a
 * module that "applies" into a detached node would pass a looser fake and fail in a real panel.
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");
const MODULE = path.join(root, "extension", "panels", "styling", "ZentralZenCssActor.sys.mjs");
const STYLE_ID = "zentral-zen-internet-styles";
const NATIVE_ID = "zeninternet-styles";

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

// ---- a document that keeps `parentNode` / `isConnected` truthful ------------------------
function makeElement(tag) {
  return {
    localName: tag,
    id: "",
    textContent: "",
    parentNode: null,
    isConnected: false,
    remove() {
      const parent = this.parentNode;
      if (!parent) return;
      const at = parent.children.indexOf(this);
      if (at >= 0) parent.children.splice(at, 1);
      this.parentNode = null;
      this.isConnected = false;
    },
  };
}

function makeDocument(url) {
  const head = makeElement("head");
  head.children = [];
  head.isConnected = true;
  head.insertBefore = function insertBefore(node, ref) {
    if (node.parentNode) node.remove();
    const at = ref ? this.children.indexOf(ref) : this.children.length;
    this.children.splice(at < 0 ? this.children.length : at, 0, node);
    node.parentNode = this;
    node.isConnected = true;
    return node;
  };
  head.appendChild = function appendChild(node) { return this.insertBefore(node, null); };
  return {
    URL: url,
    head,
    documentElement: head,
    createElement: (tag) => makeElement(tag),
    getElementById: (id) => head.children.find((child) => child.id === id) || null,
  };
}

// `JSWindowActorChild` exists only in Gecko. Defining the base class here is the smallest thing that lets the module
// be imported at all; the class body is never run by these tests.
globalThis.JSWindowActorChild = class { constructor() {} };

const load = () => import(pathToFileURL(MODULE).href);

(async () => {
  const mod = await load();
  const { handle, applyCss, clearCss, readState, ack, ACK_FIELDS, STYLE_ID: ids } = mod;
  assert.equal(ids, STYLE_ID, "the module names the same style id the parent looks for");

  test("the ack carries every field the parent validates, with the values it expects", () => {
    const reply = ack({
      expected: "body{color:red}",
      native: "",
      injected: "body{color:red}",
      attached: true,
      documentURL: "https://example.test/",
      windowId: 42,
      sequence: 7,
      url: "https://example.test/",
    });
    for (const field of ACK_FIELDS) assert.ok(Object.hasOwn(reply, field), "ack has " + field);
    assert.equal(reply.applied, true);
    assert.equal(reply.expectedLength, "body{color:red}".length);
    assert.equal(reply.windowId, 42);
    assert.equal(reply.sequence, 7);
    // `zenCssBrowserHealthy` compares these two, so a reply that loses them would make a healthy panel look broken.
    assert.equal(reply.documentURL, "https://example.test/");
    assert.equal(reply.url, "https://example.test/");
  });

  test("apply puts one sheet in <head>, and the ack describes that sheet", () => {
    const doc = makeDocument("https://web.whatsapp.com/");
    const reply = handle("apply", doc, {
      css: "#app{background:#111}",
      url: "https://web.whatsapp.com/",
      windowId: 5,
      sequence: 1,
    });
    assert.equal(doc.head.children.length, 1, "exactly one element was added");
    assert.equal(doc.head.children[0].id, STYLE_ID);
    assert.equal(doc.head.children[0].textContent, "#app{background:#111}");
    assert.equal(reply.applied, true);
    assert.equal(reply.changed, true);
    assert.equal(reply.expectedLength, "#app{background:#111}".length);
    assert.equal(reply.injectedLength, "#app{background:#111}".length);
    assert.equal(reply.nativeLength, 0);
    assert.equal(reply.windowId, 5);
    assert.equal(reply.sequence, 1);
  });

  test("a second apply is not a second stylesheet, and an unchanged one is not a write", () => {
    const doc = makeDocument("https://gemini.google.com/");
    const data = { css: "a{color:blue}", url: "https://gemini.google.com/", windowId: 9, sequence: 1 };
    handle("apply", doc, data);
    const second = handle("apply", doc, { ...data, sequence: 2 });
    assert.equal(doc.head.children.length, 1, "the budget is one <style> per page");
    assert.equal(second.changed, false, "an identical payload must not rewrite the sheet");
    assert.equal(second.applied, true);
    assert.equal(second.sequence, 2);
  });

  test("it inserts AFTER the add-on's sheet when both live in the same head", () => {
    const doc = makeDocument("https://www.youtube.com/");
    const native = makeElement("style");
    native.id = NATIVE_ID;
    native.textContent = ":root{--x:1}";
    doc.head.insertBefore(native, null);
    handle("apply", doc, { css: "ytd-app{display:block}", url: "https://www.youtube.com/", windowId: 3 });
    const ids = doc.head.children.map((child) => child.id);
    assert.deepEqual(ids, [NATIVE_ID, STYLE_ID], "ours is appended after the add-on's, never before it");
  });

  test("when the add-on already carries our rules, nothing is added and the ack still says applied", () => {
    const doc = makeDocument("https://www.messenger.com/");
    const css = "#mount_0_0{color:#fff}";
    const native = makeElement("style");
    native.id = NATIVE_ID;
    native.textContent = css;
    doc.head.insertBefore(native, null);
    const reply = handle("apply", doc, { css, url: "https://www.messenger.com/", windowId: 1 });
    assert.equal(doc.head.children.length, 1, "no second sheet for rules the page already has");
    assert.equal(reply.applied, true, "applied is about the effect, not about who wrote the bytes");
    assert.equal(reply.skipped, "native");
    assert.equal(reply.nativeLength, css.length);
  });

  test("clear removes ours and leaves the add-on's sheet alone", () => {
    const doc = makeDocument("https://web.whatsapp.com/");
    const native = makeElement("style");
    native.id = NATIVE_ID;
    native.textContent = "html{background:#111}";
    doc.head.insertBefore(native, null);
    handle("apply", doc, { css: "body{margin:0}", url: "https://web.whatsapp.com/", windowId: 4 });
    assert.equal(doc.head.children.length, 2);
    const reply = handle("clear", doc, { url: "https://web.whatsapp.com/", windowId: 4, sequence: 2 });
    assert.deepEqual(doc.head.children.map((child) => child.id), [NATIVE_ID]);
    assert.equal(reply.applied, true, "nothing expected means nothing missing");
    assert.equal(reply.expectedLength, 0);
    assert.equal(reply.changed, true);
  });

  test("probe never writes, and reports what the page has now", () => {
    const doc = makeDocument("https://gemini.google.com/");
    handle("apply", doc, { css: "p{color:green}", url: "https://gemini.google.com/", windowId: 8 });
    const before = doc.head.children.length;
    const reply = handle("probe", doc, { url: "https://gemini.google.com/", windowId: 8, sequence: 3 });
    assert.equal(doc.head.children.length, before, "probe added nothing");
    assert.equal(reply.injectedLength, "p{color:green}".length, "probe describes the live sheet");
    assert.equal(reply.applied, true);
    assert.equal(reply.documentURL, "https://gemini.google.com/");
  });

  test("an unknown kind is answered, not thrown, and never writes", () => {
    const doc = makeDocument("https://example.test/");
    const reply = handle("nonsense", doc, { windowId: 1 });
    assert.equal(doc.head.children.length, 0);
    assert.equal(reply.unknown, "nonsense");
    assert.equal(reply.windowId, 1);
  });

  test("an empty payload clears instead of installing an empty sheet", () => {
    const doc = makeDocument("https://example.test/");
    handle("apply", doc, { css: "x{}", windowId: 1 });
    const reply = handle("apply", doc, { css: "   ", windowId: 1, sequence: 2 });
    assert.equal(doc.head.children.length, 0, "no empty <style> left behind");
    assert.equal(reply.applied, true);
  });

  test("readState is honest about a detached sheet (a page that replaced <head>)", () => {
    const doc = makeDocument("https://example.test/");
    applyCss(doc, { css: "a{}" });
    const style = doc.head.children[0];
    style.remove();
    const state = readState(doc);
    assert.equal(state.ours, null, "a removed sheet is not 'ours' any more");
    assert.equal(state.attached, false);
    // ...and the next apply re-creates it rather than reporting success over nothing.
    const reply = handle("apply", doc, { css: "a{}", windowId: 2, sequence: 3 });
    assert.equal(doc.head.children.length, 1);
    assert.equal(reply.applied, true);
  });

  test("clearCss on a page that never had a sheet is a no-op, not an error", () => {
    const doc = makeDocument("https://example.test/");
    const result = clearCss(doc);
    assert.equal(result.changed, false);
    assert.equal(doc.head.children.length, 0);
  });

  console.log(`\nzen-css-actor (${passed} passed)`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

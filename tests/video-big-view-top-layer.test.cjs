"use strict";
/* VQ-3b.1 (owner report, 2026-12-05): "the embedded video especially big view of it is connected in many places to
 * primary zentral web panel; it can react to things like semi transparency when unfocused, reloads etc."
 *
 * The connection is physical, not a design choice: `playWatch()` creates the card with `box.after(watchCard)`, where
 * `box` is `#zentral-video-preview` inside the Zen sidebar. The card is therefore a child of the sidebar element in
 * the browser window's own document, and the `<browser>` inside it renders inside that document's stacking and
 * painting context. Any selector that reaches the sidebar — a translucency rule that dims an unfocused window, a
 * `filter` or `transform` on an ancestor, an `opacity` transition on a panel while it slides — reaches the video.
 * `ZentralPanels.css:324-327` and `ZentralBrowserIntegrations.css:680` do exactly that to Zentral's own panels.
 *
 * VQ-3b.1 keeps the card where it is (no DOM move, so the queue's lease, the observer and the geometry code are
 * unchanged) and puts the CARD's own surface into the browser's top layer while it is enlarged. A top-layer element
 * is rendered in the top layer's own stacking context: no ancestor `opacity`, `filter` or `transform` applies to it.
 * `overflow:hidden` on `.zvp-queue-stage` cannot clip it either -- the browser's own viewport is the picture now.
 *
 * Asserted: the attribute is set when the card enlarges and cleared on the way back; `showPopover`/`hidePopover` are
 * used and their absence is a graceful no-op (the attribute alone still gives the top layer in Zen); a failed
 * `showPopover` never breaks the big view; the CSS gives the surface per-property neutrality (so an ancestor that
 * *does* reach it cannot make it semi-transparent) and contains no rule that hides the card while it is a popover.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const file = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "additional/video/ZentralVideoPreview.css"), "utf8");

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function slice(from, to) {
  const a = file.indexOf(from);
  assert.ok(a > 0, "found " + from);
  const b = file.indexOf(to, a);
  assert.ok(b > a, to + " follows " + from);
  return file.slice(a, b);
}

// The card's own top-layer helpers, plus setQueueBig, in one context: the helpers are what setQueueBig calls.
/* 16.11 (owner: "big video embeded is only visible when zen sidebar is visible"): a DOM where the sidebar can be
 * HIDDEN, so "the enlarged card is adopted by a host outside it" is an assertion about parents, not about source text.
 * `display` is a plain property here and `visible()` walks the parent chain the way a renderer would: an element with a
 * `display:none` ancestor is not rendered, whatever its own attributes say -- which is the whole bug: the top layer
 * does not rescue a card whose ancestor is not rendered. */
function documentWorld({ popover = true, sidebarHidden = true } = {}) {
  const make = (tag, id = "") => ({
    tagName: tag.toUpperCase(), id, children: [], parentNode: null, isConnected: true, style: { cssText: "" },
    _display: "",
    get display() { return this._display; },
    set display(v) { this._display = String(v); },
    get nextSibling() {
      const siblings = this.parentNode?.children || [];
      const at = siblings.indexOf(this);
      return at < 0 ? null : siblings[at + 1] || null;
    },
    appendChild(child) { child.remove?.(); this.children.push(child); child.parentNode = this; child.isConnected = true; return child; },
    insertBefore(child, before) {
      child.remove?.();
      const at = before ? this.children.indexOf(before) : -1;
      if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
      child.parentNode = this; child.isConnected = true; return child;
    },
    append(...nodes) { for (const node of nodes) this.appendChild(node); },
    // AUD-01: the way in and the way back are one move function, so this fake must model the call the real code makes.
    // It is a plain placement here: the file is about WHERE the card lives, and `video-big-exit-keeps-player` is about
    // what a move costs the browsing context.
    moveBefore(child, before) {
      child.remove?.();
      const at = before ? this.children.indexOf(before) : -1;
      if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
      child.parentNode = this; child.isConnected = true; return child;
    },
    remove() {
      const at = this.parentNode?.children.indexOf(this) ?? -1;
      if (at >= 0) this.parentNode.children.splice(at, 1);
      this.parentNode = null; this.isConnected = false; return this;
    },
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; },
    get nextSiblingValue() { return this.nextSibling; },
    // What a renderer would decide: this element and every ancestor must be laid out.
    visible() { for (let n = this; n; n = n.parentNode) if (n._display === "none") return false; return true; },
  });
  const html = make("html");
  const sidebar = make("div", "navigator-toolbox");
  sidebar._display = sidebarHidden ? "none" : "";
  const box = make("div", "zentral-video-preview");
  const browser = make("browser", "zentral-video-browser");
  const card = make("section", "zentral-video-watch-queue");
  const attrs = new Map();
  Object.assign(card, {
    attrs,
    setAttribute(n, v) { attrs.set(n, String(v)); },
    getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
    hasAttribute(n) { return attrs.has(n); },
    toggleAttribute(n, on) { if (on) attrs.set(n, ""); else attrs.delete(n); },
    removeAttribute(n) { attrs.delete(n); },
    matches(sel) { return sel === ":popover-open" ? !!this._pop : false; },
    focus() {},
    _pop: false,
    showPopover() { this._pop = true; this.popoverShown = (this.popoverShown || 0) + 1; },
    hidePopover() { this._pop = false; this.popoverHidden = (this.popoverHidden || 0) + 1; },
  });
  html.appendChild(sidebar);
  sidebar.appendChild(box);
  box.appendChild(card);
  card.appendChild(browser);
  if (!popover) { delete card.showPopover; delete card.hidePopover; }

  const ids = new Map([["navigator-toolbox", sidebar], ["zentral-video-preview", box], ["zentral-video-watch-queue", card]]);
  const created = [];
  // A real `getElementById` sees nodes created later too -- the host is created once and found again, so this fixture
  // has to search rather than answer from a fixed map, or it would report a new host on every call.
  const walk = (node, id, out) => {
    for (const child of node.children || []) {
      if (child.id === id) out.push(child);
      walk(child, id, out);
    }
    return out;
  };
  const document = {
    documentElement: html,
    body: null,
    getElementById: (id) => ids.get(id) || walk(html, id, [])[0] || null,
    createElement: (tag) => {
      const node = make(tag);
      created.push(node);
      return node;
    },
  };
  const warnings = [];
  const scope = {
    watchCard: card, queueBigControlsAuto: false, box, document,
    disposed: false,
    console: { warn: (...a) => warnings.push(a.join(" ")), log() {} },
    t: (s) => s,
    watchBrowser: browser,
    watchLease: null,
    window: { ZentralMediaPlayer: { preserveAcrossMoves: () => true, hasLiveDocument: () => true } },
    watchFailed: (m) => warnings.push(m),
    watchControls: () => {},
    enterBigPreview: () => false,
    leaveBigPreview: () => false,
    queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {},
    syncBigAvailability() {},
    playQueue: { close() {} },
    setTimeout, clearTimeout, JSON, Math, String, Number, Object,
  };
  return { card, browser, box, sidebar, html, document, created, warnings, scope };
}

function world({ popover = true } = {}) {
  const helpers = slice("        // VQ-3b.1", "        function setQueueBig(on) {");
  // Anchored at the next top-level function, not at a comment: a comment added above setQueueBig moved the end once
  // already in this file's sibling tests.
  const setBig = slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {");
  const card = {
    attrs: new Map(),
    setAttribute(n, v) { this.attrs.set(n, String(v)); },
    getAttribute(n) { return this.attrs.has(n) ? this.attrs.get(n) : null; },
    hasAttribute(n) { return this.attrs.has(n); },
    toggleAttribute(n, on) { if (on) this.attrs.set(n, ""); else this.attrs.delete(n); },
    removeAttribute(n) { this.attrs.delete(n); },
    matches(sel) { return sel === ":popover-open" ? !!this._pop : false; },
    focus() {},
    _pop: false,
    showPopover() { this._pop = true; this.popoverShown = (this.popoverShown || 0) + 1; },
    hidePopover() { this._pop = false; this.popoverHidden = (this.popoverHidden || 0) + 1; },
  };
  if (!popover) { delete card.showPopover; delete card.hidePopover; }
  const warnings = [];
  // AUD-02: setQueueBig now moves BEFORE it promotes, so this context needs the host functions the move calls. The
  // fixture is `world()`'s minimal one: a host next to the card's parent, found by id -- what this file asserts is the
  // ORDER of the two operations, not where the card ends up (that is `video-big-exit-keeps-player`'s job).
  const root = { id: "html", children: [], parentNode: null };
  const inner = {
    id: "sidebar-inner", children: [card], parentNode: root, isConnected: true,
    moveBefore(child) { host.children = host.children.filter((c) => c !== child); inner.children.push(child); child.parentNode = inner; return child; },
    insertBefore(child) { return inner.moveBefore(child); },
  };
  root.children.push(inner);
  card.parentNode = inner;
  const host = {
    id: "zentral-video-big-host", children: [], parentNode: root, isConnected: true,
    moveBefore(child, before) {
      inner.children = inner.children.filter((c) => c !== child);
      host.children.push(child); child.parentNode = host; return child;
    },
    insertBefore(child) { inner.children = inner.children.filter((c) => c !== child); host.children.push(child); child.parentNode = host; return child; },
    appendChild(child) { return host.insertBefore(child); },
    contains(node) { return node === host; },
  };
  root.children.push(host);
  const scope = {
    watchCard: card, queueBigControlsAuto: false,
    watchCardHome: null,
    watchLease: null,
    box: { parentNode: inner },
    document: { documentElement: root, body: null, getElementById: (id) => (id === "zentral-video-big-host" ? host : null), createElement: () => host },
    queueBigHost: () => host,
    watchFailed: (m) => warnings.push(m),
    preserveAcrossMoves: () => true,
    disposed: false,
    console: { warn: (...a) => warnings.push(a.join(" ")), log() {} },
    t: (s) => s,
    watchBrowser: null,
    watchControls: () => {},
    enterBigPreview: () => false,
    leaveBigPreview: () => false,
    queueBigRestore() {}, applyQueueBigRect() {}, applyQueueZoom() {},
    syncBigAvailability() {},
    playQueue: { close() {} },
    setTimeout, clearTimeout, JSON, Math, String, Number, Object,
  };
  const api = vm.runInNewContext(
    helpers + "\n" + setBig + "\n({ setQueueBig, queueTopLayer, setQueueTopLayer, queueBigAdopt, queueBigReturn })", scope);
  return { api, card, warnings, host, inner };
}

test("16.11 (owner: 'big video embeded is only visible when zen sidebar is visible'): the enlarged card leaves the sidebar's subtree and comes back", () => {
  // THE BUG, STATED AS A MEASUREMENT. The card is built by `playWatch()` with `box.after(watchCard)` -- inside the Zen
  // sidebar. Collapse the sidebar and an ancestor is `display:none`; the card is then not rendered, and the top layer
  // cannot help, because a promoted element whose ancestor is not rendered is still not rendered. So the fix is a
  // parent, not a property: while the card is big it is adopted by a host that is a direct child of `<html>`.
  const d = documentWorld({ popover: false, sidebarHidden: true });
  assert.equal(d.card.visible(), false, "the fixture starts in the owner's state: the sidebar is collapsed");
  assert.equal(d.card.parentNode, d.box, "and the card is inside it");

  const api = vm.runInNewContext(
    slice("        // VQ-3b.1", "        function setQueueBig(on) {") + "\n" +
      slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {") +
      "\n({ setQueueBig, queueBigAdopt, queueBigReturn, queueBigHost, moveCardKeepingPlayer })",
    d.scope,
  );
  const result = api.setQueueBig(true);
  assert.equal(result, true, "setQueueBig(true) succeeded");
  assert.equal(typeof api.queueBigHost, "function");
  assert.notEqual(d.card.parentNode, d.box, "the card left the sidebar subtree (parent is " + (d.card.parentNode && (d.card.parentNode.id || d.card.parentNode.tagName)) + ")");
  assert.equal(d.card.parentNode.id, "zentral-video-big-host", "it is in the big-view host");
  assert.equal(d.card.parentNode.parentNode, d.html, "and that host is a direct child of <html>");
  assert.equal(d.card.visible(), true, "so the big picture is visible with the sidebar collapsed -- the report");
  assert.equal(d.browser.parentNode, d.card, "the picture itself was MOVED WITH the card, never cloned or reparented");

  // The small card has to be the sidebar's card again, in the same place: the return remembers the position.
  assert.equal(api.setQueueBig(false), true);
  assert.equal(d.card.parentNode, d.box, "leaving the big view puts the card back in the sidebar");
  assert.equal(d.box.children.includes(d.card), true);

  // The host is created once and reused: a second enlarge must not add a second host to <html>.
  api.setQueueBig(true);
  api.setQueueBig(false);
  api.setQueueBig(true);
  const hosts = d.html.children.filter((n) => n.id === "zentral-video-big-host");
  assert.equal(hosts.length, 1, "one host, reused: " + hosts.length);

  // OW-155 REVERSED THIS CASE, and the owner's paste is why. This used to assert the opposite -- "a card already in the
  // top layer is not moved: the top layer is not clipped by a parent". The first half of that sentence is true and the
  // second is not the question: the top layer escapes CLIPPING, but `visibility` is INHERITED, and the paste showed the
  // card `popover=true` with `visibility:hidden` inherited from `#navigator-toolbox`. So a popover is now moved too, and
  // the assertion below states the rule that actually protects the picture: the card must not be left inside a subtree
  // whose ancestors can hide it.
  const pop = documentWorld({ popover: true, sidebarHidden: true });
  pop.card._pop = true;   // `setQueueBig` calls `showPopover()`, but the guard reads `:popover-open` BEFORE that call

  const popApi = vm.runInNewContext(
    slice("        // VQ-3b.1", "        function setQueueBig(on) {") + "\n" +
      slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {") +
      "\n({ setQueueBig })",
    pop.scope,
  );
  popApi.setQueueBig(true);
  assert.equal(pop.card._pop, true, "the fixture is genuinely open as a popover");
  assert.notEqual(pop.card.parentNode, pop.box,
    "a popover living inside the sidebar is still adopted out of it: the top layer escapes clipping, not inheritance");

  // The trap this test exists for: `queueTopLayer()` sets `popover="manual"` even when `showPopover` is missing or
  // refused, so the ATTRIBUTE means "asked", not "rendered". Keying the adoption off it left the card inside the hidden
  // sidebar in exactly the build that has no popover API -- the report, unchanged. The guard must read `:popover-open`.
  const asked = documentWorld({ popover: false, sidebarHidden: true });
  asked.card.setAttribute("popover", "manual");
  const askedApi = vm.runInNewContext(
    slice("        // VQ-3b.1", "        function setQueueBig(on) {") + "\n" +
      slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {") +
      "\n({ setQueueBig })",
    asked.scope,
  );
  askedApi.setQueueBig(true);
  assert.equal(asked.card.parentNode.id, "zentral-video-big-host",
    "an attribute without an open popover is not the top layer, so the card is still adopted");

  // And a home that vanished while the card was away must not strand it: the fallback is the sidebar anchor.
  const gone = documentWorld({ popover: false, sidebarHidden: true });
  const goneApi = vm.runInNewContext(
    slice("        // VQ-3b.1", "        function setQueueBig(on) {") + "\n" +
      slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {") +
      "\n({ setQueueBig })",
    gone.scope,
  );
  goneApi.setQueueBig(true);
  gone.box.isConnected = false;
  goneApi.setQueueBig(false);
  assert.equal(gone.card.isConnected, true, "the card is never dropped: it comes back to the anchor that exists");
});

test("16.11: the host has no layout of its own, so the card's own fixed geometry still owns the window", () => {
  const d = documentWorld({ popover: false, sidebarHidden: true });
  const api = vm.runInNewContext(
    slice("        // VQ-3b.1", "        function setQueueBig(on) {") + "\n" +
      slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {") +
      "\n({ setQueueBig })",
    d.scope,
  );
  api.setQueueBig(true);
  const host = d.card.parentNode;
  // `display: contents` is the requirement: a block/flex/inline-block host would become the card's containing block and
  // a clip/flex parent, which is the family of bugs VQ-3b.1 removed. Asserted on the host, not on a stylesheet, because
  // the host is created in script.
  assert.match(host.style.cssText, /display:\s*contents/, "the host is display:contents: " + host.style.cssText);
  assert.doesNotMatch(host.style.cssText, /overflow|transform|filter|opacity|position/, "and it adds no box of its own");
  // The stylesheet must not hand the big card back to a sidebar rule either: the enlarged card's rules are all keyed on
  // the card's own attributes, never on an ancestor.
  const sidebarKeyed = [...css.matchAll(/#zentral-video-watch-queue\[data-enlarged\][^{]*\{([^}]*)\}/g)]
    .filter((m) => /#navigator-toolbox|#sidebar-box|#vertical-tabs|zen-sidebar/.test(m[0]));
  assert.deepEqual(sidebarKeyed.map((m) => m[0]), [], "no enlarged-card rule is scoped to a sidebar ancestor");
});

test("VQ-3b.1: enlarging the card puts its surface in the top layer; leaving takes it out", () => {
  const w = world();
  assert.equal(w.api.setQueueBig(true), true);
  assert.equal(w.card.hasAttribute("data-enlarged"), true);
  assert.equal(w.card.getAttribute("popover"), "manual", "the card is a manual popover while enlarged");
  assert.equal(w.card.popoverShown, 1, "and the popover is actually opened, or the attribute is decoration");

  w.api.setQueueBig(false);
  assert.equal(w.card.hasAttribute("data-enlarged"), false);
  assert.equal(w.card.hasAttribute("popover"), false, "the attribute comes off with the big view");
  assert.equal(w.card.popoverHidden, 1);
});

test("VQ-3b.1: the top layer is entered again after a leave, and entering twice does not open twice", () => {
  const w = world();
  w.api.setQueueBig(true);
  w.api.setQueueBig(true);
  assert.equal(w.card.popoverShown, 1, "second enlarge is a no-op, not a second open");
  w.api.setQueueBig(false);
  w.api.setQueueBig(true);
  assert.equal(w.card.popoverShown, 2, "a real re-entry opens again");
});

test("VQ-3b.1: no popover API and a refusing showPopover are both survivable", () => {
  const bare = world({ popover: false });
  assert.equal(bare.api.setQueueBig(true), true, "the big view still works without showPopover");
  assert.equal(bare.card.getAttribute("popover"), "manual", "the attribute is set even so (Zen honours it)");
  assert.deepEqual(bare.warnings, [], "and a missing API is not a failure worth a warning");
  bare.api.setQueueBig(false);
  assert.equal(bare.card.hasAttribute("popover"), false);

  const throwing = world();
  throwing.card.showPopover = () => { throw new Error("already open"); };
  throwing.card.hidePopover = () => { throw new Error("not open"); };
  assert.equal(throwing.api.setQueueBig(true), true, "a throwing showPopover must not break the enlarge");
  assert.equal(throwing.card.hasAttribute("data-enlarged"), true);
  assert.equal(throwing.card.getAttribute("popover"), "manual");
  assert.equal(throwing.api.setQueueBig(false), true);
  assert.equal(throwing.card.hasAttribute("data-enlarged"), false);
  assert.equal(throwing.card.hasAttribute("popover"), false);
});

test("VQ-3b.1: the surface is per-property neutral, so nothing upstream can dim it", () => {
  // `revert` for opacity/filter/transform: the UA value, not `inherit` -- an ancestor cannot pass its value through.
  const rule = css.match(/#zentral-video-watch-queue\[data-enlarged\]\[\s*popover[^{]*\{([^}]*)\}/);
  assert.ok(rule, "there is a rule for the enlarged card while it is a popover");
  const body = rule[1];
  assert.match(body, /opacity:\s*revert\b/, "opacity reverts to the UA value (1), never inherit");
  assert.match(body, /filter:\s*revert\b/, "so does filter");
  assert.match(body, /transform:\s*revert\b/, "and transform");
  assert.doesNotMatch(body, /opacity:\s*inherit|filter:\s*inherit|transform:\s*inherit/, "inherit is the bug");
});

test("VQ-3b.1: nothing hides the card while it is a popover, and the top layer does not move the window", () => {
  // A popover that is `display:none !important` or `visibility:hidden` by a later rule is invisible even though the
  // attribute is right; and a `margin:auto` from the UA's popover rule would re-centre a dragged window.
  const blocks = css.match(/#zentral-video-watch-queue[^{]*\[?popover[^{]*\{[^}]*\}/g) || [];
  assert.ok(blocks.length > 0, "the popover rules are found");
  for (const block of blocks) {
    assert.doesNotMatch(block, /display:\s*none|visibility:\s*hidden/, "never hidden: " + block.slice(0, 60));
  }
  const popoverRule = css.match(/#zentral-video-watch-queue\[data-enlarged\]\[\s*popover[^{]*\{([^}]*)\}/)[1];
  assert.match(popoverRule, /margin:\s*0/, "the UA's popover margin is cancelled, so geometry stays ours");
  assert.match(popoverRule, /inset:\s*auto/, "and its inset:0, or right/bottom would fight the dragged left/top");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nvideo-big-view-top-layer (" + passed + " passed)");
})().catch((error) => { console.error(error); process.exit(1); });

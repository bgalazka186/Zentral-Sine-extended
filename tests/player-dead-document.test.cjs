"use strict";
/* OW-158: the big-picture embed cannot play, and stops working after it is closed.
 *
 * `ZentralMediaPlayer` is the window-scoped owner of ONE managed <browser>. Two of its rules decide whether the owner's
 * report is possible, and both are visible in the source without a live window:
 *
 *   1. REUSE. `open()` fast-paths a request whose `src` equals `current.src` and whose `browser.isConnected` is true, by
 *      "atomically moving" the live browsing context. `isConnected` says the NODE is in the document -- it says nothing
 *      about the node having a DOCUMENT. A <browser> that was reparented (adoption into `#zentral-video-big-host`), or
 *      whose subtree was removed (`watchCard.remove()` on close), keeps its node and loses its content. Every later
 *      `open()` with the same src then hands back a lease that can never show anything. That is the owner's "the embed in
 *      the sidebar has the same problem after I close big picture", and why switching to a DIFFERENT entry works: a
 *      different src takes the create path.
 *   2. THE MOVE. The atomic branch requires `connectedMoveCallback` on the element being moved, and a plain <browser>
 *      never has one -- the card does not create its own and nothing sets it. So the guard can never pass today, and the
 *      node is reparented by ordinary insertion, which is what destroys the content in the first place.
 *
 * The fake <browser> below models exactly the one thing the real one guarantees: a node stays connected while it is in the
 * tree, and its `browsingContext`/document identity changes when it is re-created. `dead` is the harness's name for "this
 * node has no live content", which is what the owner sees as a video that never plays.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "loader", "ZentralMediaPlayer.js"), "utf8");

function world() {
  const created = [];
  const live = new WeakSet();
  function makeBrowser() {
    const node = {
      isConnected: true, attrs: {}, listeners: {},
      setAttribute(name, value) { this.attrs[name] = value; },
      removeAttribute(name) { delete this.attrs[name]; },
      addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); },
      removeEventListener(name, fn) { this.listeners[name] = (this.listeners[name] || []).filter((f) => f !== fn); },
      remove() { this.isConnected = false; live.delete(this); },
      loadURI() { live.add(this); this.url = arguments[0]; },
    };
    created.push(node);
    return node;
  }
  const host = {
    appended: [],
    append(node) { this.appended.push(node); node.parentNode = this; },
  };
  const window = { addEventListener() {} };
  const scope = {
    window,
    document: { createXULElement: () => makeBrowser() },
    MutationObserver: class { observe() {} disconnect() {} },
    Cc: { "@mozilla.org/referrer-info;1": { createInstance: () => ({ init() {} }) } },
    Ci: { nsIReferrerInfo: { ORIGIN: 0 } },
    Services: {
      scriptSecurityManager: { createNullPrincipal: () => ({}) },
      io: { newURI: (u) => u },
      // The real `queueReferrer` reads a pref; the value does not matter here.
      prefs: { getStringPref: () => "https://example.invalid/" },
    },
    console: { warn() {} },
  };
  vm.runInNewContext(source, scope);
  const player = window.ZentralMediaPlayer;
  // `open()` takes the services bag as its second argument; it is not read from the module's scope.
  return { player, host, created, live, window, services: scope.Services };
}

const SRC = "https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0";

function test(name, fn) { fn(); console.log("ok -", name); }

test("OW-158: a lease whose content was destroyed is never reused", () => {
  const w = world();
  const first = w.player.open({ host: w.host, owner: "queue", src: SRC, title: "a" }, w.services);
  assert.equal(w.created.length, 1, "one browser for the first entry");
  // The owner closes the card: the node is removed, its content is gone, and the player is told nothing.
  first.browser.remove();
  // Reopening the SAME entry is the owner's "close big picture, press play again" case.
  const second = w.player.open({ host: w.host, owner: "queue", src: SRC, title: "a" }, w.services);
  assert.notEqual(second, first, "the dead lease is not handed back");
  assert.equal(w.created.length, 2, "a fresh browser is created, because the old one has no document");
  assert.equal(second.browser.isConnected, true, "and it is the live one");
});

test("OW-158: a reparent seen by the player reuses the SAME browser node, never a second one", () => {
  // A lease is frozen inside the module's own realm, so two leases with the same fields are not `===` across the sandbox
  // boundary. Comparing the NODE is the honest question anyway: "did a second browser get created" is the bug.
  const w = world();
  const first = w.player.open({ host: w.host, owner: "queue", src: SRC, title: "a" }, w.services);
  // A move the player is told about: same node, content preserved, still connected.
  // The atomic path needs BOTH halves: a host that can move, and a browser that says it may be moved. See the next test
  // for why the second half is the missing one in the tree.
  first.browser.connectedMoveCallback = function () {};
  const otherHost = { appended: [], isConnected: true, append(node) { node.parentNode = this; }, moveBefore(node) { node.parentNode = this; } };
  const second = w.player.open({ host: otherHost, owner: "queue", src: SRC, title: "a" }, w.services);
  assert.equal(second.browser, first.browser, "the same live browser is moved to the new host, not rebuilt");
  assert.equal(w.created.length, 1, "and no second browser was created");
});

test("OW-158: the queue's browser is markable for the atomic path", () => {
  // The guard is `typeof old.browser.connectedMoveCallback === 'function'`. Nothing in the tree ever gives a browser that
  // property, so the branch is dead code today. The test pins the two ways it can become live: the player carries a
  // helper that marks a browser, and the queue calls it after creating its own node.
  assert.match(source, /connectedMoveCallback/, "the player still asks the question");
  assert.match(source, /function preserveAcrossMoves|preserveAcrossMoves\s*[=(]/, "and offers a way to answer it");
  const queue = fs.readFileSync(path.join(__dirname, "..", "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");
  // The call is spelled `preserveAcrossMoves?.(…)`: optional, so a build without the helper still runs. The assertion is
  // about the CALL, not that syntax -- matching the literal `preserveAcrossMoves(` failed on the `?.` and proved nothing.
  assert.match(queue, /preserveAcrossMoves\?\.\(/, "the queue marks its own stage before adopting it into the big host");
});

test("OW-158: a browser that lost its document is reported, not silently reused", () => {
  // The third half of the row: the queue must be TOLD, so it can reopen the entry instead of leaving a blank stage.
  assert.match(source, /hasLiveDocument|documentGone|deadDocument/, "the player can answer 'does this lease still play?'");
});

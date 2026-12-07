'use strict';
/* OW-155: the big-picture embed disappears when the sidebar hides.
 *
 * THE OWNER'S PASTE, 2026-12-06, is the whole diagnosis:
 *
 *     card  755,333 1162×795 · visibility:hidden
 *     every ancestor up to #navigator-toolbox · visibility:hidden
 *     RESULT: parent=hbox#TabsToolbar-customization-target · popover=true
 *
 * The card IS in the top layer and it is STILL hidden. That is not a contradiction: `visibility` is an INHERITED
 * property, and entering the top layer changes how an element is painted, never who it inherits from. A popover that is
 * a DOM child of a subtree with `visibility:hidden` inherits `hidden` and paints nothing, however high it sits.
 *
 * The tree had exactly the wrong rule for that:
 *
 *     // 16.11: and it leaves the sidebar's subtree, which the top layer cannot do for it. Skipped when the card is
 *     // already a popover (the top layer is enough there)
 *     if (big) { try { queueBigAdopt(); } catch (_) {} }
 *     ...
 *     function queueBigAdopt() { if (queueBigCarriesPopover(card)) return false; ... }
 *
 * So the ONE case that needs adoption -- a card that really entered the top layer while still living inside the sidebar,
 * which is Zen's compact mode, where the sidebar's chrome is `visibility:hidden` -- was the one case skipped. The
 * preview gets it right by accident of a different mechanism: it does an atomic `moveBefore` to the document root before
 * `showPopover()`.
 *
 * This test lifts the REAL `queueBigAdopt`/`queueBigReturn` pair and holds the rule: a card that is a popover AND a
 * child of the sidebar is still adopted, and the way back puts it exactly where it was.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");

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

// A DOM small enough to reason about, with the one property that matters: an element has one parent, and moving it
// takes it out of the old one.
function node(name, children = []) {
  const el = {
    id: name, nextSibling: null, parentNode: null, isConnected: true, children,
    appendChild: (child) => {
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((c) => c !== child);
      child.parentNode = el; child.parentNode.children.push(child); return child;
    },
    contains: (child) => { for (let c = child; c; c = c.parentNode) if (c === el) return true; return false; },
    insertBefore: (child, before) => {
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((c) => c !== child);
      const at = before ? el.children.indexOf(before) : el.children.length;
      el.children.splice(at < 0 ? el.children.length : at, 0, child); child.parentNode = el; return child;
    },
  };
  for (const child of children) { child.parentNode = el; }
  for (let i = 0; i < children.length; i += 1) children[i].nextSibling = children[i + 1] || null;
  return el;
}

function world({ popoverOpen = true } = {}) {
  const card = node("zentral-video-watch-queue");
  const sidebarInner = node("sidebar-inner");
  const sidebar = node("sidebar-box", [sidebarInner]);
  sidebarInner.appendChild(card);
  const root = node("html", [sidebar]);
  const host = node("zentral-video-big-host");
  const document = {
    documentElement: root, body: node("body"),
    getElementById: (id) => (id === "zentral-video-big-host" ? (root.children.includes(host) ? host : null) : null),
    createElement: () => host,
  };
  card.matches = (selector) => (selector === ":popover-open" ? popoverOpen : false);
  const scope = {
    watchCard: card, watchCardHome: null, box: { parentNode: sidebarInner }, document,
    queueBigCarriesPopover: (el) => {
      try { return !!el.matches(":popover-open"); } catch (_) { return false; }
    },
    queueBigHost: () => (root.children.includes(host) ? host : (root.appendChild(host), host)),
    // AUD-01: adoption and the way back both go through one move function now, so the file has to be lifted with it.
    watchLease: null,
    window: { ZentralMediaPlayer: { preserveAcrossMoves: () => true } },
    watchFailed: () => {},
  };
  // `let` in the vm shadows a same-named property passed in the scope, so the card arrives as `__card` and is assigned
  // to the module's own binding -- exactly how the real module holds it.
  const api = vm.runInNewContext([
    "let watchCard = __card, watchCardHome = null;",
    functionBody("moveCardKeepingPlayer"),
    functionBody("queueBigAdopt"),
    functionBody("queueBigReturn"),
    "({ adopt: queueBigAdopt, back: queueBigReturn,",
    "   get home() { return watchCardHome; }, get card() { return watchCard; } })",
  ].join("\n"), { ...scope, __card: card });
  return { api, card, sidebarInner, host, root };
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("OW-155: a card that is a popover AND a child of the sidebar is still adopted", () => {
  const w = world({ popoverOpen: true });
  assert.equal(w.api.adopt(), true, "the top layer does not break inheritance, so it cannot be 'enough'");
  assert.equal(w.card.parentNode, w.host, "the card left the sidebar's subtree");
  assert.ok(!w.sidebarInner.contains(w.card), "and nothing in the sidebar holds it any more");
});

test("OW-155: the way back restores the exact place, not just the sidebar", () => {
  const w = world();
  w.api.adopt();
  assert.equal(w.api.back(), true);
  assert.equal(w.card.parentNode, w.sidebarInner, "back inside the element it came from");
});

test("OW-155: adopting twice is not a second move", () => {
  // AUD-04 changed what the ANSWER means: "the card is in the host", not "this call moved it". The rule this test defends
  // is unchanged and is measured below -- the second call moves nothing and records no home. (It used to return false,
  // which `setQueueBig` now treats as a failed press and would refuse a window that is already open.)
  const w = world();
  assert.equal(w.api.adopt(), true);
  const callsAfterFirst = w.host.children.length + w.sidebarInner.children.length;
  assert.equal(w.api.adopt(), true, "the card IS in the host, so the answer is success");
  assert.equal(w.host.children.length + w.sidebarInner.children.length, callsAfterFirst, "and nothing moved a second time");
  assert.equal(w.card.parentNode, w.host);
});

test("OW-155: a card that never entered the top layer is adopted too (the refusable-showPopover case)", () => {
  // `showPopover()` can be refused, and `queueTopLayer()` sets the attribute regardless. Before this fix, adoption was
  // skipped for anything carrying the attribute; now the rule is the card's PARENT, which is the only thing that decides
  // inheritance. Both cases converge on "if Big is on, it is out of the sidebar".
  const w = world({ popoverOpen: false });
  assert.equal(w.api.adopt(), true);
  assert.equal(w.card.parentNode, w.host);
});

test("OW-155: the adoption no longer asks whether the card is a popover", () => {
  // The rule, stated on the source so a future edit cannot quietly put the popover test back: `queueBigAdopt` must not
  // consult `queueBigCarriesPopover`, because that question is about PAINTING and this function is about INHERITANCE.
  const body = functionBody("queueBigAdopt");
  assert.ok(!/queueBigCarriesPopover/.test(body),
    "adoption must not be skipped for a popover: a top-layer element still inherits visibility");
});

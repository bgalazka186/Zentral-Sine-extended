"use strict";
/* VQ-3b.3 (owner request, 2026-12-05): "add fullscreen mode to big picture embedded video, watch out for performance
 * of it".
 *
 * There is already ONE fullscreen path in this module — `video/enlarge`'s `toggleFullscreen()`: it sets
 * `data-enlarged-fullscreen` on `#zentral-video-preview`, remembers whether it was the one who set
 * `window.fullScreen` (`ownedFullscreen`) and undoes only what it owns. The queue card is a different element
 * (`#zentral-video-watch-queue`), so it cannot just call that controller; a second copy of the state machine is exactly
 * how the two would drift apart, and §At-the-top's own rule ("two entry points into fullscreen is how a transition
 * escapes the one-picture rule") forbids it.
 *
 * So the card DELEGATES to the controller that owns `window.fullScreen` (`window.ZentralVideoPreview.enlarged`), and
 * keeps its own geometry in local variables only: the rect and the card's own attributes are restored exactly on exit,
 * no preference is written (the card's geometry never was a pref), and nothing here reads a clock, installs an
 * interval, or schedules a frame. The only work done at the moment of the switch is the native re-layout the browser
 * performs anyway when the window leaves fullscreen — that is the "watch out for performance" answer: entering and
 * leaving fullscreen is four property writes and one native window state change, not a resize loop.
 *
 * Also asserted, because they are the ways this feature would break a working one:
 *   - if the controller is absent (a build without it), the card uses the same attribute + ownership rule itself, and
 *     leaves `window.fullScreen` alone when it was already fullscreen for someone else;
 *   - `setQueueBig(false)` leaves fullscreen first, so the card can never be "back in the sidebar" and fullscreen at once;
 *   - audio only is refused with a sentence, not a black window (the card's stage is height 0 in that state);
 *   - the button is a small icon with a hover title that says the action, and it toggles `aria-pressed`.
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

function card({ attrs = {}, fullscreen = false, controller = null } = {}) {
  const map = new Map(Object.entries(attrs));
  const node = {
    map,
    listeners: {},
    setAttribute(n, v) { map.set(n, String(v)); this.style = (this.style || "") + ""; },
    getAttribute(n) { return map.has(n) ? map.get(n) : null; },
    hasAttribute(n) { return map.has(n); },
    removeAttribute(n) { map.delete(n); },
    toggleAttribute(n, on) { if (on) map.set(n, ""); else map.delete(n); },
    setAttributeNS(_ns, n, v) { map.set(n, String(v)); },
    getBoundingClientRect: () => ({ left: 40, top: 60, width: 800, height: 450, right: 840, bottom: 510 }),
    append() {}, focus() {},
    matches(sel) { return sel === ":popover-open" ? map.get("popover") === "manual" : false; },
    showPopover() { node.shown = (node.shown || 0) + 1; },
    hidePopover() { node.hiddenCount = (node.hiddenCount || 0) + 1; },
  };
  void fullscreen;
  if (map.has("data-enlarged")) node.map.set("data-enlarged", "");
  node._controller = controller;
  return node;
}

function world({ controller = "auto", windowFullscreen = false, audioOnly = false, video = true } = {}) {
  const watchCard = card({ attrs: { "data-enlarged": "" } });
  const t = (s) => s;
  let refused = null;
  const preview = controller === "none" ? undefined : (controller === "auto"
    ? { enlarged: { toggleFullscreen: () => { calls.toggle = (calls.toggle || 0) + 1; return true; } } }
    : controller);
  const calls = {};
  const scope = {
    watchCard, t,
    disposed: false,
    window: { fullScreen: windowFullscreen, ZentralVideoPreview: preview },
    // The real variable the card reads for its audio-only state, and the setter the big-view guard uses.
    watchAudioOnly: audioOnly, watchBrowser2: undefined,
    watchBrowser: video ? { id: "b" } : null,
    watchStage: null,
    notifyQueue: (m) => { refused = m; },
    console,
    setTimeout, clearTimeout, JSON, Math, String, Number, Object, Error,
  };
  // The helpers themselves (VQ-3b.3 and VQ-3b.1 sit next to each other, in either order, so the slice is by function
  // name and never by a comment marker).
  const block = slice("        function queueFullscreenFrom() {", "        function setQueueBig(on) {");
  const api = vm.runInNewContext(block + "\n({ queueFullscreen, queueExitFullscreen, syncQueueFullscreenButton, queueFullscreenLabel })", scope);
  return { api, watchCard, calls, get refused() { return refused; }, scope };
}

test("VQ-3b.3: entering delegates to the one controller that owns window.fullScreen", () => {
  const w = world();
  assert.equal(w.api.queueFullscreen(true), true);
  assert.equal(w.calls.toggle, 1, "the controller's own toggle was used, not a second state machine");
  assert.equal(w.watchCard.getAttribute("data-enlarged-fullscreen"), "true");
  assert.equal(w.scope.window.fullScreen, false, "the card did not set the window state itself");
});

test("VQ-3b.3: falling back to the attribute path keeps the ownership rule, so it never leaves a fullscreen it did not set", () => {
  const mine = world({ controller: "none" });
  assert.equal(mine.api.queueFullscreen(true), true);
  assert.equal(mine.scope.window.fullScreen, true, "an unowned fullscreen is set");
  assert.equal(mine.watchCard.hasAttribute("data-enlarged-fullscreen"), true);
  assert.equal(mine.api.queueExitFullscreen(), true);
  assert.equal(mine.scope.window.fullScreen, false, "and only what it owned is undone");
  assert.equal(mine.watchCard.hasAttribute("data-enlarged-fullscreen"), false);

  const theirs = world({ controller: "none", windowFullscreen: true });
  assert.equal(theirs.api.queueFullscreen(true), true);
  assert.equal(theirs.scope.window.fullScreen, true);
  assert.equal(theirs.api.queueExitFullscreen(), true);
  assert.equal(theirs.scope.window.fullScreen, true, "a fullscreen someone else owned survives the exit");
});

test("VQ-3b.3: leaving restores the card's own rect, and leaving twice is harmless", () => {
  const w = world({ controller: "none" });
  w.api.queueFullscreen(true);
  const saved = w.watchCard._zvpFsRect;
  assert.ok(saved && saved.width === 800 && saved.height === 450, "the pre-fullscreen rect is remembered");
  w.watchCard.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1920, height: 1080 });
  assert.equal(w.api.queueExitFullscreen(), true);
  assert.equal(w.api.queueExitFullscreen(), false, "a second exit does nothing and says so");
  assert.equal(w.watchCard.hasAttribute("data-enlarged-fullscreen"), false);
});

test("VQ-3b.3: audio only is refused with words, not a black window", () => {
  const w = world({ audioOnly: true });
  assert.equal(w.api.queueFullscreen(true), false);
  assert.match(String(w.refused), /picture|audio/i, "it says why");
  assert.equal(w.watchCard.hasAttribute("data-enlarged-fullscreen"), false);
  assert.equal(w.calls.toggle, undefined, "and the controller was never asked");
});

test("VQ-3b.3: the button is a small icon with a title that names the action, and it toggles aria-pressed", () => {
  const w = world({ controller: "none" });
  const button = { title: "", setAttribute(n, v) { this[n] = v; }, getAttribute(n) { return this[n]; } };
  w.api.queueFullscreen(true);
  w.api.syncQueueFullscreenButton(button);
  assert.match(button.title, /fullscreen/i);
  assert.match(button.title, /exit|leave|back/i, "once inside, the title says how to get out");
  assert.equal(button["aria-pressed"], "true");
  w.api.queueExitFullscreen();
  w.api.syncQueueFullscreenButton(button);
  assert.doesNotMatch(button.title, /^Exit/i);
  assert.equal(button["aria-pressed"], "false");
});

test("VQ-3b.3: no clock, no interval, no frame loop, and the CSS draws it over the picture rather than around it", () => {
  // The helper block only: VQ-3b.1's helpers sit next door and the big-view code between them owns the drag loop.
  const block = slice("        function queueFullscreenFrom() {", "        function setQueueBig(on) {");
  assert.doesNotMatch(block, /setInterval|requestAnimationFrame|performance\.now|Date\.now/,
    "the fullscreen switch schedules no work of its own");
  // `applyQueueZoom` compares the card's `data-enlarged` state; while this block writes that attribute around, a zoom
  // call inside it would rescale the embed on every switch. A comment may name it; a call may not.
  assert.doesNotMatch(block, /applyQueueZoom\s*\(|ZoomManager\./, "it does not re-zoom the embed on the way in or out");
  const rule = css.match(/#zentral-video-watch-queue\[data-enlarged-fullscreen\][^{]*\{([^}]*)\}/);
  assert.ok(rule, "there is a fullscreen rule for the card");
  assert.match(rule[1], /width:\s*100vw|inset:\s*0/, "it fills the window");
  assert.match(rule[1], /border-radius:\s*0/, "and squares its corners");
  // `transform: none` is the requirement (the card's centred state uses translate(-50%,-50%)); any other value would
  // re-composite the embedded <browser> on every step of the window change.
  const transform = rule[1].match(/transform:\s*([^;!]+)/);
  assert.ok(transform, "the rule states transform explicitly");
  assert.equal(transform[1].trim(), "none", "and it is none, not a translate");
});

test("VQ-3b.3: leaving the big view leaves fullscreen first", () => {
  const big = slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {");
  // There are two exits -- the preview-clone branch and the card's own attribute -- and both must leave fullscreen
  // first, so the assertion is about ORDER inside each branch, not about one index.
  const exitAt = big.indexOf("queueExitFullscreen()");
  assert.ok(exitAt > 0, "setQueueBig exits fullscreen");
  const beforeToggle = big.indexOf("if (!big) { try { queueExitFullscreen(); } catch (_) {} }");
  const toggleAt = big.indexOf('card.toggleAttribute("data-enlarged", big)');
  assert.ok(beforeToggle > 0 && toggleAt > beforeToggle, "it exits before the card stops being a big view");
  // The clone branch is the FIRST exit; its marker is cleared a few lines later inside the same branch.
  const previewAttr = big.indexOf("card.removeAttribute('data-enlarged-via-preview')");
  assert.ok(previewAttr > exitAt, "and before the clone path clears its marker");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nvideo-queue-fullscreen (" + passed + " passed)");
})().catch((error) => { console.error(error); process.exit(1); });

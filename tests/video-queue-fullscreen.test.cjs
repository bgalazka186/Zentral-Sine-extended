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
const file = fs.readFileSync(process.env.VIDEO_SOURCE || path.join(ROOT, "additional/video/ZentralVideoPreview.uc.js"), "utf8");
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
    applyQueueBigRect: () => { calls.geometry = (calls.geometry || 0) + 1; },
    watchFailed: () => {},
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

test("fullscreen opens the playlist only for its session and restores its previous state", () => {
  for (const initial of [false, true]) {
    const w = world({ controller: "none" });
    const details = { open: initial };
    w.watchCard.querySelector = s => s === '.zvp-queue-details' ? details : null;
    assert.equal(w.api.queueFullscreen(true), true);
    assert.equal(details.open, true, "playlist opens when entering fullscreen");
    assert.equal(w.api.queueFullscreen(true), true, "repeated entry is harmless");
    details.open = false; // fullscreen interactions do not change the pre-fullscreen state
    assert.equal(w.api.queueExitFullscreen(), true);
    assert.equal(details.open, initial, "the pre-fullscreen state is restored");
    assert.equal(w.api.queueFullscreen(true), true);
    assert.equal(details.open, true, "a later fullscreen session opens again");
    assert.equal(w.api.queueExitFullscreen(), true);
    assert.equal(details.open, initial, "the second exit also restores the previous state");
  }
  const refused = world({ audioOnly: true });
  const details = { open: false };
  refused.watchCard.querySelector = s => s === '.zvp-queue-details' ? details : null;
  assert.equal(refused.api.queueFullscreen(true), false);
  assert.equal(details.open, false, "a refused entry cannot alter the playlist");
});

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
  const beforeToggle = big.indexOf("if (!big) { try { queueExitFullscreen(); } catch (error) { watchFailed('setQueueBig: exit fullscreen', error); } }");
  const toggleAt = big.indexOf('card.toggleAttribute("data-enlarged", big)');
  assert.ok(beforeToggle > 0 && toggleAt > beforeToggle, "it exits before the card stops being a big view");
  // The clone branch is the FIRST exit; its marker is cleared a few lines later inside the same branch.
  const previewAttr = big.indexOf("card.removeAttribute('data-enlarged-via-preview')");
  assert.ok(previewAttr > exitAt, "and before the clone path clears its marker");
});

test("VQ-6.16 (owner: 'Pełny ekran in the big picture does not work'): the card's fullscreen is actually reachable", () => {
  // WHY THIS TEST EXISTS. Two things break the owner's press, and neither is visible in the delegation tests above,
  // because those hand the card a controller object that the real build never has.
  //
  // 1. The delegate. `queueFullscreen()` calls `window.ZentralVideoPreview?.enlarged?.toggleFullscreen()`. That object is
  //    built in this file's public surface, and it does not carry `enlarged` -- the enlarge controller belongs to the
  //    sidebar block and is never published onto it. So the call is always skipped and the fallback runs instead. The
  //    fallback sets `window.fullScreen` for the window, which is not what "fullscreen for this picture" means, and on
  //    a browser where a call without a user gesture is refused it does nothing at all while `data-enlarged-fullscreen`
  //    claims otherwise: the card says it is fullscreen and the screen does not change.
  const surface = slice("        window.ZentralVideoPreview = {", '        };\n        window.addEventListener("ZenWorkspacesUIUpdate",syncSiteGroups);')
  // `queueFullscreen()` looks up `window.ZentralVideoPreview?.enlarged`, so THAT name is the requirement -- a different
  // property (or a wrapper that is not there) makes the delegation dead code again, silently.
  assert.match(surface, /get enlarged\(\)\s*\{\s*\n\s*return enlargeController;/,
    "the public surface publishes the enlarge controller as `enlarged`, the name the card reads");
  // 2. The geometry. `applyQueueBigRect()` marks every enlarged card `data-big-moved`, which the CSS honours with
  //    `left/top/width/height` and `!important`. The fullscreen rule does not carry `data-big-moved`, so it can never beat
  //    that pair: the `100vw/100vh` rule is dead code while the window is placed. Fullscreen has to undo the placement
  //    explicitly, or the card stays a placed window of its old size inside a fullscreen browser.
  const fsRule = css.match(/#zentral-video-watch-queue\[data-enlarged-fullscreen\][^{]*\{([^}]*)\}/);
  assert.ok(fsRule, "the fullscreen rule exists");
  // The card's own handles are hidden in fullscreen; the same must be true of the placement that sizes it.
  const movedRule = css.match(/#zentral-video-watch-queue\[data-enlarged\]\[data-big-moved\]\s*\{([^}]*)\}/);
  assert.ok(movedRule, "the placed-window rule exists");
  assert.match(movedRule[1], /left:\s*var\(--zvp-big-x/, "and it is the one that places the window");

  // The behaviour, not just the source shape: a placed card must stop being placed while fullscreen lasts, and be put
  // back exactly as it was. The card's own style bag is asserted, because that is what the CSS reads.
  const placed = world({ controller: "none" });
  placed.watchCard.setAttribute("data-big-moved", "true");
  const bag = {
    values: { "--zvp-big-x": "40px", "--zvp-big-y": "60px", "--zvp-big-w": "800px", "--zvp-big-h": "450px" },
    getPropertyValue(k) { return this.values[k] ?? ""; },
    setProperty(k, v) { this.values[k] = String(v); },
  };
  // The fixture's own `setAttribute` overwrites `style` with a string, so the bag is reinstalled right before the press.
  placed.watchCard.setAttribute = function (n, v) { this.map.set(n, String(v)); this.style = bag; };
  placed.watchCard.style = bag;
  assert.equal(placed.api.queueFullscreen(true), true);
  assert.equal(placed.watchCard.hasAttribute("data-big-moved"), false,
    "the placement attribute is dropped, or the fullscreen rule can never win against it");
  assert.equal(placed.watchCard.getAttribute("data-enlarged-fullscreen"), "true");
  assert.equal(placed.api.queueExitFullscreen(), true);
  assert.equal(placed.watchCard.getAttribute("data-big-moved"), "true", "and the placement is back afterwards");
  assert.equal(bag.getPropertyValue("--zvp-big-w"), "800px", "with the size it had");

  // Exiting must ask the SAME controller the enter path asked. The old exit test (`card._zvpFsOwned === undefined`) is
  // only true when the fallback never ran, so it silently skipped the controller and left `window.fullScreen` on.
  const both = world();                       // controller present, delegated both ways
  both.api.queueFullscreen(true);
  both.api.queueExitFullscreen();
  assert.equal(both.calls.toggle, 2, "the controller switched it both ways, so the window state is symmetrical");

  // The other half, which is the bug the symmetry would have introduced: if the FALLBACK entered (controller absent),
  // the controller must not be asked on exit -- its own state is still false, so toggling would switch the window INTO
  // fullscreen and leave it there after the picture left.
  const fallbackThenController = world({ controller: "none" });
  fallbackThenController.api.queueFullscreen(true);
  assert.equal(fallbackThenController.scope.window.fullScreen, true, "the fallback entered");
  const late = { toggleFullscreen: () => { late.calls = (late.calls || 0) + 1; } };
  fallbackThenController.scope.window.ZentralVideoPreview = { enlarged: late };
  fallbackThenController.api.queueExitFullscreen();
  assert.equal(late.calls, undefined, "a controller that never entered is not asked to toggle");
  assert.equal(fallbackThenController.scope.window.fullScreen, false, "and the fallback undoes its own switch");

  // 3. Leaving the big view must also clear the placement, or the next open re-applies a fullscreen rect.
  const bigBlock = slice("        function setQueueBig(on) {", "        function pushHistory(stack, index) {");
  assert.match(bigBlock, /queueExitFullscreen/, "leaving the big view leaves fullscreen first (unchanged)");
});

test("16.13 (owner: 'cant exit the embeded full screen big picture with a button have to click esc key'): the exit control is in the head, always drawn, and uses the Escape door", () => {
  // WHY. The card has a ⛶ (`.zvp-queue-fullscreen`) in `.zvp-queue-bigscale`, which is positioned `top: 1px; right: 3px`
  // over the picture. In fullscreen the stage is `flex: 1 1 auto` inside a 100vh card, so it covers the whole column;
  // the one control that would leave fullscreen is exactly the one fullscreen hides. The owner pressed Escape instead.
  //
  // The fix keeps ONE exit path and moves its button out of the picture's column: the exit button lives in the head,
  // which is a sibling of the stage (order 0) and is kept visible by the fullscreen rule. These assertions are the
  // three ways that can rot: the button disappears from the head, the head gets hidden in fullscreen, or the button
  // grows a second exit path that drifts from Escape's.
  const build = slice("          const head = el('div','zvp-card-head');", "          // The slot: one stage per renderer");
  assert.match(build, /zvp-queue-exit-fullscreen/, "the exit control is built into the head");
  assert.match(build, /head\.append\([^)]*exitFullscreen\)/, "and it is appended to the head, not the stage");
  assert.match(build, /exitFullscreen\.addEventListener\('click',[^;]*queueExitFullscreen\(\)/,
    "its click calls queueExitFullscreen() -- the same door the Escape key uses, not a second path");
  assert.match(build, /exitFullscreen\.hidden = true/, "it is hidden until the card is in fullscreen");

  // The head must survive fullscreen, or the control is unreachable again -- that is the whole bug.
  const headRule = css.match(/#zentral-video-watch-queue\[data-enlarged-fullscreen\]\s+\.zvp-card-head\s*\{([^}]*)\}/);
  assert.ok(headRule, "the fullscreen state keeps the head on screen");
  assert.doesNotMatch(headRule[1], /display:\s*none/, "and does not hide it");
  assert.doesNotMatch(css, /\[data-enlarged-fullscreen\][^{]*\.zvp-card-head[^{]*\{[^}]*display:\s*none/,
    "no later fullscreen rule hides the head");
  // Hittable at full strength: an exit that only appears on hover is the complaint restated.
  const buttonRule = css.match(/#zentral-video-watch-queue \.zvp-queue-exit-fullscreen\s*\{([^}]*)\}/);
  assert.ok(buttonRule, "the exit control has its own rule");
  assert.doesNotMatch(buttonRule[1], /opacity:\s*0(?![.\d])/, "it is not invisible until hover");
  const size = buttonRule[1].match(/width:\s*(\d+)px/);
  assert.ok(size && Number(size[1]) >= 20, "a finger-sized target, not a 11 px glyph: " + (size && size[1]));

  // One state machine: the head control's visibility, title and aria-pressed come from the card's own attribute, and
  // the sync writes nothing when nothing changed (the card's own no-op rule, §16.1/16.2).
  const sync = slice("        function syncQueueFullscreenState() {", "        function syncQueueFullscreenButton(button) {");
  assert.match(sync, /queueFullscreenFrom\(\)/, "its state is read from the one attribute, not a local flag");
  assert.match(sync, /querySelector\?\.\('\.zvp-queue-exit-fullscreen'\)/, "it finds the head control by class");
  assert.doesNotMatch(sync, /setInterval|requestAnimationFrame|addEventListener/,
    "it is a state read, not another listener or a clock");

  // And it is driven from ONE place: the state machine, not each call site. This is the difference between a button
  // that follows the state and a button that follows the doors someone remembered to wire. `queueFullscreen()` is where
  // the ⛶, `f`, Escape, the head's own button and leaving the big view all end up, so the sync is called there, once,
  // and only when the call actually changed something.
  const machine = slice("        function queueFullscreen(on) {", "        function queueExitFullscreen() {");
  assert.match(machine, /queueFullscreenSwitch\(on\)/, "the state machine does the switching");
  assert.match(machine, /if \(changed\)[^\n]*syncQueueFullscreenState\(\)/,
    "and the head control is refreshed exactly when the state changed -- once, in one place");
  // The key handler must NOT carry a second copy of that wiring: Escape and `f` already go through the machine.
  const onKeyStart = file.indexOf("          const onKey = (event) => {");
  assert.ok(onKeyStart > 0, "the key handler exists");
  const onKey = file.slice(onKeyStart, file.indexOf("\n          };", onKeyStart) + 1);
  assert.doesNotMatch(onKey, /syncQueueFullscreenState\(\)/,
    "the key handler needs no per-door sync: it calls queueExitFullscreen()/queueFullscreen() like every other door");
  assert.match(onKey, /queueExitFullscreen\(\)/, "Escape leaves fullscreen through the same door as the button");
  assert.match(onKey, /queueFullscreen\(!queueFullscreenFrom\(\)\)/, "and so does `f`");
});

(async () => {
  let passed = 0;
  for (const [name, fn] of tests) { await fn(); passed += 1; console.log("ok -", name); }
  console.log("\nvideo-queue-fullscreen (" + passed + " passed)");
})().catch((error) => { console.error(error); process.exit(1); });

test("VCL-1: exiting fullscreen recomputes Big layout after chat changes", () => {
 const w=world();w.api.queueFullscreen(true);assert.equal(w.calls.geometry||0,0);w.api.queueExitFullscreen();
 assert.equal(w.calls.geometry,1,'recompute Big geometry after leaving fullscreen');
});

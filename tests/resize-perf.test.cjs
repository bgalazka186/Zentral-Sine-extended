"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
/* Guards for resize/drag performance fixes. These read source structure because the code runs
 * only inside Zen: they fail if a per-event layout read or an unthrottled resize handler comes
 * back. They do not measure speed; measure in Zen with the Performance panel while dragging. */
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const read = (rel) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
const slice = (text, from, to) => {
  const a = text.indexOf(from), b = text.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, `markers not found: ${from} .. ${to}`);
  return text.slice(a, b);
};
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

test("floating panel drag reads the geometry once per pointer event, before any write", () => {
  const move = slice(read("extension/panels/floating/ZentralPanelEnhancements.js"), "function moveGesture(event) {", "function endGesture(");
  const calls = (move.match(/\barea\(\)/g) || []).length;
  // one real call plus the explanatory comment
  assert.ok(calls <= 2, `area() appears ${calls} times in moveGesture`);
  const firstRead = move.indexOf("const areaNow = area();");
  assert.ok(firstRead > 0);
  assert.ok(firstRead < move.indexOf("shield.setAttribute"), "read happens before the first write");
  assert.ok(firstRead < move.indexOf("apply(g.host)"), "and before apply() writes styles");
});
test("horizontal panel resize computes its width limit once per drag, not per mouse event", () => {
  const src = read("zentral/apps/controllers/ZentralPanelPosition.js");
  const onDrag = slice(src, "onDrag(e) {", "onStopDrag() {");
  assert.match(onDrag, /this\._dragLimit == null/);
  assert.equal((onDrag.match(/getSidebarDockedMaxWidth\(\)/g) || []).length, 1, "measured at most once, inside the cache guard");
  assert.match(slice(src, "startResize(e) {", "prepareResize() {"), /this\._dragLimit = null/);
  assert.match(slice(src, "onStopDrag() {", "scheduleRepositionGrid("), /this\._dragLimit = null/);
});
test("vertical panel resize applies at most once per frame and flushes on release", () => {
  const src = read("extension/panels/geometry/ZentralPanelGeometry.uc.js");
  const drag = slice(src, "function onVerticalResizeDrag(e) {", "function stopVerticalResizeDrag()");
  assert.match(drag, /requestAnimationFrame/);
  assert.ok(!/\n\s+applyVerticalResizeExtras\(root\);\s*\n\s*\}\s*$/.test(drag), "no direct per-event apply");
  const stop = slice(src, "function stopVerticalResizeDrag()", "vResizeState = null;");
  assert.match(stop, /cancelAnimationFrame/);
  assert.match(stop, /applyVerticalResizeExtras\(last\)/, "final offsets are applied before saving");
});
test("hover reveal edge geometry on window resize is coalesced to one run per frame", () => {
  const src = read("extension/panels/interaction/ZentralPanelHover.js");
  assert.match(src, /window\.addEventListener\("resize", onRevealEdgeResize\)/);
  assert.match(src, /window\.removeEventListener\("resize", onRevealEdgeResize\)/);
  assert.ok(!/addEventListener\("resize", updateRevealEdgeGeometry\)/.test(src));
});
test("PanelHover resize ignores idle/outside sessions and only settles an active ledge once per frame", () => {
  const src = read("extension/panels/interaction/ZentralPanelHover.js");
  assert.match(src, /const onHoverLedgeWindowResize = \(\) => \{[\s\S]*?if \(!hoverRevealLedgeBounds \|\| hoverLedgeResizeFrame !== null\) return;[\s\S]*?requestAnimationFrame/);
  assert.match(src, /window\.addEventListener\("resize", onHoverLedgeWindowResize\)/);
  assert.doesNotMatch(src, /window\.addEventListener\("resize", onPanelOutsideWindowReturn\)/,
    "resizing does not end the outside-window session");
  assert.match(src, /removeEventListener\("resize", onHoverLedgeWindowResize\)[\s\S]*?cancelAnimationFrame\(hoverLedgeResizeFrame\)/,
    "the pending resize frame is canceled during cleanup");
});
test("VideoPreview coalesces ordinary resize wakes and skips unchanged card sizes", () => {
  const src = read("additional/video/ZentralVideoPreview.uc.js");
  const wake = slice(src, "const onVisibilityWake = (event) => {", "const onBigViewportChange =");
  assert.match(wake, /if \(event\?\.type === "resize"\)[\s\S]*?requestAnimationFrame\(runResizeVisibilityWake\)[\s\S]*?return;/);
  const pass = slice(src, "const runResizeVisibilityWake = () => {", "const onVisibilityWake =");
  assert.match(pass, /getBoundingClientRect/);
  assert.match(pass, /size\.width === lastVisibilityWakeSize\.width/);
  assert.match(pass, /size\.height === lastVisibilityWakeSize\.height[\s\S]*?return;/,
    "unchanged surfaces do not mount or wake capture");
  assert.match(pass, /mount\(\);[\s\S]*runVisibilityWake\(\)/);
  assert.match(src, /cancelAnimationFrame\(visibilityWakeResizeFrame\)/,
    "teardown cancels the pending frame");
});
test("Widgets avoid forced measuring during resize and force once after the drag settles", () => {
  const src = read("additional/widgets/ZentralWidgets.uc.js");
  const handler = slice(src, "const onVisibilityOrResize = (event) => {", "const listen = (");
  const resize = slice(handler, 'if (event?.type === "resize") {', "return;");
  assert.match(resize, /scheduleMeasure\(\)/, "per-frame reads do not bypass the unchanged-input cache");
  assert.doesNotMatch(resize.slice(0, resize.indexOf("resizeMeasureSettle =")), /force:\s*true/,
    "the live resize path does not force measurement");
  assert.match(resize, /setTimeout\([\s\S]*scheduleMeasure\(\{ force: true \}\)[\s\S]*, 160\)/,
    "one forced measure runs after the 160 ms settle");
  assert.match(handler, /registerCleanup\(\(\) => \{[\s\S]*clearTimeout\(resizeMeasureSettle\)/,
    "the settle timer is cleared during teardown");
});
test("new resize observers in the notes module are frame-throttled", () => {
  const src = readNotesSource();
  assert.match(src, /const scheduleLayout = \(force = false\) => \{\s*if \(force === true\) layoutForced = true;\s*if \(!rafLayout\)/);
});
test("notes drag / resize: geometry is read once at the start, pointer events only remember a position, one frame paints", () => {
  const src = readNotesSource();
  const move = slice(src, "function moveEvent(e) {", "function endGesture()");
  assert.ok(!/getBoundingClientRect|getArea|getComputedStyle|offsetWidth|offsetHeight|clientWidth/.test(move), "no layout read per pointer event");
  assert.match(move, /requestAnimationFrame\(paintGesture\)/);
  assert.match(move, /if \(!rafDrag\)/, "at most one frame is queued");
  const start = slice(src, "function startGesture(e, kind, opts = {}) {", "function paintGesture()");
  assert.equal((start.match(/adapter\.getArea\(/g) || []).length, 1, "the area is measured once per gesture");
  assert.equal((start.match(/getBoundingClientRect\(\)/g) || []).length, 1, "the sheet is measured once per gesture");
  const paint = slice(src, "function paintGesture() {", "function moveEvent(e)");
  assert.ok(!/getBoundingClientRect|getArea|getComputedStyle/.test(paint), "painting only writes styles");
  assert.match(slice(src, "function endGesture() {", 'listen(head, "pointerdown"'), /cancelAnimationFrame/, "a pending frame is cancelled and flushed on release");
});
test("notes: timers exist only while armed (hold press, drag frame); no polling was added", () => {
  const src = readNotesSource();
  assert.ok(!/setInterval/.test(src), "no setInterval anywhere in Notes");
  const hold = slice(src, "function createHoldAction(", "// Most recently opened note first");
  assert.match(hold, /press\(\) \{[\s\S]*?setTimer\(/, "the hold timer starts on press");
  assert.match(hold, /release\(\) \{[\s\S]*?stop\(\)/, "and stops on release");
  assert.match(src, /window\.addEventListener\("mousedown", onOutsidePress, true\)/);
  assert.match(src, /window\.removeEventListener\("mousedown", onOutsidePress, true\)/, "the outside-press listener is removed on close");
});
console.log(`\n${passed} resize performance guards passed`);

test("VQ-6.18: opening and hiding the panel does not animate the content area's size", () => {
  // The hide/show animation resized the page. `#tabbrowser-tabbox` carried `transition: margin-left/right 0.22s`, and a
  // margin IS the content area's width here: every frame of that transition re-laid-out and re-painted the whole page,
  // twice per open/hide (the wrapper and the panel slide together). That is the owner's "poor fps while the web panel
  // hides", and a video playing behind it makes it obvious.
  //
  // The panel itself is unaffected: it is slid by `transform` from ZentralPanelLifecycle, which the compositor runs
  // without laying anything out. The page now takes its new width in one step, at the same moment the panel starts
  // moving. That is also what the rest of the tree already does -- Notes' push sheet and Library's layout sheet set the
  // tabbox geometry with no transition at all -- so this sheet was the odd one out.
  const controls = read("extension/settings/styles/ZentralControls.css");
  const animated = [...controls.matchAll(/#tabbrowser-tabbox\s*\{([^}]*)\}/g)]
    .map((m) => m[1])
    .filter((body) => /transition\s*:/.test(body));
  assert.deepEqual(animated, [],
    "no #tabbrowser-tabbox rule animates anything: a margin transition re-lays-out the page on every frame");
  // The widths themselves stay -- the page must still make room, just in one step.
  assert.match(controls, /#tabbrowser-tabbox \{\s*margin-right: var\(--bgalazka-panel-width, 350px\) !important;/,
    "the pushed width is still applied");
  // And the panel's own animation is still a transform, so the visual motion did not go away with the reflow.
  const lifecycle = read("zentral/apps/controllers/ZentralPanelLifecycle.js");
  assert.match(lifecycle, /style\.transition = `transform \$\{slideMs\}ms \$\{bezier\}`/,
    "the panel still slides, by transform (compositor only), not by size");
});

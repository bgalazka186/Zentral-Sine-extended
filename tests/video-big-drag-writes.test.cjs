'use strict';
/* OW-156 / B2: "video preview in big picture when dragged around is really laggy and it causes visual glitches on tab
 * that is below it, it blinks and stuff."
 *
 * The tree says where to look. `applyQueueBigRect()` runs inside the drag's `requestAnimationFrame` (one per frame, which
 * is already right) and writes six geometry variables every time it runs:
 *
 *     --zvp-big-x  --zvp-big-y  --zvp-big-w  --zvp-big-h  --zvp-big-video-w  --zvp-big-video-h   + data-big-moved
 *
 * Only x/y change during a MOVE. The other four are the size of the stage and of the remote <browser> inside it, so
 * every frame of a pure move also asks Gecko to resize an out-of-process browser -- the one thing that re-composites the
 * whole window stack, which is what the "blink on the tab below" is. The rounding in `Math.round` means a stationary or
 * sub-pixel pointer produces byte-identical writes, and there is no comparison before any of them.
 *
 * That is 16.14's lesson in a different place: a write is not free just because it is small. The fix is the guarded
 * write the card already uses for text (`setText`) and attributes (`setIfChanged`), applied to custom properties.
 *
 * This test lifts the REAL `applyQueueBigRect` and gives it a style bag that records every property written, then asks
 * the three questions the row is about: a move writes motion only, a resize writes size only, and a frame that changes
 * nothing writes nothing at all.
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

// A CSSStyleDeclaration-shaped bag: `getPropertyValue` answers what was written, `setProperty` records the call.
function styleBag() {
  const values = new Map();
  const writes = [];
  return {
    writes,
    style: {
      setProperty: (name, value) => { writes.push({ name, value }); values.set(name, String(value)); },
      getPropertyValue: (name) => values.get(name) ?? "",
      removeProperty: (name) => { writes.push({ name, value: null }); values.delete(name); },
    },
  };
}

function world(rect) {
  const bag = styleBag();
  const state = { rect: { ...rect } };
  const attrs = new Map();
  const attrWrites = [];
  const card = {
    style: bag.style,
    hasAttribute: (name) => name === "data-enlarged" || attrs.has(name),
    getAttribute: (name) => attrs.get(name) ?? null,
    setAttribute: (name, value) => { attrWrites.push(name); attrs.set(name, value); },
    removeAttribute: (name) => { attrs.delete(name); },
  };
  const scope = {
    watchCard: card,
    queueBigRect: state.rect,
    // The real bounds/default live above this function and are not what is under test; the two helpers are trivial and
    // are pinned elsewhere (`video-queue-big` coverage of `queueBigBounds`).
    queueBigBounds: (r) => ({ ...r }),
    queueBigDefaultRect: () => ({ x: 12, y: 300, w: 900, h: 560 }),
    queueChatSurface: null, Math, Object, Number, String,
  };
  // The guarded writer lives next to the applier and is part of the same contract, so both are lifted.
  const apply = vm.runInNewContext(
    functionBody("setBigVar") + "\n" + functionBody("queueChatLayout") + "\n" + functionBody("queueBigVideoBox") + "\n" + functionBody("applyQueueBigRect") + "\napplyQueueBigRect", scope);
  // The drag sets `queueBigRect` to the new rect and calls apply again; the harness needs the same two steps.
  // Two steps, because that is what the drag does: the pending rect becomes the current one, then one apply per frame.
  const setRect = (next) => { state.rect.x = next.x; state.rect.y = next.y; state.rect.w = next.w; state.rect.h = next.h; };
  const moveTo = (next) => { setRect(next); apply(); };
  return { apply, moveTo, setRect, bag, card, attrs, attrWrites };
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("B2: a pure MOVE writes motion, not the size of the embedded browser", () => {
  const w = world({ x: 100, y: 100, w: 900, h: 560 });
  w.apply();                       // first frame: everything is new, so everything is written
  w.bag.writes.length = 0;
  // Move the card ten pixels: nothing about its size changed. Same bag, so the second pass sees what the first wrote.
  w.setRect({ x: 110, y: 100, w: 900, h: 560 });
  w.apply();
  const names = w.bag.writes.map((entry) => entry.name);
  // Only `x` changed on this move, so only `x` is written -- and that is the point: the guarded writer is per property,
  // not per pass. What must NEVER appear is anything that sizes the stage or the remote <browser>.
  assert.deepEqual(names, ["--zvp-big-x"],
    "a pure move writes motion only: " + JSON.stringify(names));
  for (const size of ["--zvp-big-w", "--zvp-big-h", "--zvp-big-video-w", "--zvp-big-video-h"]) {
    assert.ok(!names.includes(size), size + " is a resize of the <browser>, not a move");
  }
});

test("B2: a pure RESIZE writes the size, not the position", () => {
  const w = world({ x: 100, y: 100, w: 900, h: 560 });
  w.apply();
  w.bag.writes.length = 0;
  w.setRect({ x: 100, y: 100, w: 1000, h: 560 });
  w.apply();
  const names = w.bag.writes.map((entry) => entry.name);
  assert.ok(names.includes("--zvp-big-w"), "the width changed, so it is written: " + JSON.stringify(names));
  assert.ok(!names.includes("--zvp-big-x") && !names.includes("--zvp-big-y"),
    "the card did not move, so neither coordinate is rewritten: " + JSON.stringify(names));
});

test("B2: a frame that changes nothing writes nothing", () => {
  const w = world({ x: 100, y: 100, w: 900, h: 560 });
  w.apply();
  w.bag.writes.length = 0;
  // Same rect again: a stationary pointer still emits pointermove (and some mice emit it at 1000 Hz).
  w.setRect({ x: 100, y: 100, w: 900, h: 560 });
  w.apply();
  assert.deepEqual(w.bag.writes, [], "no write at all on an unchanged rect");
});

test("B2: the rounding is the comparison, so a sub-pixel move still moves", () => {
  const w = world({ x: 100.4, y: 100.4, w: 900.4, h: 560.4 });
  w.apply();
  const first = w.bag.writes.map((e) => e.value);
  w.bag.writes.length = 0;
  // 100.4 and 100.2 both round to 100: nothing to write. (The first draft of this test used 100.9, which rounds to 101 —
  // a test that "proves" the wrong arithmetic is worse than no test, so the numbers are chosen to make rounding visible.)
  w.setRect({ x: 100.2, y: 100.2, w: 900.2, h: 560.2 });
  w.apply();
  assert.deepEqual(w.bag.writes, [], "sub-pixel noise is not a move");
  // ...but 100.4 -> 101.4 is.
  w.setRect({ x: 101.4, y: 101.4, w: 900.4, h: 560.4 });
  w.apply();
  assert.ok(w.bag.writes.some((e) => e.name === "--zvp-big-x" && e.value === "101px"),
    "a whole-pixel move is written: " + JSON.stringify(w.bag.writes));
  // Six style properties and the placement attribute; `data-big-moved` is an attribute, so it is not in `writes`.
  assert.equal(first.length, 6, "the first frame writes card and video geometry once");
  assert.equal(w.attrs.get("data-big-moved"), "true", "and marks the card as placed, once");
});

test("VCL-1: 60 move frames do not rewrite Big layout decisions", () => {
  const w = world({x:0,y:0,w:1693,h:439}); w.apply(); w.attrWrites.length=0; w.bag.writes.length=0;
  for(let i=1;i<=60;i++)w.moveTo({x:i,y:0,w:1693,h:439});
  assert.equal(w.attrWrites.filter(x=>x==='data-big-aux'||x==='data-big-wide').length,0);
  assert.ok(w.bag.writes.every(x=>x.name==='--zvp-big-x'));
});

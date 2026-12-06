"use strict";
/* 16.14 (owner: "poor performence when embeded big picture is on screen", and separately "other sloppy ai performence
 * issues"). The row's deliverable is a CHECKLIST applied to the video module, not another list: every
 * setAttribute/className/textContent in the big-card path compared before write; every timer tied to a surface that is on
 * screen or explicitly suspended; every elevated state with one owner.
 *
 * This file is item 1 of that checklist, applied where it costs the most: `watchControls()` is the card's one paint
 * function and runs on EVERY poll of the embed's clock (the update tick while the big picture is on screen). Several
 * writes inside it were unconditional, so an unchanged card was rewritten field by field on every tick:
 *
 *     ui.posterTitle.textContent / ui.posterMeta.textContent / ui.position.textContent /
 *     ui.titleEl.textContent / ui.label.textContent / ui.toggle.textContent
 *     ui.poster.setAttribute('tabindex','-1') / ui.poster.removeAttribute('tabindex')
 *
 * A textContent write of the same string still replaces the text node (the old one is destroyed), and an attribute write
 * of the same value still produces a mutation record. The rest of the function already compares (`setIfChanged`,
 * `setFlag`, the toggle title, the next line), which is what makes the six an oversight rather than a design.
 *
 * The rule this file enforces mechanically, so item 1 of the checklist cannot silently regress: inside `watchControls`,
 * no `textContent =` and no `setAttribute` may appear on its own line without a comparison on that line or one line
 * above. The allow-list is explicit.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(path.join(root, "additional/video/ZentralVideoPreview.uc.js"), "utf8");

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log("ok -", name); };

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

const BODY = functionBody("watchControls");

test("16.14 checklist 1: every textContent write in watchControls is compared first", () => {
  const lines = BODY.split("\n");
  const offenders = [];
  lines.forEach((line, index) => {
    const write = /\.textContent\s*=\s*/.exec(line);
    if (!write || /!==|===|setIfChanged/.test(line)) return;
    // A comparison on the line above counts: `if (x.textContent !== y) x.textContent = y;` is often wrapped.
    const above = lines[index - 1] || "";
    if (/!==|===/.test(above) && /textContent/.test(above)) return;
    offenders.push((index + 1) + ": " + line.trim());
  });
  assert.deepEqual(offenders, [], "unconditional textContent writes in the one paint function: " + offenders.join(" | "));
});

test("16.14 checklist 1: every attribute write in watchControls goes through a comparison", () => {
  const lines = BODY.split("\n");
  const offenders = [];
  lines.forEach((line, index) => {
    // The helpers ARE the comparison; a direct DOM write is what this looks for.
    if (!/(\.setAttribute|\.removeAttribute)\(/.test(line)) return;
    if (/setIfChanged|setFlag|syncQueueFullscreen(State|Button)/.test(line)) return;
    if (/!==|===|getAttribute\(/.test(line)) return;
    const above = lines[index - 1] || "";
    if (/getAttribute|hasAttribute/.test(above)) return;
    offenders.push((index + 1) + ": " + line.trim());
  });
  assert.deepEqual(offenders, [], "unconditional attribute writes in the one paint function: " + offenders.join(" | "));
});

test("16.14 checklist 1: the six writes this change fixed are still painted, through setText", () => {
  // Named, so a rewrite of watchControls that stops painting one of them is a failure here rather than a silent
  // regression -- and the helper is what does the comparing, so `setText(x, ...)` IS the guarded form.
  for (const node of ["ui.posterTitle", "ui.posterMeta", "ui.position", "ui.titleEl", "ui.label", "ui.toggle"]) {
    const pattern = new RegExp("setText\\(" + node.replace(".", "\\.") + ",");
    assert.ok(pattern.test(BODY), node + " is still painted from watchControls, through setText");
  }
  // The helper reads before it writes: that is the whole point, and it is one line to check.
  const helper = functionBody("setText");
  assert.match(helper, /node\.textContent === wanted/, "setText compares");
  assert.match(helper, /if \(node\.textContent === wanted\) return false;/, "and returns without writing when equal");
  // The poster's tabindex pair was a set/remove on every tick for a value that only changes with `ready`.
  const posterTabindex = BODY.slice(BODY.indexOf("if (ui.poster.hidden)"));
  assert.match(posterTabindex.slice(0, 400), /setIfChanged\(ui\.poster, 'tabindex', '-1'\)/,
    "the poster's tabindex is written through the comparing helper");
});

test("16.14 checklist 1: the whole module keeps the shape -- no new unguarded writes in the paint helper", () => {
  // The helpers themselves are the exception, and they must stay the only place that writes blindly.
  const helpers = functionBody("setIfChanged");
  assert.match(helpers, /getAttribute\(name\)/, "setIfChanged reads the attribute");
  assert.match(helpers, /removeAttribute\(name\)/, "and removes only when there is something to remove");
  const flags = functionBody("setFlag");
  assert.match(flags, /node\[name\] === wanted/, "setFlag compares the property, not the attribute string");
  assert.doesNotMatch(flags, /setAttribute/, "because hidden=\"false\" still hides");
});

console.log("\nvideo-card-noop-writes (" + passed + " passed)");

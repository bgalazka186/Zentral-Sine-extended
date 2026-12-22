"use strict";
// Counts what a fake DOM hides: every write a real page would have to style, lay out or observe.
const writes = [];
const created = [];

// `dom` is tests/helpers/fake-dom.cjs(). Returns the same dom with counting elements.
function instrument(dom) {
  const proto = dom.El.prototype;
  for (const name of ["setAttribute", "removeAttribute", "toggleAttribute", "append", "insertBefore", "remove", "replaceChildren"]) {
    const real = proto[name];
    proto[name] = function (...args) { writes.push(name + " " + (this.id || this.tag) + " " + (typeof args[0] === "string" ? args[0] : "")); return real.apply(this, args); };
  }
  for (const name of ["textContent", "title", "className", "id"]) {
    const real = Object.getOwnPropertyDescriptor(proto, name);
    Object.defineProperty(proto, name, { configurable: true, get: real.get, set(value) { writes.push(name + " " + this.tag); real.set.call(this, value); } });
  }
  const create = dom.document.createElement;
  dom.document.createElement = (tag) => {
    const el = create(tag);
    created.push(tag);
    for (const name of ["hidden", "value", "disabled", "open", "checked", "selected"]) {
      let value = el[name] ?? false;
      Object.defineProperty(el, name, { configurable: true, enumerable: true, get: () => value, set(next) { writes.push(name + " " + (el.id || el.tag)); value = next; } });
    }
    const set = el.style.setProperty;
    el.style.setProperty = (key, v) => { writes.push("style " + key); set(key, v); };
    return el;
  };
  return dom;
}
// What `work` wrote and created.
function measure(work) {
  writes.length = 0;
  created.length = 0;
  work();
  return { writes: writes.slice(), created: created.slice() };
}
module.exports = { instrument, measure };

// The one table. docs/perf-budgets.md repeats it with the measured values; the test keeps the two equal.
const BUDGETS = {
  "poll-queries": [1, "content-process queries per queue poll"],
  "poll-reads-playing": [1, "media reads per second while playing"],
  "poll-reads-paused": [0.4, "media reads per second while paused"],
  "poll-idle-writes": [0, "DOM writes per poll when nothing changed"],
  "repaint-idle-writes": [0, "DOM writes per control repaint when nothing changed (playlist open)"],
  "drag-move-writes": [2, "writes per Big-window frame while moving"],
  "drag-resize-writes": [6, "writes per Big-window frame while resizing"],
  "drag-still-writes": [0, "writes per Big-window frame with an unchanged rectangle"],
  "list-build-elements": [1000, "elements created to build a 200-entry playlist"],
  "list-idle-elements": [0, "elements created by a repaint of an unchanged 200-entry playlist"],
};
function withinBudget(id, value) {
  const budget = BUDGETS[id][0];
  if (!(value <= budget)) throw new Error(`cost budget "${id}" (${BUDGETS[id][1]}): measured ${value}, budget ${budget}`);
  return value;
}
Object.assign(module.exports, { BUDGETS, withinBudget });

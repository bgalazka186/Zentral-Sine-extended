"use strict";
/* N31/N32/N35: header text, progress writes only on change, lookup only when asked for. Fake DOM: looks are a live check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const state = { auto: false, timers: [], checked: [] };
const api = new Function("state", `
  let watchItems = [1, 2, 3], watchBrowser = {}, watchState = { time: 30, duration: 120 }, watchCard = { _controls: {} },
    disposed = false, queueDurationRun = null;
  const t = (s) => s, queueListsNamed = () => true, queueListsState = () => ({ active: 'a', lists: [{ id: 'a', name: 'GTA' }] });
  const Services = { prefs: { getBoolPref: () => state.auto } };
  const setTimeout = (f) => { state.timers.push(f); return state.timers.length; }, clearTimeout = () => {};
  const queueFetchDeArrow = () => {}, queueCheckDurations = (ui, automatic) => state.checked.push(automatic);
  ${cut("function queueHeaderText", "function queueDurationLabel")}
  return { header: queueHeaderText, paint: queuePaintProgress, auto: queueAutoDetails };`)(state);
assert.equal(api.header({ remaining: 6000, unknown: 0 }), "GTA · 3 videos · 1 h 40 min left");
assert.equal(api.header({ remaining: 90, unknown: 1 }), "GTA · 3 videos · ≈ 2 min left");
assert.equal(api.header({ remaining: 0, unknown: 3 }), "GTA · 3 videos");
let writes = [];
const ui = { currentLine: { style: { setProperty: (_, v) => writes.push(v) } } };
api.paint(ui); api.paint(ui);
assert.deepEqual(writes, ["25%"], "an idle repaint writes nothing");
api.auto();
assert.equal(state.timers.length, 0, "off: nothing is looked up");
state.auto = true; api.auto(); state.timers.pop()();
assert.deepEqual(state.checked, [true]);
console.log("list look: ok");

"use strict";
/* N27: the watch-page player's frame script and fallback rule. A fake page: YouTube's real layout is a live check. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

// The content side.
const controller = fs.readFileSync(path.join(__dirname, "..", "additional/video/controllers/ZentralVideoSitePlayer.js"), "utf8");
let factory;
new Function("window", "document", controller)({ ZentralModuleLoader: { define: (_, f) => { factory = f; } }, Services: {} }, {});
const frame = factory({}).frame;
const sent = [], listeners = {}, styles = [];
let ad = false, url = "?v=abc", paused = 0;
const doc = { documentElement: { appendChild: (n) => styles.push(n) }, getElementById: () => styles[0] || null,
  createElement: () => ({}), querySelector: () => (ad ? {} : null) };
const content = { location: { hostname: "www.youtube.com", get search() { return url; } }, URLSearchParams,
  document: doc, dispatchEvent() {}, Event: class {} };
new Function("content", "sendAsyncMessage", "addEventListener", `(${frame})({ id: 'abc', channel: 'c' });`)(
  content, (_, d) => sent.push(d), (type, fn) => { listeners[type] = fn; });
const video = { tagName: "VIDEO", currentTime: 0, duration: 100, pause: () => paused++ };
const fire = (type, t) => { if (t !== undefined) video.currentTime = t; listeners[type]({ type, target: video }); };
assert.equal(styles.length, 1, "the page is dressed once");
for (const t of [3, 3.5, 4, 6]) fire("timeupdate", t);
assert.deepEqual(sent.map((m) => m.time), [3, 6], "throttled");
ad = true; fire("timeupdate", 40); fire("ended");
assert.equal(sent.length, 2, "an ad's clock and end are ignored");
ad = false; fire("ended"); fire("ended");
assert.deepEqual(sent.slice(2), [{ type: "ended" }], "one end");
sent.length = 0; url = "?v=other"; fire("timeupdate", 1);
assert.equal(paused, 1, "YouTube's own next video is stopped");

// The fallback rule.
const state = { mode: "fallback", error: "age", opened: 0, ok: false };
const fallback = new Function("state", `
  const watchItems = [{}], watchIndex = 0, queueSiteRefused = new WeakSet();
  const watchState = { get providerError() { return state.error; }, time: 0 };
  const queueSiteMode = () => state.mode, queueSiteOpen = () => { state.opened++; return state.ok; };
  ${cut("function queueSiteFallback", "function unloadWatch")}
  return queueSiteFallback;`)(state);
state.error = "private"; assert.equal(fallback(), false);
state.error = "age"; state.mode = "off"; fallback(); assert.equal(state.opened, 0);
state.mode = "fallback"; fallback(); fallback();
assert.equal(state.opened, 1, "a failure is not retried on every clock read");
assert.match(cut("function unloadWatch", "function closeWatch"), /queueSiteClose\(\)/, "leaving the entry releases the page");
console.log("site player: ok");

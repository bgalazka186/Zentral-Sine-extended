"use strict";
/* Alt+middle-click: toggles a YouTube link in the queue, and leaves every other click to Gecko. A fake actor is not Zen. */
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "additional/video/ZentralVideoPreview.uc.js"), "utf8");
const from = source.indexOf("function mountQueueAltMiddleClick");
const code = source.slice(from, source.indexOf("const queueAltClick", from));

const opened = [], notices = [], listeners = {};
const proto = { contentAreaClick(data) { opened.push(data.href); } };
const original = proto.contentAreaClick;
const window = { addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener() {} };
const state = { items: [], index: 0, playing: null, pref: true };
const mount = new Function("window", "ChromeUtils", "Services", "state", "notices", `
  let watchItems = state.items, watchCard = null, watchIndex = 0, watchBrowser = null;
  const t = (s) => s, notifyQueue = (s) => notices.push(s), queueRememberResume = () => false;
  const canonicalMediaKey = (url) => new URL(url).searchParams.get("v");
  const explainEntry = ({ url }) => ({ ok: !!canonicalMediaKey(url), key: canonicalMediaKey(url) });
  const watchQueue = { add: (items) => state.full ? { added: 0 } : { added: items.length, n: watchItems.push(...items) } };
  const queueRemoveEntry = (at) => watchItems.splice(at, 1);
  state.play = () => { watchBrowser = {}; };
  ${code}
  return mountQueueAltMiddleClick();`);
const handle = mount(window, { importESModule: () => ({ ClickHandlerParent: { prototype: proto } }) },
  { prefs: { getBoolPref: () => state.pref } }, state, notices);

let globalName = "documentGlobal";
const URL1 = "https://www.youtube.com/watch?v=abc";
const click = (change = {}, host = "www.youtube.com") => proto.contentAreaClick.call(
  { manager: { documentURI: { host }, browsingContext: { top: { embedderElement: { [globalName]: window } } } } },
  { button: 1, altKey: true, ctrlKey: false, shiftKey: false, metaKey: false, isContentWindowPrivate: false, href: URL1, ...change });

click();
assert.strictEqual(state.items.length, 1, "added");
assert.strictEqual(opened.length, 0, "no tab is opened");
globalName = "ownerGlobal"; // an older Gecko
click();
assert.strictEqual(state.items.length, 0, "the second click removes it");
globalName = "documentGlobal";

for (const [name, change, host] of [
  ["plain middle click", { altKey: false }], ["left click", { button: 0 }], ["ctrl", { ctrlKey: true }],
  ["private window", { isContentWindowPrivate: true }], ["not a video", { href: "https://www.youtube.com/@x" }],
  ["another site", {}, "evil.example"], ["look-alike site", {}, "notyoutube.com"],
]) {
  const before = opened.length;
  click(change, host);
  assert.strictEqual(opened.length, before + 1, name + " stays with Gecko");
  assert.strictEqual(state.items.length, 0, name + " does not touch the queue");
}
state.full = true;
const before = opened.length;
click();
assert.strictEqual(opened.length, before + 1, "a click that could not add is not swallowed");
state.full = false;
state.pref = false; click();
assert.strictEqual(state.items.length, 0, "off: nothing is taken");
state.pref = true; click(); state.play(); click();
assert.strictEqual(state.items.length, 1, "the video in the player is not removed");
// Two windows, closed in the order they opened: the first must leave nothing behind.
const second = { addEventListener() {}, removeEventListener() {} };
const later = mount(second, { importESModule: () => ({ ClickHandlerParent: { prototype: proto } }) },
  { prefs: { getBoolPref: () => true } }, { items: [], index: 0 }, []);
const top = proto.contentAreaClick;
handle.destroy();
assert.strictEqual(top.next, original, "the closed window's layer is unlinked, not left as a pass-through");
const count = opened.length;
click();
assert.strictEqual(opened.length, count + 1, "clicks of a window without a handler reach Gecko");
later.destroy();
assert.strictEqual(proto.contentAreaClick, original, "Gecko's handler is restored");
console.log("video alt+middle-click: ok");

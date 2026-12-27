"use strict";
/* N28 title choice and display, and the Big panel held open by its menus. No network, fake DOM. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "additional/video", f), "utf8");
const source = read("ZentralVideoPreview.uc.js");
const cut = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const state = { on: true, urls: [], answer: { abc: { titles: [{ title: ">BBC says it", votes: 1, original: false, locked: false }] } } };
const api = new Function("state", `
  let watchItems = [{ url: 'yt:abc', title: 'CLICKBAIT!!' }], listRevision = 0, disposed = false;
  const Services = { prefs: { getBoolPref: () => state.on, getStringPref: () => '', setStringPref: () => {} } };
  const canonicalMediaKey = (u) => u, watchControls = () => {}, watchFailed = (a, e) => { throw e; }, t = (s) => s;
  const window = { crypto: globalThis.crypto, AbortSignal, fetch: async (url, opts) => { state.urls.push([url, opts]); return { ok: true, status: 200, json: async () => state.answer }; } };
  ${cut("const DEARROW_KEY", "function queueCopyText")}
  return { fetch: queueFetchDeArrow, title: () => queueEntryTitle(watchItems[0]), pick: queueDeArrowPick, flip: onDeArrowPref };`)(state);

(async () => {
  assert.equal(await api.fetch(), 1);
  assert.equal(api.title(), "BBC says it");
  const [url, opts] = state.urls[0];
  assert.match(url, /\/api\/branding\/[0-9a-f]{4}\?/);
  assert.ok(!url.includes("abc?") && !url.includes("videoID"), "the video id is not sent");
  assert.equal(opts.credentials, "omit");
  state.on = false; api.flip();
  assert.equal(api.title(), "CLICKBAIT!!", "off: the stored title is back");
  assert.equal(api.pick([{ title: "x", votes: 9, original: true }]), "");
  assert.equal(api.pick([{ title: "bad", votes: -1 }]), "");
  assert.equal(api.pick([{ title: "a", votes: 5 }, { title: "b", votes: 0, locked: true }]), "b");
  assert.match(source, /dock\?\.setAttribute\('data-zvp-hold', 'true'\)/);
  const css = read("ZentralVideoPreview.css");
  assert.ok(css.includes("[data-zvp-hold]) .zvp-queue-fullscreen-panel"), "the panel keeps its width while a menu is open");
  console.log("dearrow and dock: ok");
})().catch((error) => { console.error(error); process.exit(1); });

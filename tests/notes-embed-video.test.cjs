"use strict";
/* 2.3 — video pasted into a note: "Embed video" on a YouTube or Twitch link.
 *
 * The owner asked for a pasted video address to offer "Embed video", with nothing loading until he clicks it, and an
 * allow-list rather than an open door. YouTube already worked (T1.15); this file is the rule for both providers, and
 * for the one Twitch detail that is not the same as YouTube's: `player.twitch.tv` refuses to start unless the
 * embedding page declares a `parent` that matches, and a chrome page has none.
 *
 * What is checked, on the real parser:
 *   - Twitch addresses: a channel and a VOD are accepted; every lookalike host, every other path, a port, credentials,
 *     a fragment, a non-https scheme and a bad channel name are refused;
 *   - a refused address yields no embed descriptor, so no menu row and no frame can be built from it;
 *   - export keeps the address as text, as it always did.
 */
const assert = require("node:assert/strict");
const { readNotesSource } = require("./helpers/read-notes-source.cjs");

const source = readNotesSource();
const seam = {};
const win = { __zentralNotesTestSeam: seam, ZentralRuntime: { register() {} } };
win.window = win;
require("node:vm").runInNewContext(source, {
  window: win, globalThis: { Services: {} }, ChromeUtils: {}, URL, Date, JSON, Math, Promise, RegExp, Number, Map, Set, console,
});
const c = seam.core;

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log("ok -", name);
};

test("a Twitch channel and a Twitch VOD are the two shapes accepted", () => {
  assert.deepEqual({ ...c.parseTwitchUrl("https://www.twitch.tv/some_channel") },
    { kind: "channel", channel: "some_channel", label: "some_channel" });
  assert.deepEqual({ ...c.parseTwitchUrl("https://twitch.tv/Videogamedunkey") },
    { kind: "channel", channel: "Videogamedunkey", label: "Videogamedunkey" });
  assert.deepEqual({ ...c.parseTwitchUrl("https://m.twitch.tv/videos/123456789") },
    { kind: "video", video: "123456789", label: "Twitch video 123456789" });
  // The player URL the click handler builds depends on this: one parameter, the channel or the video.
  assert.equal(c.parseMediaEmbed("https://www.twitch.tv/some_channel").src, "https://player.twitch.tv/?channel=some_channel");
  assert.equal(c.parseMediaEmbed("https://www.twitch.tv/videos/123456789").src, "https://player.twitch.tv/?video=123456789");
  assert.equal(c.parseMediaEmbed("https://www.twitch.tv/some_channel").provider, "twitch");
});

test("every lookalike, every other host and every other path is refused", () => {
  const refused = [
    // hosts that are not Twitch, however they read
    "https://twitch.tv.evil.example/some_channel",
    "https://eviltwitch.tv/some_channel",
    "https://twitch.com/some_channel",
    "https://player.twitch.tv/?channel=some_channel",   // the player itself is not an address a note links to
    "https://clips.twitch.tv/SomeClip",                 // clips are a different product with a different player
    // schemes and addresses that carry something extra
    "http://twitch.tv/some_channel",
    "javascript:alert(1)",
    "https://user:pass@twitch.tv/some_channel",
    "https://twitch.tv:8443/some_channel",
    // paths that are not a channel or a VOD
    "https://twitch.tv/",
    "https://twitch.tv/some_channel/videos",
    "https://twitch.tv/videos/notanumber",
    "https://twitch.tv/videos/12/34",
    "https://twitch.tv/a/b/c",
  ];
  for (const url of refused) {
    assert.equal(c.parseTwitchUrl(url), null, url);
    assert.equal(c.parseMediaEmbed(url), null, url + " must not become an embed");
  }
  // A channel name is a channel name: 1-25 of letters, digits and underscore.
  assert.equal(c.parseTwitchUrl("https://twitch.tv/" + "a".repeat(26)), null, "too long");
  assert.equal(c.parseTwitchUrl("https://twitch.tv/has-a-dash"), null, "a dash is not a channel character");
});

test("YouTube keeps working through the same single question", () => {
  const yt = c.parseMediaEmbed("https://youtu.be/dQw4w9WgXcQ");
  assert.equal(yt.provider, "youtube");
  assert.equal(yt.src, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  // and the allow-list is closed: anything else has no descriptor at all
  for (const url of ["https://vimeo.com/12345", "https://example.com/watch?v=dQw4w9WgXcQ", "not a url"]) {
    assert.equal(c.parseMediaEmbed(url), null, url);
  }
});

test("a Twitch link in the body becomes a click-to-load player, not a note link", () => {
  // What "Embed video" writes is an image-style embed of the same address; `parseBlocks` is the function that turns a
  // line into nodes, and the media node is what the reader renders as a poster.
  const blocks = c.parseBlocks("![](https://www.twitch.tv/some_channel)");
  const flat = [];
  const walk = (list) => {
    for (const n of Array.isArray(list) ? list : []) {
      flat.push(n);
      if (Array.isArray(n.c)) walk(n.c);
    }
  };
  walk(blocks);
  const media = flat.find((n) => n.t === "youtube" && n.twitch);
  assert.ok(media, JSON.stringify(blocks).slice(0, 300));
  assert.equal(media.twitch.channel, "some_channel");
  assert.equal(media.videoId, "some_channel");
  // A plain Twitch link stays a link: only the explicit embed form makes a player.
  const asLink = c.parseBlocks("[Twitch](https://www.twitch.tv/some_channel)");
  const flatLink = [];
  walk2(asLink, flatLink);
  assert.equal(flatLink.some((n) => n.t === "youtube"), false, "a link is a link");
  function walk2(list, out) {
    for (const n of Array.isArray(list) ? list : []) {
      out.push(n);
      if (Array.isArray(n.c)) walk2(n.c, out);
    }
  }
});

test("the frame is built only on a click, with a parent the player accepts, and it is sandboxed", () => {
  const render = source.slice(source.indexOf("function renderTwitchPoster("), source.indexOf("function renderYouTubePoster("));
  assert.ok(render.length > 200, "renderTwitchPoster is where this test cuts it");
  assert.match(render, /poster\.addEventListener\("click"/, "the frame is created by the click handler");
  assert.match(render, /src: embed\.src \+ "&parent=twitch\.tv&autoplay=true"/, "a documented `parent`, added only here");
  assert.match(render, /sandbox: "allow-scripts allow-same-origin allow-presentation"/);
  assert.match(render, /referrerpolicy: "strict-origin-when-cross-origin"/);
  // Nothing runs before the click: the poster itself has no address, no iframe, no network call.
  const beforeClick = render.slice(0, render.indexOf("poster.addEventListener"));
  assert.doesNotMatch(beforeClick, /"iframe"|src:|fetch\(/, "rendering a note contacts nobody");
  // And the reader picks the provider from the node, not from a URL it re-parses.
  assert.match(source, /if \(n\.twitch\) renderTwitchPoster\(parent, n\.twitch, n\.alt, n\.width\);/);
});

test("export keeps the address as text, with its provider named", () => {
  const html = source.slice(source.indexOf('else if (n.t === "youtube") out += \'<span class="zn-video-placeholder">'));
  assert.match(source, /n\.twitch \? "Twitch: " \+ escHtml/, "the HTML export names Twitch");
  assert.match(source, /n\.twitch \? "\[Twitch: "/, "and so does the text export");
  assert.ok(html.length > 0);
});

test("the menu row exists, uses the allow-list, and edits only the address it was opened on", () => {
  // showLinkMenu comes after embedVideoLinkInNote in the source, so the cut ends at the next function that follows it.
  const menuStart = source.indexOf("function showLinkMenu(");
  const menu = source.slice(menuStart, source.indexOf("\n      // Delegates to the caller's env", menuStart));
  assert.match(menu, /label: "Embed video"/);
  assert.match(menu, /if \(embed\) items\.push/, "a row appears only for an accepted address");
  const edit = source.slice(source.indexOf("function embedVideoLinkInNote("), menuStart);
  assert.match(edit, /if \(!parseMediaEmbed\(href\)\) return \{ ok: false, reason: "not-allowed" \};/,
    "the menu cannot be the only gate: the edit re-checks the address");
  assert.match(edit, /!\[\]\(/);
  assert.match(edit, /setBody\(/, "it writes the note body, so the Markdown keeps the plain address");
});

console.log(`\nnotes-embed-video (${passed} passed)`);

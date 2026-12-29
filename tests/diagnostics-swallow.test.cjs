"use strict";
/* M01: ignored errors are noted only with diagnostics on, once a minute per tag, without URLs or quoted text. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname, "..", "additional/diagnostics/ZentralLogger.uc.js"), "utf8");
const from = source.indexOf("const swallowedAt = new Map();");
const code = source.slice(from, source.indexOf("window.ZentralSwallow = swallow;", from));
const state = { on: false, now: 1000, lines: [] };
const swallow = new Function("state", "Date", `
  const isLoggerEnabled = () => state.on, record = (level, tag, msg, mod) => state.lines.push([tag, msg, mod]);
  ${code} return swallow;`)(state, { now: () => state.now });
const error = new TypeError(`bad note "my secret text" from https://example.com/a?b=1`);
error.stack = "paint@chrome://userscripts/content/ZentralVideoPreview.uc.js:120:7\nother@x:1:1";
swallow("video.paint", error);
assert.equal(state.lines.length, 0, "diagnostics off: nothing is collected");
state.on = true;
swallow("video.paint", error); swallow("video.paint", error);
assert.equal(state.lines.length, 1, "once a minute per tag");
const [, message, area] = state.lines[0];
assert.ok(!/secret|example\.com|chrome:/.test(message), message);
assert.match(message, /^video\.paint: TypeError: .* @ ZentralVideoPreview\.uc\.js:120$/);
assert.equal(area, "video");
state.now += 61000; swallow("video.paint", error);
assert.equal(state.lines.length, 2);
console.log("swallow: ok");

'use strict';
/* VQ-1.27: "live streams are not handled in the queue card. The actor already returns `live: true` (`duration ===
 * Infinity`), but `refreshQueueClock` drops it. Result: a live stream shows a dead seek bar, ±10 s does nothing sensible,
 * and a YouTube live (`/live/<id>`) is stored as a resume point (only Twitch `?channel=` is excluded in `checkpoint`), so
 * reopening seeks to a meaningless `start=`. Add `watchState.live`; show a LIVE icon; disable the seek bar and edge
 * arrows (or limit them to the DVR window if the actor reports one); never checkpoint a live item."
 *
 * WHERE EACH HALF LIVES, from the tree rather than from the row's guess:
 *
 *   the actor    already answers `live: media.duration === Infinity` (State reply). Nothing to add there.
 *   the card     `refreshQueueClock` read `currentTime`/`duration` and nothing else, so the flag died at the reply.
 *   the loader   `resumeKey()` maps a YouTube embed by its id -- and a live `/live/<id>` embeds as `embed/<id>`, i.e. it
 *                gets a REAL key while Twitch's live `?channel=` deliberately gets none. That is the "meaningless start="
 *                half of the row, and it is a one-line asymmetry: the key function is the only thing that decides what can
 *                be remembered, so the live decision has to reach it.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const preview = fs.readFileSync(path.join(root, "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");
const media = fs.readFileSync(path.join(root, "loader", "ZentralMediaPlayer.js"), "utf8");
const actor = fs.readFileSync(path.join(root, "additional", "video", "content", "ZentralVideoActor.sys.mjs"), "utf8");
const css = fs.readFileSync(path.join(root, "additional", "video", "ZentralVideoPreview.css"), "utf8");

function lift(source, marker) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, "marker not found: " + marker);
  let depth = 0, began = false, end = -1;
  for (let i = at; i < source.length; i += 1) {
    if (source[i] === "{") { depth += 1; began = true; }
    else if (source[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  return source.slice(at, end);
}
function test(name, fn) { fn(); console.log("ok -", name); }

// ---- the loader: a live item is never remembered ---------------------------------------------------
test("VQ-1.27: a live YouTube embed has no resume key, so no start= can be written for it", () => {
  // The key function alone decides what may be remembered, so it is what a live item has to reach.
  const keySrc = lift(media, "function resumeKey(src, live) {");
  const resumeKey = vm.runInNewContext(keySrc + "\nresumeKey", {});
  // A recorded YouTube video still resumes -- this half must not regress.
  assert.equal(resumeKey("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1"), "yt:aaaaaaaaaaa");
  // Twitch: a live channel never had a key, a VOD does.
  assert.equal(resumeKey("https://player.twitch.tv/?channel=someone&parent=player.twitch.tv"), "");
  assert.equal(resumeKey("https://player.twitch.tv/?video=v123456&parent=player.twitch.tv"), "tw:v:123456");
  // …and a YouTube live, told it is live, has none -- while the SAME address told nothing is a normal key, because the
  // address genuinely cannot say. That is why the mark travels with the lease rather than being guessed from the URL.
  assert.equal(resumeKey("https://www.youtube-nocookie.com/embed/bbbbbbbbbbb?autoplay=1", true), "");
  assert.equal(resumeKey("https://www.youtube-nocookie.com/embed/bbbbbbbbbbb?autoplay=1"), "yt:bbbbbbbbbbb");
});

test("VQ-1.27: checkpoint() refuses a live lease, and marking it live retires a point stored before we knew", () => {
  const keySrc = lift(media, "function resumeKey(src, live) {");
  const looksFinished = lift(media, "function looksFinished(seconds, duration) {");
  const checkpoint = lift(media, "function checkpoint(lease, seconds, ended, duration) {");
  const markLive = lift(media, "function markLive(lease, live = true) {");
  const api = vm.runInNewContext([
    "const positions = new Map(), openedAt = new WeakMap(), START_GRACE_MS = 5000;",
    keySrc, looksFinished,
    "const liveLeases = new WeakSet();",
    markLive,
    checkpoint.replace("if (!lease || current !== lease) return false;", "if (!lease) return false;"),
    "({ checkpoint, markLive, positions, liveLeases });",
  ].join("\n"), { Date, Number, Math });
  const lease = { src: "https://www.youtube-nocookie.com/embed/ccccccccccc?autoplay=1" };
  // A recorded item stores its clock.
  api.checkpoint(lease, 42, false, 600);
  assert.equal(api.positions.get("yt:ccccccccccc"), 42, "a normal video still resumes");
  // The same lease, once the card has learned it is live: the earlier point is retired, and nothing new is stored.
  api.markLive(lease, true);
  assert.equal(api.positions.has("yt:ccccccccccc"), false, "the point stored before we knew is gone");
  api.checkpoint(lease, 99, false, Infinity);
  assert.equal(api.positions.has("yt:ccccccccccc"), false, "a live stream's clock is not a resume point");
  // And unmarking (the same lease opening a recording again) brings the behaviour back.
  api.markLive(lease, false);
  api.checkpoint(lease, 60, false, 600);
  assert.equal(api.positions.get("yt:ccccccccccc"), 60, "unmarked, it remembers again");
});

// ---- the card: the flag, the bar, the arrows, the icon ---------------------------------------------
test("VQ-1.27: the clock poll keeps the actor's live flag, and a live item stores no checkpoint", () => {
  const clock = lift(preview, "function refreshQueueClock() {");
  assert.match(clock, /watchState\.live\s*=\s*media\.live === true|if \(media\.live === true\) watchState\.live = true/,
    "the reply's `live` reaches the card's state");
  // The checkpoint call must be guarded, and the guard must be the live flag -- not a duration check.
  const checkpointAt = clock.indexOf("checkpoint?.(watchLease");
  assert.ok(checkpointAt > 0, "the checkpoint call is still in the poll");
  const guard = clock.slice(Math.max(0, checkpointAt - 600), checkpointAt);
  assert.match(guard, /live/, "the checkpoint is not taken for a live item");
});

test("VQ-1.27: the seek bar and the arrows are off for a live item", () => {
  assert.match(preview, /function seekFromBar/, "the bar handler is where a live seek must be refused");
  const bar = lift(preview, "function seekFromBar");
  assert.match(bar, /watchState\.live/, "the bar refuses a live seek rather than computing a fraction of Infinity");
  // And the ±10 s arrows go through one place: `queueControl('seekRelative')`.
  const ctl = preview.slice(preview.indexOf("function queueControl(kind, value)"), preview.indexOf("function sendTransport(command)"));
  assert.match(ctl, /live/, "a relative seek is refused for a live item too");
});

test("VQ-1.27: the card shows one LIVE word, in the state vocabulary it already has", () => {
  assert.match(preview, /case 'live': return t\("Live"\)/, "entryState already names a live item");
  assert.match(preview, /setFlag\(ui\.seek, 'data-live'/, "and the bar is marked");
  assert.match(css, /\.zvp-queue-seek\[data-live="true"\]/, "with a look of its own");
});

// ---- and the actor already had it -----------------------------------------------------------------
test("VQ-1.27: the actor's live flag is `duration === Infinity`, unchanged", () => {
  assert.match(actor, /live:\s*media\.duration === Infinity/, "the reply is the source of the flag");
});

console.log("\n6 live-stream checks passed");

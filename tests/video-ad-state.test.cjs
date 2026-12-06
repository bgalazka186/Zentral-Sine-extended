'use strict';
/* VQ-1.26: "ads share the player's media element, so the clock reports the ad. While a pre-roll or mid-roll plays,
 * `currentTime` and `duration` are the ad's. Effects: a wrong resume checkpoint is stored for the real video, the
 * progress bar jumps, and 'Player did not start' or the auto-skip timers (VQ-5.2) can fire during an ad. Add a
 * best-effort `adShowing` flag to the actor `State` reply (class presence on the provider's player root; false when the
 * selector is not found). While `adShowing`: store no checkpoint, show an indeterminate bar, suppress failure warnings
 * and timers, never treat `ended` as the item's end. Zentral still does not install an ad blocker."
 *
 * THE DIRECTION OF THE BEST EFFORT MATTERS and is asserted here: a false NEGATIVE costs a wrong checkpoint (exactly
 * today's behaviour), while a false POSITIVE would hide a real failure warning. So the selectors are a narrow list of
 * classes the providers themselves put on the ad overlay, and "nothing found" is `false` -- not unknown, not an error.
 *
 * Fake documents: ad on, ad off, selector missing. Then the card's five rules, read from the shipped poll path.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const actorSrc = fs.readFileSync(path.join(root, "additional", "video", "content", "ZentralVideoActor.sys.mjs"), "utf8");
const previewSrc = fs.readFileSync(path.join(root, "additional", "video", "ZentralVideoPreview.uc.js"), "utf8");

// ---- the detector, lifted from the actor -----------------------------------------------------------
const detector = (() => {
  const selectorsAt = actorSrc.indexOf("const AD_ROOT_SELECTORS = [");
  const selectorsEnd = actorSrc.indexOf("];", selectorsAt) + 2;
  const fnAt = actorSrc.indexOf("function adShowingIn(doc) {");
  let depth = 0, began = false, end = -1;
  for (let i = fnAt; i < actorSrc.length; i += 1) {
    if (actorSrc[i] === "{") { depth += 1; began = true; }
    else if (actorSrc[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  assert.ok(selectorsAt > 0 && fnAt > 0, "the detector is in the actor");
  return new Function(actorSrc.slice(selectorsAt, selectorsEnd) + "\n" + actorSrc.slice(fnAt, end) + "\nreturn { adShowingIn, AD_ROOT_SELECTORS };")();
})();

// A fake document that answers querySelector for the selectors it is given, and nothing else.
function fakeDoc(matching = [], { throws = false } = {}) {
  return {
    querySelector(selector) {
      if (throws) throw new SyntaxError("selector not supported here");
      return matching.includes(selector) ? { className: "ad" } : null;
    },
  };
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("VQ-1.26: ad on — YouTube's root says so", () => {
  assert.equal(detector.adShowingIn(fakeDoc([".html5-video-player.ad-showing"])), true);
  assert.equal(detector.adShowingIn(fakeDoc([".html5-video-player.ad-interrupting"])), true);
});

test("VQ-1.26: ad on — Twitch's overlay says so", () => {
  assert.equal(detector.adShowingIn(fakeDoc(["[data-a-target=\"player-ad-overlay\"]"])), true);
  assert.equal(detector.adShowingIn(fakeDoc([".video-ad-overlay"])), true);
});

test("VQ-1.26: ad off — the player root exists but is not in an ad", () => {
  // The healthy page: the root is there, no ad class on it. This is the case a `querySelector('.html5-video-player')`
  // would get wrong, which is why the selector carries the state and not just the element.
  assert.equal(detector.adShowingIn(fakeDoc([])), false);
});

test("VQ-1.26: selector missing — no document, no querySelector, or one that throws", () => {
  assert.equal(detector.adShowingIn(null), false, "no document");
  assert.equal(detector.adShowingIn({}), false, "a document without querySelector");
  assert.equal(detector.adShowingIn(fakeDoc([], { throws: true })), false, "a selector this document cannot run");
});

test("VQ-1.26: the detector is narrow on purpose — no generic 'ad' class", () => {
  // A false positive would suppress a REAL failure warning, so the list may not contain a class that any page could
  // have for any reason (`ad`, `.ad`, `.advert`, or a provider-agnostic container).
  for (const selector of detector.AD_ROOT_SELECTORS) {
    assert.ok(!/^\.?ad$/i.test(selector), "not a bare 'ad' class: " + selector);
    assert.ok(/ad-showing|ad-interrupting|player-ad-overlay|video-ad-overlay/.test(selector),
      "every selector names a provider ad marker: " + selector);
  }
});

test("VQ-1.26: the State reply carries the flag, computed from the document it answers for", () => {
  assert.match(actorSrc, /adShowing:\s*adShowingIn\(doc\),/, "the reply includes it");
  const stateBody = actorSrc.slice(actorSrc.indexOf("  state() {"), actorSrc.indexOf("  list({ requireAudio"));
  assert.match(stateBody, /adShowing:\s*adShowingIn\(doc\)/, "and it is the state() reply, which is what the card polls");
});

// ---- the card's rules ------------------------------------------------------------------------------
const poll = (() => {
  const at = previewSrc.indexOf("        function refreshQueueClock() {");
  let depth = 0, began = false, end = -1;
  for (let i = at; i < previewSrc.length; i += 1) {
    if (previewSrc[i] === "{") { depth += 1; began = true; }
    else if (previewSrc[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  return previewSrc.slice(at, end);
})();

test("VQ-1.26: while an ad shows, the card stores no checkpoint and does not advance", () => {
  // The branch runs from its own condition to its `return;` — NOT to the "// Resume position:" comment below, which is
  // past the ended rule: a slice that wide includes the advance call and would fail this test for the right reason but
  // the wrong line. (It did, first run.)
  const adStart = poll.indexOf("if (watchState.adShowing)");
  const adBranch = poll.slice(adStart, poll.indexOf("return;", adStart) + 7);
  assert.ok(adBranch.length > 7, "the poll has an ad branch");
  assert.ok(!/checkpoint\?\./.test(adBranch), "no resume checkpoint from an ad's clock");
  assert.ok(!/queueAdvanceChain|queueAdvanceTo/.test(adBranch), "an ad's end never advances the queue");
  assert.match(adBranch, /watchEnded = false/, "and it clears the 'already ended' mark, so the real end still advances");
  assert.match(adBranch, /return;/, "the branch returns before the rules below can read the ad's clock");
  // The branch must come BEFORE the ended rule and before the checkpoint, or it protects nothing.
  assert.ok(poll.indexOf("if (watchState.adShowing)") < poll.indexOf("if (media.ended === true && !watchEnded)"),
    "before the ended rule");
  assert.ok(poll.indexOf("if (watchState.adShowing)") < poll.indexOf("checkpoint?.(watchLease"),
    "before the checkpoint");
});

test("VQ-1.26: an ad is its own entry state, decided before every failure rule", () => {
  const entryState = previewSrc.slice(previewSrc.indexOf("        function entryState() {"),
    previewSrc.indexOf("        // One console line per entry"));
  assert.match(entryState, /if \(watchState\.adShowing === true\) return \{ kind: 'ad', reason: null \};/);
  assert.ok(entryState.indexOf("kind: 'ad'") < entryState.indexOf("watchClockGaveUp"),
    "before the stall rule");
  assert.ok(entryState.indexOf("kind: 'ad'") < entryState.indexOf("paused-at-start"),
    "and before 'paused at start', which a pre-roll looks exactly like");
  assert.match(previewSrc, /case 'ad': return t\("Ad"\);/, "the card says one word");
});

test("VQ-1.26: the bar does not place a thumb by the ad's duration", () => {
  assert.match(previewSrc, /setFlag\(ui\.seek, 'data-ad', watchState\.adShowing === true\)/);
  assert.match(previewSrc, /if \(!ui\.scrubbing\(\) && watchState\.adShowing !== true\)/,
    "the value is left alone while an ad plays");
  const css = fs.readFileSync(path.join(root, "additional", "video", "ZentralVideoPreview.css"), "utf8");
  assert.match(css, /\.zvp-queue-seek\[data-ad="true"\]/, "and the stylesheet has the indeterminate look");
});

test("VQ-1.26: no ad blocker was added", () => {
  // The row is explicit: this reads state, it does not act on ads. A rule that hides or removes the ad node would be a
  // different product decision, and it is not this one.
  const adStart = poll.indexOf("if (watchState.adShowing)");
  const adBranch = poll.slice(adStart, poll.indexOf("return;", adStart) + 7);
  for (const forbidden of ["remove()", ".remove(", "display", "blocked", "webrtc", "fetch("]) {
    assert.ok(!adBranch.includes(forbidden), "the ad branch does not act on the page: " + forbidden);
  }
  assert.match(previewSrc, /function refreshQueueClock\(\)/, "sanity: the file is the real one");
});

'use strict';
/* OW-155, second half: the big-picture embed must stay VISIBLE while its ancestors say hidden.
 *
 * The owner's paste of 2026-12-06 showed the card inside `#navigator-toolbox`, with `visibility:hidden` all the way down
 * from the toolbox to the card itself, while `popover=true`. `visibility` is inherited, and an inheriting element that
 * has not been given a value of its own takes the ancestor's. A descendant CAN override it -- which is exactly what the
 * video preview does and the queue card never did:
 *
 *     #zentral-video-preview#zentral-video-preview[data-enlarged] { … visibility: visible !important; … }
 *
 * The doubled id is not a typo: it outranks Zen's own sidebar rules, which is the whole point of writing it that way.
 * The queue card has no such declaration, so entering the top layer did not help it and adopting it out of the sidebar
 * only helps when the ancestor that hides it is inside the sidebar.
 *
 * This test is on the CSS because the fix IS the CSS: a rule that no ancestor can override, with the specificity to win
 * from `#navigator-toolbox` down. It also pins the reason it must be `visibility` alone -- `display:none` on an ancestor
 * removes the subtree entirely and no descendant can undo that, which is why the adoption in `queueBigAdopt` stays.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.join(__dirname, "..", "additional/video", "ZentralVideoPreview.css"), "utf8");

// Comments name the rules they are about ("no `visibility` fix reached the card"), so they are stripped before matching --
// the same trap `video-stale-selectors` documents.
const code = css.replace(/\/\*[\s\S]*?\*\//g, "");

function ruleFor(selectorText) {
  const escaped = selectorText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(escaped + "\\s*\\{([^}]*)\\}").exec(code);
  return match ? match[1] : null;
}

function test(name, fn) { fn(); console.log("ok -", name); }

test("OW-155: the enlarged queue card declares its own visibility, with !important", () => {
  const body = ruleFor("#zentral-video-watch-queue#zentral-video-watch-queue[data-enlarged]");
  assert.ok(body, "there is an enlarged rule with the doubled id (it must outrank Zen's sidebar rules)");
  assert.match(body, /visibility:\s*visible\s*!important/, "and it sets visibility: visible: " + body);
});

test("OW-155: the same declaration exists for the fullscreen state, which is also a descendant of the toolbox", () => {
  const body = ruleFor("#zentral-video-watch-queue#zentral-video-watch-queue[data-enlarged-fullscreen]");
  assert.ok(body, "fullscreen has its own rule");
  assert.match(body, /visibility:\s*visible\s*!important/, "which also refuses the inherited hidden: " + body);
});

test("OW-155: the preview and the card now answer the same question the same way", () => {
  // Parity is the owner's own framing ("the video preview behaves in this aspect as it should"), so it is stated as a
  // test rather than a comment: both enlarged surfaces override the inherited visibility with the same value.
  const preview = ruleFor("#zentral-video-preview#zentral-video-preview[data-enlarged]");
  const card = ruleFor("#zentral-video-watch-queue#zentral-video-watch-queue[data-enlarged]");
  assert.ok(preview && card, "both rules exist");
  assert.match(preview, /visibility:\s*visible\s*!important/);
  assert.match(card, /visibility:\s*visible\s*!important/);
});

test("OW-155: the rule does not try to undo display:none, which no descendant can", () => {
  // What the rule must NOT claim. `display:none` removes the subtree; the only cure is leaving it, and that is the
  // adoption path in `queueBigAdopt` (see `tests/video-big-adopt-popover.test.cjs`). A `display:block !important` here
  // would look like a fix and change nothing, so its absence is pinned.
  const body = ruleFor("#zentral-video-watch-queue#zentral-video-watch-queue[data-enlarged]");
  assert.ok(!/^\s*display:/m.test(body) || /display:\s*flex/.test(body),
    "the rule may lay the card out as a flex column, but it must not pretend to fix display:none on an ancestor");
});

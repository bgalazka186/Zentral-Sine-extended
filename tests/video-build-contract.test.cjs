"use strict";
/* THE PARENT AND THE HELPERS MUST BE THE SAME BUILD.
 *
 * The owner's round-10 paste: `requestedRenderer: "auto"`, `methods.actor: "working (content
 * replied)"`, `methods.native: "Error: helper-version: Stale helper; restart the browser"`,
 * and fifteen `Error: disabled: Experimental Video Bridge disabled in settings` lines from the
 * actor. The clone was fine; the FINGERPRINTS were not. `BUILD` in the preview module was
 * bumped in round 9 ("…12-02-26-window-and-twitch") while the two content helpers still said
 * "…10-04-25-regression-fix", and the parent refuses a helper whose build differs:
 *
 *   controllers/ZentralVideoRendering.js  ready.build !== deps.BUILD → "Stale helper"
 *   same file                            result.build !== deps.BUILD → "did not confirm startup"
 *   controllers/ZentralVideoDiagnostics.js sourceProbe.build !== deps.BUILD
 *
 * No restart can fix that, which is why restarting changed nothing -- and every test read only
 * ONE of the three strings, so nothing noticed. This is the same "each half tested alone"
 * failure as the `mute=1` bug: the three files are one contract and are checked as one here.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const files = {
  parent: "additional/video/ZentralVideoPreview.uc.js",
  actor: "additional/video/content/ZentralVideoActor.sys.mjs",
  frame: "additional/video/content/ZentralVideoFrame.js",
};
const read = (key) => fs.readFileSync(path.join(root, files[key]), "utf8");
const text = Object.fromEntries(Object.keys(files).map((key) => [key, read(key)]));

// The two names each file must declare. The parent calls its build `BUILD`; both helpers call
// theirs `EXPERIMENT_BUILD`, which is the name the actor's replies carry.
function pick(source, names, key) {
  for (const name of names) {
    const match = new RegExp("(?:const|let|var)\\s+" + name + "\\s*=\\s*[\"']([^\"']+)[\"']").exec(source);
    if (match) return match[1];
  }
  assert.fail("no " + names.join(" / ") + " constant in " + files[key]);
}
const build = {
  parent: pick(text.parent, ["BUILD"], "parent"),
  actor: pick(text.actor, ["EXPERIMENT_BUILD"], "actor"),
  frame: pick(text.frame, ["EXPERIMENT_BUILD"], "frame"),
};
const helperId = {
  parent: pick(text.parent, ["EXPERIMENT_HELPER_ID"], "parent"),
  actor: pick(text.actor, ["EXPERIMENT_HELPER_ID"], "actor"),
  frame: pick(text.frame, ["EXPERIMENT_HELPER_ID"], "frame"),
};

let passed = 0;
const ok = (name) => { passed++; console.log("ok -", name); };

// ---- 1. one build string, three files -------------------------------------------------
{
  const values = Object.values(build);
  assert.equal(new Set(values).size, 1,
    "the parent and the two helpers must report the SAME build, or every clone is refused as " +
    "a stale helper (no restart helps):\n  " +
    Object.entries(files).map(([key, file]) => key + " (" + file + ") = " + build[key]).join("\n  "));
  ok("the preview module and both content helpers are the same build (" + build.parent + ")");
}

// ---- 2. one helper id ------------------------------------------------------------------
{
  const values = Object.values(helperId);
  assert.equal(new Set(values).size, 1,
    "the helper id is compared the same way the build is:\n  " +
    Object.entries(files).map(([key, file]) => key + " (" + file + ") = " + helperId[key]).join("\n  "));
  ok("the helper id is the same in all three files");
}

// ---- 3. the comparison that enforces it still exists ------------------------------------
{
  const rendering = fs.readFileSync(path.join(root, "additional/video/controllers/ZentralVideoRendering.js"), "utf8");
  assert.match(rendering, /ready\.build !== deps\.BUILD \|\|/,
    "the refusal must stay: the guard is real, it was the strings that drifted");
  assert.match(rendering, /result\.build !== deps\.BUILD/, "and the attachment check too");
  const diagnostics = fs.readFileSync(path.join(root, "additional/video/controllers/ZentralVideoDiagnostics.js"), "utf8");
  assert.match(diagnostics, /sourceProbe\.build !== deps\.BUILD/, "and the source probe");
  // A mismatch must NAME both values: "Stale helper; restart the browser" sent the owner
  // restarting a browser that could never fix it.
  assert.match(rendering, /helper-version: Stale helper \(parent " \+/,
    "the refusal prints which build asked and which one answered");
  assert.match(rendering, /did not confirm startup \(parent " \+/,
    "and so does the attachment failure");
  ok("the guard stays, and it now says which two builds disagreed");
}

// ---- 4. the actor keeps answering Ready with both fingerprints -------------------------
{
  assert.match(text.actor, /if \(message\.name === "Ready"\)\s*\n\s*return \{\s*\n\s*build: EXPERIMENT_BUILD,\s*\n\s*helperId: EXPERIMENT_HELPER_ID,/,
    "Ready is what the parent compares against; it must carry both values");
  ok("the actor's Ready reply carries the build and the helper id");
}

console.log("\nvideo-build-contract (" + passed + " passed)");

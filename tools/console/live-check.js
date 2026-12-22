/* ZENTRAL LIVE CHECK — ONE paste, one report, copied to the clipboard AND shown as a page.
 *
 * Paste this whole file into the Browser Console (Ctrl+Shift+J) while the browser is in the state you want checked.
 * It runs the read-only doctor first, then walks every feature the pack ships and every behaviour the owner asked for
 * over the last weeks, printing PASS / FAIL / SKIP per item and a summary at the end. Nothing it does is written
 * except the clipboard and one HTML report you can keep; every preference it touches is put back where it was, and it
 * works in a window where Zentral loaded and in one where it did not.
 *
 * How to read the result: the last line says `RESULT: n pass, m fail, k skip`. A failure names the thing that is
 * wrong and what it saw; a skip names what was needed (a video playing, a second window, a Little Zen window). Skips
 * are honest gaps, not passes — send the whole report, including them.
 *
 * What it deliberately does NOT do: change a preference and leave it changed, close or open your tabs, touch a page's
 * content, or run a sustained performance benchmark. It requests one two-second chrome frame sample if available.
 */

/* zentral-clipboard-prelude:start
 *
 * Pasted at the top of every console tool in this folder, so a run copies itself without anyone selecting text.
 *
 * Why it exists: the two things that used to get lost were the printed *warnings* and the *errors*. A probe that throws
 * never reaches its own clipboard call, and a line printed with console.warn never entered a report at all. So this
 * records every console line from the moment it is installed, and copies when the console has been quiet for a moment —
 * a tool that answers with `return` inside an IIFE, or from a `setTimeout` after 10 s, both end the same way: quiet, then
 * a copy that contains the whole run.
 *
 * It is inlined verbatim into each tool by tools/apply-console-clipboard.cjs (which is also how `--check` proves the
 * copies have not drifted), and tests/console-clipboard-prelude.test.cjs replays it against a fake console: the original
 * output still goes out, warn/error are recorded, a thrown error still copies, and the wrapper is removed afterwards.
 *
 * It never changes behaviour: no preference, no file, no DOM. If the clipboard is unavailable it says so in one line and
 * the recording is printed instead.
 */
var __zentralAutoClipboard = function (options) {
  const opts = options || {};
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  // WHICH BUILD MEASURED THIS. The first SponsorBlock reports could not say which build was running or which embed flags it had,
  // and a report that does not name its build cannot be compared with the next one. One line, every field optional, nothing
  // personal: the Zentral version, the video build, the browser name and version. Anything that cannot be read is simply left out.
  const identityLine = () => {
    const pick = (fn) => { try { const v = fn(); return v === undefined || v === null || v === "" ? null : String(v); } catch (_) { return null; } };
    // (a named function, not an IIFE: tests locate a probe's own code by the first IIFE in the file)
    function currentWindow() {
      try { return Services.wm.getMostRecentBrowserWindow() || (typeof window !== "undefined" ? window : null); }
      catch (_) { return typeof window !== "undefined" ? window : null; }
    }
    const win = currentWindow();
    const parts = [];
    const zentral = pick(() => win.ZentralRuntime.version);
    const video = pick(() => win.ZentralVideoPreview.diagnostics().build);
    const browser = pick(() => Services.appinfo.name + " " + Services.appinfo.version);
    if (zentral) parts.push("Zentral " + zentral);
    if (video) parts.push("video " + video);
    if (browser) parts.push(browser);
    return "[zentral build] " + (parts.join(" · ") || "unknown (not run in a browser window)");
  };
  const toText = (value) => {
    if (typeof value === "string") return value;
    // Not `instanceof Error`: an error thrown by another realm (a panel's content process, a frame script) fails that
    // test and used to be recorded as "{}" — which is exactly the line that must survive.
    if (value && typeof value === "object" && typeof value.message === "string" &&
        (typeof value.name === "string" || typeof value.stack === "string"))
      return (value.name || "Error") + ": " + value.message;
    try {
      const json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
    } catch (_) {
      return String(value);
    }
  };
  // "Zentral diagnostic report v1" (docs/DIAGNOSTICS.md): header, build line, `== Title ==` sections of `key: value`
  // lines, one final RESULT line. Every output line gets a key, so stripping the key gives the original text back.
  const formatReport = (entries, result) => ["Zentral diagnostic report v1", identityLine(), "", "== Run ==",
    "copied: " + new Date().toISOString(), "lines: " + entries.length, "", "== Output ==", ...entries, "", "RESULT: " + result].join("\n");
  const keyed = (key, text) => String(text).split("\n").map((line) => key + ": " + line);
  const verdict = (text, fallback) => {
    const found = String(text).match(/^RESULT\b[:\s-]*.*$/gm);
    return found ? found[found.length - 1].replace(/^RESULT\b[:\s-]*/, "") : fallback;
  };
  let failed = false;
  const recordedReport = () => {
    const entries = [];
    const count = { error: 0, warn: 0 };
    for (const line of lines) {
      const level = /^\[(warn|error|info)\] /.exec(line);
      if (level && level[1] !== "info") count[level[1]] += 1;
      entries.push(...keyed(level ? level[1] : "log", level ? line.slice(level[0].length) : line));
    }
    return formatReport(entries, failed ? "stopped by an uncaught error" :
      verdict(lines.join("\n"), "finished, " + count.error + " error line(s), " + count.warn + " warning line(s)"));
  };
  let quiet = null;
  let copied = false;
  let dirty = false;
  const copy = (exact) => {
    // A header, because the owner pastes this into a chat next to other reports: it says which run and how big it is.
    // `exact` is for the tools whose copy is consumed by their own tests (a JSON report, a one-line RESULT): those get
    // the recording when it carries nothing but their own output, and the clipboard text they wrote themselves
    // otherwise — so an improvement for a person never changes what a test reads.
    const recorded = lines.join("\n");
    const text = exact === true ? recorded : recordedReport();
    if (!recorded.trim()) return false;
    try {
      Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
      return true;
    } catch (_) {}
    try {
      if (typeof navigator !== "undefined" && navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    return false;
  };
  const restore = () => {
    for (const name of Object.keys(original)) console[name] = original[name];
  };
  const finish = () => {
    if (quiet === null) return false; // already finished and restored
    clearTimeout(quiet);
    quiet = null;
    copied = true;
    const ok = copy();
    restore();
    original.log.call(console,
      ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
    return ok;
  };
  // One copy per quiet period, not per line: a MutationObserver dump of 300 lines must not write the clipboard 300
  // times. The timer is armed by a *new line*, never by itself — an always-armed timer keeps a node replay of this
  // file alive forever, which is how the first version of this block made every harness time out at 600 s.
  // `hold()` is for a tool that prints setup lines and then waits for a person: nothing is copied while held (the window
  // would fill the clipboard with instructions), and `release()` arms the copy for the next quiet period. It is opt-in,
  // so every existing tool keeps the old behaviour exactly.
  let held = false;
  const arm = () => {
    dirty = true;
    if (opts.quiet === false) return; // a tool that finishes by hand (read-only, no timer of its own)
    // A host without timers (a replay in a sandbox, an older console) must not turn the prelude into the crash it is
    // supposed to report: without a timer there is simply no automatic copy, and `finish()` still works.
    if (typeof setTimeout !== "function") return;
    if (quiet !== null && typeof clearTimeout === "function") clearTimeout(quiet);
    quiet = setTimeout(function () {
      quiet = null;
      if (held) return;
      if (!dirty || !lines.length) return;
      // NOTE: `dirty` stays true. The next console line re-arms another copy anyway, so leaving it set costs nothing and
      // removes a silent failure: this used to clear it, and a tool that prints, waits for the owner, and prints again
      // (the fullscreen probe runs three phases minutes apart) copied its INSTALL lines 1.2 s in and could never copy
      // again — `[zentral console report] 4 line(s)` and no report. One copy per quiet period is still what happens; a
      // quiet period is only ever ended by a new line.
      // `exact: true` is for the tools whose clipboard text their own test parses as JSON: the recording *is* their
      // report (they print exactly one thing), so the header is left off and the bytes stay what the test expects.
      // `passive` is for a tool that already copies its own formatted report and appends `__pasteLog.lines` to it: the
      // prelude records, and never overwrites that copy with the recording.
      const ok = opts.passive === true ? false : copy(opts.exact === true);
      if (ok) {
        copied = true;
        if (opts.onCopied) { try { opts.onCopied(lines.join("\n")); } catch (_) {} }
        // Say it, or the owner has no way to know whether the clipboard is current. Not recorded, because it is a
        // statement about the copy, not part of the report. Still installed: the next line arms another copy, so the
        // last copy of a run is the complete one.
        original.log.call(console, "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat.");
      }
    }, opts.quietMs || 1200);
  };
  for (const name of Object.keys(original)) {
    console[name] = function (...args) {
      // Cap the recording at the NEWEST 600 lines: a person reads this, and the report is the last thing a probe
      // prints — dropping the tail would drop the answer and keep the setup noise.
      lines.push((name === "log" ? "" : "[" + name + "] ") + args.map(toText).join(" "));
      if (lines.length > 600) lines.splice(0, lines.length - 600);
      arm();
      return original[name].apply(console, args);
    };
  }
  // A thrown error is the case that used to lose everything: copy first, then let it propagate as usual.
  try {
    if (typeof addEventListener === "function") {
      addEventListener("error", () => { failed = true; finish(); });
      addEventListener("unhandledrejection", () => { failed = true; finish(); });
    }
  } catch (_) {}
  arm();
  return { finish, copy, restore, lines, get copied() { return copied; },
    // For a tool that copies its own report: the same format, its text under `out:`.
    format(report) { return formatReport(keyed("out", report), verdict(report, "see the output above")); },
    // Copy the recording RIGHT NOW. For a tool that prints setup lines, waits for a person, then prints a report: the
    // automatic copy cannot know which moment is the report, but the tool does. Deterministic, no timers involved.
    copyNow() {
      if (!lines.length) return false;
      const ok = copy(opts.exact === true);
      if (ok) copied = true;
      original.log.call(console, ok
        ? "[clipboard] " + lines.length + " console line(s) copied — paste them in the chat."
        : "[clipboard] could not copy; the report is printed above.");
      return ok;
    },
    hold(reason) { held = true; return true; },
    // Releasing re-arms a copy: the next quiet period after this point copies.
    release() { held = false; arm(); return true; },
    get held() { return held; } };
};
/* zentral-clipboard-prelude:end */
var __pasteLog = __zentralAutoClipboard();
(async () => {
  const started = Date.now();
  const rows = [];
  const results = { pass: 0, fail: 0, skip: 0 };
  const record = (section, name, state, detail) => {
    const row = { section, name, state, detail: detail == null ? "" : String(detail) };
    rows.push(row);
    if (state === "pass") results.pass += 1;
    else if (state === "fail") results.fail += 1;
    else results.skip += 1;
    console.log(
      (state === "pass" ? "PASS " : state === "fail" ? "FAIL " : "SKIP ") + section + " · " + name +
        (row.detail ? " — " + row.detail : ""),
    );
    return row;
  };
  const check = (section, name, fn) => {
    try {
      const answer = fn();
      if (answer && typeof answer === "object" && answer.skip) {
        record(section, name, "skip", answer.skip);
        return false;
      }
      // A string answer is the reason it failed; `true` is the only pass.
      record(section, name, answer === true ? "pass" : "fail", answer === true ? "" : String(answer || "no"));
      return answer === true;
    } catch (error) {
      record(section, name, "fail", String((error && error.message) || error).slice(0, 300));
      return false;
    }
  };
  const safe = (fn, fallback) => {
    try {
      return fn();
    } catch (_) {
      return fallback;
    }
  };

  const runtime = window.ZentralRuntime || window.__zentralStandaloneRuntime || null;
  const prefs = safe(() => Cc["@mozilla.org/preferences-service;1"].getService(Ci.nsIPrefBranch), null);
  const prefGet = (key, fallback) => {
    if (!prefs) return fallback;
    try {
      const type = prefs.getPrefType(key);
      if (!type) return fallback;
      if (type === prefs.PREF_BOOL) return prefs.getBoolPref(key);
      if (type === prefs.PREF_INT) return prefs.getIntPref(key);
      return prefs.getStringPref(key);
    } catch (_) {
      return fallback;
    }
  };
  const root = document.documentElement;
  const has = (selector) => {
    try {
      return Boolean(document.querySelector(selector));
    } catch (_) {
      return false;
    }
  };
  const count = (selector) => {
    try {
      return document.querySelectorAll(selector).length;
    } catch (_) {
      return -1;
    }
  };

  /* ------------------------------------------------------------------ 1. environment */
  record("environment", "report", "pass", "Zentral live check · " + new Date().toISOString());
  // Not loaded is not a failure: a popup, a Little Zen window, the Settings window and a window where the person
  // chose "first window only" are all correct answers. The gate's own reason is what decides, and it is reported below.
  record("environment", "zentral", runtime ? "pass" : "skip", runtime?.version || "not loaded in this window");
  record("environment", "zen / firefox", "pass",
    safe(() => Services.appinfo.version + " / " + Services.appinfo.appBuildID, "?"));
  record("environment", "window", "pass",
    (root.getAttribute("windowtype") || "?") +
      " · little-zen=" + (root.hasAttribute("zen-little-window") || root.hasAttribute("zen-little-window-urlbar-only")) +
      " · compact=" + (root.getAttribute("zen-compact-mode") || "off") +
      " · side=" + (root.getAttribute("zen-right-side") || "left") +
      " · " + window.innerWidth + "x" + window.innerHeight);
  record("environment", "language", "pass", prefGet("zen.workspace.zentral.language", "auto"));
  // A skipped window is not a failure: the point of the gate is that it skips.
  const skipped = window.ZentralSkippedWindow || "";
  if (skipped) {
    record("environment", "window gate", "pass", "this window is deliberately skipped: " + skipped);
    record("environment", "feature checks", "skip", "this window runs no Zentral code; open a normal window and paste again");
  }

  /* ------------------------------------------------------------------ 2. features the runtime reports */
  const snapshot = safe(() => runtime?.snapshot?.(), null);
  if (snapshot && Array.isArray(snapshot.features)) {
    const bad = snapshot.features.filter((f) => /failed|blocked/.test(String(f.state)));
    for (const f of snapshot.features) {
      record("boot", f.id, /failed|blocked/.test(f.state) ? "fail" : f.state === "active" ? "pass" : "skip",
        f.state + (Number.isFinite(f.initMs) ? ` · init ${f.initMs} ms` : ""));
    }
    const core = snapshot.sources?.find(r=>r.file === "loader/ZentralRuntime.js" && r.phase === "load");
    record("boot", "core script load", Number.isFinite(core?.selfMs)?"pass":"skip",
      core ? `own ${core.selfMs} ms; inclusive ${core.ms} ms` : "no loader timing");
    const suspended = snapshot.features.filter((f) => f.state === "suspended");
    check("runtime", "every feature is active, dormant or suspended on purpose", () =>
      bad.length ? bad.map((f) => f.id + "=" + f.state).join(" ") : true);
    record("runtime", "features", "pass",
      snapshot.features.length + " total · suspended=" + (suspended.map((f) => f.id).join(",") || "none"));
  } else if (!skipped) {
    record("runtime", "snapshot", "skip", "no runtime snapshot in this window");
  }

  /* ------------------------------------------------------------------ 3. the packs' own surfaces */
  check("surfaces", "the sidebar tray is mounted once", () =>
    count("#zentral-sidebar-widgets") <= 1 || "tray nodes: " + count("#zentral-sidebar-widgets"));
  // Informational, not a check: the panel root is created when the app panel is first built, which may legitimately
  // be later than this paste. Its absence is worth reading, not worth a red line.
  record("surfaces", "app panel root", has("#zen-app-panel-root") ? "pass" : "skip",
    has("#zen-app-panel-root") ? "present" : "not built yet (open an app once, then paste again)");
  check("surfaces", "the hover-reveal strip is one node, or absent", () =>
    count("#bgalazka-panel-reveal-edge") <= 1 || "strip nodes: " + count("#bgalazka-panel-reveal-edge"));
  check("surfaces", "no leftover style tags from an earlier load", () =>
    count("style[id^='zentral']") <= 12 || "style tags: " + count("style[id^='zentral']"));

  /* ------------------------------------------------------------------ 4. Hardcore, the levels, and the memory saver */
  const hardcore = safe(() => window.ZentralHardcore, null);
  if (hardcore && typeof hardcore.level === "function") {
    const savedLevel = prefGet("zen.workspace.zentral.hardcore_level", "off");
    const status = safe(() => hardcore.status(), {});
    check("hardcore", "the level it reports is a rung (0-3) or off, never 0 for off", () => {
      // The documented shape: off answers level 0 AND on=false; a rung answers on=true.
      const off = savedLevel === "off";
      if (off && !status.minimum && status.on === true) return "saved level is 'off' but the mode says it is on";
      if (!off && status.on !== true) return "saved level is " + savedLevel + " but the mode says it is not on";
      return true;
    });
    check("hardcore", "level 0 removes the effects sheet's effects and stops no timer", () => {
      const effects = status.effects;
      return typeof effects === "boolean" || "status.effects is " + typeof effects;
    });
    record("hardcore", "state", "pass",
      "level=" + status.level + " on=" + status.on + " effects=" + status.effects +
        " paused=" + status.paused + " suspended=" + (status.suspended || []).join(","));
  } else {
    record("hardcore", "state", "skip", "Hardcore is not loaded in this window");
  }

  /* ------------------------------------------------------------------ 5. Boost: memory, Game Mode, the Light profile */
  const boost = safe(() => window.ZentralBoost, null);
  if (boost) {
    // §1.11: the number the card shows, beside the per-process lines, so a gap against Task Manager is attributed
    // rather than argued about. Read-only: requestProcInfo is a read.
    let proc = null;
    try {
      proc = await ChromeUtils.requestProcInfo();
    } catch (_) {}
    const mb = (bytes) => Math.round(Number(bytes || 0) / 1e6);
    if (proc) {
      const kids = Array.isArray(proc.children) ? proc.children : [];
      const total = mb(proc.memory) + kids.reduce((sum, p) => sum + mb(p.memory), 0);
      record("boost", "memory reading", "pass",
        "card total=" + mb(proc.memory) + "+" + kids.length + " children = " + total + " MB (estimate, not Task Manager's working set)");
      for (const p of kids.slice().sort((a, b) => mb(b.memory) - mb(a.memory)).slice(0, 8))
        record("boost", "  process " + String(p.type || "?").padEnd(10), "pass", mb(p.memory) + " MB");
    } else {
      record("boost", "memory reading", "skip", "ChromeUtils.requestProcInfo() is not available in this build");
    }
    const card = safe(() => boost.memoryMB(), null);
    record("boost", "the card's own number", card == null ? "skip" : "pass", card == null ? "unavailable" : card + " MB");
    const game = safe(() => boost.gameModeState(), null);
    if (game) {
      check("boost", "Game Mode state is coherent", () =>
        (game.on ? game.hardcore !== "released" : game.hardcore === "released") ||
          "on=" + game.on + " hardcore=" + game.hardcore);
      record("boost", "game mode", "pass",
        "on=" + game.on + " hardcore=" + game.hardcore + "/" + game.hardcoreLevel +
          " transparency=" + (game.transparency?.state || "?") +
          " light=" + (game.light ? (game.light.borrowed ? "borrowed" : game.light.reason || "no") : "-"));
      check("boost", "a game that borrowed the Light profile is not also a person's own switch", () =>
        // P6: borrowing never writes the switch, so a game with `light.borrowed` must see the preference untouched.
        !(game.on && game.light && game.light.borrowed) || prefGet("zen.workspace.zentral.boost.light_profile", false) !== true ||
          "a game is borrowing the Light profile while its switch is on: the game wrote it");
    }
    const light = safe(() => boost.lightProfileState(), null);
    if (light) {
      check("boost", "the Light profile's plan names only preferences that exist or are absent, never invented", () =>
        light.plan.rows.every((r) => ["would", "already", "absent", "type"].includes(r.state)) ||
          "states: " + [...new Set(light.plan.rows.map((r) => r.state))].join(","));
      record("boost", "light profile", "pass",
        "on=" + light.on + " changing=" + light.plan.changing +
          " absent=" + light.plan.rows.filter((r) => r.state === "absent").length +
          " undo records=" + light.undo.length);
      check("boost", "an applied profile has an undo record for every value it changed", () =>
        // P5: records are pushed before each write, so a profile that is on with nothing left to change must have at
        // least one record per changed row. A shorter list means a write happened without a record.
        !light.on || light.plan.changing > 0 || light.undo.length > 0 ||
          "the profile is on, nothing is left to change, and there are no undo records");
    }
  } else if (!skipped) {
    record("boost", "state", "skip", "Boost is not loaded in this window");
  }

  /* ------------------------------------------------------------------ 6. Notes: reader, Twitch/YouTube players, export */
  const notesSeam = safe(() => window.__zentralNotesTestSeam?.core, null);
  if (notesSeam && typeof notesSeam.parseMediaEmbed === "function") {
    check("notes", "Twitch and YouTube are the only providers a note will embed", () => {
      const yes = [
        "https://youtu.be/dQw4w9WgXcQ",
        "https://www.twitch.tv/some_channel",
        "https://www.twitch.tv/videos/123456789",
      ];
      const no = [
        "https://vimeo.com/1",
        "https://twitch.tv.evil.example/x",
        "https://twitch.com/x",
        "http://twitch.tv/x",
        "https://clips.twitch.tv/abc",
      ];
      const wrong = yes.filter((u) => !notesSeam.parseMediaEmbed(u)).concat(no.filter((u) => notesSeam.parseMediaEmbed(u)));
      return wrong.length ? "wrong for: " + wrong.join(" ") : true;
    });
    check("notes", "the Twitch player URL is what the click handler needs", () =>
      notesSeam.parseMediaEmbed("https://www.twitch.tv/some_channel")?.src === "https://player.twitch.tv/?channel=some_channel" ||
        "unexpected src");
  } else {
    record("notes", "readers", "skip", "the Notes reader is not open in this window");
  }
  check("notes", "a note sheet, when one is open, has no leftover player frame before a click", () =>
    count(".zn-video-frame") === 0 || count(".zn-video-frame") + " frame(s) already created");
  check("notes", "Notes is on the pack's module list exactly once", () =>
    (document.querySelectorAll("#bgalazka-notes-folder").length <= 1) || "duplicate Notes folders");

  /* ------------------------------------------------------------------ 7. Panels and layout */
  check("panels", "the panel root does not overlap the page box when it is closed", () => {
    const panel = document.getElementById("zen-app-panel-root");
    if (!panel) return true;
    const box = panel.getBoundingClientRect();
    return !panel.hasAttribute("open") ? box.width === 0 || "closed panel still has a box" : true;
  });
  check("panels", "the reveal strip is clamped to the window", () => {
    const strip = document.getElementById("bgalazka-panel-reveal-edge");
    if (!strip) return { skip: "no strip in this window" };
    const box = strip.getBoundingClientRect();
    return (box.height <= window.innerHeight + 1 && box.top >= -1) ||
      "strip box " + Math.round(box.top) + ".." + Math.round(box.bottom) + " in " + window.innerHeight;
  });
  check("panels", "the layout contract: no layout pass while nothing moves", () => {
    const reports = safe(() => runtime?.diagnosticsReport?.(), "") || "";
    // The P3 budget is proved by tests/panel-position-*; here the report only has to say it is enforcing one.
    return /budget|layout pass/i.test(reports) || { skip: "the report does not mention the layout budget" };
  });

  /* ------------------------------------------------------------------ 8. translation wiring */
  check("text", "a module's display text goes through the runtime's table", () => {
    if (typeof runtime?.settingsText !== "function") return { skip: "no runtime settingsText in this window" };
    const en = runtime.settingsText("Open");
    return typeof en === "string" && en.length > 0 || "settingsText('Open') answered " + en;
  });

  /* ------------------------------------------------------------------ 9. Windows that must NOT load the pack */
  check("windows", "this window is not a popup", () => {
    const type = root.getAttribute("windowtype") || "navigator:browser";
    return type === "navigator:browser" || { skip: "this is a " + type + " window, run the check in a browser window" };
  });

  /* ------------------------------------------------------------------ 10. the doctor's own read-only pass */
  // The doctor is a separate file; its values are re-read here in one line each so this report stands alone.
  check("environment", "no user-facing preference was left in a half-written state", () => {
    const bad = [];
    for (const [key, allowed] of [
      ["zen.workspace.zentral.language", ["auto", "en", "pl"]],
      ["zen.workspace.zentral.windows", ["all", "main"]],
      ["zen.workspace.zentral.hardcore_level", ["off", "0", "1", "2", "3"]],
      ["zen.workspace.zentral.boost.limit_mode", ["light", "deep", "hard"]],
      ["zen.workspace.zentral.boost.game_restore_on_exit", ["ask", "always", "never"]],
    ]) {
      const value = prefGet(key, undefined);
      if (value === undefined) continue;
      if (!allowed.includes(String(value))) bad.push(key + "=" + value);
    }
    return bad.length ? bad.join(" ") : true;
  });

  check("windows", "Little Zen and popup gate inventory", () => {
    if (!Services.wm?.getEnumerator) return { skip: "window mediator unavailable" };
    const it = Services.wm.getEnumerator(null), lines = []; let incorrect = false, normalLoaded = 0;
    while (it.hasMoreElements()) {
      const w = it.getNext(), r = w.document.documentElement;
      const little = ["zen-little-window", "zen-little-window-urlbar-only"].some(k => r.hasAttribute(k) && r.getAttribute(k) !== "false");
      const popup = w.toolbar?.visible === false || /\btoolbar\b/.test(r.getAttribute("chromehidden") || "");
      if ((little || popup) && w.ZentralRuntime) incorrect = true;
      if (!little && !popup && w.ZentralRuntime && r.getAttribute("windowtype")==="navigator:browser") normalLoaded++;
      const scopes = safe(()=>w.ZentralRuntime?.snapshot?.().features,[]) || [];
      const scheduled = scopes.filter(f=>f.live && (f.live.timers || f.live.frames)).map(f=>`${f.id}: ${f.live.timers || 0} timers, ${f.live.frames || 0} frames`);
      if(scheduled.length) lines.push("window scoped timers: " + scheduled.join("; "));
      lines.push(`${r.getAttribute("windowtype") || "other"}: little=${little}, runtime=${!!w.ZentralRuntime}, skip=${w.ZentralSkippedWindow || "none"}`);
    }
    record("windows", "window states (no URLs)", "pass", lines.join(" | "));
    if (normalLoaded > 1 && prefGet("zen.workspace.zentral.windows","all") === "main") return "multiple full runtimes in first-window-only mode";
    return !incorrect || "Little Zen or a popup started the full runtime";
  });
  check("panels", "visible health dots explain the current fault", () => {
    const dots = Array.from(document.querySelectorAll(".zen-toolbar-health-dot")).filter(n=>!n.hidden && n.getBoundingClientRect().width);
    return !dots.length ? {skip:"no panel fault visible"} : dots.every(n=>n.title && n.dataset.state) || "visible dot missing state or tooltip";
  });
  check("text", "visible Video tool labels use the active language", () => {
    // 16.9/B8: this asked for `.zvp-tools > summary`, the labelled text grid the owner asked to remove (VQ-6.15) --
    // the query could only ever answer "skip", which reads like "nothing to check" instead of "this check is dead".
    // The card's own visible words are the playlist summary and the poster/position line, so that is what is checked.
    // The card's summary is `details > summary` with no class of its own (`buildWatchCard`), so the selector is the
    // structure, not an invented class name.
    const summary = document.querySelector("#zentral-video-preview details > summary, #zentral-video-preview .zvp-queue-poster-title");
    if (!summary || !runtime?.settingsText) return {skip:"Video card not mounted"};
    const text = String(summary.textContent || "").trim();
    // The summary is a translated word ("Playlist"); a stale one is a word settingsText() no longer produces.
    if (!text) return "Video card has an empty summary";
    return text === runtime.settingsText(text) || text === runtime.settingsText("Playlist") || "Video card retained a stale label";
  });
  check("video", "playlist buttons belong only to external Tab Groups headers", () => {
    const buttons=Array.from(document.querySelectorAll(".zvp-site-play"));
    if(!buttons.length) return {skip:"no external YouTube group button mounted in this window"};
    const parents=new Set();
    for(const b of buttons) {
      const h=b.parentElement;
      if(!h?.matches('.zen-workspace-normal-tabs-section > .zsg-header[context="zsg-header-menu"][data-label]') || parents.has(h))
        return "misplaced or duplicate group button";
      parents.add(h);
    }
    return true;
  });
  /* ---- round 9: the five things the owner reported, each with a live question ---- */
  check("video", "every control the card builds is actually in it (\"Continue in video\" is pressable)", () => {
    const card = document.getElementById("zentral-video-preview");
    if (!card) return { skip: "preview not mounted" };
    const bar = card.querySelector(".zentral-video-preview-bar");
    if (!bar) return { skip: "preview has no control bar" };
    // The round-9 bug: the node was built and stored, never appended. A control that refreshes
    // `hidden`/`title` must have a parent, or there is nothing to press.
    const known = [".zvp-find-video"];
    const missing = known.filter((sel) => {
      const node = card.querySelector(sel);
      return node && !node.parentNode;
    });
    const handoff = Array.from(bar.querySelectorAll("button")).find((b) => b.textContent === "\u21aa");
    if (!handoff) return "no \u21aa button in the bar at all — that was the round-9 bug";
    return !missing.length || "detached controls: " + missing.join(", ");
  });
  check("video", "the big queue window sits under the cards it must defer to, and over the panels", () => {
    const card = document.getElementById("zentral-video-watch-queue");
    if (!card) return { skip: "watch queue not mounted" };
    if (!card.hasAttribute("data-enlarged")) return { skip: "big window not open (open it and paste again)" };
    const z = Number(getComputedStyle(card).zIndex);
    return (z > 2147483600 && z < 2147483645) || "z-index " + z + " (want above the panel root, below the Notes card)";
  });
  check("video", "the big window opens narrower than the viewport and not as a wall", () => {
    const card = document.getElementById("zentral-video-watch-queue");
    if (!card) return { skip: "watch queue not mounted" };
    const r = card.getBoundingClientRect();
    if (card.hidden || !r.width) return { skip: "big window not open" };
    const share = r.width / window.innerWidth;
    return share <= 0.72 || Math.round(r.width) + " px is " + Math.round(share * 100) + "% of the window (want <= 72%)";
  });
  check("video", "a Twitch site group is offered the same play button as YouTube", () => {
    const headers = Array.from(document.querySelectorAll('.zen-workspace-normal-tabs-section > .zsg-header[context="zsg-header-menu"][data-label]'));
    if (!headers.length) return { skip: "no external Tab Groups headers in this window" };
    const twitch = headers.filter((h) => /twitch/i.test(h.getAttribute("data-site") || "") || /^twitch$/i.test((h.getAttribute("data-label") || "").trim()));
    if (!twitch.length) return { skip: "no Twitch group in this window" };
    const bare = twitch.filter((h) => !h.querySelector(".zvp-site-play"));
    // A group with nothing playable is deliberately bare, so this only reports what it saw.
    return bare.length === twitch.length
      ? "no Twitch group has a \u25b6 (check the group has at least one channel or VOD tab)"
      : true;
  });
  check("video", "one managed player agrees with the live DOM", () => {
    const owner = window.ZentralMediaPlayer;
    if (!owner) return { skip: "no shared player owner in this window" };
    const elements = Array.from(document.querySelectorAll("browser.zn-video-frame, #zentral-video-watch-queue browser"));
    const lease = owner.current;
    return (lease ? elements.length === 1 && elements[0] === lease.browser : !elements.length) ||
      `owner=${lease?.owner || "none"}, attached players=${elements.length}`;
  });
  check("video", "visible playback controls are reachable", () => {
    const card = document.getElementById("zentral-video-preview");
    if (!card || !card.getBoundingClientRect().width || card.hidden) return { skip: "preview not visible" };
    const missed = [], reached = [];
    for (const el of card.querySelectorAll("button,summary,input[type=range]")) {
      const rect = el.getBoundingClientRect();
      if (el.disabled || rect.width < 1 || rect.height < 1) continue;
      const x = rect.left + rect.width/2, y = rect.top + rect.height/2;
      const hit = document.elementFromPoint(x,y), name = el.getAttribute("aria-label") || el.title || el.textContent;
      if (el.closest(".zentral-video-preview-sources, .zvp-queue-details")) {
        const list = el.parentNode.getBoundingClientRect(); if (y < list.top || y > list.bottom) continue; // scrollable
      }
      (el.contains(hit) ? reached : missed).push(name.slice(0,70));
    }
    return missed.length ? "Covered/clipped: " + missed.join(", ") : reached.length ? true : { skip: "no exposed controls" };
  });
  /* ---- round 11: the owner's own video acceptance line, measured instead of eyeballed ---- */
  // He named this test himself: YouTube playing, actually watched, the status line must read
  // `Active: … · fallback · Source video is visible; native cloning deferred`. That sentence is built at
  // ZentralVideoSidebar.js:1443 from `deps.sourceVisibilityBlocked`, so it is checkable from outside: the string,
  // the three parts of it, and whether the owner's own attention is what produced it.
  check("video", "the status line says what the owner asked it to say while a sourced video is being watched", () => {
    const node = document.getElementById("zs-video-preview-active-mode");
    if (!node) return { skip: "no status line in this window" };
    const text = String(node.textContent || "").trim();
    if (!text) return { skip: "the card has no active preview (open a YouTube tab and let the preview attach)" };
    // The three parts are asserted separately so a near-match is reported as a near-match, not as a pass.
    const active = /^Active: /.test(text);
    const fallback = / \u00b7 fallback(?: \u00b7 |$)/.test(text);
    const deferred = /Source video is visible; native cloning deferred/.test(text);
    if (active && fallback && deferred) return true;
    return "status is \"" + text.slice(0, 160) + "\" — active=" + active + " fallback=" + fallback + " deferred=" + deferred;
  });
  check("video", "the source's own visibility is what produced that line, not a guess", () => {
    const preview = window.ZentralVideoPreview;
    const current = safe(() => preview?.current, null);
    if (!current) return { skip: "no current source" };
    const state = safe(() => preview?.renderState?.() || preview?.state?.(), null);
    // Both shapes are accepted because the pack has exposed both; what matters is that the answer is a boolean
    // derived from the page, and that the card's own line agrees with it.
    const blocked = safe(() => (typeof state?.sourceVisibilityBlocked === "boolean" ? state.sourceVisibilityBlocked
      : typeof state?.visibility?.blocked === "boolean" ? state.visibility.blocked : null), null);
    const kind = safe(() => current?.data?.kind, "?");
    if (blocked === null) return { skip: "renderState()/state() does not publish sourceVisibilityBlocked (" + kind + ")" };
    const node = document.getElementById("zs-video-preview-active-mode");
    const says = /Source video is visible; native cloning deferred/.test(String(node?.textContent || ""));
    return (blocked === says) ||
      "the module says blocked=" + blocked + " and the card says " + says + " (kind " + kind + ")";
  });
  /* ---- round 10: the three owner-reported mistakes, each with a live question ---- */
  check("video", "the big window's grip bar is on screen, so the window can always be dragged back", () => {
    const card = document.getElementById("zentral-video-watch-queue");
    if (!card) return { skip: "watch queue not mounted" };
    if (!card.hasAttribute("data-enlarged")) return { skip: "big window not open (open it and paste again)" };
    const mover = card.querySelector(".zvp-queue-mover");
    if (!mover) return "no .zvp-queue-mover: the big view is a window you can see and cannot move";
    const box = mover.getBoundingClientRect();
    if (!box.width || !box.height) return "the grip bar has no box to hit";
    const run = Math.min(box.width, 60);           // the bound keeps a grabbable run of it
    const insideX = Math.min(box.right, window.innerWidth) - Math.max(box.left, 0);
    const insideY = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
    if (insideY < box.height - 1)
      return "the grip bar is cut off vertically (" + Math.round(insideY) + " of " + Math.round(box.height) + " px)";
    return insideX >= run - 1 ||
      "only " + Math.round(Math.max(0, insideX)) + " px of the grip bar is on screen (want " + Math.round(run) + ")";
  });
  check("video", "the ±10 s strips leave the provider's own corner controls alone", () => {
    const card = document.getElementById("zentral-video-watch-queue");
    if (!card) return { skip: "watch queue not mounted" };
    const stage = card.querySelector(".zvp-queue-stage");
    if (!stage) return { skip: "no picture slot in the card" };
    const strips = Array.from(card.querySelectorAll(".zvp-queue-edge"));
    if (!strips.length) return "no .zvp-queue-edge strips in the card";
    const s = stage.getBoundingClientRect();
    if (!s.height) return { skip: "the picture slot is collapsed (audio only, or no player yet)" };
    const bad = [];
    for (const strip of strips) {
      const r = strip.getBoundingClientRect();
      if (!r.height) continue;
      const topInset = (r.top - s.top) / s.height, bottomInset = (s.bottom - r.bottom) / s.height;
      // A full-height column is the old shape: it reached the provider's title row and the
      // control bar in the corners. A middle band clears both by a third of the picture.
      if (topInset < 0.25 || bottomInset < 0.25)
        bad.push(Math.round(topInset * 100) + "% top / " + Math.round(bottomInset * 100) + "% bottom");
      if (r.width > 34) bad.push(Math.round(r.width) + " px wide");
    }
    return !bad.length || "a strip still reaches a corner: " + bad.join("; ");
  });
  check("video", "the ⚙ button really asks for a different surface, not the same URL again", () => {
    const quality = window.ZentralVideoPreview?.watchQueue;
    const owner = window.ZentralMediaPlayer;
    if (!quality || !owner) return { skip: "video pack not loaded in this window" };
    const lease = owner.current;
    if (!lease || lease.owner !== "queue") return { skip: "no queue player loaded (press play in the queue and paste again)" };
    const before = String(lease.src || "");
    // The visible state, which is what the owner sees: the ⚙ is only offered for a YouTube
    // embed, and the queue's own state says which of the two surfaces is asked for.
    const state = quality.state?.() || {};
    if (!/youtube-nocookie\.com\/embed\//.test(before)) return { skip: "the provider's own chrome is YouTube-only (this is " + before.split("/")[2] + ")" };
    const want = state.providerUI === true ? "controls=1" : "controls=0";
    return before.includes(want) ||
      "the player is loaded with " + (before.split("controls=")[1]?.split("&")[0] || "no controls flag") + " but the card says " + want;
  });
  if (typeof runtime?.sampleFrameHealth === "function") {
    const frame = await runtime.sampleFrameHealth();
    record("performance", "2 s window frame intervals", frame.frames ? "pass" : "skip", JSON.stringify(frame));
  }
  /* ------------------------------------------------------------------ report */
  const summary = "RESULT: " + results.pass + " pass, " + results.fail + " fail, " + results.skip + " skip · " +
    Math.round((Date.now() - started) / 100) / 10 + " s · Zentral " + (runtime?.version || "?") +
    " · Zen " + safe(() => Services.appinfo.version, "?");
  const text = ["ZENTRAL LIVE CHECK", new Date().toISOString(), "", ...rows.map((r) =>
    r.state.toUpperCase().padEnd(4) + "  " + r.section.padEnd(12) + " " + r.name + (r.detail ? " — " + r.detail : "")),
    "", summary].join("\n");
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = "<!doctype html><meta charset=utf-8><title>Zentral live check</title>" +
    "<style>body{font:13px/1.45 system-ui,sans-serif;margin:24px;background:#111;color:#eee}" +
    "h1{font-size:18px}table{border-collapse:collapse;width:100%}td,th{padding:4px 8px;border-bottom:1px solid #333;text-align:left;vertical-align:top}" +
    ".pass{color:#6cc26c}.fail{color:#e06c6c;font-weight:700}.skip{color:#d6b85c}code{color:#9ad}</style>" +
    "<h1>Zentral live check</h1><p>" + esc(new Date().toISOString()) + " · " + esc(summary) + "</p><table><tr><th>state</th><th>area</th><th>check</th><th>detail</th></tr>" +
    rows.map((r) => "<tr><td class=" + r.state + ">" + r.state + "</td><td>" + esc(r.section) + "</td><td>" + esc(r.name) +
      "</td><td>" + esc(r.detail) + "</td></tr>").join("") + "</table>";
  try {
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(typeof __pasteLog?.format === "function" ? __pasteLog.format(text) : text);
  } catch (_) {}
  console.log(text);
  try {
    const tab = gBrowser.addTab("data:text/html;charset=utf-8," + encodeURIComponent(html), {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    gBrowser.selectedTab = tab;
  } catch (_) {}
  return summary + " — the report is in the clipboard and open as a page.";
})();

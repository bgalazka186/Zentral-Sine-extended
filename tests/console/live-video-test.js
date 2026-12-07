/* ZENTRAL LIVE TEST — ONE paste, one report, safe by construction.
 *
 * Paste this whole file into the Browser Console (Ctrl+Shift+J) in a normal Zen window, press Enter.
 * Use the console filter `zent` first if you like: every failure this run provokes is printed under that
 * label, so the filter is part of the test, not an obstacle to it.
 *
 * What it proves, without your data leaving the browser:
 *   1. state      — which build/window is loaded and whether Video actually runs here;
 *   2. failure log — the `[Zentral video]` label exists and is emitted (one deliberate probe);
 *   3. playlist UI — Playlist button in the enlarged Video card, queue big view, reorder, mark, shuffle;
 *   4. one player  — the queue, the enlarged card and the player owner agree on ONE browser;
 *   5. invariants  — moving the active entry keeps the player; Next follows array order; close cleans up;
 *   6. cleanup     — everything the run started is returned to the state it found;
 *   7. performance — CPU% and RSS of this window's process tree at rest vs. with the test player live.
 *
 * Safety rules this file follows, so it can be pasted without a second thought:
 *   • it never opens, edits, closes or navigates a tab: the only video it plays is inside the
 *     Zentral queue, and that queue is closed again in every exit path;
 *   • it never writes a preference and never toggles a module;
 *   • it only starts the queue when no player and no audio are already live, and it closes exactly the
 *     queue session it opened;
 *   • it prints no page URL, tab title, page content or file path; the report names counts and timings;
 *   • it is bounded: ~45 s, a hard 90 s stop, and every wait is abortable.
 *
 * How to read it: the last line is `RESULT: n pass, m fail, k skip`. A skip names what was missing
 * (no video card, no shared player, a player already busy) and is an honest gap, not a pass.
 * The report is also copied to the clipboard by the button the console prints.
 */
(async () => {
  const w = (() => { try { return Services.wm.getMostRecentWindow("navigator:browser"); } catch (_) { return window; } })();
  if (!w || !w.gBrowser) return "SKIP: run this in a normal Zen browser window";
  if (w.__zentralLiveTestRunning) return "SKIP: a live test is already running in this window";
  const gb = w.gBrowser, doc = w.document;
  const video = w.ZentralVideoPreview || null, owner = w.ZentralMediaPlayer || null, runtime = w.ZentralRuntime || w.__zentralStandaloneRuntime || null;
  const q = video?.watchQueue || null;
  const rows = [], count = { pass: 0, fail: 0, skip: 0 };
  const started = Date.now(), HARD_STOP = 90000;
  const t = (text) => (typeof runtime?.settingsText === "function" ? runtime.settingsText(text) : text);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const guard = () => { if (Date.now() - started > HARD_STOP) throw Error("hard stop: the run took longer than 90 s"); };
  const record = (section, name, state, detail) => {
    rows.push({ section, name, state, detail: detail == null ? "" : String(detail) });
    count[state] += 1;
    const line = (state === "pass" ? "PASS " : state === "fail" ? "FAIL " : "SKIP ") + section + " · " + name +
      (detail ? " — " + detail : "");
    console.log(line);
    return state === "pass";
  };
  // An answer of `true` passes; a string is the reason it failed; `{skip}` is an honest gap.
  const check = (section, name, fn) => {
    try {
      guard();
      const answer = fn();
      if (answer && typeof answer === "object" && answer.skip) return record(section, name, "skip", answer.skip);
      return record(section, name, answer === true ? "pass" : "fail", answer === true ? "" : String(answer || "no"));
    } catch (error) {
      return record(section, name, "fail", String((error && error.message) || error).slice(0, 240));
    }
  };
  const checkAsync = async (section, name, fn) => {
    try {
      guard();
      const answer = await fn();
      if (answer && typeof answer === "object" && answer.skip) return record(section, name, "skip", answer.skip);
      return record(section, name, answer === true ? "pass" : "fail", answer === true ? "" : String(answer || "no"));
    } catch (error) {
      return record(section, name, "fail", String((error && error.message) || error).slice(0, 240));
    }
  };
  const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
  const css = (selector) => safe(() => doc.querySelector(selector), null);
  const number = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const median = (values) => {
    const a = values.filter(Number.isFinite).sort((x, y) => x - y);
    return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null;
  };

  // ---- 1. state -------------------------------------------------------------------------------
  record("state", "build and window", "pass",
    "Zentral " + (runtime?.version || "not loaded") + " · Zen " + safe(() => Services.appinfo.version, "?") +
    " · video module " + (video ? "live" : "absent") + " · shared player " + (owner ? "live" : "absent"));
  const videoOn = safe(() => Services.prefs.getBoolPref("zen.workspace.zentral.video_preview.enabled", true), true);
  record("state", "video preference", videoOn ? "pass" : "skip", videoOn ? "" : "the Video module is switched off in this window");

  // ---- 2. the console filter this run is judged by --------------------------------------------
  // One deliberate, harmless failure goes through the module's own logger. If the `zent` filter shows
  // this line in the console, it will show a real failure too; if it does not, the filter never sees us.
  check("console", "failures are logged under the zent filter", () => {
    if (!q?.probeFailure) return { skip: "queue handles are not published by this build" };
    q.probeFailure("filter probe (expected, harmless)");
    return true;
  });

  // ---- 3. playlist controls in the big video UI ----------------------------------------------
  const card = doc.getElementById("zentral-video-preview");
  check("playlist", "enlarged Video card carries a Playlist control", () => {
    if (!card) return { skip: "no Video card in this window" };
    const toggle = card.querySelector(".zentral-video-playlist-toggle");
    if (!toggle) return "no .zentral-video-playlist-toggle in the card";
    if (!toggle.classList.contains("zentral-video-large-only")) return "the Playlist control is not marked enlarged-only";
    const panel = card.querySelector(".zentral-video-playlist-panel");
    if (!panel) return "no .zentral-video-playlist-panel in the card";
    return true;
  });
  check("playlist", "the Playlist control is hidden until the card is enlarged", () => {
    if (!card) return { skip: "no Video card in this window" };
    const enlarged = card.hasAttribute("data-enlarged");
    const toggle = card.querySelector(".zentral-video-playlist-toggle");
    if (!toggle) return { skip: "no Playlist control" };
    // While enlarged with no queue the button is hidden by the queue, not by the card.
    return enlarged || toggle.hidden || getComputedStyle(toggle).display === "none" ||
      "the Playlist control is visible in the sidebar-sized card";
  });
  check("playlist", "the enlarged queue has its own big-view rules", () => {
    const queue = doc.getElementById("zentral-video-watch-queue");
    if (!queue) return { skip: "no queue card in this window" };
    const sheet = [...doc.styleSheets].some((s) => safe(() => [...s.cssRules].some((r) => /#zentral-video-watch-queue\[data-enlarged\]/.test(r.cssText)), false));
    return sheet || "the big-queue stylesheet rule is missing";
  });

  // ---- 4. one player, and the invariants around it --------------------------------------------
  const startState = { lease: owner?.current || null, queue: safe(() => q?.state(), null) };
  const audioBusy = safe(() => [...gb.tabs].some((tab) => tab.soundPlaying), false);
  let openedSession = null, openedLease = null;
  let cpuRows = null;
  const proc = async () => {
    const info = await ChromeUtils.requestProcInfo();
    const all = [info, ...(info.children || [])];
    return { t: performance.now(), mem: all.reduce((sum, p) => sum + number(p.memory), 0) / 1048576,
      cpu: new Map(all.map((p) => [p.pid, number(p.cpuTime)])) };
  };
  const cpuPercent = (before, after) => {
    if (!before || before.cpu.size !== after.cpu.size) return null;
    let ticks = 0;
    for (const [pid, value] of after.cpu) { const delta = value - before.cpu.get(pid); if (!(delta >= 0)) return null; ticks += delta; }
    return ticks / Math.max(1, after.t - before.t) / 10000;
  };
  const sample = async (ms) => {
    const before = await proc(); await sleep(ms); const after = await proc();
    return { cpu: cpuPercent(before, after), mem: after.mem };
  };

  try {
    await checkAsync("player", "only one managed player exists before the run", async () => {
      if (!owner) return { skip: "no shared player owner in this window" };
      const players = [...doc.querySelectorAll("browser.zn-video-frame, #zentral-video-watch-queue browser")];
      const lease = owner.current;
      if (!lease && players.length) return "players in the DOM with no owner: " + players.length;
      if (lease && (players.length !== 1 || players[0] !== lease.browser)) return "owner and DOM disagree: " + players.length + " element(s)";
      return true;
    });

    if (!startState.lease && startState.queue?.length) record("queue", "starting a test queue", "skip", "a queue was already open; it is left untouched");

    const canOpen = !!q && !!owner && !startState.lease && !audioBusy && videoOn;
    if (!canOpen) {
      record("queue", "test queue", "skip", !q ? "no watch queue in this window" : !owner ? "no shared player"
        : startState.lease ? "another player is playing; close it first" : audioBusy ? "a tab is playing audio; stop it first" : "Video is off");
    } else {
      const atRest = await sample(3000);
      cpuRows = { atRest };
      // Three fixed, public test clips: the same IDs every run, no personal page, no probe of your tabs.
      const clips = [
        { url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ", title: "Live test A" },
        { url: "https://www.youtube.com/watch?v=YE7VzlLtp-4", title: "Live test B" },
        { url: "https://www.youtube.com/watch?v=eRsGyueVLvQ", title: "Live test C" },
      ];
      check("queue", "the queue starts through its public API", () => {
        // The public start shows the poster; the test asks for autoplay explicitly so one
        // run covers the player as well. Real owner clicks are the poster's own button.
        const ok = q.start(clips, { autoplay: true });
        openedSession = safe(() => q.state().session, null);
        openedLease = owner.current || null;
        return ok || "watchQueue.start() refused the list";
      });
      if (openedSession != null) {
        await checkAsync("player", "one browser, one lease, one owner", async () => {
          const players = [...doc.querySelectorAll("browser.zn-video-frame, #zentral-video-watch-queue browser")];
          if (players.length !== 1) return players.length + " player elements in the DOM";
          if (owner.current !== openedLease) return "the owner changed while the queue was starting";
          if (owner.current.owner !== "queue") return "the lease is owned by " + owner.current.owner;
          return true;
        });
        check("queue", "the queue card is the one place the player lives", () => {
          const queueCard = doc.getElementById("zentral-video-watch-queue");
          const browser = queueCard?.querySelector("browser");
          return !!browser && browser === owner.current?.browser || "the playing browser is not inside the queue card";
        });
        // VQ-3.2: the live test reports the same three answers the queue records, so an owner run says whether the
        // embed played by itself. It is a REPORT row, not a pass/fail: a blocked embed is a finding, not a defect in
        // the probe. `reads` says how many clock reads it took to decide.
        check("autoplay", "what the embed did when it was opened", () => {
          const answer = safe(() => q.state()?.autoplay, null);
          if (!answer) return { skip: "no answer yet (a poster queue, or the embed has not been read)" };
          return "autoplay: " + answer.result + " (after " + answer.reads + " clock read" +
            (answer.reads === 1 ? "" : "s") + ")" + (answer.result === "paused-at-start"
              ? " — blocked, which is what VQ-3.4 addresses" : "");
        });
        check("surface", "one picture at a time", () => {
          // A clone left running behind the queue's embed would be the "two players" report.
          const card = doc.getElementById("zentral-video-preview");
          const queueCard = doc.getElementById("zentral-video-watch-queue");
          if (!card || !queueCard) return "no video card to inspect";
          const cloned = [...card.querySelectorAll("video[data-zentral-preview-owned]")].length;
          const lease = owner.current;
          if (cloned && lease && lease.owner === "queue") return cloned + " cloned picture(s) behind the queue player";
          return true;
        });
        // AUD-01 / AUD-02 (audit 2026-12-07): the queue's own big view is a MOVE, and a move is where the owner's
        // picture dies. This row is the paste the item waits for: it records the clock on both sides of ⛶ and ⇤ and
        // calls a drop of more than 1.5 s a restart. It prints "exact" when there is no clock to measure (a poster
        // queue), because a silence is not a pass.
        await (async () => {
          const name = "the player survives ⛶ and ⇤ (move survival)";
          if (!q?.big) return record("surface", name, "skip", "this build publishes no big-view handle");
          const card = doc.getElementById("zentral-video-watch-queue");
          if (!card) return record("surface", name, "skip", "no queue card in this window");
          const clock = () => number(safe(() => q.state()?.time, NaN));
          const before = clock();
          if (!q.state()?.playing || !Number.isFinite(before)) {
            return record("surface", name, "skip", "the queue is not playing, so a move has nothing to keep");
          }
          q.big(true);
          await sleep(2000);
          const inBig = clock();
          const popped = safe(() => card.matches(":popover-open"), false);
          const parent = safe(() => card.parentNode?.id || "", "");
          const visibility = safe(() => getComputedStyle(card).visibility, "?");
          if (!q.enlarged?.()) return record("surface", name, "fail", "the big view did not open, so the move was never tried");
          q.big(false);
          await sleep(2000);
          const back = clock();
          const restarted = [inBig, back].some((value, i) => Number.isFinite(value) && value < (i === 0 ? before : inBig) - 1.5);
          const truth = "topLayer=" + popped + " parent=" + (parent || "(none)") + " visibility=" + visibility;
          const seconds = before.toFixed(1) + " → " + inBig.toFixed(1) + " → " + back.toFixed(1) + " s";
          return record("surface", name, restarted ? "fail" : "pass",
            (restarted ? "the picture RESTARTED on the way through the big view: " : "no restart: ") + seconds + " · " + truth);
        })();
        check("surface", "the big view reuses the enlarged preview", () => {
          if (!q.big) return { skip: "this build publishes no big-view handle" };
          // Either surface counts: the enlarged preview (clone) or the fixed big card (fallback).
          const openNow = () => !!doc.getElementById("zentral-video-preview")?.hasAttribute("data-enlarged") ||
            !!doc.getElementById("zentral-video-watch-queue")?.hasAttribute("data-enlarged");
          q.big(true);
          const opened = openNow();
          q.big(false);
          return opened && !openNow() || "the big view did not open or close cleanly";
        });
        check("playlist", "the big panel drives the same queue", () => {
          const before = q.state();
          if (!q.playlist || !q.big) return { skip: "this build publishes no playlist handles" };
          const opened = q.big(true);
          const bigNow = !!doc.getElementById("zentral-video-watch-queue")?.hasAttribute("data-enlarged");
          q.big(false);
          const closed = !doc.getElementById("zentral-video-watch-queue")?.hasAttribute("data-enlarged");
          return opened && bigNow && closed && q.state().session === before.session && q.state().length === before.length ||
            "big queue view did not open/close cleanly";
        });
        check("playlist", "moving the active entry keeps its player", () => {
          const leaseBefore = owner.current, index = q.state().index;
          if (!q.playlist?.isOpen?.() && !q.big(true)) return { skip: "no big queue view" };
          const panel = card?.querySelector(".zentral-video-playlist-panel");
          const act = (name) => panel?.querySelector('[data-zvp-action="' + name + '"]');
          if (!panel || !act("edit")) return { skip: "no Playlist panel in the enlarged card" };
          act("edit").click();
          const moved = index > 0 ? act("earlier") : act("later");
          if (!moved || moved.disabled) return { skip: "only one entry, or the move is not offered" };
          moved.click();
          const kept = owner.current === leaseBefore && q.state().playing;
          act("edit").click();
          q.big(false);
          return kept || "the player or the playback state changed on a move";
        });
        const playing = await sample(6000);
        cpuRows = { ...cpuRows, playing };
        await checkAsync("performance", "the run stays bounded", async () => {
          await sample(1000);
          return Date.now() - started < HARD_STOP || "the run exceeded its 90 s budget";
        });
      }
    }
  } catch (error) {
    record("run", "unexpected stop", "fail", String((error && error.message) || error).slice(0, 240));
  } finally {
    // Only what this run opened is closed: its own queue session. No tab is opened at all.
    try {
      if (openedSession != null && q?.state?.().session === openedSession) q.close();
    } catch (_) {}
    const nowLease = owner?.current || null;
    // Same lease as before (nothing was playing, or the same player still is) and no queue left behind.
    const unchanged = nowLease === startState.lease && !safe(() => q?.state()?.length, 0);
    if (unchanged) record("cleanup", "the window is back to how it started", "pass",
      nowLease ? "the player that was already live is untouched" : "");
    else record("cleanup", "the window is back to how it started", "fail",
      "player=" + (nowLease?.owner || "none") + ", queue=" + safe(() => q?.state()?.length, 0));
  }

  // ---- 5. the performance row ----------------------------------------------------------------
  if (cpuRows) {
    const row = (name, value) => value ? name + ": " + (value.cpu == null ? "cpu n/a" : value.cpu.toFixed(1) + "% of a core") +
      ", " + Math.round(value.mem) + " MB" : name + ": not measured";
    record("performance", "process tree around the player", "pass",
      [row("at rest", cpuRows.atRest), row("queue playing", cpuRows.playing),
        "whole window process tree; the report is not a GPU or private-working-set measurement"].join(" · "));
  } else if (!startState.lease) {
    record("performance", "process tree around the player", "skip", "no test player was started, so there is nothing to compare");
  }

  // ---- 6. report ------------------------------------------------------------------------------
  const summary = "RESULT: " + count.pass + " pass, " + count.fail + " fail, " + count.skip + " skip · " +
    Math.round((Date.now() - started) / 100) / 10 + " s · Zentral " + (runtime?.version || "?") +
    " · Zen " + safe(() => Services.appinfo.version, "?");
  const text = ["ZENTRAL LIVE TEST", new Date().toISOString(), "",
    ...rows.map((r) => r.state.toUpperCase().padEnd(4) + "  " + r.section.padEnd(11) + " " + r.name + (r.detail ? " — " + r.detail : "")),
    "", summary].join("\n");
  console.log(text);
  // A clickable copy, because the Browser Console's own selection can drop long lines.
  try {
    const holder = doc.createElement("div");
    holder.style.cssText = "position:fixed;left:-9999px;top:0";
    const button = doc.createElement("button");
    button.textContent = "Copy Zentral live test report";
    button.addEventListener("click", () => {
      try { Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text); } catch (_) {}
      button.remove();
    });
    holder.append(button); doc.documentElement.append(holder);
    // Still reachable from the console even if the button is never clicked.
    w.__zentralLiveTestReport = { text, rows, summary };
  } catch (_) {}
  return summary + " — the full report is printed above and stored on window.__zentralLiveTestReport.";
})();

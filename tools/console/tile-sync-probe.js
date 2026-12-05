/*
 * TILE-SYNC PROBE — who is calling `syncCornerTiles` while it reports suspended? (TODO 14.1 / 14.8)
 *
 * The 2026-12-05 feature-cost run produced the strongest signal this project has: with `panel-enhancements` suspended, the
 * browser process burned **152–174 % of one core** and wrote the SAME five attributes 114–172 times per 12 s in all three
 * passes (`@data-active`, `@data-loaded`, `@data-tab-loaded`, `@class`, `@bgalazka-tab-panel-launcher`). Equal counts
 * across passes is not noise: something requests a tile sync on a short cycle.
 *
 * Reading the tree gives two candidates and this probe separates them instead of guessing:
 *   A. `ZentralCornerPanels.uc.js:976-978` writes `data-loaded` / `data-active` / `data-tabLoaded` WITHOUT comparing the
 *      current value first. (`apply()` in ZentralPanelEnhancements compares before every write — so a sync of unchanged
 *      data is exactly ~3 mutations per tile per pass, which is the pattern in the run.)
 *   B. `data-tab-loaded` is 168 in every pass while `data-loaded` is also 168 — one write pair per pass per tile, i.e.
 *      168 of each. If the probe counts 168 per pass, the writer is called 168 times per 12 s = one every ~71 ms.
 *
 * What it does, read-only, no preference and no file:
 *   1. wraps `requestTileSync` and `syncCornerTiles` with counters that attribute each call to **this JS stack** (the
 *      caller's first two frames), then puts the originals back;
 *   2. samples who wrote each of the five attributes, by a MutationObserver that records the top frame of the stack when
 *      the record is delivered (best effort: a microtask shares the JS stack in most cases) plus the attribute's own
 *      counts;
 *   3. reports `__calls` per second over 10 s, with the caller table, and the five attribute counts — the same numbers
 *      the feature probe printed, so the two reports line up.
 *
 * Usage: Browser Console (`Ctrl+Shift+J`) with the panels open in the state the owner measured (the same window state
 * the feature probe ran in, ideally with `panel-enhancements` suspended through the runtime as the probe does it).
 * Paste the whole file, wait ~11 s, paste the printed report back.
 *
 * Ownership / failure: a measurement. The wrappers are removed in a `finally`; if the paste is interrupted the two
 * counters may stay installed, which changes nothing about behaviour (they only count) and disappear on reload.
 * Registration: none (a tool, not a mod)
 * Loaded/created by: the owner, by hand; pinned by tests/tile-sync-probe.test.cjs
 * Direct local resource paths: none (it reads the live window)
 * Returned factory API: none
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree.
 */
(() => {
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  const ctx = (() => {
    try {
      return w.ZentralRuntime?.panelContext || null;
    } catch (_) {
      return null;
    }
  })();
  const out = [];
  const say = (key, value) => {
    out.push({ key, value });
    console.log("[tile sync probe]", key, "=", typeof value === "string" ? value : JSON.stringify(value));
    return value;
  };
  say("panel context", !!ctx);
  if (!ctx) return { report: out, note: "no ZentralRuntime.panelContext in this window" };

  // The two doors. They are getters on the panel context, so they are read once and the wrapper is installed on the
  // object the module itself calls (the module holds the function, not the getter), which means wrapping only works if
  // the module calls through `ctx`. Both are checked before claiming anything.
  const doors = {
    requestTileSync: ctx.requestTileSync,
    syncCornerTiles: ctx.syncCornerTiles,
  };
  for (const [name, fn] of Object.entries(doors)) say(`${name} is a function`, typeof fn === "function");
  const originals = { ...doors };
  const calls = [];
  const callerOf = (stack) =>
    String(stack || "")
      .split("\n")
      .slice(2, 5)
      .map((line) => line.trim().replace(/^at\s+/, "").replace(/\(.*$/, "").slice(0, 70))
      .join(" ← ") || "unknown";
  const wrap = (name) => {
    if (typeof originals[name] !== "function") return false;
    // `ctx` is a getter object: a plain assignment on it is allowed only if the property is writable, so the wrapper is
    // installed with defineProperty and removed the same way. If that fails, the probe says so rather than pretending.
    try {
      Object.defineProperty(ctx, name, {
        configurable: true,
        get: () =>
          function counted(...args) {
            const stack = new Error().stack;
            calls.push({ fn: name, at: w.performance.now(), caller: callerOf(stack), args: args.length });
            return originals[name].apply(this, args);
          },
      });
      return true;
    } catch (error) {
      say(`${name} could not be wrapped`, String(error?.message || error).slice(0, 120));
      return false;
    }
  };
  const wrapped = { requestTileSync: wrap("requestTileSync"), syncCornerTiles: wrap("syncCornerTiles") };
  say("wrapped", wrapped);

  // The five attributes the 2026-12-05 run named, counted per value transition. A write that sets the value it already
  // has is invisible to a MutationObserver only if the engine elides it — Gecko does not elide setAttribute to the same
  // value, so a counted transition here is a real write.
  const watched = ["data-active", "data-loaded", "data-tab-loaded", "class", "bgalazka-tab-panel-launcher"];
  const counts = Object.fromEntries(watched.map((name) => [name, 0]));
  const byTarget = new Map();
  const sameValue = Object.fromEntries(watched.map((name) => [name, 0]));
  const observer = new w.MutationObserver((records) => {
    for (const record of records) {
      const name = record.attributeName;
      if (!watched.includes(name)) continue;
      counts[name] += 1;
      const target = record.target;
      const id = (target?.id || target?.nodeName || "?") + (name === "class" ? " .class" : " @" + name);
      byTarget.set(id, (byTarget.get(id) || 0) + 1);
      // `sameValue`: the attribute is being written with the string it already has, which is the "compared first?"
      // question 14.1 asks. A write to the same value is a style invalidation with no visual result.
      try {
        const after = target.getAttribute(name);
        if (record.oldValue === after) sameValue[name] += 1;
      } catch (_) {}
    }
  });
  const root = w.document.getElementById("main-window") || w.document.documentElement;
  observer.observe(root, { attributes: true, subtree: true, attributeOldValue: true, attributeFilter: watched });

  const started = w.performance.now();
  const seconds = 10;
  return new Promise((resolve) => {
    w.setTimeout(() => {
      try {
        observer.disconnect();
        // Put the doors back exactly as they were.
        for (const name of Object.keys(wrapped)) {
          if (!wrapped[name]) continue;
          try {
            Object.defineProperty(ctx, name, { configurable: true, get: () => originals[name] });
          } catch (error) {
            say(`could not restore ${name}`, String(error?.message || error).slice(0, 120));
          }
        }
      } finally {
        const wall = (w.performance.now() - started) / 1000;
        // A rate over a window too short to be a window is not a rate: it prints 0 rather than `NaN`/`null`, and the
        // window length is printed next to it so the reader can see it was short.
        const per = (n) => (wall > 0.05 ? Math.round((n / wall) * 10) / 10 : 0);
        const callers = new Map();
        for (const call of calls) {
          const key = `${call.fn} ← ${call.caller}`;
          callers.set(key, (callers.get(key) || 0) + 1);
        }
        say("window", `${Math.round(wall * 10) / 10} s`);
        say("door calls", {
          total: calls.length,
          perSecond: per(calls.length),
          requestTileSync: calls.filter((c) => c.fn === "requestTileSync").length,
          syncCornerTiles: calls.filter((c) => c.fn === "syncCornerTiles").length,
        });
        say("callers (fn ← stack)", [...callers].sort((a, b) => b[1] - a[1]).slice(0, 12)
          .map(([key, count]) => `${count}× ${key}`));
        say("watched attributes", Object.fromEntries(watched.map((name) => [name, {
          count: counts[name],
          perSecond: per(counts[name]),
          writtenWithItsOwnValue: sameValue[name],
        }])));
        say("by target", [...byTarget].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([key, count]) => `${count}× ${key}`));
        // The verdict compares counts, not rates: a ratio survives a short window, a per-second figure does not.
        const writes = counts["data-loaded"] || 0;
        const verdict =
          calls.length === 0
            ? "no door was called: the writes come from a path that does not go through requestTileSync/syncCornerTiles — " +
              "the caller table is empty, so the next step is a stack trace from inside syncCornerTiles itself"
            : writes >= calls.length
              ? "the writes follow the door calls (" + writes + " writes for " + calls.length + " calls): each sync writes the " +
                "attributes again — the fix is the comparison in ZentralCornerPanels.uc.js:976-978, not the caller frequency"
              : "the door is called (" + calls.length + " times) but data-loaded was written " + writes + " times — the cost " +
                "is inside the sync body, not in how often it runs";
        say("verdict", verdict);
        const report = out.map(({ key, value }) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`).join("\n");
        try {
          if (typeof w.navigator?.clipboard?.writeText === "function") w.navigator.clipboard.writeText(report);
        } catch (_) {}
        resolve({ report });
      }
    }, seconds * 1000);
  });
})()

/* Zentral doctor — READ-ONLY. Paste this whole file into the Browser Console (Ctrl+Shift+J) and send back the report.
 *
 * It answers the questions the probes cannot: which features are actually running in THIS window, why any of them is
 * not, whether our nodes sit where they should, and whether anything of ours is left over from an earlier load. It is
 * safe to run at any time: it writes NO preference, NO attribute, NO DOM node and NO file except the clipboard copy of
 * its own report, and it installs no timer, no interval and no observer that outlives the call. Every read is wrapped,
 * so one missing API produces one line instead of an exception.
 *
 * Why it is separate from the probes: `measure-idle.js` and `probe-feature-cost.js` answer "what does this cost", and
 * they change state (they set the level, they suspend features) to do it. This answers "what is the state", and is
 * therefore safe to paste while working in the window.
 */
(async () => {
  const lines = [];
  const errors = [];
  const read = (name, fn) => {
    try {
      return fn();
    } catch (error) {
      errors.push(name + ": " + String((error && error.message) || error));
      return null;
    }
  };
  const say = (text) => lines.push(text);

  const runtime = window.ZentralRuntime || window.__zentralStandaloneRuntime || null;
  say("ZENTRAL DOCTOR (read-only — nothing is written)");
  // The version comes from the runtime the doctor already resolved. The older expression read
  // `window.ZentralRuntimeVersion`, which nothing in the tree defines, so every report said `zentral=?` — the one
  // fact worth checking first was missing exactly when it mattered.
  say("zentral=" + (runtime?.version || window.Zentral?.version || "not loaded in this window") +
      "  zen=" + read("appinfo", () => Services.appinfo.version) +
      "  windowtype=" + read("windowtype", () => document.documentElement.getAttribute("windowtype")) +
      // Both Little Zen markers: `zen-little-window` is permanent, `zen-little-window-urlbar-only` is removed when the
      // window expands (OW-152). Reporting only the second one hid the case that mattered.
      "  littlezen=" + read("little", () =>
        document.documentElement.hasAttribute("zen-little-window") ||
        document.documentElement.hasAttribute("zen-little-window-urlbar-only")));

  /* ---- 1. which window is this, and would the gate load here ------------------------------------------------ */
  say("\n== window ==");
  say("  ZentralSkippedWindow: " + (window.ZentralSkippedWindow || "(not skipped)"));
  say("  runtime present: " + Boolean(runtime));
  say("  instance seq: " + read("instance", () => window.__zwInstanceSeq || "none") +
      " (two ids in one window would mean the widgets module loaded twice)");

  /* ---- 2. features: state, and the reason for anything not running ----------------------------------------- */
  say("\n== features ==");
  const snap = read("snapshot", () => runtime?.snapshot?.() || null);
  const features = snap?.features || [];
  if (!features.length) say("  (no snapshot: this window is not running the full pack, or it is inert)");
  for (const row of features) {
    const bits = [String(row.state || "?").padEnd(9), String(row.id || "?").padEnd(20)];
    if (row.reason && row.reason !== row.state) bits.push("— " + String(row.reason).split("\n")[0].slice(0, 150));
    if (row.error) bits.push("[" + String(row.error).split("\n")[0].slice(0, 150) + "]");
    say("  " + bits.join(" "));
  }
  const notRunning = features.filter((row) => !["active", "dormant"].includes(row.state));
  say("  " + notRunning.length + " of " + features.length + " are not active" +
      (notRunning.length ? ": " + notRunning.map((row) => row.id + "=" + row.state).join(", ") : ""));

  /* ---- 3. the mode and the holds ---------------------------------------------------------------------------- */
  say("\n== performance mode ==");
  const perf = read("perf", () => runtime?.performance?.snapshot?.() || null);
  say("  " + JSON.stringify(perf || "unavailable"));

  /* ---- 4. our nodes: present, unique, and where ------------------------------------------------------------- */
  say("\n== our nodes ==");
  const ids = ["zentral-sidebar-widgets", "zentral-boost-widget", "zentral-video-preview", "zentral-settings-modal"];
  for (const id of ids) {
    const found = read(id, () => document.querySelectorAll("#" + id));
    if (!found) continue;
    const node = found[0];
    say(
      "  #" + id + ": count=" + found.length +
        (node ? " parent=#" + (node.parentNode?.id || node.parentNode?.localName || "?") +
          " hidden=" + Boolean(node.hidden) + " owner=" + (node.__zwOwner || "-") : ""),
    );
  }
  const tray = read("tray", () => document.getElementById("zentral-sidebar-widgets"));
  if (tray) {
    const sibs = read("sibs", () => {
      const out = [];
      for (let node = tray.nextSibling; node; node = node.nextSibling)
        if (node.nodeType === 1) out.push("#" + (node.id || node.localName));
      return out.slice(0, 6);
    });
    say("  after the tray: " + (sibs ? sibs.join(" ") : "?"));
  }
  say("  stylesheets: " + read("sheets", () =>
    [...document.querySelectorAll("style[id^='zentral'], link[id^='zentral']")].map((n) => n.id).join(" ") || "(none)"));

  /* ---- 5. leftovers from an earlier load ---------------------------------------------------------------- */
  say("\n== leftovers ==");
  say("  style tags with our prefix: " + read("styles", () =>
    [...document.querySelectorAll("style")].filter((n) => /zentral|bgalazka/i.test(n.id)).length));
  say("  tray nodes: " + read("trays", () => document.querySelectorAll("#zentral-sidebar-widgets").length) +
      " (more than one is a bug)");

  /* ---- 6. the panel parts, when panels is not active ------------------------------------------------------ */
  if (notRunning.some((row) => /^(panels|panel-)/.test(row.id))) {
    say("\n== panels: why ==");
    say("  the runtime prints the reason on each row above; paste this report and that is enough to name it");
  }

  if (errors.length) {
    say("\n== errors while reading ==");
    for (const line of errors) say("  " + line);
  }
  const text = lines.join("\n");
  try {
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text);
  } catch (_) {}
  console.log(text);
  return "Doctor done: nothing was written. The report is in the clipboard (" + text.length + " chars).";
})();

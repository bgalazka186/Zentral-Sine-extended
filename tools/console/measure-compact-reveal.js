// Zen compact-sidebar reveal probe. Paste into the Browser Console (Ctrl+Shift+J), press Enter, then for the next
// SECONDS seconds hover-reveal the sidebar ~10 times (move the cursor to the sidebar edge, in from outside the window,
// and away again, the way you normally use it). When time is up the report is copied to the clipboard and printed.
// Keeps the last eight numeric summaries in zen.workspace.zentral.diagnostics.reveal_history (reset to forget).
// It observes: attribute changes on a few elements, mouse positions at the window edge, and frame times. Run it
// again with a different LABEL after switching a Zentral part off, so the lag can be given an owner.
(() => {
  const LABEL = "zentral-on"; // describe this run: "zentral-on", "no-widgets", "zentral-off"...
  const SECONDS = 45;
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  try { w.__compactRevealProbe?.stop(); } catch (_) {}
  const doc = w.document, root = doc.documentElement;
  const t0 = w.performance.now();
  const now = () => w.performance.now() - t0;
  const r1 = (n) => Math.round(n * 10) / 10;
  const timeline = [];
  let dropped = 0;
  const push = (kind, detail) => { if (timeline.length < 3000) timeline.push([r1(now()), kind, detail]); else dropped++; };
  const interesting = /zen|compact|sidebar|hover|expand|show|hid|reveal|open|visible|bgalazka|zentral/i;
  const labelOf = (el) => el.id || el.localName;

  // ---- what to watch: the root, the toolbox and a few sidebar-looking elements ----
  const targets = new Set([root]);
  const toolbox = doc.getElementById("navigator-toolbox");
  if (toolbox) targets.add(toolbox);
  for (const el of doc.querySelectorAll("[id*='sidebar' i], [id^='zen-']")) { if (targets.size >= 10) break; targets.add(el); }
  const vocabulary = (el) => (el.getAttributeNames ? el.getAttributeNames().filter((n) => interesting.test(n)).map((n) => n + "=" + String(el.getAttribute(n)).slice(0, 30)) : []);
  const vocabStart = [...targets].map((el) => labelOf(el) + ": " + vocabulary(el).join(" "));

  // ---- attribute transitions (on = present and not "false") ----
  const stat = new Map();     // key -> { sets, removes, shown: [], since }
  const styleWrites = new Map();
  const onTimes = [];
  let lastActivity = -1e9;
  const mo = new w.MutationObserver((records) => {
    for (const rec of records) {
      const name = rec.attributeName, el = rec.target, label = labelOf(el);
      lastActivity = now();
      if (name === "style") { styleWrites.set(label, (styleWrites.get(label) || 0) + 1); continue; }
      if (!interesting.test(name)) continue;
      const value = el.getAttribute(name);
      const on = value !== null && value !== "false";
      const key = label + "@" + name;
      const s = stat.get(key) || { sets: 0, removes: 0, shown: [], since: null };
      if (on && s.since === null) { s.sets++; s.since = now(); onTimes.push(now()); }
      else if (!on && s.since !== null) { s.removes++; s.shown.push(now() - s.since); s.since = null; }
      stat.set(key, s);
      push("attr", key + "=" + (value === null ? "(removed)" : String(value).slice(0, 40)));
    }
  });
  for (const el of targets) mo.observe(el, { attributes: true });

  // ---- mouse: window entry / exit and touching the left/right edge ----
  const edges = [];
  let lastEdge = -1e9;
  const onMove = (e) => {
    const side = e.clientX <= 3 ? "left" : e.clientX >= w.innerWidth - 4 ? "right" : "";
    if (side && now() - lastEdge > 150) { lastEdge = now(); edges.push(now()); push("edge", side + " x=" + e.clientX); }
  };
  const onOver = (e) => { if (!e.relatedTarget) push("window", "cursor entered the window"); };
  const onOut = (e) => { if (!e.relatedTarget) push("window", "cursor left the window"); };
  w.addEventListener("mousemove", onMove, true);
  w.addEventListener("mouseover", onOver, true);
  w.addEventListener("mouseout", onOut, true);

  // ---- frames (requestAnimationFrame deltas; "active" = within 400 ms of an attribute/style change) ----
  const all = [], active = [];
  let last = null, raf = 0, stopped = false;
  const tick = (ts) => {
    if (stopped) return;
    if (last !== null) { const d = ts - last; all.push(d); if (now() - lastActivity < 400) active.push(d); }
    last = ts;
    raf = w.requestAnimationFrame(tick);
  };
  raf = w.requestAnimationFrame(tick);

  const sidebarLayout = () => {
    try {
      const m = (w.ZentralRuntime?.diagnosticsReport?.() || "").match(/== Sidebar layout ==\n([^\n]*)/);
      return m ? JSON.parse(m[1]) : null;
    } catch (_) { return null; }
  };
  const layoutBefore = sidebarLayout();

  const frameLine = (name, arr) => {
    if (!arr.length) return name + ": no frames";
    const sorted = [...arr].sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    const over = (ms) => arr.filter((d) => d > ms).length;
    return name + ": n=" + arr.length + " mean=" + r1(arr.reduce((a, b) => a + b, 0) / arr.length) + "ms p95=" + r1(pct(0.95)) +
      "ms max=" + r1(sorted[sorted.length - 1]) + "ms over16.7=" + over(16.7) + " over33=" + over(33) + " over50=" + over(50);
  };
  const prefLines = () => {
    const out = [];
    try {
      for (const n of Services.prefs.getChildList("")) {
        if (n === "zen.workspace.zentral.diagnostics.reveal_history") continue;
        if (!/^zen\.view\.(compact|sidebar)|^zen\.workspace\.zentral\..*(compact|reveal|sidebar|window_entry|hover)/i.test(n)) continue;
        const t = Services.prefs.getPrefType(n);
        let v = "?";
        try { v = t === 32 ? Services.prefs.getStringPref(n) : t === 64 ? Services.prefs.getIntPref(n) : Services.prefs.getBoolPref(n); } catch (_) {}
        out.push(n + "=" + String(v).slice(0, 40));
      }
    } catch (_) {}
    return out.sort();
  };

  const stop = () => {
    if (stopped) return null;
    stopped = true;
    mo.disconnect();
    w.cancelAnimationFrame(raf);
    w.removeEventListener("mousemove", onMove, true);
    w.removeEventListener("mouseover", onOver, true);
    w.removeEventListener("mouseout", onOut, true);
    const layoutAfter = sidebarLayout();
    const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    const lines = [];
    lines.push("COMPACT REVEAL PROBE  label=" + LABEL + "  seconds=" + r1(now() / 1000));
    lines.push("zen=" + Services.appinfo.version + "  zentral=" + (w.ZentralRuntime?.version || "none") + "  window=" + w.innerWidth + "x" + w.innerHeight);
    lines.push("", "-- prefs --", ...prefLines());
    lines.push("", "-- watched elements and their relevant attributes at start --", ...vocabStart);
    lines.push("", "-- watched elements and their relevant attributes at end --", ...[...targets].map((el) => labelOf(el) + ": " + vocabulary(el).join(" ")));
    lines.push("", "-- frames --", frameLine("all", all), frameLine("active", active));
    lines.push("", "-- attribute transitions (shown = how long the attribute stayed on) --");
    for (const [key, s] of [...stat].sort((a, b) => b[1].sets - a[1].sets)) {
      lines.push(key + "  sets=" + s.sets + " removes=" + s.removes + (s.shown.length ? " shown min/med/max=" + r1(Math.min(...s.shown)) + "/" + r1(med(s.shown)) + "/" + r1(Math.max(...s.shown)) + "ms under500ms=" + s.shown.filter((d) => d < 500).length : ""));
    }
    if (!stat.size) lines.push("(no relevant attribute changed)");
    lines.push("", "-- style writes per element --", ...([...styleWrites].map(([k, v]) => k + ": " + v)));
    lines.push("", "-- edge touches: time to the first attribute turning on --");
    for (const e of edges) { const hit = onTimes.find((t) => t >= e && t - e <= 1500); lines.push("edge at " + r1(e) + "ms -> " + (hit === undefined ? "nothing within 1.5 s" : r1(hit - e) + " ms")); }
    if (!edges.length) lines.push("(the cursor never touched the left or right edge)");
    lines.push("", "-- Zentral sidebar layout counters (before -> after) --", JSON.stringify(layoutBefore), JSON.stringify(layoutAfter));
    // Store summaries only: no attributes, URLs, pref snapshots or event timelines in profile history.
    const historyKey = "zen.workspace.zentral.diagnostics.reveal_history";
    if (all.length && now() >= SECONDS * 1000) {
      const sorted = [...all].sort((a,b) => a-b);
      const row = [LABEL.slice(0,40), Services.appinfo.version, w.innerWidth+"x"+w.innerHeight,
        edges.length, all.length, r1(sorted[Math.floor(sorted.length*.95)]), all.filter(x=>x>50).length,
        styleWrites.get(labelOf(root)) || 0];
      try {
        let previous;
        try { previous = JSON.parse(Services.prefs.getStringPref(historyKey,"[]")); } catch (_) {}
        const history = (Array.isArray(previous) ? previous.slice(-7).filter(r=>Array.isArray(r) && r.length===row.length) : []).concat([row]);
        Services.prefs.setStringPref(historyKey,JSON.stringify(history));
        lines.push("", "-- completed reveal runs (oldest first) --", "label | Zen | window | edges | frames | p95 ms | over 50 ms | root style writes",
          ...history.map(r=>r.join(" | ")));
      } catch (_) { lines.push("Reveal history unavailable; current measurement retained below."); }
    }
    lines.push("", "-- timeline (ms, kind, detail)" + (dropped ? " [" + dropped + " more dropped]" : "") + " --", ...timeline.map((t) => t.join("  ")));
    const text = lines.join("\n");
    try { Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(text); } catch (e) { console.error("clipboard failed", e); }
    console.log(text);
    console.log("[compact reveal probe] done: report copied to the clipboard (" + text.length + " chars)");
    return text;
  };
  w.__compactRevealProbe = { stop };
  w.setTimeout(stop, SECONDS * 1000);
  return "Measuring for " + SECONDS + " s (label: " + LABEL + "). Hover-reveal the sidebar ~10 times now; the report is copied when time is up.";
})()

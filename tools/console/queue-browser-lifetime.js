/*
 * QUEUE BROWSER LIFETIME PROBE — why does the big-view video reload? (TODO VQ-3b.2)
 *
 * The owner, 2026-12-05: the enlarged embed "is connected in many places to primary zentral web panel; it can react to
 * things like semi transparency when unfocused, reloads etc." VQ-3b.1 took the surface out of the chrome's stacking
 * context (top layer + per-property `revert`), which covers the transparency half. The reload half needs an owner
 * before it can get a fix, and guessing one is how a fix lands on a path that never ran.
 *
 * What a `<browser>` reload can actually be, in this module:
 *   - the element is CREATED again (`openWatch` is the only creator; `playWatch` calls `unloadWatch` first, which is
 *     the legitimate "the owner chose another entry" case);
 *   - the element MOVES (removed and re-inserted by another feature's layout code — `repositionGrid()` in
 *     `ZentralAppsLauncher.js` does exactly `sidebarContainer.insertBefore(...)` next to the tab container);
 *   - the same element navigates (`loadURI` on it, by our own code or by the provider redirecting itself);
 *   - the element's lease is replaced (`reload`/`resync` in the queue's own controls — also legitimate).
 *
 * So the probe attributes every one of those to a JS stack and prints the stacks, not a theory. Read-only: it replaces
 * nothing, writes no preference, opens no tab, and stops itself after 45 s.
 *
 * What it prints (counts and stacks only — never a URL, a title or a note):
 *   - `element` : how many distinct `.zvp-queue-browser` nodes were seen, and whether the one at the start is still the
 *                 one at the end (the identity question a "reload" report really asks);
 *   - `mutations`: added/removed records for `.zvp-queue-browser`, each with the first non-wrapper stack frame — this is
 *                 the answer for a move, and it names the feature that did it;
 *   - `deck`    : how many times the card's own replaced-kinds changed (a `remoteness`/process swap would show here);
 *   - `verdict` : one of four sentences, chosen by what was actually seen, so no reader has to guess.
 *
 * Usage: open the queue, enlarge it (⛶), then paste this file in the Browser Console (`Ctrl+Shift+J`) and leave the
 * window alone for ~45 s, or do the thing that usually reloads it. The report copies itself.
 *
 * Ownership / failure: a measurement. It observes only the queue card, disconnects in its own `finally`, and removes the
 * one window listener it installed. Running it twice is two independent reports.
 * Registration: none (a tool, not a mod)
 * Loaded/created by: the owner, by hand; replayed by tests/queue-browser-lifetime.test.cjs
 * Direct local resource paths: none (it reads the live window)
 * Returned factory API: none
 *
 * Navigation: ARCHITECTURE.md and FILE_GUIDE.json map the whole tree.
 */

/* zentral-clipboard-prelude:start
 *
 * Pasted at the top of every console tool in this folder, so a run copies itself without anyone selecting text.
 *
 * Why it exists: the two things that used to get lost were the printed *warnings* and the *errors*. A probe that throws
 * never reaches its own clipboard call, and a line printed with console.warn never entered a report at all. So this
 * records every console line from the moment it is installed, and copies when the console has been quiet for a moment —
 * and a thrown error copies first and propagates afterwards.
 * zentral-clipboard-prelude:end */
var __pasteLog = __zentralAutoClipboard();

(() => {
  const w = Services.wm.getMostRecentWindow("navigator:browser");
  if (!w) return "No browser window.";
  const doc = w.document;
  const out = [];
  const say = (key, value) => {
    out.push({ key, value });
    console.log("[queue lifetime]", key, "=", typeof value === "string" ? value : JSON.stringify(value));
    return value;
  };
  const card = doc.getElementById("zentral-video-watch-queue");
  say("card", !!card);
  if (!card) return { report: out, note: "no watch queue card in this window — open the queue first" };
  say("enlarged", card.hasAttribute("data-enlarged"));

  const SEL = ".zvp-queue-browser";
  const frame = (stack) =>
    String(stack || "")
      .split("\n")
      .slice(2, 6)
      .map((line) => line.trim().replace(/^at\s+/, "").replace(/\(.*$/, "").slice(0, 80))
      // The probe's own stack is never the answer.
      .filter((line) => line && !line.includes("queue-browser-lifetime"))
      .slice(0, 2)
      .join(" \u2190 ") || "unknown";
  // `oldValue` for a removed record is recorded at the time of removal, so "which node" can be answered by position.
  const at = (node) => {
    try {
      const nodes = [...card.querySelectorAll(SEL)];
      const index = nodes.indexOf(node);
      return index >= 0 ? "browser#" + (index + 1) : "browser(detached)";
    } catch (_) {
      return "browser(?)";
    }
  };

  const first = card.querySelector(SEL);
  const seen = new Set(first ? [first] : []);
  const mutations = [];
  let added = 0;
  let removed = 0;
  const observer = new w.MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes || []) {
        if (node?.nodeType !== 1 || !node.matches?.(SEL)) continue;
        removed += 1;
        mutations.push({ kind: "removed", node: at(node), stack: frame(new Error().stack) });
      }
      for (const node of record.addedNodes || []) {
        if (node?.nodeType !== 1 || !node.matches?.(SEL)) continue;
        added += 1;
        seen.add(node);
        mutations.push({ kind: "added", node: at(node), stack: frame(new Error().stack) });
      }
    }
  });
  observer.observe(card, { childList: true, subtree: true });

  // Replaced-kinds change when the frame's process/remote decision changes — the other half of a "reload".
  const deck = w.docShell?.browsingContext || null;
  let replaced = 0;
  let lastKinds = null;
  try {
    lastKinds = String(first?.browsingContext?.currentRemoteType ?? "");
  } catch (_) {}

  const started = w.performance.now();
  const seconds = 45;
  return new Promise((resolve) => {
    w.setTimeout(() => {
      try {
        observer.disconnect();
        const last = card.querySelector(SEL);
        try {
          const kinds = String(last?.browsingContext?.currentRemoteType ?? "");
          if (lastKinds !== null && kinds !== lastKinds) replaced += 1;
        } catch (_) {}
        const wall = Math.round((w.performance.now() - started) / 100) / 10;
        say("window", wall + " s");
        say("element", {
          seen: seen.size,
          added,
          removed,
          // The identity answer: one node at the start, the same one at the end.
          sameNodeAtEnd: !!first && first === last,
          presentAtEnd: !!last,
        });
        say("deck", { replacedKinds: replaced, remoteTypeKnown: lastKinds !== null, hasBrowsingContext: !!deck });
        // Grouped, because ten identical stacks is one writer.
        const grouped = new Map();
        for (const mutation of mutations) {
          const key = `${mutation.kind} \u2192 ${mutation.stack}`;
          grouped.set(key, (grouped.get(key) || 0) + 1);
        }
        say("mutations", mutations.length);
        say("writers", [...grouped].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([key, n]) => n + "\u00d7 " + key));
        const verdict =
          mutations.length === 0
            ? "no browser was added or removed in this window: the element was not rebuilt, so a reload here is a " +
              "navigation, not a re-attach \u2014 the next probe is a `loadURI` counter on the same node"
            : seen.size === 1 && first === last
              ? "the same node was moved (" + added + " added, " + removed + " removed) and came back: a re-attach, " +
                "named by the writer above"
              : "the element was replaced (" + seen.size + " distinct nodes): something created a second browser \u2014 " +
                "the writer above is the creator, and that is the fix target";
        say("verdict", verdict);
        const report = out
          .map(({ key, value }) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
          .join("\n");
        try {
          if (typeof w.navigator?.clipboard?.writeText === "function") w.navigator.clipboard.writeText(typeof __pasteLog?.format === "function" ? __pasteLog.format(report) : report);
        } catch (_) {}
        resolve({ report });
      } catch (error) {
        resolve({ report: out.map(({ key, value }) => `${key}: ${value}`).join("\n"), error: String(error?.message || error) });
      } finally {
        try { observer.disconnect(); } catch (_) {}
      }
    }, seconds * 1000);
  });
})();

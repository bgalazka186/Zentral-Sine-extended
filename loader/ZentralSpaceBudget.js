/* Shared space arbiter: which sidebar widgets switch to their compact version, and when.
 *
 * WHAT IT DECIDES. Every participant (a sidebar card or tile) offers two sizes, normal and
 * compact, and a mode: "off" (always normal), "always" (always compact: the owner's own switch) or "auto" (compact only
 * when the space asks for it). The arbiter takes ONE number, the space the whole stack may use, and compacts the SMALLEST
 * number of "auto" participants that makes the stack fit, taking the one that saves the most first (a fixed rank breaks
 * ties). So the same space always gives the same answer. When even everything compact does not fit, everything auto is
 * compact and the Widgets tray hides cards by its own priority, as it always did.
 *
 * THE ONE MEASUREMENT. The free space is the height of Zen's flexible spacer under the tabs (it fills exactly what the
 * tabs do not use). Every widget sits OUTSIDE the tabs host, so it shrinks that spacer; the number the arbiter plans
 * with is therefore `spacer + what the participants occupy now`, which does not change when a participant changes
 * mode. That is what keeps it from flipping back and forth. A participant is compacted at the budget and expanded
 * again only when it would not be needed even MARGIN_PX lower (a per-item hysteresis, decided from the same two plans).
 *
 * COST. Nothing is installed until some participant is in "auto" mode, and everything is removed when none is. Then it
 * is one ResizeObserver on the spacer and the tabs host (a tab opened or closed, the sidebar resized, a widget
 * changing height all resize one of them), one `zen-workspace-switched` listener, and a single-shot timer that
 * coalesces a burst into one run. A run reads one rect per participant plus the spacer, and writes only what changed. A
 * circuit breaker stops a run of changes that does not settle. No polling, no setInterval.
 *
 * The planning functions are pure and exported for the tests. */
(function installZentralSpace(targetWindow) {
  "use strict";
  if (targetWindow.__zentralSpace) return;

  const RESERVE_PX = 24;          // kept free for the tabs to grow into
  const MARGIN_PX = 12;           // hysteresis: an item expands only when it is not needed this much below the budget
  const SETTLE_MS = 80;
  const BREAKER_CHANGES = 8;
  const BREAKER_WINDOW_MS = 2000;

  // ---- pure planning --------------------------------------------------------------------------------------------
  const sizeOf = (item, compact) => Math.max(0, Math.round(Number(compact ? item.compact : item.normal) || 0));
  const savingOf = (item) => Math.max(0, sizeOf(item, false) - sizeOf(item, true));
  function order(a, b) {
    return (b.saving - a.saving) || ((a.item.rank || 0) - (b.item.rank || 0)) ||
      (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0);
  }

  /* items:  [{ id, mode: "off"|"auto"|"always", normal, compact, rank, group? }]
     poolPx: the space the whole stack may use before the reserve (free space + what the participants occupy now).
     groups: { name: { overheadPx, limit(rawAvailablePx) } } — a group (the Widgets tray) also has its own cap, applied
             after the pool is satisfied, so the cap compacts the group's cards before the tray hides any of them. */
  function solveCompact({ items, poolPx, reservePx = RESERVE_PX, fixedPx = 0, groups = {} }) {
    const budget = (Number(poolPx) || 0) - reservePx;
    const compactNow = new Map();
    const candidates = [];
    let total = Math.max(0, Number(fixedPx) || 0);
    const present = new Map();
    for (const item of items) {
      const forced = item.mode === "always";
      compactNow.set(item.id, forced);
      total += sizeOf(item, forced);
      if (item.group) present.set(item.group, (present.get(item.group) || 0) + 1);
      if (item.mode === "auto") candidates.push({ item, saving: savingOf(item) });
    }
    const overhead = {};
    for (const [name, count] of present) {
      overhead[name] = Math.max(0, Number(groups[name]?.overheadPx?.(count)) || 0);
      total += overhead[name];
    }
    candidates.sort(order);
    const chosen = new Set();
    for (const candidate of candidates) {
      if (total <= budget) break;
      if (candidate.saving <= 0) continue;
      chosen.add(candidate.item.id);
      compactNow.set(candidate.item.id, true);
      total -= candidate.saving;
    }
    let fits = total <= budget;
    for (const name of Object.keys(groups)) {
      if (!present.has(name)) continue;
      const members = items.filter((item) => item.group === name);
      let groupTotal = overhead[name] + members.reduce((sum, item) => sum + sizeOf(item, compactNow.get(item.id)), 0);
      const limit = Number(groups[name].limit?.((Number(poolPx) || 0) - (total - groupTotal)));
      if (!Number.isFinite(limit)) continue;
      for (const candidate of candidates) {
        if (groupTotal <= limit) break;
        if (candidate.item.group !== name || chosen.has(candidate.item.id) || candidate.saving <= 0) continue;
        chosen.add(candidate.item.id);
        compactNow.set(candidate.item.id, true);
        groupTotal -= candidate.saving;
        total -= candidate.saving;
      }
      if (groupTotal > limit) fits = false;
    }
    return { compact: chosen, total, budget, fits: fits && total <= budget };
  }

  /* The plan with hysteresis. `previous` is the set of auto ids that were compact. An item is compact when the budget
     needs it, and stays compact until it would not be needed even `marginPx` lower, so the result never has fewer
     compact items than the budget needs, and it is a function of (input, previous) only. */
  function planCompact(input, previous = [], marginPx = MARGIN_PX) {
    const want = solveCompact(input);
    const before = previous instanceof Set ? previous : new Set(previous);
    const loose = before.size ? solveCompact({ ...input, poolPx: (Number(input.poolPx) || 0) - marginPx }) : want;
    const compact = new Set();
    for (const item of input.items) {
      if (item.mode !== "auto") continue;
      if (want.compact.has(item.id) || (before.has(item.id) && loose.compact.has(item.id))) compact.add(item.id);
    }
    return { compact, fits: want.fits, total: want.total, budget: want.budget };
  }

  // ---- the arbiter ----------------------------------------------------------------------------------------------
  const participants = new Map();
  const groups = new Map();
  const autoNow = new Set();
  let timer = null;
  let watching = null;
  let frozenUntil = 0;
  const changeLog = [];

  const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
  const modeOf = (participant) => safe(() => participant.mode(), "off");
  const hasAuto = () => { for (const p of participants.values()) if (modeOf(p) === "auto") return true; return false; };

  function request() {
    if (timer !== null || !participants.size) return;
    const wait = Math.max(SETTLE_MS, frozenUntil - Date.now());
    timer = targetWindow.setTimeout(run, wait);
  }

  function register(participant) {
    if (!participant?.id || typeof participant.mode !== "function" || typeof participant.sizes !== "function" ||
        typeof participant.apply !== "function") return () => {};
    participants.set(participant.id, participant);
    request();
    return () => unregister(participant.id);
  }
  function unregister(id) {
    const participant = participants.get(id);
    participants.delete(id);
    if (participant && autoNow.delete(id)) safe(() => participant.apply(false));
    if (!participants.size) teardown();
    else request();
  }
  function setGroup(name, group) {
    if (group) groups.set(name, group); else groups.delete(name);
    request();
    return () => { if (groups.get(name) === group) { groups.delete(name); request(); } };
  }

  // The spacer height, or null when it cannot be told (then nothing changes).
  function activeSpacer(doc, tabsHost) {
    let list = [];
    try { list = Array.from(doc.querySelectorAll(".zen-workspace-empty-space")); } catch (_) { return null; }
    const hostRect = tabsHost?.getBoundingClientRect?.();
    let found = null;
    for (const node of list) {
      const rect = node.getBoundingClientRect?.();
      if (!rect || rect.height <= 0) continue;
      if (hostRect && (rect.right <= hostRect.left + 1 || rect.left >= hostRect.right - 1)) continue;   // another workspace
      found = node;
      break;
    }
    return found;
  }
  // Zen keeps Firefox's legacy #vertical-tabs as a hidden 0x0 stub: only a candidate that is really on screen counts.
  function tabsHostOf(doc) {
    for (const id of ["tabbrowser-tabs", "vertical-tabs"]) {
      const node = doc.getElementById(id);
      const rect = node?.getBoundingClientRect?.();
      if (node && !node.hidden && rect && rect.height > 0) return node;
    }
    return null;
  }
  function measureFree() {
    const doc = targetWindow.document;
    if (!doc?.getElementById) return null;
    const host = tabsHostOf(doc);
    if (!host || host.hidden) return null;
    const spacer = activeSpacer(doc, host);
    if (spacer) return Math.max(0, Math.floor(spacer.getBoundingClientRect().height));
    // No visible spacer: the tabs fill the sidebar when they overflow (nothing free), and an unknown layout otherwise.
    for (const node of [host, ...Array.from(host.querySelectorAll?.("#zen-tabs-wrapper, #tabbrowser-arrowscrollbox") || [])]) {
      if ((Number(node.scrollHeight) || 0) > (Number(node.clientHeight) || 0) + 1) return 0;
    }
    return null;
  }

  function watch() {
    const doc = targetWindow.document;
    if (!watching) {
      const RO = targetWindow.ResizeObserver;
      watching = { ro: RO ? new RO(() => request()) : null, nodes: new Set(), onSwitch: () => { refresh(); request(); } };
      targetWindow.addEventListener("zen-workspace-switched", watching.onSwitch);
    }
    refresh();
    function refresh() {
      if (!watching.ro || !doc) return;
      const host = tabsHostOf(doc);
      const wanted = new Set([host, host && activeSpacer(doc, host)].filter(Boolean));
      for (const node of [...watching.nodes]) {
        if (wanted.has(node) && node.isConnected !== false) continue;
        try { watching.ro.unobserve(node); } catch (_) {}
        watching.nodes.delete(node);
      }
      for (const node of wanted) {
        if (watching.nodes.has(node)) continue;
        try { watching.ro.observe(node); watching.nodes.add(node); } catch (_) {}
      }
    }
    watching.refresh = refresh;
  }
  function teardown() {
    if (timer !== null) { try { targetWindow.clearTimeout(timer); } catch (_) {} timer = null; }
    if (!watching) return;
    try { watching.ro?.disconnect(); } catch (_) {}
    try { targetWindow.removeEventListener("zen-workspace-switched", watching.onSwitch); } catch (_) {}
    watching = null;
  }

  function release() {
    for (const id of [...autoNow]) {
      autoNow.delete(id);
      const participant = participants.get(id);
      if (participant) safe(() => participant.apply(false));
    }
  }

  function run() {
    timer = null;
    if (!participants.size) { teardown(); return; }
    if (!hasAuto()) { release(); teardown(); return; }
    watch();
    const free = measureFree();
    if (free === null) return;
    const items = [];
    let own = 0;
    const present = new Set();
    for (const participant of participants.values()) {
      if (!safe(() => participant.present(), false)) continue;
      const sizes = safe(() => participant.sizes(), null);
      if (!sizes || !Number.isFinite(sizes.normal) || !Number.isFinite(sizes.compact)) continue;
      items.push({
        id: participant.id, mode: modeOf(participant), rank: participant.rank || 0, group: participant.group || null,
        normal: sizes.normal, compact: sizes.compact,
      });
      own += Math.max(0, Number(sizes.own) || 0);
      present.add(participant.id);
    }
    // A group's own box (the tray's padding and gaps) occupies space the cards' sizes do not include.
    const groupApi = {};
    for (const [name, group] of groups) {
      if (!items.some((item) => item.group === name)) continue;
      groupApi[name] = group;
      own += Math.max(0, safe(() => Number(group.ownPx?.()) || 0, 0));
    }
    const plan = planCompact({ items, poolPx: free + own, groups: groupApi }, [...autoNow].filter((id) => present.has(id)));
    let changed = 0;
    for (const participant of participants.values()) {
      const mode = modeOf(participant);
      const next = mode === "auto" && present.has(participant.id) && plan.compact.has(participant.id);
      if (next === autoNow.has(participant.id)) continue;
      if (next) autoNow.add(participant.id); else autoNow.delete(participant.id);
      safe(() => participant.apply(next));
      changed += 1;
    }
    if (changed) {
      const now = Date.now();
      changeLog.push(now);
      while (changeLog.length && now - changeLog[0] > BREAKER_WINDOW_MS) changeLog.shift();
      if (changeLog.length > BREAKER_CHANGES) frozenUntil = now + BREAKER_WINDOW_MS;   // not settling: pause, then try once
    }
  }

  targetWindow.__zentralSpace = Object.freeze({
    version: 1,
    register,
    unregister,
    setGroup,
    request,
    free: measureFree,
    solve: solveCompact,
    plan: planCompact,
    constants: Object.freeze({ RESERVE_PX, MARGIN_PX, SETTLE_MS, BREAKER_CHANGES, BREAKER_WINDOW_MS }),
  });
  try { targetWindow.addEventListener("unload", () => { participants.clear(); groups.clear(); autoNow.clear(); teardown(); }, { once: true }); } catch (_) {}
})(window);

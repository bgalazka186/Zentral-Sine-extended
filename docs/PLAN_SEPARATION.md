# PLAN — Off-chrome work for Zentral (spike first, then small safe steps)

Saved verbatim (owner's plan, 2026-12-05) so it is not lost and can be executed later. It is a **fact-finding plan,
not a licence to migrate anything**: every lane starts with measurement and docs, and the first paid work (Lane K / H)
waits for the owner's "go".

- **Where it sits in the queue:** `TODO_OPEN_ITEMS.md` §15. Order chosen by the owner: after the current bug work
  (console paste, the fullscreen report, §14 investigations, the VQ queue) and **before** the tasks this plan is
  guaranteed to break or rewrite.
- **What it collides with:** it wants the calendar's language route (§C1 `ZentralModuleLoader.get`), the pseudo-tab
  creation path, and the widget writers — the same code as VQ/§14 items. That is why it is not last: those lanes are
  cheaper to run once the writers are already fixed.
- **Read before starting a task:** its own "Task protocol" section, plus the plan's §0 (what changed since v1) and
  Appendix A. Every task names the files it may touch.
- **Status:** not started. No task below has been done; none is a stub — each is written out in full here.

Colour of the original document is preserved, including its own line numbers, because tasks are specified against them
and a re-typed version would drift from what the owner approved.

---

## 0. What changed since plan v1 (read this, it corrects the first draft)

The owner's idea: move heavy features out of the browser's chrome document into a separate "technical tab process",
shown seamlessly in the sidebar / Zentral panel, for isolation, easier debugging, no UI lag, and space-based display.
Reading the code changed the picture:

1. **The calendar file is not purely stateless.** `additional/notes/calendar/ZentralNotesCalendar.js` (8 747 lines,
   ~517 KB) has no `document.` and no `Services.`, **but** it contains the item store (`createItemStore`, line ~3538),
   the reminder history store (`createReminderHistoryStore`, ~3070) and a reminder scheduler. These receive their disk
   access and timers by injection (`io`, `setTimer`), so they are movable *only if* the injected pieces are proxied.
   It also reads `window.__zentralNotesLangTables` (lines ~255–285). A Worker has no `window`.
   → Only the **pure data functions** are Worker candidates. Stores, scheduler, notifications stay in chrome.
2. **The slot manager (idea C) mostly exists.** `additional/widgets/ZentralWidgets.uc.js` already has
   `planWidgetSpace()` (line ~439), a space-priority preference (`SPACE_PRIORITY`, line ~60, `cleanWidgetSpacePolicy`
   ~416), free-area measurement and sidebar video-player avoidance (see its README "Design rules"). The task is to
   **audit and fill gaps**, not to build it.
3. **A bigger, cheaper RAM win may sit elsewhere.** `docs/PLAN_DIAGNOSTICS.md` row 4: ~11 extra web processes
   (≈ 0.5 GB) after restart host Notes/Agenda **pseudo-tabs**. `addManagedPseudoTab()`
   (`ZentralNotes.uc.js` ~35341) calls plain `gBrowser.addTab(url, …)` and parks the tab 1.2 s later with
   `discardBrowser` (`ZEN_PARK_DELAY_MS`, ~35290). Zen's own sync code creates such tabs with
   `createLazyBrowser:true` (quoted in `docs/ow-122-restart-pseudo-tabs.md`, line ~72). Lane Q tests that.
4. **Panels are already `<browser>` elements** (`zentral/apps/controllers/ZentralPanelLifecycle.js` line ~74,
   `remote="true"`). "Display a hosted app in the Zentral panel" therefore does not need a new display mechanism;
   it needs a *content* for such a browser. That is what Lane S tests.
5. **A working parent↔content channel already exists** (video module): a resource alias set with
   `handler.setSubstitution(alias, contentURI)` (`ZentralVideoTransport.js` ~100) plus
   `ChromeUtils.registerWindowActor(…, { safeForUntrustedWebProcess: true, child:{ esModuleURI } })` (~107).
   Frame scripts are dead on Gecko 138+ (`docs/frame-script-audit.md`): **never use `messageManager`.**

Verdict that the plan is built on: **do not migrate any shipped feature before the spike report exists and the owner
says "go"**. Lanes S, W, Q0–Q2 and K1–K3 write no production code in files the Notes agent edits.

---

## Task protocol (applies to every task)

Every task has: **Lane/Needs**, **Read**, **Write**, **Steps**, **Watch out**, **Done when**. Do exactly that.

1. Start: `git status`. If a file you must write is modified by someone else, stop and tell the owner.
2. Never edit: `additional/notes/ZentralNotes.uc.js`, `additional/notes/ZentralNotes.css`, any `*.standalone.uc.js`,
   `loader/standalone/*`, anything under `zentral/upstream/`, or any `standalone.lock.json`. Exceptions are named in a
   task and only for Lane Q/K after the owner's go.
3. Tests: `AGENTS.md` "When a test goes red" is binding. Never delete or loosen an assertion, a fake, or a test.
   A new test must be shown failing first (re-introduce the defect in a `/tmp` copy, watch it fail, restore).
4. Verify chain after any repo change outside `docs/` and `tools/console/`, in this order:
   ```
   node tools/build-standalone.cjs --keep-version
   node tools/build-standalone.cjs --check
   node tools/build-z-map.cjs --check
   node tools/tests-baseline.cjs
   node tools/check-settings-consistency.cjs
   ```
5. No version bump unless the owner says so. If a bump happens, follow `AGENTS.md` ("Version bumps") exactly.
6. No polling. No `setInterval`. One-shot timers, observers and events only; every listener/timer owned by a scope
   (`AGENTS.md` lifecycle rules 7–8).
7. Console snippets: a file in `tools/console/`, plain script the owner pastes into the **Browser Console**
   (Ctrl+Shift+J, "chrome" context, not the web console). It must end with `copy(JSON.stringify(result, null, 2))`
   and print one line saying so. Look at `tools/console/_auto-clipboard.js` and the header of
   `tools/console/probe-feature-cost.js` first and reuse their helpers. Never print personal data (tab URLs, note
   titles, place names): print counts, ids and numbers.
8. Report: append your result to `docs/hosted-spike-report.md` (Lane S), `docs/WIDGET_SLOTS.md` (Lane W),
   `docs/QUICKWIN_PSEUDO_TABS.md` (Lane Q) or `docs/WORKER_CALLSITES.md` (Lane K). Numbers, exact error strings, the
   Zen version, and the snippet filename that produced each number. No impressions.
9. When the owner supplies a **diff file** (Lane D below), you do not "re-do" it: you adapt and apply it.

### Lane D — applying a diff the owner hands over
1. Put it at `docs/proposed/<name>.diff`. Run `git apply --check docs/proposed/<name>.diff`.
2. Clean apply → apply, run the verify chain, report.
3. Fails → do **not** force it (`--reject` only to read the rejects). For each rejected hunk: find the same code by
   function name (not line number), re-apply the intent by hand, and list the hunk and what moved in the report.
4. A hunk whose target code was deleted or rewritten upstream: skip it and list it. Never invent a replacement.
5. Run the proof from protocol item 3 for every test the diff adds.

---

## Lane 0 — Orientation (no code; do first, always)

### T0.1 — Baseline
- Read: `AGENTS.md`, `loader/README.md`, `docs/perf-feature-cost-2026-12-05.md`, `docs/PLAN_DIAGNOSTICS.md`.
- Steps: run the verify chain; record the output lines ("N/N test files passed", "catalog checks passed").
  Record `git log -1`, version in `theme.json`.
- Done when: `docs/hosted-spike-report.md` starts with a "Baseline" section holding those lines.

### T0.2 — Re-verify Appendix A
- For every row of Appendix A, `grep` the named symbol in the current tree. Write "still true / moved to X / gone".
- Watch out: line numbers in this plan are hints only; search by symbol.
- Done when: every Appendix A row has a status in the report.

### T0.3 — Re-check Appendix C
- For every item, decide **patched / still present / cannot tell**, with the grep or test that shows it.
- Done when: the report has a table C1…C12. Do **not** fix anything in this task.

---

## Lane S — Feasibility spike (console snippets and docs only; zero shipped code)

Purpose: answer yes/no with numbers before anyone designs anything. Every task writes one section of
`docs/hosted-spike-report.md`. All thresholds below are proposals the owner may change; write the measured value
even when it is far from the threshold.

### T-S1 — Snippet scaffolding
- Write: `tools/console/spike-common.js` (helpers: `rafFrames(ms)` returns frame-time array; `procInfo()` wraps
  `ChromeUtils.requestProcInfo()` and returns `{type, pid, childID, memory, cpuTime}` per process, dropping tab
  titles/URLs; `percentile(arr,p)`; `done(result)` does `copy(JSON.stringify(result,null,2))`).
- Watch out: `requestProcInfo` is async; it returns per-window titles — strip them. Snippets are pasted as one
  block, so each later snippet must paste `spike-common.js` first or inline the helpers (state which in its header).
- Done when: pasting it in a fresh Browser Console defines the helpers and prints one line.

### T-S2 — Worker start matrix
- Write: `tools/console/spike-worker-start.js`.
- Try, each in its own `try/catch`, recording success / exact error / whether a `postMessage` echo returns in 1 s:
  W1 `new ChromeWorker("<rootURI>…/spike-worker.js")` (rootURI = how `loader/Zentral.uc.js` computes it: the
  directory of the mod, a `file:` URL; the worker file is written by the snippet itself with `IOUtils.writeUTF8`
  into the profile temp dir, **not** into the repo).
  W2 `new Worker(sameFileURL)`. W3 `new Worker(URL.createObjectURL(new Blob([src])))`. W4 `data:text/javascript,…`.
  W5 a `resource://` alias made with `setSubstitution` (copy the pattern from `ZentralVideoTransport.js` ~84–101).
- Watch out: a Worker from a `file:` URL may be refused from a chrome window on this build; Blob workers inherit the
  creator's principal — record which. Clean the temp file at the end. Standalone mods are **one `.uc.js` file** and
  cannot ship a second file on disk the way the full pack can → W3/W4 are the only options they could use.
- Done when: a 5-row table (route, works?, error, round trip ms) is in the report, with a one-line conclusion
  "standalone can/cannot start a worker".

### T-S3 — Worker hang isolation and latency
- Write: `tools/console/spike-worker-hang.js` (uses the route that worked in S2).
- Measure: (a) 200 echo messages → p50/p95 round trip; (b) main-thread frame times for 5 s while the worker runs
  `while(true){}` for 5 s, then `terminate()`; (c) main-thread frame times for 5 s while the worker does 5 s of real
  arithmetic in 10 ms slices.
- Gate G1 (proposal): echo p95 ≤ 5 ms; max main-thread frame ≤ 50 ms during (b); `terminate()` recovers.
- Done when: numbers are in the report.

### T-S4 — Structured-clone cost of real data
- Write: `tools/console/spike-clone-cost.js`.
- Build synthetic calendar data the same *shape* as `calendar.json` (`{v:2, items:[…], categories:[…]}`; item shape is
  in the header comment of `ZentralNotesCalendar.js`, with `recurrence:["RRULE:FREQ=WEEKLY…"]`, `x:{…}`) for 500,
  2 000 and 10 000 items. Time `postMessage` of the whole array to a worker, and the same call on a 100-item slice.
- Why: if posting the data costs more than computing on it, a Worker makes things slower. This decides whether the
  worker must keep its own copy of the items and receive only deltas.
- Done when: the report shows clone ms per size and a sentence: "ship whole snapshot / deltas only".

### T-S5 — Hosted page route matrix
- Write: `tools/console/spike-host-routes.js`.
- Create ONE detached `<browser type="content" remote="true">`, the way `ZentralVideoRendering.js` ~298–330 does
  (`nodefaultsrc`, `remoteType`, system `triggeringPrincipal`). For each route record: loads?, error, final
  `remoteType`, `domProcess.childID`, whether the childID equals a process that existed before:
  H1 `data:text/html,…`. H2 `file:` URL of a tiny HTML file (written to profile temp dir by the snippet).
  H3 `about:blank`, then drive its document from a throw-away window actor (see S7).
  H4 a `resource:` alias registered with the flags variant, if `nsISubstitutingProtocolHandler` offers
  `setSubstitutionWithFlags` (content-access flag). H5 `sameProcessAsFrameLoader` /`remoteType` copied from an
  existing Notes placeholder tab, so it **joins an existing process**.
- Watch out: top-level `data:` navigations are often blocked for content-initiated loads; ours is chrome-initiated —
  record what really happens. Add the browser to a hidden container, never to the user's visible sidebar.
- Security constraint to record per route: a hosted page must **not** end up in a `web`/`webIsolated=<site>` process
  that also renders real websites. Report the remoteType prefix.
- Done when: 5-row table in the report.

### T-S6 — Process cost accounting
- Write: `tools/console/spike-host-cost.js` (uses the best route from S5).
- Measure with `requestProcInfo` before / after creating 1, then 3 hosted browsers: process count, new childIDs,
  RSS delta, idle CPU over 10 s, and the paint/mutation cost of an **idle** hosted page.
- Gate G2 (proposal): ≤ 1 new process in total for any number of hosted pages; ≤ 30 MB for that process; idle CPU ≈ 0.
- Done when: numbers and the G2 verdict are in the report. **If this fails the whole of Lane H is cancelled.**

### T-S7 — Channel round trip
- Write: `tools/console/spike-actor.js` + `tools/console/spike-actor-child.sys.mjs` (the `.sys.mjs` is written to the
  temp dir and exposed with a `setSubstitution` alias exactly as the video module does).
- Register a throw-away actor `ZentralSpikeHost`, `matches` limited to the exact spike page URL (never `*://*/*`),
  `safeForUntrustedWebProcess` only if the build demands it (record the error text when it is missing). Measure
  `sendQuery` p50/p95 over 200 calls with 100 B, 10 KB and 1 MB payloads; child→parent `sendAsyncMessage`.
- Gate G3 (proposal): p95 ≤ 16 ms for ≤ 10 KB; the error text for a missing opt-in is recorded.
- Watch out: unregister in a `finally` (`ChromeUtils.unregisterWindowActor`). A second Browser Console window must
  not double-register (`"already registered"` is the only error to swallow, as in `ZentralVideoTransport.js` ~112).
- Done when: numbers are in the report.

### T-S8 — Failure matrix
- Write: `tools/console/spike-failures.js` (guided: it prints one instruction at a time, e.g. "now kill process N in
  about:processes", and waits for the event).
- Cases: F1 content process killed → which event fires on the `<browser>` (`oop-browser-crashed` / `remoteness`
  change); can the parent recreate the page in < 2 s. F2 actor module throws at load. F3 two browser windows, one
  closes (the other must keep its actor — see `ZentralVideoScheduling.js` ~278–289 for the existing rule).
  F4 `sendQuery` pending when the page navigates. F5 `remote="false"` fallback: does the page still load.
  F6 Zen/Gecko refusal text when `safeForUntrustedWebProcess` is absent.
- Gate G4: F1 detected and recovered; F2/F5 leave the browser UI untouched.
- Done when: each case has "observed behaviour + exact text".

### T-S9 — Security review (written, not coded)
- Write: section in the report. Answer with evidence: what can the hosted page read/write; what parent-side handler
  does the actor expose (must be a closed list of message kinds, each validated; **no** generic `Services`,
  `IOUtils`, `eval`, or "run this function" message); is the page's origin shared with any website; does it get
  network access; who can navigate it. Compare with the video actor's header comment ("exposes no privileged
  parent-side message handlers").
- Watch out: be honest that a content process protects the **UI thread** and limits blast radius of a *page* bug; it
  does not make chrome-privileged helper code safe if that helper is itself privileged.
- Gate G5: no generic privileged handler; origin not shared with a web site.

### T-S10 — Seamless display
- Write: `tools/console/spike-host-display.js`.
- Put a hosted browser (a) in a real Zentral web panel (look at `ZentralPanelLifecycle.js` ~60–100 to see how a panel
  browser is created and shown) and (b) in the sidebar widget tray area. Record: respects panel geometry and
  autohide; keyboard focus in/out; live resize; flicker on show/hide; sidebar video player overlap; behaviour in
  compact mode; Little Zen window (Zentral is intentionally **not loaded** there, `Zentral.uc.js` ~35–60); second
  window.
- Done when: a checklist table with pass/fail per line.

### T-S11 — Decision report
- Write the "Decision" section: gates G1–G5 table, recommended route per idea (A worker, B hosted, C slots),
  and the list of things that **cannot** move (sidebar tab rows, folders, Agenda pseudo-tabs, toolbar Boost button,
  native hooks, compact-mode/autohide logic: they are native Zen DOM).
- **Stop.** Tell the owner the report is ready. Do not start Lane K or H.

---

## Lane W — Widgets: audit the slot manager, fix measured churn (may start immediately)

### T-W1 — Document what exists
- Read: `additional/widgets/README.md`; `ZentralWidgets.uc.js` `planWidgetSpace` (~439), `cleanWidgetSpacePolicy`
  (~416), the free-area code and the layout pass (`syncWidgetsAndLayout`, `scheduleMeasure` ~3830–3850,
  `widgetAreaKey` ~3567).
- Write: `docs/WIDGET_SLOTS.md`: inputs the planner reads, what it outputs (`spaceMode`, `pressure`), how priority and
  scroll policy work, how the video player is avoided, which prefs exist.
- Done when: the doc answers "what happens when the free area shrinks from 426 px to 301 px" with the real code path.

### T-W2 — Gap list (no code)
- From T-W1, list what the owner asked for that the planner does **not** do. Candidates to *verify, not assume*:
  per-widget minimum/preferred height; collapse a widget to an icon row; hide lowest priority first; reserve space
  for tabs/folders/essentials (the `tabs_reserve_px` / `max_height_share` prefs exist — read how); a widget that
  declares it needs a bigger box. Mark each "exists / partial / missing".
- Done when: owner can tick which gaps to build. **Write nothing else in this task.**

### T-W3 — Re-probe the widget churn
- Run `tools/console/probe-feature-cost.js` (owner pastes) on the current build, widgets row only; compare with
  `docs/perf-feature-cost-2026-12-05.md`: widgets on = ~155 mutations/s (aria-label 351, title 335, hidden 168,
  aria-pressed 102, data-value 70, disabled 28 in 12 s), widgets off = ~12.7/s.
- If still > 50/s: write `tools/console/probe-widget-writers.js`: for 10 s wrap `Element.prototype.setAttribute`,
  `removeAttribute`, `toggleAttribute` and the `title`/`hidden`/`textContent` setters, count **only** calls whose
  target is inside `#zentral-sidebar-widgets`, key by `attribute + first non-wrapper line of new Error().stack`, and
  **count writes whose value equals the current value separately** (these are the pure waste). Restore every wrapper
  in a `finally`. Print top 15.
- Done when: the report names the top 5 writers with counts and "no-op share".

### T-W4 — Guard the stopwatch/timer face (code; small)
- Read: `ZentralWidgets.uc.js` `paintFace` (~4340–4415). It assigns `title`, `aria-label`, `hidden`, `textContent`,
  `data-zw-*` on every run, and rebuilds the lap list with `laps.replaceChildren(...)` on every tick while running.
  The tray already has no-op-safe writers `setAttr`/`removeAttr` (~3617) but they live in a different closure.
- Write: widgets file + a new test in `tests/` (look at existing widget tests with `ls tests | grep -i widget`).
- Steps: (1) move `setAttr`/`removeAttr` to module scope **or** add equivalents next to `paintFace`; (2) route every
  write in `paintFace` through them, and compare `textContent`/`hidden`/`title` before writing; (3) rebuild laps only
  when `sw.laps.length` or its last value changed; (4) test: run `paintFace` twice with identical state against the
  tests' fake DOM and assert **zero** attribute/text writes on the second run; show it failing on the old code.
- Watch out: `aria-label` on the start button duplicates its `title` (~4361); keep both values equal. Fakes must stay
  at least as strict as the real DOM (`tests/fake-vs-real.test.cjs`).
- Done when: verify chain green; T-W3's probe shows the stopwatch writers gone.

### T-W5 — Same pattern in weather and date
- `aria-pressed` (~4961, ~5072), `data-value`, `aria-label` (~4948–5041): same guard, same test style, one commit each.

---

## Lane Q — Quick win: stop pseudo-tabs from costing processes (touches Notes → run Q0–Q2 now, Q3+ after the owner's go)

### T-Q0 — Startup compile cost (no code)
- Owner pastes in the Browser Console: `copy(JSON.stringify(ZentralModuleLoader.report().sources.sort((a,b)=>b.selfMs-a.selfMs).slice(0,12)))`
  (the loader keeps `ms` and `selfMs` per file, `Zentral.uc.js` ~160–175). Put the table in
  `docs/QUICKWIN_PSEUDO_TABS.md`. If `ZentralNotes.uc.js` selfMs is large (proposal: > 150 ms) add a task "load Notes on
  idle/first use" to the owner's list; do not build it here.

### T-Q1 — Count the processes the pseudo-tabs hold
- Write: `tools/console/pseudo-tab-processes.js`: for every tab with an attribute starting `bgalazka-notes` or
  `bgalazka-notes-agenda`, print `{pending, discarded, selected, childID, remoteType, hasBrowser}` — counts only —
  plus the count of distinct childIDs and `requestProcInfo` totals. Run it (a) 5 s after startup, (b) 60 s after,
  (c) after creating 5 new notes.
- Done when: the report shows whether processes are held by tabs created this session (add path) or restored ones.

### T-Q2 — Read the paths (no code)
- Read: `addManagedPseudoTab` (~35341), `zenNewTab` (~35353), `parkPseudoTab` (~35255), the park queue and
  `ZEN_PARK_DELAY_MS`/`ZEN_PARK_RETRY_*` (~35290), `routePseudoTab`, `pseudoUrlForTab`, `sweepRestoredPseudoTabs`,
  `docs/ow-122-restart-pseudo-tabs.md` (all).
- Write: in the report, a numbered flow "create → mark → pin → park → restore → click", noting at which step a
  content process exists.

### T-Q3 — Experiment: create lazy (after owner "go"; branch only)
- Change `addManagedPseudoTab` to pass `createLazyBrowser: true` (and, if the build supports them, the same
  `noInitialLabel` / `lazyTabTitle` options Zen's own `ZenSpacesSyncApplier.createTab()` uses; **verify the option
  names in the Zen source of the build you test; do not guess**). Feature-flag it: new pref default **false**.
- Watch out: (1) a lazy tab has no live URL until selected — `routePseudoTab` and `pseudoUrlForTab` rely on
  `about:blank#zn-…`; `_zentralNotesUrl` and `_zenPinnedInitialState` are the fallbacks (OW-122). (2) clicking the
  tab must still close it and open the note. (3) the favicon/label are applied by `zenSetTabIcon` /
  `restoreSidebarTabLabel`; a lazy tab has no browser to hold them. (4) the Zen sync shields from OW-122 must keep
  filtering these records. (5) do not remove `parkPseudoTab`: it still handles restored/old tabs.
- Done when: with the pref on, T-Q1's snippet shows 0 content processes held by **new** pseudo-tabs, and every
  existing Notes pseudo-tab test is green without edits.

### T-Q4 — Restore path (separate task; after Q3 passes)
- Same measurement for tabs restored after restart (the ~11 processes): find which restore step loads them and
  whether `discardBrowser` can run earlier (before the first load) or the tab can be restored lazy. Report only.

---

## Lane K — Worker offload (only if G1, S4 and the owner say go; **Notes agent must have no uncommitted Notes work**)

### T-K1 — Export inventory
- Script `tools/audit-calendar-exports.cjs` (node): load `ZentralNotesCalendar.js` in `vm` as the tests do (copy the
  loading approach from an existing `tests/*calendar*.test.cjs`), list every key of the exported `api`
  (`window.ZentralModuleLoader.define("notes-calendar", () => api)`, line ~8747), classify each with a regexp over
  the function source: **pure** (no `io`, no timer, no `Date.now()` default in a hot loop), **injected-io**,
  **timer**, **language**. Output `docs/WORKER_CALLSITES.md` table.

### T-K2 — Call-site map
- For each pure export count its references in `ZentralNotes.uc.js` and `ZentralNotesCalendarUI.js`
  (`grep -n "\.<name>("` — the api is reached through `CALENDAR_PART`, line ~67). For each call site record whether
  its caller needs the result **in the same tick** (rendering a visible month cell, typing path) = **sync** or can
  await = **async-ok** (agenda rebuild, range expansion for a notification schedule, ICS import/export, search).
- Done when: the table has columns `export | callers | sync/async | typical input size | owner decision`.

### T-K3 — Language tables
- `ZentralNotesCalendar.js` ~255–285 reads `window.__zentralNotesLangTables` and calls
  `window.ZentralModuleLoader.get(...)`. **The loader has no `get`** (see Appendix C1) — so that route is dead.
  In a Worker the tables must be passed in an init message. Decide the message shape and its size
  (tables are in `additional/notes/i18n/*.js`). Report only.

### T-K4 — Build design for standalone
- Read `tools/build-standalone.cjs` (rules: `entry`, `include`, `texts`, `assets`, `PROVIDED` runtime members, the
  `vm` check) and `additional/video/standalone.json` (how the video actor is carried as an `asset`, and the frame
  helpers as `texts`). Propose in the doc how the pure subset becomes a worker source string in the bundle.
- Watch out: a worker source embedded as text is **not** parsed by the repo's lint/tests unless the build also
  evaluates it; add a test that `new Function`/`vm.Script`-compiles the embedded string.

### T-K5 — Facade (new file; no change to the 2.3 MB file yet)
- Write: `additional/notes/calendar/ZentralNotesCalendarClient.js` (+ catalog/loader registration through the normal
  `loadPart` pattern; read how `CALENDAR_PART` is loaded at ZentralNotes.uc.js ~67 **without editing it**; the
  one-line registration edit is done later, in T-K6).
- API: `call(name, args, {timeoutMs, signal}) → Promise`; same-process fallback that calls the real function when the
  worker is unavailable; version handshake (`BUILD` string compare, refuse a stale worker like the video "stale
  helper" rule in `AGENTS.md`); request ids; late replies ignored after dispose; a hard cap on in-flight requests;
  `terminate()` on window unload; idle terminate after N seconds (pref).
- Tests: parity (same input → deep-equal output through both paths, 200 random inputs), timeout, worker error →
  permanent fallback for the session + a diagnostics row, dispose during a pending call.

### T-K6 … T-K9 — One function per task, in this order

The original plan folded these four into one heading. They are separate tasks with the same protocol, so they are
written out here; nothing else is added.

| Task | Function to move | Switch which call site | Pref (default **off**) |
| :-- | :-- | :-- | :-- |
| T-K6 | recurrence expansion | the **async-ok** range expansion used for notification scheduling | `zen.workspace.zentral.notes.calendar.worker.recurrence` |
| T-K7 | ICS import | the import action (already async, runs off a button) | `…calendar.worker.ics_import` |
| T-K8 | ICS export | the export action | `…calendar.worker.ics_export` |
| T-K9 | free-slot finder | the search that fills the suggestion list | `…calendar.worker.free_slots` |

For each of the four: (1) parity test first (same input → deep-equal output through both paths); (2) switch the one
**async-ok** call site; (3) probe main-thread frame time before/after on the T-S4 data; (4) pref default off; (5) full
verify chain; (6) one commit. **Never** move a sync-required call site (the month grid and the typing path stay
in-process for good). A task whose parity test cannot be made to pass is reported and left undone — the pref stays off
and the owner decides.

---

## Lane H — Hosted page (only if G2–G5 passed and the owner says go)

### T-H1 — Candidate ranking (doc only)
Rank by value/risk using the measured numbers: (1) big calendar popup ("Big Picture"-style, own window-like view),
(2) widget box with its own UI, (3) Notes editor. **Never**: sidebar tab rows, folders, Agenda pseudo-tabs, the Boost
toolbar button, anything that reads or hooks native Zen DOM. Each candidate gets its own future plan file.

### T-H2 — HostManager design (doc only)
One service per window: lazily creates the shared hosted browser on first use, destroys it after idle, owns the
actor registration (refcounted across windows exactly like `ZentralVideoScheduling.js` ~278–289), exposes
`mount(app, slotElement)`. Protocol: versioned messages, closed list of kinds, each validated on both sides,
payload size cap, request ids, timeouts. Fallback when anything fails: the feature runs in-process as today.
No code in this plan.

---

## Appendix A — Facts this plan relies on (T0.2 re-verifies each)

| # | Fact | Where |
|---|------|-------|
| A1 | Zentral modules are loaded with `Services.scriptloader.loadSubScript(rootURI + path, window, "UTF-8")` into the window global, synchronously | `loader/Zentral.uc.js` ~150 |
| A2 | `rootURI` is derived from `Components.stack.filename` (a `file:` URL in practice) | ~107 |
| A3 | Loader only accepts paths matching `(JS|CSS|settings|loader|zentral|extension|additional)/…\.(js|mjs|css|json)`; **no `.html`** | `safePath` ~110 |
| A4 | `readText()` throws `Empty resource` on a zero-byte file | ~213 |
| A5 | Loader has `define/load/readText/fail/create/require/has/sources/report/showDiagnostics/destroy` and **no `get`** | ~125–300 |
| A6 | Zentral is not loaded in popups, non-browser windows and Little Zen windows | ~35–70 |
| A7 | Calendar file: pure functions + `createItemStore`/`createReminderHistoryStore` with injected `io`/timers; reads `window.__zentralNotesLangTables` | `ZentralNotesCalendar.js` ~255–285, ~3070, ~3538 |
| A8 | Widgets already own `planWidgetSpace`, `SPACE_PRIORITY`, free-area measure, video-player avoidance | `ZentralWidgets.uc.js` ~60, ~416, ~439 |
| A9 | Pseudo-tabs are created with plain `addTab`, pinned, parked by `discardBrowser` after 1 200 ms | `ZentralNotes.uc.js` ~35341, ~35255, ~35290 |
| A10 | Zen's own sync applier creates pseudo records with `createLazyBrowser:true` | `docs/ow-122-restart-pseudo-tabs.md` ~72 |
| A11 | Panels are `<browser remote="true" maychangeremoteness="true">` | `ZentralPanelLifecycle.js` ~74–77 |
| A12 | Video actor: `setSubstitution(alias, dir)` + `registerWindowActor(… safeForUntrustedWebProcess:true …)`; unregister only if no other window uses it | `ZentralVideoTransport.js` ~100–111; `ZentralVideoScheduling.js` ~278–289 |
| A13 | `browser.messageManager` is undefined on current Gecko; frame scripts are dead | `docs/frame-script-audit.md` |
| A14 | Standalone mods are single generated `.uc.js` files; generated files and lock files are never hand-edited | `AGENTS.md`, `tools/build-standalone.cjs` |
| A15 | Measured: widgets on ≈ 155 DOM mutations/s, off ≈ 12.7/s; Notes pseudo-tab processes ≈ 11 × 43–51 MB | `docs/perf-feature-cost-2026-12-05.md`, `docs/PLAN_DIAGNOSTICS.md` row 4 |

## Appendix B — Cross-cutting watch-outs

1. **Gecko churn.** Actor opt-in (`safeForUntrustedWebProcess`) arrived in Gecko 154; frame scripts died in 138. Every
   channel needs a tested in-process fallback and a visible diagnostics row, never a silent failure.
2. **One process, not N.** Each extra content process was measured at 43–51 MB here. A design that adds a process per
   hosted feature fails G2.
3. **Never share a process with web content** for hosted UI (site isolation is the whole point of the security
   argument). Record the remoteType every time.
4. **Standalone parity.** Anything the full pack does must have a standalone story (single file) or an explicit
   "not available standalone" line in the module README. Run `node tests/standalone.test.cjs`.
5. **Multi-window.** Actor registration is per browser process, state is per window. Refcount; unregister only when
   the last user closes. Two windows must never both own one worker.
6. **Sync call sites.** A Worker makes calls async. A render path that needs the answer now must stay in-process.
7. **Structured clone.** Posting big arrays costs main-thread time; measure before choosing "whole snapshot".
8. **Lifecycle contract** (`AGENTS.md` / `loader/README.md`): init is synchronous and once; register cleanup **before**
   fallible work; `enabled` reads the preference live; check `child.active` after every `await`.
9. **Do not touch** `zentral/upstream/*`; do not add guide headers or run formatters there.
10. **Video build string.** If you touch `additional/video/ZentralVideoPreview.uc.js` `BUILD`, edit
    `additional/video/build.json` and run `node tools/sync-video-build.cjs` (three files must match).
11. **Settings.** Every new preference needs schema + `settings.json` entry; end the chunk with
    `node tools/check-settings-consistency.cjs` ("catalog checks passed").
12. **Privacy in probes.** Snippets output counts and ids, never URLs, titles, note text, places.
13. **Agent context cost.** Do not read `TODO_OPEN_ITEMS.md`, `TODO_handoff.md`, `TODO_notes_roadmap.md` in full
    (≈ 200 KB each). `grep` them for the item you need.

## Appendix C — Unrelated findings to check against the newer version (T0.3)

For each: decide patched / present / cannot tell. Do not fix in T0.3; report to the owner, who picks.

- **C1 Dead language route.** `ZentralNotesCalendar.js` ~271 calls `window.ZentralModuleLoader.get("notes-lang-<code>")`
  after checking `typeof … get === "function"`; the loader (`Zentral.uc.js`) defines no `get`. The fallback never runs;
  languages reach the calendar only through `window.__zentralNotesLangTables`. Impact: a language file loaded late is
  invisible to the calendar. Check whether `get` was added or the dead branch removed.
- **C2 Empty file = failure.** `readText` (~213) throws "Empty resource" for a zero-byte file and marks the source
  failed. An intentionally empty optional CSS/JSON would be reported as a failed source. Check callers for optional reads.
- **C3 Stopwatch/timer repaint writes.** `paintFace` (widgets ~4340–4415) rewrites title/aria-label/hidden/textContent
  every tick and rebuilds the lap list every second while running (fixed by T-W4 if still present).
- **C4 Widget attribute churn on 3.5.1.** The 2026-12-05 probe still shows ≈ 155 mutations/s with widgets on, despite
  OW-134's "stop a pass that cannot have changed anything" (~3564). Re-run; find the writer with T-W3.
- **C5 `panel-enhancements` suspend row.** In the same probe that row shows 152 % of a core, browser RSS 984 → 2 461 MB,
  main-thread frames up to 845 ms, timers late by 1.4 s, and ~170 `data-loaded`/`data-tab-loaded` writes: it looks like
  suspending/resuming that feature **loads tabs** (or the probe's own switch re-initialises the panel launcher). Cannot
  tell from the paste. Re-run on the latest build and say whether it is the switch or a real cost; if tabs are loaded,
  that is a user-facing bug (RAM spike when pausing features).
- **C6 Pseudo-tab processes** after restart (Appendix A15): re-count on the latest build; OW-122 documents a related
  Spaces-Sync re-materialisation of seed tabs. Check whether the owner's two untitled seed tabs still appear after restart.
- **C7 Dead video frame-script payloads.** `docs/frame-script-audit.md` §A: ≈ 2 300 lines and two `data:` URIs built at
  every startup (`ZentralVideoPreview.uc.js` ~3128–3148) that no current build can use; the gate pref
  `zen.workspace.zentral.post_frame_script_paths` defaults to `true`. Check whether the owner ran it `false` and the
  group was removed.
- **C8 Zen Internet panel CSS bridge inert.** `ZentralPanelStyles.uc.js` `ensureZenCssBridge()` returns `null` on current
  Gecko; the replacement actor `ZentralZenCssActor.sys.mjs` was "not wired into the parent yet". Check phase 12.3.
- **C9 Calendar write conflict message.** `createItemStore` (~3713) sets `writeBlocked` permanently after one unsafe merge
  until restart (message says "changes from another window"). Check there is a user-visible way to recover without a
  restart and that the backup path is shown.
- **C10 Giant TODO files.** `TODO_OPEN_ITEMS.md` ≈ 229 KB, `TODO_handoff.md` ≈ 199 KB, `TODO_notes_roadmap.md` ≈ 200 KB,
  although `AGENTS.md` says the roadmap holds only open work and "NEXT SESSION HANDOFF" is the only handoff. Every agent
  that reads them burns context. Check whether done items still sit in them; propose moving them to `docs/LEGACY_*`
  (the owner decides).
- **C11 Notes bundle size.** `ZentralNotes.uc.js` ≈ 2.3 MB, standalone ≈ 3.1 MB, compiled synchronously per window at
  startup (A1). T-Q0 measures it.
- **C12 Cross-check of probe overhead.** The probe states its own cost is inside every number (rAF loop + 100 ms timer +
  observer). Baseline rows are 21 % vs 6.2 % "after" in the same run; confirm the probe's baseline and "after" rows
  differ by load, not by a leftover observer.

## Appendix D — Report template (copy per task)

```
### T-xx — title
Build: Zen <version>, Zentral <version>, commit <hash>, date
Snippet / test: <filename>
Result: <numbers>
Observed text (exact): <errors>
Gate: Gn pass | fail | n/a (value vs proposal)
Surprises / things that differ from plan.md:
Next: <task id or "stop and ask owner">
```

## Appendix E — When to stop and ask the owner

A gate fails; a fact in Appendix A is gone; a test goes red for a reason you cannot map to your change; a task needs
a file on the "never edit" list; a hunk of a Lane D diff has no home; any measurement looks wrong by 2× in either
direction (run it again three times, as `docs/PLAN_DIAGNOSTICS.md` asks, and report the spread).

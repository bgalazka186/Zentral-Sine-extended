# Zen Internet styles in Zentral web panels — making the adapter deliver (option 1)

**Status: phases 12.1 and 12.2 done; the 12.1 measurement arrived 2026-12-05 and changed the fork — read §0.1 first.**
12.1 is the probe and the phase-0 baseline; 12.2 is the actor module itself, written and tested in node
(`extension/panels/styling/ZentralZenCssActor.sys.mjs`, `tests/zen-css-actor.test.cjs`, contract in
`tests/zen-css-actor-contract.test.cjs`). **The parent does not call the actor yet** — that is 12.3 — and after §0.1 the
actor is a **fallback, not the plan**. This document is the working record for the owner's decision
(`TODO_OPEN_ITEMS.md` §12): *try to make the adapter reliable* (option 1), while keeping option 2 (leave as is) and
option 3 (delete) reachable "at any moment". Every phase below has a **stop/go** line and a number, so "we should do 2 or
3" can be a measurement instead of an argument.

The forensics that led here are in `docs/zen-internet-panel-css-forensics.md` (what the feature was for, why it is
inert on 1.25b, and the three hypotheses). This document does not repeat them.

---

## 0. What the owner's account changes

> "zen internet addon could apply styles to our panels because panels have tab ID hosted in hidden folder — but the
> addon to apply the style wanted the tab to be active, and if we wanted to make tab active it hid main tab that was
> really active. then we decided to build zen internet adapter just for zentral webpanels so it will apply styles on his
> own. since then some styles were applied pretty reliably."

That is the missing half of the history, and it makes the code legible:

- The **adapter exists because the add-on's path needed an active tab**. The add-on applies per tab
  (`webNavigation.onCommitted` → `tabs.sendMessage(tabId, …)`), and its own toggle/shortcut path acts on *the active tab
  of the current window* (`background.js`, `browser.tabs.query({active, currentWindow})`). A panel browser is not that
  tab, and making it one steals the real selection — which is exactly why the mod does not use that route.
- So "reliably applied" is consistent with the adapter having run. §10.11's conclusion was about *this* build and said
  so; this document treats the question as open and testable, not settled.
- It also names the two things the rewrite must keep: **no tab activation, ever**, and **no dependency on the add-on's
  own applying path** (only on its stored styles, which the mod reads directly).

## 0.1 The measurement, and the premise it kills (2026-12-05)

The owner ran `tools/console/zen-css-probe.js` on Zen **1.25b** with three panel browsers open. Verbatim:

```
pref zen_internet_panel_css = true
capabilities = {"registerWindowActor":"function","unregisterWindowActor":"function",
                "getActorAProbe":"throws: WindowGlobalParent.getActor: No such JSWindowActor 'ZentralZenCssProbeMissingActor'"}
zen internet add-on = {"version":"3.2.0","active":true,"hasStorage":true}
panel browsers = 3
  [0] messenger  hasMM:true  loadFrameScript:"function"  remote:true  innerWindowId 51539607553
  [1] whatsapp   hasMM:true  loadFrameScript:"function"  remote:true  innerWindowId 53687091201
  [2] arena.ai   hasMM:true  loadFrameScript:"function"  remote:true  innerWindowId 60129542145
```

**The premise this whole plan was built on is false.** `browser.messageManager` **is not undefined** on 1.25b, and
`messageManager.loadFrameScript` is a **function** on every panel browser. That sentence came from a comment in this tree
and from §10.11's reading of it, and §12 inherited it. It is now a measurement, and it contradicts them. The full
correction — where the sentence came from, which other conclusions rested on it, and what is true instead — is
`docs/message-manager-measurement.md`.

Three consequences, in order of importance:

1. **The old reason "the bridge cannot start" is gone.** `ensureZenCssBridge()` does not return `null` at `:672` because
   `manager` is missing. It must fail later — at `loadFrameScript` (a throw, which the code catches and logs as
   "Could not install Zen Internet CSS bridge") or in the ready/ack path. **That is now the bug to find**, and it is
   findable from the console the owner already has open.
2. **Option 1 is no longer "rewrite on an actor".** It is "make the available mechanism work", i.e. find the real failure
   inside a path the browser says is available. That is cheaper than 12.2 and does not need the actor at all.
3. **The actor work (12.2/A1/A2) is not wasted but it is not the next step.** A window actor remains the long-term answer
   if the frame script turns out to be unusable for a second reason; it is not the answer to "the message manager is
   missing", because the message manager is not missing.

### The capability line was misread, including by this plan

`getActorAProbe` threw **`WindowGlobalParent.getActor: No such JSWindowActor`**. The class name in that message is the
tell: the Browser Console reads `browser.browsingContext.currentWindowGlobal` in the **parent** process, where the
global is a `WindowGlobalParent`. A parent has no child actor by construction, so that call throws for **every** name,
including a name on a correctly registered actor. The probe asked the wrong side of the process boundary and the result
says nothing about panel content. It now reports both globals separately and names which one it asked.

**Stop/go 1 — re-answered by the measurement:**

| the old line said | what the measurement says | what happens now |
| :-- | :-- | :-- |
| `getActor` throws ⇒ stop, option 2 | it threw for a *parent* global, which cannot answer the question | **not a stop.** The actor question is unresolved, not negative |
| `hasMM` true ⇒ the frame path is alive, stop | **true on all three panels** | the frame path is available; the plan continues on it, not around it |

## 1. The only fork in the road, and how it is answered

There are two ways chrome can put CSS into a panel page, and only one of them survives a build without a message
manager:

| way | mechanism | survives 1.25b? |
| :-- | :-- | :-- |
| frame script (today) | `browser.messageManager.loadFrameScript` + `sendAsyncMessage` | **no** — `messageManager` is `undefined` (measured, §10.11) |
| **window actor** | `ChromeUtils.registerWindowActor` + `browsingContext.currentWindowGlobal.getActor(name).sendQuery(kind, data)` | **unknown — this is what phase 12.1 measures** |

So the deep dive cannot start with code. It starts with one question: **can a child actor attach to a panel page on this
build?** The video module assumes yes (it ships a `JSWindowActorChild` and calls it every second); if that assumption is
false on the owner's Zen, the video module is dead too and no CSS rewrite can help.

`tools/console/zen-css-probe.js` answers it without registering anything: it asks the page's own
`currentWindowGlobal.getActor("<a name that does not exist>")`. `null` = the content-side actor machinery answers, so a
child actor can attach. A throw = it cannot, and the answer to this whole effort is option 2 or 3.

**Stop/go 1 — after the probe:**

- `getActor` answers → go to 12.2 (the actor), with the budget in §3.
- ~~`getActor` throws, or `hasMM` is `true` on the owner's build → **stop**: option 2 is correct.~~ **Retracted by the
  measurement in §0.1 (2026-12-05):** both of those answers arrived, and both were misread — the throw came from a
  `WindowGlobalParent` (which cannot host a child actor at all) and `hasMM` being `true` is the *normal* state of this
  build, not a stop signal. The line is kept struck through so the next reader can see which way the plan was pointing
  before the measurement, and why it turned.

## 2. Phase 0 baseline (the "track changes" the owner asked for)

The probe also prints the in-page snippet that records, per panel, whether this mod's `<style>` and the add-on's `<style>`
are present, their lengths, and `<head>` children — stored under `localStorage["zentral.zenCss.phase0"]` in the chrome
window so the next run can be compared with this one. The baseline is recorded **once, before any change**, and every
phase below records the same table again.

**Fields, per panel:** `url`, `ours` (mod style present), `oursLength`, `addon` (add-on style present), `addonLength`,
`headChildren`, `at`.

What the table is for: "reliably applied" becomes a number (`ours: true` on N of 4 sites). A phase that does not move
that number is a phase that failed, whatever the code looks like.

## 3. Budget the work must stay inside (option 2 is a measurement against these)

These are the limits a rewrite has to meet on the owner's own build; they are chosen to be *no worse* than today's
inert bridge, which costs one `ensureZenCssBridge()` per panel-poll tick and nothing else.

| cost | limit | why |
| :-- | :-- | :-- |
| actor registrations | **1**, guarded, never re-registered per document | `registerWindowActor` is versioned by name; a second registration throws (`"already registered"`) and re-registering per navigation is the kind of work `tools/audit-idle.cjs` ranks first |
| timers per page | **0** | the CSS arrives with the query; nothing on the page needs to poll. The `deliver` chain in `ZentralPanelStyles.uc.js` is a retry deadline, not a clock — the rewrite must not turn it into one |
| observers per page | **3**, and only while CSS is present | `head`, `documentElement`, and the add-on's own `<style>` (the existing `headObserver` / `rootObserver` / `nativeObserver`); all disconnected on clear |
| storage reads on the bridge path | **0** | today the parent reads storage per update; in the rewrite the actor only ever *applies* CSS it is given, so a page never waits on the extension's storage |
| observers writing to the tree they watch | **never** | §P3 finding `observer-writes-its-own-tree`: the current `headObserver` appends to `head` while watching `head`. It works because of the `state !== current` and `node !== current.style` guards, but it is the shape the audit calls a defect; the rewrite gets it right |
| CSS builds | **1 per (hostname, source revision)** | already true (`readZenCssSource` + `zenCssRevision`); keep it |

**Stop/go 2 — after 12.3 (the parent switched to the actor, frame script still present as a fallback):** record the
table again, and the idle cost (`tools/console/measure-idle.js` or the owner's existing probe) on a resting window with a
panel open. No improvement on the table, or any idle regression beyond noise → **stop and write it up**; do not chase it
with a second mechanism.

## 4. Phases

| phase | what | state |
| :-- | :-- | :-- |
| **12.1** | probe + capability check + phase-0 baseline | **done in this chunk**; needs one paste from the owner |
| **12.2** | the actor: one module, self-contained, whose browser-side side is testable in node | **done, and now a fallback rather than the plan**: `ZentralZenCssActor.sys.mjs` + 11 node tests; the parent still does not call it |
| **12.1b** | **the real failure**: instrument `ensureZenCssBridge()` step by step (`manager`?, `loadFrameScript` throw?, `:ready`?, `:ack`?) so the console says which one fails — tool: `tools/console/zen-css-bridge-steps.js` | **next** — one paste, no change to the shipping path |
| **12.1c** | fix that one step; if it is `loadFrameScript`, the frame path works and 12.3-12.5 are replaced by it | after 12.1b |
| **12.2x** | only if 12.1b shows the frame script cannot work for a reason a flag cannot fix | parked |
| **12.3** | parent calls the actor first, frame script still there; ack/health unchanged | not started |
| **12.4** | owner live check on the four sites (Messenger, WhatsApp, Gemini, YouTube) | not started |
| **12.5** | fold the frame script away — only after a clean 12.4 | not started |

### 12.1b — the paste to run, and how to read it (2026-12-05)

Open the **Browser Console** (`Ctrl+Shift+J`) with a Messenger or WhatsApp panel loaded, paste the whole contents of
`tools/console/zen-css-bridge-steps.js`, and paste back everything it prints. It writes no preference and no file. Read
the first line that is not a pass:

| what the line says | what it means | what 12.1c does |
| :-- | :-- | :-- |
| `module present = false` | `window.ZentralRuntime.panelContext` is not there, so nothing else in the report is about the bridge | find out why the module is not in this window before touching the CSS path |
| `zenCssEnabled() = false` | the preference is off *in the module's reading* — note the pref the probe prints is `zen.workspace.bgalazka.zen_internet_panel_css`, and `preferences.json` must agree | a naming mismatch is the whole bug; fix the name, not the bridge |
| `panel[..].hasManager = false` | contradicts the 12.1 measurement; re-read the browser object (it may be a different element than the one measured) | instrument which element the module is given |
| `install = THREW: …` | **step 3 is the failure.** The message names it (a `data:` URI being rejected, a permission, a dead manager) | fix the install call; the frame path is then alive and 12.3–12.5 are replaced |
| `install = no throw`, `aliveMessages = 0`, `channelMessages = 0` | the install was accepted and nothing ran — **step 4** | the payload or the content-process lifetime, not the API |
| `aliveMessages > 0`, `channelMessages = 0` | cross-process messaging works and the module's own script did not announce | the module's payload (its first `announce("install")`) |
| `lastInstallError` is set in `zenCssDebugState()` | the module itself caught a throw where the probe did not (different call site, different manager instance) | compare the two `manager` objects |
| every line passes, `acknowledged: false` | "installed but silent" — the ready/ack path rather than the install | re-run with `DRIVE = true` at the top of the file: it calls the module's own repair once per panel and prints the state 1.5 s later |

**What is already known without the paste** (and why 12.1c may be small): the install is `loadFrameScript` on a manager
the 12.1 measurement says exists; the frame script is a `data:` URI, which is the one input to that call that Gecko has
tightened over time; and the module catches a throw there and only `console.warn`s it — so "no styles" and "install
threw" have been the same visible symptom for as long as the bridge has existed. The probe separates them.

### 12.2 design notes (written now so 12.3 does not re-open them)

- **Self-contained.** The child holds its own `install`/`apply`/`clear`/`probe`; it imports nothing from `loader/`. The
  video module already needs `ChromeUtils.importESModule` (it uses `ContentDOMReference` at
  `ZentralVideoActor.sys.mjs:128,205,1220`), so that is a precedent the module will follow rather than invent.
- **The parent builds the CSS, the child only applies.** That keeps the storage read, the matcher and the sanitiser in
  one place (`ZentralPanelStyles.uc.js:408-604`, unchanged) and keeps a page from ever waiting on the extension. The
  ack shape stays the one the parent already validates (`applied`, `expectedLength`, `injectedLength`, `nativeLength`,
  `documentURL`, `windowId`) so `zenCssBrowserHealthy` and the repair button keep working unchanged.
- **Registration once per window**, with `safeForUntrustedWebProcess: true` (Gecko 154+ requires the opt-in for ordinary
  web processes; the video module sets it for exactly this reason), and `allFrames: false` — the CSS is chosen by the
  document's hostname, so a subframe with a different host must not inherit the top document's rules.
- **No page-side timer and no storage.** If the add-on's `<style>` replaces ours late, the existing observers answer;
  if the CSS never arrived, the parent's own retry deadline (`deliver`, bounded, unchanged) is the only clock.

### 12.2 contract — written before the module, checked by `tests/zen-css-actor-contract.test.cjs`

The parent and the page are two processes, so the only thing they share is this table. It is written down **before**
the module exists, because the failure this feature already has is a parent that was written against an imagined child
and then hid the mismatch behind a silent `return null`.

**Module:** `extension/panels/styling/ZentralZenCssActor.sys.mjs` — **actor name** `ZentralZenCss`, registered once with
`allFrames: false` (the CSS is chosen by the document's own hostname; a subframe with another host must not inherit the
top document's rules) and `safeForUntrustedWebProcess: true` (the opt-in ordinary web processes need).

| the parent sends (`sendQuery(kind, data)`) | `data` it carries | the child answers (one ack object) |
| :-- | :-- | :-- |
| `apply` | `css`, `url`, `sequence`, `windowId` | `applied`, `expectedLength`, `injectedLength`, `nativeLength`, `documentURL`, `windowId`, `sequence`, `url` |
| `clear` | `url`, `sequence`, `windowId` | the same ack, with `applied: true` and `expectedLength: 0` |
| `probe` | `url`, `windowId` | the same ack, describing what the page has now (no write) |

**The ack fields are not new.** `applied`, `expectedLength`, `injectedLength`, `nativeLength`, `documentURL` and
`windowId` are exactly what `record.onAck` validates today, so `zenCssBrowserHealthy` and
`repairVisiblePanelPresentation(true)` keep working unchanged. `sequence` and `url` are what let the parent drop a reply
that belongs to an older request — the same two fields the frame script sends, so the rewrite cannot pass a stale ack.

**Hard rules, each one a check in the test, not a comment:**

- **no page timer** — 0 `setTimeout` / `setInterval` / `requestAnimationFrame` in the module. The parent's bounded
  `deliver` deadline is the only clock (budget row "timers per page: **0**").
- **at most three observers**, and **none watching a tree it writes into**: no `subtree: true`, no observer on
  `<head>` while the child appends the `<style>` to it. The current `headObserver` does exactly that; the actor gets it
  right because it re-anchors from `documentElement`'s `childList` only.
- **no storage on the page** — no `Services.prefs`, `localStorage`, `sessionStorage`, `indexedDB`. The CSS arrives in
  the query; a panel never waits on the extension's storage (budget row "storage reads on the bridge path: **0**").
- **no frame-script API** — `loadFrameScript` and `sendAsyncMessage` do not appear in the module.
- **exactly three names** — a branch for a name the parent never sends is an unreachable branch, and a name the parent
  sends that the child does not answer is the dead-control bug. The test reads both sides.

**Until the module exists the test runs branch A:** nothing in the tree may mention `ZentralZenCss` (a parent written
against an absent child is the bug, not the fix), the frame-script path must stay byte-for-byte what it is, and D1's gate
stays the only thing in front of it. Branch B starts checking the module the moment the file appears.

**Rule change recorded (12.2).** `tests/zen-internet-panel-css.test.cjs` used to assert the literal
`Status: phase 12.1 only` and "exactly one phase is done". Both were correct while only 12.1 existed and both would
have to be gamed to land 12.2, so they are changed on the record: the status line is now matched as *the phases that are
done*, and the phase table is asserted as an exact list of done/not-started phases (12.1 and 12.2 done, 12.3–12.5 not
started). The check is stricter, not looser: a phase that is marked done in one file and not the other is still red, and
`tests/zen-css-actor-contract.test.cjs` fails if the plan's row for 12.2 says done while the module is missing.

### 12.3 design notes

- `ensureZenCssBridge` gains a third answer beyond `record`/`null`: `actor`, meaning "this page is reachable by actor".
  The four call sites then do not change shape — they still get "something that can receive CSS, or nothing".
- The frame script stays until 12.4 passes, so the owner's build has the same two paths it has today, in the opposite
  order: actor first, frame script only where an actor is unavailable.
- Tests: the actor's message names and reply fields are read from the actor source by a contract test (the pattern of
  `tests/video-actor-contract.test.cjs`), so a parent that sends a kind the child does not implement is red before the
  owner sees a silent panel.

## 5. How this can turn into option 2 or 3

Not as a fallback in prose — as a written trigger:

- **→ option 2** if `getActor` throws on the owner's build (§1), or if 12.3 does not move the phase-0 table (§3), or if
  the idle probe regresses with a panel open. In each case the frame script is left exactly as it is and this document
  records the measurement.
- **→ option 3** if 12.2/12.3 show the actor cannot answer for a panel page while the same actor answers for a tab (that
  would mean the panel browser is not an ordinary document, which would be new information about Zentral panels), or if
  the owner decides the feature is not worth its maintenance after seeing the phase-0 table.
- Either way: nothing is deleted before the owner says so, and the phase-0 table plus the idle number are the evidence
  attached to the decision.

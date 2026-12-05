# Zen Internet styles in Zentral web panels — making the adapter deliver (option 1)

**Status: phase 12.1 only. Nothing in the mod changed yet.** This document is the working record for the owner's
decision (`TODO_OPEN_ITEMS.md` §12): *try to make the adapter reliable* (option 1), while keeping option 2 (leave as is)
and option 3 (delete) reachable "at any moment". Every phase below has a **stop/go** line and a number, so "we should do
2 or 3" can be a measurement instead of an argument.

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
- `getActor` throws, or `hasMM` is `true` on the owner's build (the frame path is alive) → **stop**: option 2 is correct
  and the report in §10.11 needs one correction rather than the mod needing a rewrite.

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
| **12.2** | the actor: one module, self-contained, whose browser-side side is testable in node | not started |
| **12.3** | parent calls the actor first, frame script still there; ack/health unchanged | not started |
| **12.4** | owner live check on the four sites (Messenger, WhatsApp, Gemini, YouTube) | not started |
| **12.5** | fold the frame script away — only after a clean 12.4 | not started |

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

# `browser.messageManager` on Zen 1.25b — measured, and the premise it corrects (2026-12-05)

This file exists because a sentence repeated across this repository — *"a browser's message manager is `undefined` on
current Gecko"* — was **measured** on the owner's build, and it is **false**. It was load-bearing for §10.9, §10.11,
§12 and for one real bug fix (§10.4). A wrong premise that has already been quoted into four documents needs its own
correction record, not a quiet edit.

## What was measured

`tools/console/zen-css-probe.js`, Browser Console, Zen **1.25b**, three panel browsers open (Messenger, WhatsApp,
arena.ai). The owner's paste, verbatim:

```
pref zen_internet_panel_css = true
appinfo = 1.25b
capabilities = {"registerWindowActor":"function","unregisterWindowActor":"function",
                "getActorAProbe":"throws: WindowGlobalParent.getActor: No such JSWindowActor 'ZentralZenCssProbeMissingActor'"}
zen internet add-on = {"version":"3.2.0","active":true,"hasStorage":true}
panel browsers = 3
  [0] {"url":"https://www.messenger.com/e2ee/t/…","connected":true,"hasMM":true,"loadFrameScript":"function","remote":true,"innerWindowId":51539607553,"display":"none"}
  [1] {"url":"https://web.whatsapp.com/","connected":true,"hasMM":true,"loadFrameScript":"function","remote":true,"innerWindowId":53687091201,"display":"none"}
  [2] {"url":"https://arena.ai/agent/…","connected":true,"hasMM":true,"loadFrameScript":"function","remote":true,"innerWindowId":60129542145,"display":"(empty)"}
```

**`hasMM: true` on every panel browser, `loadFrameScript: "function"` on every one, in a remote (out-of-process)
browser.** That is the exact combination the tree says cannot exist.

## Where the sentence came from, and what is true instead

| the claim, as written | the measurement | what it means |
| :-- | :-- | :-- |
| `additional/video/controllers/ZentralVideoTransport.js:293-295` — "The frame-script channel is gone from current Gecko: a browser's message manager is undefined there, so `bridge()` throws" | the manager exists and `loadFrameScript` is a function | the comment describes a **failure that was observed once** and generalised to the platform. The failure is real; the generalisation is not |
| `loader/ZentralMediaPlayer.js:10-12` — "the frame-script listener that used to fill this map does not exist on current Gecko" | same | §10.4's fix (positions from the host that owns the clock) was the right fix for a real symptom; the **cause** it named is unproven |
| §10.11 / `docs/frame-script-audit.md` §B — "`ensureZenCssBridge()` returns `null` at `:669` because there is no manager" | the manager is there, so this line is **not** reached | the bridge fails **somewhere else**, or not at all. `:669` guards a capability that this build has |
| the plan's fork — "only a window actor survives; the frame script cannot be entered" | the frame path is available | the fork was drawn on a false premise. The actor may still be the better long-term answer, but it is not the **only** way in |

## The capability line was misread, including by the plan

`getActorAProbe` threw **`WindowGlobalParent.getActor: No such JSWindowActor`**. The class name is the tell:

- the Browser Console reads `browser.browsingContext.currentWindowGlobal`, which is a **`WindowGlobalParent`** — it lives
  in the **parent** process;
- a parent global has no child actor, by construction, so `getActor("anything")` throws there — including for a name
  that belongs to a correctly registered child actor;
- therefore that line says **nothing** about whether a panel's content process can host an actor.

The probe now reports the parent global and the child-actor global separately and prints which one it asked, so the
result cannot be misread the same way twice.

## What this changes in the plan (`docs/zen-internet-panel-css.md`)

1. **The next step is 12.1b, not 12.3**: find the step where `ensureZenCssBridge()` actually stops. The five steps are
   enumerated in the plan, and `tools/console/zen-css-bridge-steps.js` measures each one in the owner's window.
2. **The shipping path now records its own failure.** `zenCssDebugState()` (published on the panel part) reports, per
   panel browser: manager present, record present, `acknowledged`, `applied`, both window ids, the sequence, the CSS
   length, the last `:ready` and `:ack` timestamps — and `lastInstallError`, which is set when `loadFrameScript` throws
   instead of only being logged.
3. **12.2 (the actor) stays built and is now a fallback**, not the plan. Nothing about it is deleted; its contract test
   keeps it honest.
4. **The flag (D1) is unaffected** and still defaults to `true`. Gating a capability the build has is now a *choice*,
   not a workaround for a missing one.

## The rule this adds

Before a platform limitation is written into a document as a fact, it needs one of: an upstream reference, or a
measurement in the owner's window with the failing call named. "It did not work for me once" is a symptom, and symptoms
belong in a report as symptoms. This repository will keep the measurement next to the claim from here on — the probe
that answers it is `tools/console/zen-css-probe.js`, and its successor for the next step is
`tools/console/zen-css-bridge-steps.js`.

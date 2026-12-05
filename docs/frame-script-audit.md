# Dead frame-script paths — audit (TODO_OPEN_ITEMS.md §10.9)

**Diagnosis only. Nothing is deleted, nothing is gated by this commit.** Every row shows the file and line it was
found at, the caller that reaches it, and what still depends on it. The last section proposes **one flag** for the
whole group; turning that flag on is the owner's decision after reading this list.

## Why the whole group is suspect

A frame script is installed on a `<browser>` through `browser.messageManager.loadFrameScript()` and talks back with
`sendAsyncMessage` / `addMessageListener`. Since Gecko 138 that message manager is **gone**: `browser.messageManager`
is `undefined`, so `loadFrameScript` does not exist and `sendAsyncMessage` has nothing to send on. This tree already
says so in two places of its own:

- `additional/video/controllers/ZentralVideoTransport.js:293-295` — "The frame-script channel is gone from current
  Gecko: a browser's message manager is undefined there, so `bridge()` throws 'Browser frame message manager
  unavailable'";
- `loader/ZentralMediaPlayer.js:10-12` — "the frame-script listener that used to fill this map does not exist on
  current Gecko, so positions were never written and every resume started at 0". **That was a real, shipped bug**, and
  §10.4 (`9668d22`) fixed the last consequence of it.

`tests/video-one-slot.test.cjs:430-432` pins the rule for the video module: "the queue never installs frame scripts"
and "no transport call needs a message manager". Everything below is the rest of the tree measured against that rule.

## A. Video: the frame-script transport (reachable, but dead on every current build)

| what | where | reachable? | what depends on it |
| :-- | :-- | :-- | :-- |
| `bridge(browser)` builds a frame-script channel | `additional/video/controllers/ZentralVideoTransport.js:127-215` | yes, through `legacyQuery()` | `query()` falls back to it in exactly two cases (below) |
| `hasFrameChannel(browser)` + `query()`'s actor-first order | `…Transport.js:292-326` | yes | the fallback decision |
| `legacyQuery()` | `…Transport.js:327-373` | yes, but only inside the fallbacks | `bridge()` |
| frame helper **caption/experimental** payloads | `additional/video/content/ZentralVideoFrame.js` (1500+ lines) | **never on a current build** | nothing: the queue and the previews use the actor (`ACTOR_KINDS`, `State`/`Control`/`List`) |
| frame helper **basic** payloads | `additional/video/content/ZentralVideoBasicFrame.js` (800+ lines) | **never on a current build** | nothing |
| `EXPERIMENTAL_FRAME_URI` / `FRAME_URI` (data: URIs built at startup) | `additional/video/ZentralVideoPreview.uc.js:3134-3148` | yes | `bridge()` only |
| `ZentralVideoDiagnostics.js:106,110,271,275,432,436` — `StopControl` + `CHANNEL:request` | `additional/video/controllers/ZentralVideoDiagnostics.js` | yes, in the experiment-test teardown | its own cleanup only |

**The two reachable fallbacks, precisely:**

1. `query()` uses the actor **unless** `hasFrameChannel(browser)` is true *and* the kind is not in `ACTOR_KINDS`.
   On a current build `hasFrameChannel()` is `false` (no `messageManager`), so the actor is always chosen. The
   remaining branch is dead for the same reason: it can only run when a frame channel exists.
2. `query()`'s `catch` for `"No content document"` retries through `legacyQuery()` **only if** `hasFrameChannel()` —
   same condition, so on a current build the error is thrown instead of silently replaced. **This is deliberate and
   must stay**: `ZentralVideoTransport.js:293-295` records that returning the frame-script sentence ("Browser frame
   message manager unavailable") instead of the real actor error was the round-11 confusion.

So: **the actor path is the only live one; the frame path is a compatibility shell that cannot be entered on a build
where `messageManager` is undefined.** What it still costs is real, though: three files (≈2 300 lines), two data: URIs
built at every startup, `ACTOR_KINDS` split-brain (the "`Preview`, `ControlPreview`, `ControlHealth`, `StopPreview`
were missing from `ACTOR_KINDS`" note at `…Transport.js:321-324` is a bug that class of split produces), and the
`CHANNEL` message names that only a frame script can answer.

## B. Extension panels: the Zen Internet CSS bridge (reachable, silently inert on a current build)

| what | where | reachable? | what depends on it |
| :-- | :-- | :-- | :-- |
| `ensureZenCssBridge()` — installs a frame script in an app browser | `extension/panels/styling/ZentralPanelStyles.uc.js:636-733` | yes | four call sites |
| `requestZenCssDocument()` / `refreshZenInternetPanelCss()` / `applyZenInternetPanelCss()` / `attachZenInternetPanelBrowser()` | `:736-760`, `:762-800`, `:830-880`, `:940-960` | yes | each returns early when the bridge is `null` |
| frame script payload `ZEN_CSS_FRAME_URI` | built at `:232-296` | yes | the bridge only |

**This is the one place where "dead" has a visible cost the owner may have felt:** on a current build
`browser.messageManager` is `undefined`, so `ensureZenCssBridge()` returns `null` at `:661`
(`if (!manager?.loadFrameScript || !manager?.sendAsyncMessage) return null;`) and every caller returns silently. The
feature it implements — inline CSS applied inside a Zen Internet app panel — therefore **does nothing today**, and no
line says so. There is no second mechanism in the file (no injected `style`, no `ContentStyles`): the frame script was
the only path.

This is a decision for the owner, not a cleanup: either (a) the feature is retired and the bridge goes with it, or
(b) it is re-implemented on an API that exists (a window actor, like the video module's — the tree already has that
pattern working), or (c) it is gated off with one flag and a line in the panel's own status. All three delete or add
nothing before the owner chooses.

## C. What is NOT in this group (checked, so nobody re-reports them)

- `ZentralVideoActor.sys.mjs` — a **JSWindowActor**, not a frame script. It is the live channel; `sendQuery` is not
  `sendAsyncMessage` and is not affected by the message manager going away.
- `ZentralMediaPlayer.js` — stopped carrying a frame-script listener already; its comment records the bug (§10.4 fixed
  the last consequence).
- `zentral/upstream/*` — upstream code, not ours to audit here.
- `tests/console/*`, `tools/console/*` — console snippets, not shipped paths.

## D. The one flag this audit proposed — **wired** (`TODO_OPEN_ITEMS.md` §12, after the owner chose option D)

The flag below now exists and is read in the two places this section named (`ZentralVideoTransport.js`,
`ZentralPanelStyles.uc.js`), with default `true`, so nothing changes on a build that still has a frame channel. §10.9
proposed it and deliberately did not wire it; the owner then asked for it. `tests/frame-script-gate.test.cjs` (5 passes)
pins both halves: default behaviour unchanged, and the flag read exactly where it is claimed to gate.

One preference, one meaning, one place it is read:

```
zen.workspace.zentral.post_frame_script_paths   (bool, default true)
  true  = keep the frame-script compatibility shells (today's behaviour)
  false = the frame path is never built: `bridge()`/`legacyQuery()` are not offered,
          `hasFrameChannel()` answers false without touching the browser, and the
          CSS bridge's four call sites return `null` before building a payload.
```

Why a flag and not a deletion: the owner's standing rule is that **nothing is deleted before approval**, and a flag is
reversible per profile while a deletion is not. Once the flag has run `false` on the owner's build for a release with
no report, deleting the group is a mechanical follow-up with this document as its evidence.

Where it would be read (three places, all already behind a `featureOn`/`enabled()` style guard, no new mechanism):
`ZentralVideoTransport.js` (deps getter, next to `liveBridgeEnabled`), `ZentralPanelStyles.uc.js` (next to
`zenCssEnabled`), and the video module's `EXPERIMENTAL_FRAME_URI`/`FRAME_URI` construction.

## E. Questions for the owner

1. **B** — is the Zen Internet panel CSS meant to work? If yes it needs the actor rewrite (one commit, the video
   module is the pattern); if no, the bridge is retired together with the feature.
2. **A** — do you want the flag now (reversible), or the flag plus the deletion once it has run `false` cleanly?
3. Nothing in this document changes behaviour; say which rows to act on and in what order.

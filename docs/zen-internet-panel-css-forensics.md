# Zen Internet styles in Zentral web panels — what the code was for, and what happened to it

**Diagnosis only. Nothing is deleted, nothing is gated, nothing is fixed by this document.** Every claim below names
where it was read (file and line) or where it was measured (a command whose output is quoted). Where no evidence
exists, the paragraph says **unknown** instead of filling the gap.

> **Correction (owner, 2026-12-02, after this report was written).** The owner reports that the adapter *did* apply
> styles "pretty reliably" for a while, and gives the reason the adapter was built: the Zen Internet add-on could style
> a panel page (panels have a tab id in the host folder) but only by making that tab **active**, which hid the real
> active tab — so a dedicated adapter was written to apply the styles without touching tab selection. That is stronger
> evidence than this report had for §3, and it means "was it ever observed working" is **yes, by the owner**. What this
> report's §2.2/§3 still establish is narrower and unchanged: *this* tree, on 1.25b, cannot start the delivery half.
> The consequence — whether the loss is a Zen change or something else — is being pursued in
> `docs/zen-internet-panel-css.md` (option 1: make it deliver again, with option 2/3 kept reachable).

This is the follow-up the `TODO_OPEN_ITEMS.md` §10.9 audit asked for (row **B** of `docs/frame-script-audit.md`): that
audit established *that* the Zen Internet panel CSS does nothing on a current build. This document answers *what it was
supposed to do* and *what happened to it*, and tests the three hypotheses the owner named — bad approach, abandoned
feature, or wrongly marked unused because other parts of the mod are not in this repository.

---

## 1. What it was supposed to do (read from the code, not from intent)

The owner's description — "take styles from Zen Internet add-on and apply them to sites in Zentral web panels, for
example Messenger/WhatsApp, Gemini, YouTube" — is exactly what the file implements. The pipeline, in the order it runs:

| step | where | what it does |
| :-- | :-- | :-- |
| read the add-on's storage | `ZentralPanelStyles.uc.js:408-494` (`getZenCssStorage`) | resolves the installed extension by id `{91aa3897-2634-4a8a-9092-279db23a7689}` through `ExtensionParent.GlobalManager`, opens its `storage.local` (`ExtensionStorageIDB.selectBackend`, `ExtensionStorage.get` fallback), and subscribes to its change events |
| exactly which keys | `:326-334` (`ZEN_CSS_KEYS`) | `styles`, `transparentZenSettings`, `skipThemingList`, `skipForceThemingList`, `fallbackBackgroundList`, `stylesMapping`, `userStylesMapping` — plus per-site `transparentZenSettings.<host>` |
| pick the site's features | `:522-561` (`matchZenCssFeatures`) | same hostname rules the add-on uses: exact host, `+domain` (subdomain-inclusive), `-domain` (sibling hosts), plain `www.`-stripped suffix, then `stylesMapping` / `userStylesMapping` |
| build the CSS | `:562-626` (`buildZenCss`) | honours `enableStyling`, `whitelistStyleMode`, `forceStyling`, `skipThemingList`, `skipForceThemingList`, `fallbackBackgroundList`, `disableTransparency` / `disableHover` / `disableFooter` / `disableDarkReader`, per-site feature flags, and the YouTube live-chat exception |
| hand it to the page | `:96-332` (the frame script in `ZEN_CSS_FRAME_SOURCE`) | injects `<style id="zentral-zen-internet-styles">` into `head`, watches `head`/`documentElement`/`document`, and re-applies when a client-rendered site replaces its `head` |
| know it worked | content `:250-310` → parent `:708-729` | the content side sends an `ack` with `applied`, `expectedLength`, `injectedLength`, `nativeLength`, `documentURL`; the parent only accepts it for the same sequence, URL and `innerWindowId` |

Three design decisions in that pipeline are not accidental and are worth stating because they shape what "working"
would even look like:

1. **It never talks to the add-on.** It reads the add-on's local storage from the parent process. That is why it can
   style a panel browser that Zen Internet itself would never style — and also why it is a *re-implementation* of the
   add-on's matching rules rather than a reuse of them, which is where the drift in §2 comes from.
2. **It refuses to make the bridge reach the network.** `buildZenCss:562-563` drops any feature whose CSS contains
   `@import`, `url(` or `image-set(`. The comment says why: "A locally stored CSS rule can still request remote images
   or fonts. Keep this bridge fully offline."
3. **It supports the add-on's own "no style, just a background" case.** `fallbackBackgroundList` gets
   `html{background-color:light-dark(#fff,#111);}`, mirroring the add-on's fallback branch.

## 2. What actually happens today

### 2.1 The CSS builder still works — measured, not assumed

The part of the feature that does not need a browser can be run against the add-on's real published styles. Extract
`matchZenCssFeatures` and `buildZenCss` and evaluate them in a `vm` with the live `styles.json` and `css-mapping.json`
from `sameerasw/my-internet` (the repository the add-on fetches from):

```
youtube.com            matched: yes(27 features) css length: 14388
web.whatsapp.com       matched: yes(3 features)  css length: 5949
messenger.com          matched: yes(2 features)  css length: 467
gemini.google.com      matched: yes(5 features)  css length: 1800
google.com             matched: yes(5 features)  css length: 5476
example.org            matched: no                css length: 0
```

So the four sites the owner named are all covered by the add-on (2070 features over 667 site entries), and this mod's
matcher produces real CSS for each of them today. Only **one** site entry in the whole published set contains a
feature the offline sanitiser drops, which makes rule 2 above cheap rather than crippling.

**This is the half of the feature that was never broken** — measured against the add-on's *current* published data,
which also means the matcher has not drifted away from the add-on as of this check.

### 2.2 The delivery half cannot start on the build the mod is measured against

`ensureZenCssBridge()` needs `browser.messageManager.loadFrameScript` / `sendAsyncMessage` (`:660-669`). On the Zen
build this tree is measured on (`docs/zen-125b-compat-audit.md`: **1.25b, Firefox base 161.0**),
`browser.messageManager` is `undefined`, so:

- `:669` returns `null`;
- all four callers return early — `sendZenCss:739-740`, `updateZenCssBrowser:775-777`, `requestZenCssDocument:829-830`,
  `attachZenInternetPanelBrowser:957`;
- nothing is logged, because `null` is the designed "this build cannot" answer and the `console.warn` at `:722-725` only
  fires when `loadFrameScript` exists and *throws*.

That is row B of §10.9, and it is still true. Two consequences are worth adding for this report:

- **The maintenance poll pays for it.** `ZentralPanels.uc.js:2409` calls `repairZenInternetPanelCss(browsers, false)` on
  every fallback-poll tick while a panel is open. `zenCssBrowserHealthy()` (`:856-868`) is always `false` on this build,
  so every tick calls `requestZenCssDocument()` → a throwaway `ensureZenCssBridge()` → `_bgalazkaZenCssRemotenessHandler`
  already attached → `null`. No listener is leaked (the handler is installed once and removed in
  `detachZenInternetPanelBrowser`), but a preference that cannot work is being polled for as if it can.
- **A bug that is now unreachable is still in the file.** `retryPanelTask` treats a task's return value as "finished"
  only when it is **not** `false` (`ZentralPanels.uc.js:262` and `:284`). `sendZenCss:766` returns `false` after a
  successful `sendAsyncMessage`, so on a build where the channel exists, each apply is armed for another attempt even
  though it succeeded; the re-send is suppressed only by the `record.acknowledged` guard at the top of the task. On a
  build where the channel exists but the ack is late, the payload is re-sent. This is a latent defect of the *working*
  path, not of the dead one, and it is **not fixed here**.

### 2.3 Even if a transport existed, one site could still show nothing

`updateZenCssBrowser:807-809` and `getZenCssStorage:415-418` both return silently when `readZenCssSource()` yields
nothing, and `getZenCssStorage` yields nothing when the extension is not `policy.active`, has no `storage` permission,
**or lives in a different profile**. Panel browsers can be given their own container/user-context
(`ZentralBrowserIntegrations.uc.js:94-97`, `getPanelUserContextId`); extension storage is not partitioned by user
context, so that is not the cause — but the extension being inactive in the *running profile* is. The design "Not ready is not an empty theme" (`:791` comment) is deliberate and correct; the practical effect is that the feature
depends on an add-on the mod does not own, installed and active in the same profile.

### 2.4 The add-on itself does not apply inside Zentral panels

For the "some sites, some of the time" question the add-on's own mechanism matters. From `sameerasw/zeninternet`
v3.2.0 (`manifest.json`, `background.js`, `content-script.js`):

- styles are applied to a tab from `browser.webNavigation.onCommitted` (top frame only) and
  `onBeforeNavigate`, via `browser.tabs.sendMessage(tabId, {action:"applyStyles"})`;
- the receiving content script matches `<all_urls>` at `document_start` and writes `<style id="zeninternet-styles">`;
- the add-on never reads or writes anything under Zentral's preference namespace, and has no notion of a web panel.

A Zentral panel browser is an ordinary `<browser>` holding an ordinary web page, so the add-on's own content script
has no reason to treat a panel page differently from a tab page: it matches `<all_urls>`, and the add-on decides what to
apply by hostname. That is the most plausible mechanism behind "it works for some sites some part of the time" — what
was seen may not have been this mod's bridge at all. It is a hypothesis with a concrete mechanism and it is
falsifiable in one step: **if the panel styles itself with `zen.workspace.bgalazka.zen_internet_panel_css` off and the
add-on enabled, the add-on did it; if it goes plain when the add-on is disabled, the add-on did it.** Two things this
document cannot say: whether the add-on's content script actually runs inside a Zentral panel browser on the owner's
build (that is what Probe B in §5 answers), and which of the two produced any one of the owner's observations — no
console line distinguishes them, because the mod's bridge is silent by design (§2.2).

### 2.5 A second consequence the code did not intend

Zen Internet's styles are mostly *transparency*: `html, body { background: none !important; }` (WhatsApp),
`--gem-sys-color--surface: #00000000` (Gemini), `background-color: transparent` families (YouTube, Messenger). Page
transparency is `browser.tabs.allow_transparent_browser`, which this mod already treats as a native preference
(`additional/boost/ZentralBoost.uc.js:2633-2637`, and per the §10.7 policy it belongs in `externalPrefs`). If the
panel's own surface is opaque, transparent page CSS reveals **the panel's background**, not the desktop — which is why
`extension/panels/ZentralPanels.css` note 9 says "web pages inside `<browser>` render opaque backgrounds… real
transparency requires setting CSS `opacity` on `#zen-app-panel-slider` itself". The feature therefore cannot deliver
the add-on's visual result on its own; it depends on the panel-translucency settings, which are a separate feature and
a separate preference. This is not a bug in either file, but it changes what "working" means: correct CSS can land and
the panel can still look unstyled.

## 3. Why the code is in this repository at all

The git history cannot date any of it, and saying otherwise would be guessing:

```
git log --oneline -- extension/panels/styling/ZentralPanelStyles.uc.js   →  1 commit
79a22e8 2026-12-03  Add level 0, the rung that costs no timer            →  756 files, 401744 insertions
git log --reverse --oneline | head -1                                     →  79a22e8
```

`79a22e8` is the **initial import** of this checkout. There is no earlier commit, no branch, no author trail, and no
`git blame` line that predates it. So:

- **Was the bridge ever observed working by whoever wrote it?** **Yes — by the owner** (see the correction at the top):
  it applied styles "pretty reliably" for a period, which is also why the adapter exists at all. The git history still
  cannot date when that stopped; the commit message of the import is about timer levels and never mentions Zen Internet.
- **Was it written against an older Zen whose `<browser>` still exposed a message manager?** **Unknown from this
  repo.** Measured facts on the question: upstream Gecko's `FrameScriptLoader` (`loadFrameScript`,
  `removeDelayedFrameScript`) still exists in the `firefox-main` and `release` WebIDL, and
  `nsFrameLoader::EnsureMessageManager` still creates a `ChromeMessageSender` for top-level, remote, or
  `forcemessagemanager="true"` frames. The getter `MozBrowser.messageManager` is `this.frameLoader.messageManager`
  (`toolkit/content/widgets/browser-custom-element.mjs:539-547`). That is the shape the bridge was written against. It
  is **Zen's own `<browser>` path** that does not produce one on 1.25b — the same fact the video module hit
  independently (`ZentralVideoTransport.js:289-291`, `loader/ZentralMediaPlayer.js:10-12`, `TODO_OPEN_ITEMS.md:534`).
  The mod's own words for it are "do not exist on Zen 1.25" (`TODO_OPEN_ITEMS.md:534`) — a build statement, not a
  Gecko statement.
- **Was it copied from another mod?** Every string in the file is Zentral-specific (`ZENTRAL`, `[Zentral]`,
  `[BgalazkaExtension]`, the pref namespace), and the only other mention of the add-on anywhere in the tree is a
  policy note in Boost. **No evidence of copying; unknown beyond that.**

What the *code comments* say about intent is evidence of a different kind — and it is unusually specific:

- `:116-124` tears down an older bridge from "a previous hot-reloaded mod instance", and explicitly keeps a legacy
  message listener alive because "its DOM listeners *are* removable here" — i.e. someone had already debugged a
  restart/hot-reload failure and knew the channel could not be cleaned up.
- `:258-266` allows a same-origin URL change during the async storage read so that "a same-document Messenger route
  change" is not discarded — i.e. someone had already debugged Messenger specifically.
- `:224-225` observes `documentElement` because "a client-rendered site can replace `<head>` after our
  acknowledgement" — i.e. someone had already debugged a SPA that lost its styles.
- `:1031-1049` reinstalls on `DidChangeBrowserRemoteness` **and** `XULFrameLoaderCreated` because "delayed frame scripts
  are not a reliable substitute for explicitly reinstalling our bridge after that remoteness transition" — i.e.
  someone had already debugged a panel browser whose frame loader was swapped.
- `:954-983` (`repairVisiblePanelPresentation(true)`) exists because "a remoteness swap landed just after the click"
  and "only handles a transition that raced the button itself" — a race that was observed.

Those are not the comments of a design sketch. **The bridge was developed against a live browser, it was repaired
several times for real failures, and it had at least one manual recovery button** (the Triple View style repair
button, `ZentralPanelToolbar.uc.js:798-828`, shown only when `zenCssEnabled()` and Triple View is populated).

**What that evidence cannot tell us** is whether the last time those repairs were made was on a Zen build that still
had a working message manager. The repairs are all about *remoteness, SPA route changes and hot reload* — none of them
is about the channel disappearing, which is what the current build does.

## 4. The three hypotheses, on the evidence

### (a) Bad approach — **partly, but not the reason it stopped working**

Supported:

- It re-implements the add-on's matching rules instead of reusing them, and that copy can drift (as of the published
  `styles.json` it has not: §2.1 covers all four sites the owner named).
- It reads another add-on's private `storage.local` from the parent process, which is unversioned. The version the
  code names is **3.2.0** (`:78`), and the published `styles.json` still matches the shape it expects. A future schema
  change would break it silently, because every failure path in `updateZenCssBrowser` is a silent `return`.
- It requires a transport Zen does not offer panel browsers on 1.25b, with no second mechanism (§2.2).

Not supported:

- The CSS/policy half is cheap (one site entry in 2070 loses a feature to the offline rule), so "it was too expensive
  to keep offline" is not the story.
- There is no sign of a naive approach being replaced by a better one later: nothing else in the tree applies
  add-on CSS.

### (b) Abandoned feature — **possible, not provable here**

For: the last repair-oriented comments read like the end of a debugging effort; the feature is off by default
(`defaultValue: false`, `settings.json:168-172`); the shipped Settings label calls it "experimental"; the manual repair
button only appears inside Triple View.

Against: nothing in the tree records a decision to stop — no TODO row, no doc, no comment saying "this does not work
any more". `TODO_OPEN_ITEMS.md` only mentions it through the §10.9 audit.

### (c) Wrongly marked unused because other parts are not in this repository — **no**

Every part the feature needs is present *in this tree*:

- the CSS reader, matcher, builder, sanitiser: present (`:434-628`);
- the transport: present, and **dead for an environmental reason** (`:660-669`, §2.2);
- the callers: present (`ZentralPanels.uc.js:2409, 2547, 2633, 2715, 2735`;
  `ZentralSecondaryViews.uc.js:196`; `ZentralPanelToolbar.uc.js:826`);
- the preference, its schema row, its Settings toggle and its label: present
  (`extension/panels/styling/settings.json:168-172, 195-199`; `ZentralFeatureSettings.js:1086-1097, 2256-2260`;
  generated `preferences.json:4864-4869`);
- the health check and the manual repair path: present (`:856-868`, `:954-983`, toolbar `:821-851`).

Nothing is missing from the repository. The only missing thing is a **capability of the runtime**, and the runtime's
absence is recorded in this tree in two other places, from two other features, with the same sentence. So (c) is
ruled out: the code is not "unused because the rest is elsewhere"; it is unused because the API it was written
against does not exist on the build in use.

### The answer, in one sentence

**It is a real, developed, several-times-repaired feature whose working half (read the add-on's rules, build the CSS)
still works today, and whose delivery half (a frame script in each panel browser) cannot start on Zen 1.25b because
that build's `<browser>` exposes no message manager — and because it fails by returning `null` instead of saying so,
the difference between "the feature is off", "the add-on is not installed" and "this Zen cannot" is invisible in the
console.**

## 5. What would settle the rest (one read-only probe, no code changes)

`tools/console/zen-css-probe.js` asks the chrome side the questions this document cannot answer from source. It is
read-only: it queries the panel's `<browser>` elements, the preference and the extension's state, and prints them.

**How to run it:** open a panel (Messenger, WhatsApp, Gemini, YouTube) so the panel browser exists, open the Browser
Console (`Ctrl+Shift+J`), paste the file's contents, and send the whole report back.

```
[zentral zen-css probe] add-on id = {91aa3897-2634-4a8a-9092-279db23a7689}
[zentral zen-css probe] pref zen_internet_panel_css = <true|false>
[zentral zen-css probe] appinfo = <version>
[zentral zen-css probe] zen internet add-on = {"version":"…","active":true|false,"hasStorage":true|false}
[zentral zen-css probe] panel browsers = <n>
[zentral zen-css probe]   [0] {"url":"…","connected":true,"hasMM":false,"loadFrameScript":"undefined",…}
```

What each answer changes:

| observation | what it means |
| :-- | :-- |
| `panel browsers = 0` | the panel was closed before the probe ran, or the panel lives in a different container (`#bgalazka-super-panel` is queried too). Re-run with the panel visibly open. |
| `hasMM: false` (expected on 1.25b) | §2.2 stands: this build cannot run the bridge, and the feature is inert no matter what the preference says. |
| `hasMM: true` | the diagnosis in §2.2 does not apply to the owner's build. That is new information and the next step is to find *where* the manager comes from rather than to rewrite anything. |
| `zen internet add-on` = `"not installed in this profile"` or `active: false` | §2.3: the CSS builder has nothing to read. Nothing else can work until the add-on is installed and enabled in this profile and has fetched its styles once. |
| `pref … = false` | the feature is simply off (its default). This is one of the three states §2.2 says cannot be told apart in the console. |

**The one question the chrome side cannot answer** is which `style` element is in the page, because that lives in the
content document. The probe prints the snippet to paste into the panel page's own console (right-click → **Inspect** →
Console):

```js
({
  ours: !!document.getElementById("zentral-zen-internet-styles"),
  oursLength: (document.getElementById("zentral-zen-internet-styles")?.textContent || "").length,
  addon: !!document.getElementById("zeninternet-styles"),
  addonLength: (document.getElementById("zeninternet-styles")?.textContent || "").length,
  headChildren: document.head?.children.length || 0,
})
```

`addon: true` with `ours: false` is the §2.4 hypothesis confirmed: what styles the panel is the add-on, not this
bridge. Both `false` means neither path reached the page — and if `hasMM` was `false` at the same time, §2.2 explains
why this mod's half never arrived.

## 6. Options, with what each costs

The §10.9 audit listed these; this document adds the evidence each one now rests on. **None of them is done here.**

1. **Retire the bridge and the feature** (delete the frame script payload, the four callers, the preference, the
   settings row, the repair button). Cost: a working CSS builder goes with it; if a future Zen exposes a channel, the
   feature is gone. Needs an owner decision, and §10.9's rule — nothing deleted before approval — applies.
2. **Re-implement delivery on a window actor.** The tree already has a working pattern:
   `ChromeUtils.registerWindowActor` with `safeForUntrustedWebProcess: true` and
   `browser.browsingContext.currentWindowGlobal.getActor(...).sendQuery(...)`
   (`ZentralVideoTransport.js:50-110`, `291-330`; actor at `additional/video/content/ZentralVideoActor.sys.mjs`).
   The CSS half needs no change; the actor would inject the same `<style id>` and answer the same ack shape, so the
   parent's health/probe logic (`:814-859`) survives. This is the only option that makes the feature work on 1.25b.
3. **Gate it off honestly.** One flag (§10.9 proposal D) plus one line where the feature gives up, so
   Settings can say "this Zen does not support panel CSS" instead of showing a switch that does nothing. Cheapest; it
   converts a silent failure into a stated one without deleting anything.
4. **Leave it exactly as it is.** Defensible only if the feature is intended for a future/older Zen; in that case the
   Settings description should say so, because "experimental" currently implies "may work here".

## 7. Invariants this document relies on (so a later edit cannot make it wrong silently)

- `ensureZenCssBridge` returns `null`, not a throw, when there is no channel `:660-669`.
- No second mechanism exists in `ZentralPanelStyles.uc.js`: no `ContentStyles`, no injected sheet, no
  `wrapJSObject`/`contentDocument` path. (`tests/frame-script-audit.test.cjs` asserts this.)
- The preference defaults to `false` and is read only through `zenCssEnabled()` `:345-351`.
- The offline sanitiser (`@import` / `url(` / `image-set(`) is not a formality: it is why the bridge never needs the
  network, and it is why a future actor must use the same builder rather than injecting the add-on's CSS verbatim.

# The owner's §8 questions, answered where the tree answers them (A8)

Seven of the fifteen questions in `TODO_OPEN_ITEMS.md` §8 do not need the owner: the answer is a fact about this
repository, or it is already on the record from an earlier round. Answering them from the tree shrinks his list to the
ones only he can decide. **Nothing here is a preference change** — every answer is a read of code or of a record that
already exists, and each names the line that decides it.

Answered here: **Q1, Q3, Q5, Q6, Q7, Q8, Q10**. Left open: **Q2, Q4** (hardware facts; they block nothing). Left to him:
**Q9, Q11, Q12–Q15**, plus the new **Q16–Q19** from §11 (playlist).

---

## Q1 — which of the two pastes was which? **Answered: neither is stored; the assumption is stated, not proven**

The question was whether the faster paste (5.8 ms average frame) was "no mods" and the slower one (6.4 ms) "mods without
Zentral". The two runs were pasted into the conversation, not written to a file, so the tree cannot settle it:

- no file under `docs/` contains either frame table, and no probe writes a "which profile was this" field — the reveal
  history pref (`zen.workspace.zentral.diagnostics.reveal_history`) stores labelled *reveal* runs, not A–F profiles;
- the row in `TODO_OPEN_ITEMS.md` §2 (`E` = wanted mods, no Zentral; `F` = no mods at all) already carries `(assumed)`
  next to both, which is the honest state.

**What is safe to use:** the ordering *as an assumption* — more mods, slightly heavier — and not as a measurement. The
conclusion the performance work needed (that Zentral is not the expensive part) holds either way, because the Zentral row
is the one that moved least. If he wants it settled, the cheap fix is a label in the probe that records *which profile*
alongside the run; the reveal-history mechanism already does exactly that for its own runs.

## Q3 — did he set `sidebar-keep-hover.duration` to 450 and the edge offset to 250? **Answered: no mod of this tree writes either pref**

The question arose because a fresh profile has 150 and 200 and his had 450 and 250, which looked like a mod doing it.

- **Nothing in this tree writes them.** A search for setter calls on `zen.view.compact.sidebar-keep-hover.duration` and
  `zen.view.compact.outside-window-edge-offset.horizontal` outside `*.standalone.*` returns **no `setIntPref` /
  `setPref` calls at all** — only readers and one settings *row*.
- The readers are `extension/panels/interaction/ZentralPanelHover.js:1428` (clamps the value it reads into the panel grace
  window, `250…2000`) and `additional/tabs/compact-hover/ZentralCompactHover.uc.js:561` and `:740` (reads it as a
  tunable, and **observes** it so a change applies live).
- `extension/settings/controllers/ZentralNativeBrowserSettings.js:60` and `:67` are **settings rows**: they expose the two
  Zentral-shipped prefs to the Settings window with the values it read (`0` fallback), it does not write them.
- `additional/tabs/compact-hover/standalone.json:20` lists the pref as one the standalone build *owns*, which is a build
  manifest, not a write.

**So the 450/250 came from outside this tree** — another mod, a Zen default change between versions, or hand editing. The
mod only *follows* the value. The practical consequence recorded in §10: the clamp at `:1428` means a very large
keep-hover value cannot stretch Zentral's own grace window past 2 s, which is intended.

## Q5 — is the idle cost there right after a restart, or only later with Messenger/WhatsApp panels loaded? **Answered: it is `widgets`**

Already settled on the record (§7b): the idle cost showed up with the **widgets** group on, and the panel-group
measurements that followed did not reproduce it as a panel cost. The rest of that row — "read the on/off difference, test
several scenarios" — is the method that produced the answer, not an open question.

The consequence is already implemented: the idle budget became a gate (`tests/zen-css-idle-bench.test.cjs`, 7 checks)
rather than a one-off measurement, so a later regression in the idle path fails a test instead of waiting for a paste.

## Q6 — how many tabs and panels, and is a video playing during the tests? **Answered: every probe records its own load**

The number varies per run, and that is the point: **each probe writes the load it saw with its own record** — tab count,
open panels, and whether a video was playing are captured with the run, not taken from an assumption. Two probes do this
explicitly:

- `tools/console/zen-css-probe.js` records the panel browsers it found (url, connected, `hasMM`, `remote`, window id) with
  the phase-0 baseline it writes to `localStorage["zentral.zenCss"]`;
- the reveal-history mechanism stores a labelled run per paste, so a run is comparable only with runs of the same label.

**So the answer is "it varies, and here is how it varies"** — which is exactly what the question was reaching for.

## Q7 — hardware acceleration, GPU, Windows build? **Answered, on the record (§7b)**

Hardware acceleration **on**, **GTX 1660 Ti**, **Windows 11 24H2 (build 26100.9711)**. Nothing further to ask; the
performance rows in §2 were read with that known, which is why the frame-time numbers are comparable across rounds.

## Q8 — which Transparent Zen features are on, and which Arc blur values? **Answered: the list is `LIGHT_TARGETS`**

The features the light profile touches are not a guess and not a survey question — they are an explicit, frozen list in
`additional/boost/ZentralBoost.uc.js:3336-3360`:

| group | entries |
| :-- | :-- |
| Arc 2.0 blurs (px) | compact sidebar, URL bar, find bar, media player, media cover — each turned **off** as `0px` |
| Arc 2.0 toggles/ints | menu animations off, tab hover animations off, player glow off, tab switch / tab loading / URL bar animation `0`, loading bar blur off |
| Transparent Zen (`mod.sameerasw.*`) | tab switch animation off, animation speed `"0"`, shadows off, **page background blur `0px` — only when the profile is applied with `{ looks: true }`** |
| Zen Library Tweaks | library content animation off |

Three properties worth keeping in view, because they answer the *intent* behind the question:

1. **The page background blur is the only "look"** and it is not taken by default — everything else is a cost with no
   picture attached (`:3355-3356`);
2. **every entry has an explicit `off` value and a `kind`** (`px` / `bool` / `int`), so undo is exact and does not depend
   on remembering an old value (`:3436` pushes `{key, kind, value: row.from}` before writing, `:3448-3452` pops it back — the exact
   previous value, per entry);
3. **`allow_transparent_browser` (`:2637`) is a different pref**, used by the browser surface, not by this profile — it is
   not part of the light list and Q8 does not change it.

The Arc blur *values he actually uses* therefore do not need to be asked: the profile's job is to produce a known-off
state and an exact undo, and it reads the current values when it takes them.

## Q10 — playlist entry point **Answered, on the record (§7b / §2.2)**

Settled: the entry point is the **external Tab Groups 1.6 YouTube header**. The proposed default — **keep watched tabs**,
with any destructive cleanup as a separate, explicit action — stands. This is why Q16–Q19 (how a *new* item is added and
removed) are separate questions about the queue's UI, not about the entry point.

---

## What is left, and why

| question | state | why it is his |
| :-- | :-- | :-- |
| Q2 | open, **blocks nothing** | whether the 2560×1440 panel is 180 Hz is a hardware fact about his desk |
| Q4 | open, **blocks nothing** | a second monitor explains a pointer reading; no work depends on it |
| Q9 | his | mini player: external program (mpv + yt-dlp) or all inside the browser — a product decision |
| Q11 | his | priority order between features |
| Q12 | his | how much "core functionality" hardcore mode keeps |
| Q13 | his | whether Boost may write other mods' prefs (with a visible list and one-click undo) |
| Q14 | his | game profile: transparency (needs a restart) or blurs/animations only |
| Q15 | his | which zen-notes ideas he wants |
| Q16–Q19 | his | playlist: add-button shape, what "active" means, delete scope, deleting the playing item |

**One correction to the count, for the record:** §8's heading used to say "*nine* of the fifteen are answered from the
tree". The number that this document actually answers is **seven** (Q1, Q3, Q5, Q6, Q7, Q8, Q10); Q2 and Q4 are open but harmless,
and six decisions plus four new playlist questions remain his. The heading now says seven. A test (`tests/owner-questions-answered.test.cjs`) fails if the two disagree again.

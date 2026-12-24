# Zentral — AI rules

## Advanced-model review option

For especially difficult work requiring specialized decisions (for example, an implemented feature still fails after an attempted fix), add an escalation entry to `work/advanced-model-review.md`, linked to the existing authoritative TODO item. Record the observed behavior, attempted fixes, evidence, constraints and specific open questions; mark the original task BLOCKED when it needs that inspection. Do not imply a model has been invoked or a fix verified merely because an item was escalated.

The advanced model should read the escalated items, research why they fail, and produce a detailed plan for a smaller AI to follow. It may include code snippets and step-by-step instructions; distinguish hypotheses from evidence and include safety constraints, regression tests and real-environment checks. The owner supplied the available review for `VIDEO-AUTOPLAY-OBS`; guarded candidates now await real Zen testing. Do not request another review or claim playback success; see `work/advanced-model-review.md`.

## Version bumps

When the main mod version is bumped (in `theme.json`, `UPSTREAM.json` `extended_version`, `loader/Zentral.uc.js` `// @version`, `loader/ZentralRuntime.js` `VERSION`, and the `vX.Y.Z` settings badge in `ZentralSettingsShell.js`), every standalone sub-module under `additional/` must be bumped to the same version **even if it had no code changes**.

Reason: Sine installs each `additional/<module>/` folder as an independent mod. The end user sees the `version` in each standalone `theme.json`/`standalone.json`/`standalone.lock.json` and the `// @version` header in each `.standalone.uc.js`. If a standalone module lags behind the main mod version, the user cannot tell whether they have the most up-to-date code.

Files to update per standalone module (`additional/<module>/`):

- `theme.json` — `"version"`
- `standalone.json` — `"version"`
- `standalone.lock.json` — `"version"`
- `<Module>.standalone.uc.js` — `// @version`, `const __ZENTRAL_STANDALONE_VERSION__`, and the build placeholder comment `Placeholders replaced by the build: X.Y.Z.`

Also update:

- `loader/ZentralRuntime.js` — `// @version` and `const VERSION`
- `INSTALL.md` heading (one version per release), the version badge and the "Extended X.Y.Z uses Zentral…" line in `.github/README.md`
- Any other `README.md`/`docs/*.md` that cite the old version

`node tools/sync-version.cjs` does all of the above in one step: it raises every listed place to the highest version found in the repository (`--set X.Y.Z` to choose one, `--check` to only report drift; `tests/version-sync.test.cjs` fails on drift). Per chunk: `node tools/build-standalone.cjs --bump && node tools/sync-version.cjs && node tools/build-standalone.cjs`.

After a bump, run `node tools/build-standalone.cjs` (regenerates the bundles and lock files; do not hand-edit the lock files' versions) and `node tools/build-preferences.cjs` (keeps the root `preferences.json` in step with the schema), then `node tools/build-standalone.cjs --check` and `node tests/standalone.test.cjs`. After changing settings placement, run `node tools/organize-layout-order.cjs` before building preferences.

**Always end a chunk with `node tools/check-settings-consistency.cjs`.** A `schema` row with no `settings` entry generates a preference that the dialog never renders — exactly the OW-61 bug, where `clock.mode`, `timer.end_sound`, `timer.end_notice` and `weather.places` were shipped but invisible for two releases because this check lived outside the chain. It must print `catalog checks passed`.

**Also run `node tools/lint-names.cjs`** (needs `npm i --no-save eslint@9.15.0`): a missing name inside `try/catch` fails silently. Fix the name; add an exception in the tool only after reading the code.

Never leave a standalone module at an older version than the main mod. Verify with `grep 3.0.2` (or whatever the prior version was) after a bump to confirm zero stale references remain.

**When `BUILD` in `additional/video/ZentralVideoPreview.uc.js` changes, change
`EXPERIMENT_BUILD` in `additional/video/content/ZentralVideoActor.sys.mjs` and
`additional/video/content/ZentralVideoFrame.js` in the same commit.** The parent refuses a
helper whose build differs ("helper-version: Stale helper"), and no restart can reconcile two
different constants — the owner restarted into the same error for a whole round.
`tests/video-build-contract.test.cjs` enforces it: one build string, one helper id, three files.

**Edit the build string in `additional/video/build.json`, never in the three files by hand**, then
run `node tools/sync-video-build.cjs` (or `--set <build>` to do both). The record is the only
authority: a drifted source file is repaired from it, never obeyed, so a parent bumped on its own
cannot rewrite the helpers to match the mistake. `--check` is safe to run anywhere and writes
nothing.

## When a test goes red (triage)

A red test is information, never an obstacle. It says one of two things: **the source is wrong**, or **the test
describes a rule that changed**. It never says "the assertion is inconvenient" — so the assertion is the last thing
anything touches, and only with a document that says the rule changed.

**Read the failure before touching anything.** The message names the file, the line and the expectation; the test's own
header comment says which rule it defends and, often, which bug it was written for. A test whose header states a defect
you just reintroduced is doing its job. Fix the source.

**The three supported ways to make a red test green**

1. **Fix the source.** The default answer, and the one that needs no justification.
2. **Fix the test — only when a doc/TODO says the rule changed.** Then quote that document in the commit message and
   say which rule changed and why. Two tests in this tree carry a `FAKE-SUBSET:` note for exactly this: a fake that
   was *tightened*, with the real file's surface as the reference.
3. **Tighten a fake.** When a fake answers more than the real thing does, the fake is the defect. Make it answer less
   (`tests/fake-vs-real.test.cjs` enforces this direction): never add a method to a fake just to keep a test green.

**Forbidden, in every case**

- Deleting an assertion, an expectation, a `console.log` that is the test's own proof, or a whole test file.
- Widening a regex, a match or a comparison so the failure stops matching.
- `|| true`, `try { … } catch {}` around an assertion, `--passWithNoTests`, `t.skip`, a commented-out case.
- Loosening a fake to answer something the real file does not answer.
- Reordering the verify chain, or running a subset and calling it the suite.

**The verify chain is the definition of green** (run it in this order, and do not skip a step because the change
"cannot affect it"):

```
node tools/build-standalone.cjs --bump             # new patch version (owner policy), then sync-version + rebuild below
node tools/build-standalone.cjs --check            # "Standalone packages are up to date"
node tools/build-z-map.cjs --check
node tools/tests-baseline.cjs                      # "N/N test files passed"
node tools/check-settings-consistency.cjs          # "catalog checks passed"
```

**One command for the read-only part:** `node tools/verify.cjs` runs the build checks (preferences, standalone,
settings, z-map, TODO, console clipboard) and then every test file in parallel; it prints only failures and the total
time and exits non-zero on any failure. `--jobs N` overrides the worker count (default: CPU count). It never bumps or
rebuilds, so the `--bump` step above stays a separate, earlier command.

**Owner policy (2026-12-12): every rebuild of the standalone packages raises the version.** Run
`node tools/build-standalone.cjs --bump && node tools/sync-version.cjs && node tools/build-standalone.cjs` (the whole repo moves to the
new patch version, see Version bumps above). `--keep-version` is only for a rebuild the owner explicitly pins. A red test that
passes when its own file is run alone is an ordering or shared-state defect: fix the leak, do not retry it.

**Prove the fix, then prove the test.** Fixing the source is half the job: a test that has never failed proves
nothing. Re-introduce the defect on purpose (a `/tmp` copy of the file first), watch the test fail with a message that
names the defect, then restore the file and watch it pass. Record both outcomes in the commit message. Do this for
every rule a task exists to protect; where the rule is a count or a list, the failure must name the number.

**When the test is right and the source is right, the test is measuring the wrong thing.** That is a test defect:
rewrite the *measurement* (read the source through the tree's own reader, e.g. `tests/helpers/read-notes-source.cjs`,
not one file; wait for the real event instead of a timer) and say so. Do not weaken the rule.

## Feature lifecycle contract (instructions for future AI edits)

Source: `loader/README.md` — Core schedules and owns work; features own behavior. Do not add feature-specific preferences, DOM selectors, visual changes or native patches to the scheduler. Existing sidebar geometry/appearance code is legacy ownership, not a pattern for new features.

1. Sine loads only `loader/Zentral.uc.js`. Source loading must synchronously register definitions/factories; it must not start a feature, patch native objects or wait on a promise. Never register each `.uc.js` independently.
2. Catalog IDs are unique. `requires` lists services that must be active before initialization. `sources` lists panel parts that must be declared. `contextDependencies` documents the shared panel context and is not an ordering graph. Missing required dependencies block only their consumers; optional files must have optional callers.
3. Core completes the entire declaration pass before validating registrations, loads owned CSS in catalog order, then waits for native restoration. It re-reads live native promises after each barrier because managers can be created while another service restores. Rejected barriers are reported; closing the window cancels the wait. An unresolved native restoration promise remains a visible waiting state, not permission to mutate partially restored tabs.
4. `init({ shared, runtime, lifecycle })` is synchronous and runs once. Core marks it initializing before calling it and coalesces reentrant activation requests. Return a disposer or a service with `destroy()`. Register partial cleanup with `lifecycle.own()` **before** fallible work. A failed initializer is rolled back and reported, not blindly replayed. Existing legacy feature cleanup remains supported.
5. A preference being true does not prove its native hooks exist. Use `lifecycle.watchNative()` for lazy or replaceable browser APIs. Put availability probes and attachment behavior in the feature; the core watcher owns bounded startup checks, live preference subscriptions, event-driven recovery and rollback. `resolve` must be read-only and return a stable object identity or null. `attach` is synchronous and receives a fresh child scope. Return a disposer or service with an optional `isCurrent()` to detect same-object hook replacement. Never query properties with side effects just to test readiness.
6. Watchers make five startup checks over roughly 6.2 seconds, then stop scheduling checks. Native events or an explicit interaction can still recover a late API. Declare only relevant events/topics; do not add permanent polling or a full-document subtree observer. Synchronous capture recovery is appropriate only when hooks must exist before a native interaction. `onReadyEvent(event)` can prime that one interaction because listeners installed during dispatch may miss it.
   A feature that still owns a permanent `setInterval` or a subtree observer must list it in `docs/perf-feature-cost-*.md` with its measured cost, or it is a defect.
7. `enabled` must read the saved preference live. False detaches the native attachment, cancels timers and removes its event/topic listeners; only its preference subscription remains. Do not reset user choices at startup. Native method restoration must compare exact descriptor ownership so another mod's newer hook is never overwritten. Captured old wrappers must become inert after disposal.
8. Use scope `listen`, `observe`, `preference`, `setTimeout`, `requestAnimationFrame`, and `own` rather than unowned work. Scope teardown is idempotent, reverse ordered and continues after cleanup errors. For async work, capture the child scope and check `child.active` after every await before touching DOM/native state. Aborting a request is preferable when supported. A feature-specific controller may keep its existing cancellation generation.
9. Create the coordinator cleanup array **before** publishing lazy context getters or calling `prepareParts(ctx, cleanupFns)`. Pass that array explicitly. Core must never invoke `ctx.cleanupFns` or other lazy getters during preparation: their backing lexical bindings may not yet exist. Descriptor snapshots must use `Object.getOwnPropertyDescriptors`, without reading property values. Optional panel preparation must publish reversible configurable context properties only, register cleanup immediately, and yield before activation. Core isolates preparation failures and restores context descriptors. Nested shared-object mutation during preparation is forbidden: core cannot infer how to reverse it. Required-part failure blocks its coordinator; optional-part failure must not break other parts. Parts activate once, in the coordinator's documented order.
10. Removing a feature means removing its catalog entry, owned CSS/settings metadata and optional callers together. Keep required dependency errors explicit. Do not delete shared controllers used by other owners. Test the installation both with and without optional files. Module-level developer switches remain restart-scoped; feature preferences can be live. Do not imply that a module toggle hot-unloads its dependents.

## Minimal native integration pattern

```js
ZentralRuntime.register({
  id: "my-feature", // same ID as the catalog
  init({ lifecycle }) {
    lifecycle.watchNative({
      name: "native-binding",
      prefs: [MY_PREF],
      enabled: () => Services.prefs.getBoolPref(MY_PREF, false),
      resolve: () => findReadyNativeObject(), // stable identity; no mutation
      events: ["activate", "aftercustomization"],
      attach(native, child) {
        const release = installOwnedBehavior(native);
        child.own(release); // register immediately, before the next operation
        return { isCurrent: () => stillOwnsNativeHooks(native) };
      },
    });
    // Core already owns lifecycle; returning a separate service is optional.
  },
});
```

`runtime.snapshot().features[].nativeBindings` reports waiting/active/disabled state, attachment attempts and the last error. A feature can be initialized while its native binding waits. Use this status when an enabled setting appears ineffective; do not suppress the error or force its preference off and on.

## Standalone bootstrap contract

The video standalone bootstrap mirrors source/construction contracts. Keep both implementations aligned when changing the loader. Never add guide headers or run formatters inside `zentral/upstream/1.1.0`.

## Work lists (which file is the plan)

`TODO.md` (repo root) is the only work list. Old lists are in `docs/archive/todo-2026-12-08/` and are never work.
Finished tasks are deleted from `TODO.md` and appended as ONE line to `docs/LEGACY_done_rows.md`.
Follow the 'Working contract' at the top of `TODO.md`. The root list is the authoritative order and status; linked
`work/` files hold only overflow details. Run `node tools/check-todo.cjs` after any work-list change; it checks structural
integrity and size, not whether an item is true or live-verified.

## .git folder

user may send to AI full project file, and ask to update it with changes and give back, Always dont include .git file (drop and replace on root folder may destroy unfinished uncommited diffs and change what is staged and what not just avoid it)

## Delivering changes

The owner now works with Git-based AIs: commit changes to the repository. Do not create or present ZIPs unless the owner asks for one in chat. Never include `.git` in any archive that is requested.

## Moving a node that holds a `<browser>`

A remote `<browser>` loses its browsing context when its subtree is removed and inserted again. Every move of a node that
contains one — in BOTH directions, entering and leaving a view — must use `moveBefore()` after
`ZentralMediaPlayer.preserveAcrossMoves(browser)`. `appendChild`, `insertBefore`, `append`, `replaceChildren` and `after()` are
forbidden on such a subtree except in one named fallback function that (a) is used only when `moveBefore` is missing or
threw, (b) afterwards re-checks `ZentralMediaPlayer.hasLiveDocument(lease)` and rebuilds the entry at its saved position,
and (c) reports through `watchFailed` so the failure is visible under the `zent` console filter. A change that adds a second
move helper instead of using the shared one is wrong.

## A fix may not stop a neighbour

When a fix makes one surface (sidebar card, Big card, cloned preview, Notes frame, fullscreen) stop, hide or release another,
the commit must name both surfaces and carry a transition test that walks the pair in BOTH directions and asserts: exactly one
player is visible, the clock of the surviving player still advances, and no `data-*` attribute describes a surface that does
not exist. "The symptom is gone" is not evidence; the transition table is. (Origin: the Big-embed visibility fix of 2026-12 that
made the large-video button crash playback.)

## No silent catches on move, lease and top-layer paths

`catch (_) {}` is forbidden in `queueBig*`, `setQueueBig`, `queueTopLayer`, `playWatch`, `unloadWatch`, `ZentralMediaPlayer.open/release`
and every function that reparents. Use `watchFailed(label, error)` (visible under the `zent` filter). `tests/` must contain a
test that counts empty catches inside those function bodies and fails above zero.

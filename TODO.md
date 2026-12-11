# TODO — current work queue

## Contract
- Done in code = done. The owner reports problems when seen; a report creates a new bug row.
- States: READY (actionable), BLOCKED (named dependency), HOLD (owner decision), REVIEW (needs triage).
- One task per commit. Bugs need a failing regression test first. Fakes are not Zen.
- Maximum 40 rows. Idea-only work lives in docs/IDEAS.md. Remove completed rows promptly and record one line in docs/LEGACY_done_rows.md.
- Notes source remains out of scope until the owner approves named inspection or a public contract is established.
- Run `node tools/check-todo.cjs` on every list edit and the AGENTS.md verification chain before each commit.

## List — next first
- [ ] **VIDEO-CHAT-LAYOUT** · REVIEW · Big/sidebar chat layout: report remaining problems · [details](work/current-queue.md#video-chat-layout)
- [ ] **VIDEO-AUTOPLAY** · REVIEW · Verify the guarded playlist autoplay candidate in Zen; permission fallback remains on hold · [details](work/current-queue.md#video-autoplay)
- [ ] **PERF-TOGGLE** · REVIEW · Isolated panels/Boost/Game Mode suspend-resume cost · [details](work/current-queue.md#perf-toggle)
- [ ] **PERF-PAINT** · REVIEW · Explain chrome-document paints while video plays · [details](work/current-queue.md#perf-paint)
- [ ] **TRIPLE-1** · REVIEW · Triple View startup and remembered Notes height · [details](work/current-queue.md#triple-1)
- [ ] **OW-123** · BLOCKED · Duplicate favicon-only Notes row after restart · [details](work/current-queue.md#ow-123)
- [ ] **COMPACT-1** · REVIEW · Compact sidebar reveal and hold · [details](work/current-queue.md#compact-1)
- [ ] **PANEL-ALT** · REVIEW · Alt+click / Ctrl+Alt+click lag and duplicate window · [details](work/current-queue.md#panel-alt)
- [ ] **POLISH-1** · REVIEW · Polish labels and live language switch · [details](work/current-queue.md#polish-1)
- [ ] **NOTES-FILES** · REVIEW · Trash / Show in folder: investigate only if still broken · [details](work/current-queue.md#notes-files)
- [ ] **AGENDA-1** · REVIEW · Agenda favicon colour vs reminder/event colour · [details](work/current-queue.md#agenda-1)
- [ ] **CSS-12** · REVIEW · Zen Internet styles in web panels · [details](work/current-queue.md#css-12)
- [ ] **VIDEO-QUEUE-RESTART** · READY · Playlist queue should survive browser restart · [details](work/current-queue.md#video-queue-restart)
- [ ] **VIDEO-RESTORE** · REVIEW · Clarify what disappeared after restart · [details](work/current-queue.md#video-restore)
- [ ] **T3.3** · BLOCKED · Drag Notes rows to reorder · [details](work/current-queue.md#t3.3)
- [ ] **VIDEO-AB** · BLOCKED · Keep A–B marks across a replaced player document · [details](work/current-queue.md#video-ab)
- [ ] **VIDEO-SETTINGS-RACE** · BLOCKED · Queue settings reply order · [details](work/current-queue.md#video-settings-race)
- [ ] **VQ-5.3** · BLOCKED · Live-stream waiting limit · [details](work/current-queue.md#vq-5.3)
- [ ] **VQ-4.10** · HOLD · Missing seek strips (owner decision) · [details](work/current-queue.md#vq-4.10)

## Details

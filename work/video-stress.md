# Video stress details

### VQ-10.5 · Stress report console coverage
- Change: Count attributable console errors and rejections without messages or private paths, reporting unavailable coverage honestly.
- Gate: Standalone attribution and cross-process/new-window event delivery are not verified.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.6 · Stress report ownership sensors
- Change: Measure queue timers and card observers with correct ownership, refresh and cleanup.
- Gate: Whole-window wrappers include unrelated and omit pre-existing timers; establish attribution before reporting queue leak counts.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.7 · Queue idle matrix
- Change: Measure idle, poster, playing, paused and hidden states with cleanup and bounded reporting.
- Gate: Depends on VQ-10.6 and a safe isolated queue/restoration contract; never run against data to keep.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.9 · Autoplay chain stress scenario
- Change: Run an isolated three-item queue and report autoplay and advancement per entry.
- Gate: Requires safe queue isolation/restoration and usable autoplay observation.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.10 · Failure-path stress scenario
- Change: Exercise invalid and offline items without treating an unverified provider condition as fact.
- Gate: Requires safe queue isolation and provider failure evidence.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.11 · Queue management stress scenario
- Change: Run reproducible seeded add/remove/reorder operations, with cleanup.
- Gate: Requires safe isolated queue and restoration contract.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.12 · Queue lifecycle stress scenario
- Change: Exercise repeated open/play/Big/close cycles and report real retained resources honestly.
- Gate: Requires queue isolation and valid queue-specific ownership attribution.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.13 · Send-active-tab stress scenario
- Change: Check send-active-tab eligibility and behavior without disclosing tab URLs or damaging owner data.
- Gate: Requires a disposable test tab and safe isolated queue restoration.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.14 · Window and focus stress scenario
- Change: Exercise window focus, tab changes and minimize/restore while a disposable queue plays.
- Gate: Requires safe isolated queue and owner-controlled live window actions.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.15 · Embed zoom stress scenario
- Change: Compare embed and normal-tab zoom in a safe same-origin/container setup.
- Gate: Depends on VQ-8.1 live zoom evidence and safe isolation.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.20 · Stress queue resume and failure scenarios
- Change: Cover VQ-1.8–1.24 scenarios where they can be measured safely.
- Gate: Requires earlier stress sensors and safe scenario/ownership contracts.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

### VQ-10.21 · Stress queue input and live-item scenarios
- Change: Cover VQ-1.25–1.32 scenarios where they can be measured safely.
- Gate: Requires earlier stress sensors and safe scenario/ownership contracts.
- Where: additional/video/ and the named integration surface
- Owner check: Exercise the named behavior in a disposable Zen profile without sharing titles, URLs or note text.

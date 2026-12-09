# Additional reconciliation details

### NOTES-SLOT-LIVE · Notes sheet and panel geometry in Zen
- Change: Verify existing docked and floating-panel reserve, Notes sheet move/resize, Triple View gap edges, and focus behavior; investigate only a reproduced mismatch.
- Gate: An old handoff described floating reserve as unimplemented, but the current floating panel code reads the reserve. Its complete behavior and real Zen geometry remain unverified; do not treat the old wording as a fresh bug or read the restricted Notes monolith.
- Where: extension/panels/floating/ZentralPanelEnhancements.js; tests/notes-slot-geometry.test.cjs; tests/panels-geometry.test.cjs
- Owner check: In a disposable setup, open Notes with docked and floating panels, resize the sheet and close it; check panels reclaim space and typing focus stays where expected.

### NOTES-PARK-LIVE · Notes/Agenda parked sidebar rows
- Change: Check that Notes and Agenda rows still open and retain their labels/icons when placeholder parking is enabled, and that normal tabs are unaffected.
- Gate: The parking pref and fake guard tests exist, not live acceptance. Process-count comparisons need the same load before and after; do not infer a leak from one reading.
- Where: additional/notes/settings.json; tests/ow-88-park-pseudo-tabs.test.cjs
- Owner check: Open a disposable note and Agenda item from the sidebar; verify their labels and icons after use.

### NOTES-IDLE · Calendar work while Notes is closed
- Change: Determine whether the Notes calendar repaints while its card is closed before changing its timers or observers.
- Gate: A historical run could not attribute its mutations; the existing idle probe distinguishes open/closed/absent. The off setting does not mean all Notes work is suspended.
- Where: tools/console/measure-idle.js; docs/archive/todo-2026-12-08/TODO_notes_roadmap.md (OW-144 follow-up)
- Owner check: Compare the idle probe with Notes open and closed; share bounded component counts, not note content.

### NOTES-DESIGN · Notes privacy and Settings layout choices
- Change: Preserve separately the optional encryption-at-rest idea, default floating sheet size, whether Reminders deserves its own Settings tab, and the separately raised Notes-over-Big layering choice.
- Gate: These are product choices, not established defects or approval to implement encryption; key loss could make notes unrecoverable. Existing Notes discoverability places Reminders in Links & history. The later z-height map describes a focused standalone Notes popover and an unfocused fallback; the old “not a popover” description is superseded, not proof of current Zen behavior or a new change request.
- Where: docs/NOTES_DISCOVERABILITY.md; docs/archive/todo-2026-12-08/TODO_handoff.md §7
- Owner check: If a choice is promoted, approve its behavior and a disposable-data check first.

### BOOST-MEMORY · Compare Boost and OS memory readings
- Change: Compare Boost's estimated process memory with Windows Task Manager at the same moment and identify which OS column is used before proposing label changes.
- Gate: Resident estimates and Windows private working set are different measurements; a difference alone is not proof of a leak. Treat this as low priority and avoid capturing titles or paths.
- Where: additional/boost/ZentralBoost.uc.js; docs/PLAN_DIAGNOSTICS.md
- Owner check: With a disposable test session, report both totals and the Task Manager column, without private tab details.

### SINE-INPUTS · Verify Sine text fields and standalone installs
- Change: Check that Sine renders string placeholders and saves typed values correctly, and that the standalone packages load and clean up independently.
- Gate: Existing build and fake tests establish package structure, not real Sine rendering, input timing or installation behavior.
- Where: docs/SINE-MODULAR-INSTALL.md; tools/build-standalone.cjs
- Owner check: In a disposable profile, install one standalone package, edit a harmless text setting, reopen it and disable the package.

### NOTES-EXPORT-LIVE · Export notes with pictures
- Change: Check the already-implemented ZIP with picture assets, single HTML with embedded pictures and print/PDF behavior in real Zen.
- Gate: Fake asset and export tests are not proof of real filesystem, browser rendering or print behavior; never use private notes for the check.
- Where: tests/notes-export-zip-pictures.test.cjs; additional/notes/
- Owner check: Use a disposable note with one picture, export it and open the result outside Notes; check the picture appears.

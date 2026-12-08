# Boost lifecycle

### BOOST-TEARDOWN · Check Game Mode after Boost reinitialization
- Change: Boost now unregisters its Hardcore-release unload listener on disposal; an already queued old callback cannot release a replacement instance's Game Mode hold.
- Gate: Node lifecycle fakes cover teardown, replacement and active-window unload; real Zen behavior is unverified. This changes the old test expectation that one Boost unload listener may remain: both instance-owned listeners must be removed.
- Where: additional/boost/ZentralBoost.uc.js; tests/g12-game-mode-hardcore.test.cjs; tests/ow-110-boost-audit.test.cjs
- Owner check: In a disposable profile, turn Game Mode on and off, then restart Zen and check Boost and Restore; do not unload valuable tabs for this test.

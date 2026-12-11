'use strict';
// FAKE ONLY: the opt-out site autoplay permission for queue embeds. Proves the decision logic
// (what is added, what is never touched, what is removed again) and the actor identity rule,
// not Gecko's behavior. Rule source: the owner's request of 2026-12-11 (autoplay of the next
// queue video is unreliable; the setting must exist in the Zentral settings screen).
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const src = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
const actor = fs.readFileSync('additional/video/content/ZentralVideoActor.sys.mjs', 'utf8');
const P = 'zen.workspace.zentral.video_preview.';
const ORIGINS = ['https://www.youtube-nocookie.com', 'https://player.twitch.tv', 'https://clips.twitch.tv'];

function world({ on = true, existing = {}, owned = null, priv = false } = {}) {
  const store = new Map(Object.entries(existing)), prefs = { owned };
  const perms = {
    UNKNOWN_ACTION: 0, ALLOW_ACTION: 1, DENY_ACTION: 2, EXPIRE_NEVER: 0, adds: [], removes: [],
    testExactPermissionFromPrincipal: (p, type) => { assert.equal(type, 'autoplay-media'); return store.get(p.origin) ?? 0; },
    addFromPrincipal: (p, type, value) => { assert.equal(type, 'autoplay-media'); store.set(p.origin, value); perms.adds.push(p.origin); },
    removeFromPrincipal: (p, type) => { assert.equal(type, 'autoplay-media'); store.delete(p.origin); perms.removes.push(p.origin); },
  };
  const ctx = {
    QUEUE_AUTOPLAY_PERMISSION_PREF: P + 'queue_autoplay_permission', QUEUE_AUTOPLAY_OWNED_PREF: P + 'queue_autoplay_permission_owned', QUEUE_AUTOPLAY_ORIGINS: ORIGINS,
    window: { browsingContext: { usePrivateBrowsing: priv } }, console,
    Services: {
      perms, io: { newURI: o => ({ origin: o }) },
      scriptSecurityManager: { createContentPrincipal: (uri, attrs) => ({ origin: uri.origin, attrs }) },
      prefs: {
        getBoolPref: (k, d) => k.endsWith('queue_autoplay_permission') ? on : d,
        getStringPref: (k, d) => k.endsWith('_owned') ? (prefs.owned ?? d) : d,
        setStringPref: (k, v) => { prefs.owned = v; },
      },
    },
  };
  const api = vm.runInNewContext(functionBlock(src, 'queueAutoplayPermitted').text + '\n' + functionBlock(src, 'queueSyncAutoplayPermission').text +
    '\n({queueAutoplayPermitted,queueSyncAutoplayPermission})', ctx);
  return { api, perms, store, prefs };
}

// 1. On: all three embed hosts get an audible-autoplay allow, and are recorded as ours.
let w = world(); w.api.queueSyncAutoplayPermission();
assert.deepEqual(w.perms.adds, ORIGINS); assert.deepEqual(JSON.parse(w.prefs.owned), ORIGINS);
for (const o of ORIGINS) assert.equal(w.store.get(o), 1);
// 2. Idempotent: a second sync writes nothing.
w.perms.adds.length = 0; w.api.queueSyncAutoplayPermission(); assert.equal(w.perms.adds.length, 0);
// 3. An owner's explicit block is never overridden and never recorded.
w = world({ existing: { [ORIGINS[0]]: 2 } }); w.api.queueSyncAutoplayPermission();
assert.equal(w.store.get(ORIGINS[0]), 2, 'explicit block stays'); assert.ok(!JSON.parse(w.prefs.owned).includes(ORIGINS[0]));
// 4. A pre-existing allow is not ours: turning the setting off must not remove it.
w = world({ on: false, existing: { [ORIGINS[1]]: 1 } }); w.api.queueSyncAutoplayPermission();
assert.equal(w.store.get(ORIGINS[1]), 1); assert.equal(w.perms.removes.length, 0);
// 5. Off: only what this module added is removed, and the record is cleared.
w = world({ on: false, existing: { [ORIGINS[0]]: 1, [ORIGINS[1]]: 1 }, owned: JSON.stringify([ORIGINS[0]]) });
w.api.queueSyncAutoplayPermission();
assert.deepEqual(w.perms.removes, [ORIGINS[0]]); assert.equal(w.store.get(ORIGINS[1]), 1); assert.equal(w.prefs.owned, '[]');
// 6. Off, owner later changed it to a block: not removed.
w = world({ on: false, existing: { [ORIGINS[0]]: 2 }, owned: JSON.stringify([ORIGINS[0]]) });
w.api.queueSyncAutoplayPermission(); assert.equal(w.perms.removes.length, 0); assert.equal(w.store.get(ORIGINS[0]), 2);
// 7. A tampered record cannot make us remove an unrelated origin.
w = world({ on: false, existing: { 'https://example.com': 1 }, owned: JSON.stringify(['https://example.com']) });
w.api.queueSyncAutoplayPermission(); assert.equal(w.perms.removes.length, 0);
// 8. Private window: permission is added (session only) with a private principal and never recorded.
w = world({ priv: true }); w.api.queueSyncAutoplayPermission(); assert.equal(w.perms.adds.length, 3); assert.equal(w.prefs.owned, null);
// 9. Missing permission manager or a throwing one never breaks playback.
w = world(); const ctxBroken = { ...{}, Services: { perms: null } };
assert.doesNotThrow(() => vm.runInNewContext('(' + functionBlock(src, 'queueSyncAutoplayPermission').text + ')()', { ...ctxBroken, QUEUE_AUTOPLAY_ORIGINS: ORIGINS, window: {}, console }));

// 10. The request carries the flag; playWatch syncs before mounting; the setting change re-syncs.
assert.match(src, /queueAutoPermitted: typeof queueAutoplayPermitted === 'function' && queueAutoplayPermitted\(\) === true/);
assert.match(functionBlock(src, 'playWatch').text, /queueAdvanceCancel\(\);\s*if \(typeof queueSyncAutoplayPermission === 'function'\) queueSyncAutoplayPermission\(\);\s*mount\(\);/);
assert.match(src, /changes\.has\(\"zen\.workspace\.zentral\.video_preview\.queue_autoplay_permission\"\) && typeof queueSyncAutoplayPermission === 'function'\) queueSyncAutoplayPermission\(\)/);

// 11. Actor: with the permission an unknown identity may still get the plain play(); a mismatch never.
assert.match(actor, /queueAutoPermitted === true && queueAutoIdentity === "unknown"/);
assert.match(actor, /const identityOk = queueAutoIdentity === "match" \|\|/);
assert.doesNotMatch(actor, /queueAutoPermitted === true && queueAutoIdentity === "mismatch"/);
// the privileged activation still needs a match
assert.match(actor, /queueAutoIdentity === "match" && queueAutoActivate === true\)\s*queueAutoActivation = queueTrustedActivation/);

// 12. The setting is rendered: schema, settings map, layout and Polish label agree.
const s = JSON.parse(fs.readFileSync('additional/video/settings.json', 'utf8'));
const row = s.schema.find(r => r.property === P + 'queue_autoplay_permission');
assert.ok(row && row.type === 'checkbox' && row.defaultValue === true);
assert.equal(s.settings[P + 'queue_autoplay_permission'].category, 'video-playback');
assert.ok(fs.readFileSync('extension/settings/layout.json', 'utf8').includes(P + 'queue_autoplay_permission'));
assert.ok(JSON.parse(fs.readFileSync('extension/settings/i18n/pl.json', 'utf8'))[row.label]);
console.log('autoplay permission fake safeguards passed');

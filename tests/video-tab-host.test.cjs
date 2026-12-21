'use strict';
/* The queue's YouTube embed in a REAL, hidden tab (TODO U02/U05). Measured on the owner's profile: the same embed (same URL, same
 * referrer) loaded in a tab got SponsorBlock's script, its lookup and the skip, and as a bare chrome <browser> got none of it,
 * because add-ons only work for a page with a tab id. loader/ZentralMediaPlayer.js now takes that tab from the bridge
 * (`window.ZentralAddonHosts`), and everything about it has to be FALLBACK-FIRST: any "no" or any failure means the bare browser
 * the player always used. This runs the real loader in a sandbox with a fake bridge and checks that, and the life of the tab:
 * one tab, reused by the next video, parked (page replaced by about:blank, browser back in its tab) on release, closed after a
 * minute of nothing. FAKE-SUBSET: the bridge, the browsers and the timers are minimal fakes that record what they are asked. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('loader/ZentralMediaPlayer.js', 'utf8');
const bridgeSource = fs.readFileSync('extension/panels/browsers/ZentralBrowserIntegrations.uc.js', 'utf8');

const SRC = 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3';
const SRC2 = SRC.replace('aaaaaaaaaaa', 'bbbbbbbbbbb');

function world({ bridge = true, acquire = null, restoreResult = true, prefValue = undefined, blankThrows = false, noFlag = false } = {}) {
  const log = { listeners: [], unlisteners: [], activity: [], acquire: [], restore: [], release: [], timers: [], cleared: [], bare: 0, loads: [], removed: 0, moves: [], attrs: [] };
  // The browser records every write to the three activity properties, in order, so ORDER and PAIRING are testable.
  const activity = log.activity;
  const hostBrowser = {
    isConnected: true, tag: 'hosted', isRemoteBrowser: true,
    get zenModeActive() { return this._z; }, set zenModeActive(v) { this._z = v; activity.push('zen=' + v); },
    get docShellIsActive() { return this._d; }, set docShellIsActive(v) { this._d = v; activity.push('shell=' + v); },
    get renderLayers() { return this._r; }, set renderLayers(v) { this._r = v; activity.push('layers=' + v); },
    setAttribute(name, value) { log.attrs.push([name, value]); },
    loadURI(uri, options) {
      if (blankThrows && uri.spec === 'about:blank') throw new Error('blank failed');
      log.loads.push({ uri: uri.spec, options });
    },
    remove() { log.removed++; },
    addEventListener(type, fn) { log.listeners.push({ type, fn }); }, removeEventListener(type, fn) { log.unlisteners.push({ type, fn }); },
    _zentralMoveTo(parent) { log.moves.push(parent); this.parentNode = parent; },
  };
  const window = {
    setTimeout(fn, ms) { log.timers.push({ fn, ms }); return log.timers.length; },
    clearTimeout(id) { log.cleared.push(id); },
    addEventListener() {},
  };
  if (bridge) window.ZentralAddonHosts = {
    acquire(...args) { log.acquire.push(args); return acquire ? acquire() : { browser: hostBrowser, tab: {} }; },
    restore(id) { log.restore.push(id); log.activity.push('restore'); return restoreResult; },
    release(id) { log.release.push(id); return true; },
  };
  const bare = () => ({ isConnected: true, tag: 'bare', setAttribute(n, v) { log.attrs.push(['bare:' + n, v]); }, loadURI(u, o) { log.loads.push({ uri: u.spec, options: o }); },
    remove() { log.removed++; }, addEventListener() {}, removeEventListener() {} });
  const scope = {
    window, console: { warn() {}, log() {} }, MutationObserver: class { observe() {} disconnect() {} },
    document: { createXULElement() { log.bare++; return bare(); } },
    Cc: { '@mozilla.org/referrer-info;1': { createInstance: () => ({ init() {} }) } }, Ci: { nsIReferrerInfo: { ORIGIN: 7 }, ...(noFlag ? {} : { nsIWebNavigation: { LOAD_FLAGS_REPLACE_HISTORY: 64 } }) },
    Services: { io: { newURI: (spec) => ({ spec }) }, scriptSecurityManager: { getSystemPrincipal: () => ({ system: true }) } },
  };
  vm.runInNewContext(source, scope);
  const services = { io: { newURI: (spec) => ({ spec }) }, scriptSecurityManager: { createNullPrincipal: () => ({ nullPrincipal: true }) },
    prefs: { getBoolPref: (name, fallback) => (name === 'zen.workspace.zentral.video_preview.queue_tab_host' && prefValue !== undefined ? prefValue : fallback), getStringPref: (n, f) => f } };
  const host = { isConnected: true, append(b) { b.parentNode = this; }, moveBefore(b) { b.parentNode = this; } };
  return { player: window.ZentralMediaPlayer, window, log, services, host, hostBrowser,
    open: (over = {}) => window.ZentralMediaPlayer.open({ host, owner: 'queue', title: 't', src: SRC, ...over }, services) };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));   // a release parks in a microtask: let it run
(async () => {
{ // 1. the default: a host tab for the queue's YouTube embed, moved into the card by the bridge's mover, loaded with the referrer
  const w = world(); const lease = w.open();
  assert.equal(lease.hosted, true); assert.equal(lease.browser.tag, 'hosted'); assert.equal(w.log.bare, 0, 'no bare browser was created');
  assert.deepEqual(w.log.acquire, [['zentral-video-embed', 'Video player']]);
  assert.deepEqual(w.log.moves, [w.host], "moved into the card by the bridge's own mover");
  assert.equal(w.log.loads.length, 1); assert.match(w.log.loads[0].uri, /youtube-nocookie\.com\/embed\/aaaaaaaaaaa/);
  assert.ok(w.log.loads[0].options.referrerInfo, 'the referrer is attached to a tab load exactly as to a bare one');
  assert.equal(w.log.loads[0].options.loadFlags, 64, 'a host tab REPLACES its history entry: one navigation per video must not grow the tab\'s history');
  assert.ok(w.log.attrs.some(([n]) => n === 'aria-label'));
  assert.deepEqual(w.log.activity, ['zen=true', 'shell=true', 'layers=true'], 'a lent tab browser is made active, painting and protected from the tab switcher (a background tab is none of those)');
  assert.ok(!w.log.attrs.some(([n]) => n === 'class' || n === 'type' || n === 'remote' || n === 'nodefaultsrc'), "a tab's own browser keeps its type, remoteness and classes");
}
{ // 1c. A PROCESS SWITCH makes a new frame loader, and the activity set on the old one does not carry over (renderLayers off =
  // sound with a black picture). While lent, the browser re-applies its activity whenever a frame loader is created.
  const w = world(); const lease = w.open();
  const watchers = w.log.listeners.filter((l) => l.type === 'XULFrameLoaderCreated');
  assert.equal(watchers.length, 1, 'one watcher on the lent browser');
  w.hostBrowser._d = false; w.hostBrowser._r = false; w.log.activity.length = 0;          // the new frame loader starts inactive
  watchers[0].fn();
  assert.deepEqual(w.log.activity, ['shell=true', 'layers=true'], 'activity is re-applied (only what is wrong: compare-first)');
  // adoption by the next video keeps the same watcher: not removed, not added twice
  w.player.release(lease); w.open({ src: SRC2 });
  assert.equal(w.log.listeners.filter((l) => l.type === 'XULFrameLoaderCreated').length, 1, 'no second watcher for the same browser');
  assert.equal(w.log.unlisteners.filter((l) => l.type === 'XULFrameLoaderCreated').length, 0, 'and none removed while the browser stays lent');
  // a watcher that fires after the lease is gone does nothing
  const gone = world(); const l2 = gone.open(); const fn = gone.log.listeners.find((x) => x.type === 'XULFrameLoaderCreated').fn;
  gone.player.release(l2); gone.log.activity.length = 0; gone.hostBrowser._d = false; fn();
  assert.deepEqual(gone.log.activity, [], 'no lease, no re-activation');
  // a bare browser never gets a watcher
  const bare = world({ prefValue: false }); bare.open(); assert.ok(!bare.log.listeners.some((x) => x.type === 'XULFrameLoaderCreated'));
}
{ // 1b. a Gecko without the constant just omits the flag; a bare browser never gets one
  const w = world({ noFlag: true }); w.open(); assert.ok(!('loadFlags' in w.log.loads[0].options));
  const bare = world({ prefValue: false }); bare.open(); assert.ok(!('loadFlags' in bare.log.loads[0].options), 'a bare browser keeps its plain load: history there is not ours to change');
}
{ // 2. every "no" is the bare browser
  for (const [name, w, over] of [
    ['setting off', world({ prefValue: false }), {}],
    ['no bridge', world({ bridge: false }), {}],
    ['notes owner', world(), { owner: 'notes' }],
    ['twitch', world(), { src: 'https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true' }],
    ['bridge returns nothing', world({ acquire: () => null }), {}],
    ['bridge throws', world({ acquire: () => { throw new Error('no folder'); } }), {}],
    ['bridge returns a dead browser', world({ acquire: () => ({ browser: { isConnected: false }, tab: {} }) }), {}],
    ['host browser without the bridge mover', world({ acquire: () => ({ browser: { isConnected: true, setAttribute() {}, addEventListener() {}, removeEventListener() {} }, tab: {} }) }), {}],
  ]) {
    const lease = w.open(over);
    assert.equal(lease.hosted, false, name + ': not hosted'); assert.equal(w.log.bare, 1, name + ': a bare browser, as before');
    assert.equal(w.log.moves.length, 0, name);
    assert.deepEqual(w.log.activity, [], name + ': a bare browser is never given an activity policy');
  }
  assert.equal(world({ prefValue: false }).open().hosted, false);
  const off = world({ prefValue: false }); off.open(); assert.equal(off.log.acquire.length, 0, 'with the setting off the bridge is not even asked');
}
{ // 2b. A host browser that arrives UNUSABLE (no bridge mover) means a tab was just made for nothing: it must not be stranded.
  // Its idle teardown has to be scheduled and has to SURVIVE the open that rejected it (an earlier version scheduled it and then
  // cancelled it on the next line, so the tab stayed forever).
  const w = world({ acquire: () => ({ browser: { isConnected: true, setAttribute() {}, addEventListener() {}, removeEventListener() {} }, tab: {} }) });
  const lease = w.open();
  assert.equal(lease.hosted, false); assert.deepEqual(w.log.timers.map((x) => x.ms), [60000], 'the teardown is scheduled');
  assert.deepEqual(w.log.cleared, [], 'and not cancelled by the same open');
  w.log.timers[0].fn(); assert.deepEqual(w.log.release, ['zentral-video-embed'], 'and it closes the tab that was made for nothing');
}
{ // 3. release PARKS (lazily: in a microtask): the page is replaced (the media stops), the browser goes back in its tab, the tab is NOT closed
  const w = world(); const lease = w.open();
  w.player.release(lease);
  assert.equal(w.log.restore.length, 0, 'nothing happens inside the release itself');
  await flush();
  assert.equal(w.log.unlisteners.filter((l) => l.type === 'XULFrameLoaderCreated').length, 1, 'parking removes the frame-loader watcher');
  assert.equal(w.log.loads.at(-1).uri, 'about:blank'); assert.equal(w.log.loads.at(-1).options.triggeringPrincipal.system, true); assert.equal(w.log.loads.at(-1).options.loadFlags, 64, 'the park replaces the entry too');
  assert.deepEqual(w.log.activity.slice(3), ['layers=false', 'shell=false', 'zen=false', 'restore'], 'parked: deactivated FIRST, then put back in its tab');
  assert.deepEqual(w.log.restore, ['zentral-video-embed']); assert.equal(w.log.removed, 0, "a tab's own browser is never .remove()d");
  assert.deepEqual(w.log.release, [], 'the tab stays for the next video');
  assert.deepEqual(w.log.timers.map((t) => t.ms), [60000], 'one idle timer, one minute');
}
{ // 3b. CHANGING VIDEO is release-then-open in one breath: the browser is HANDED OVER, not parked and fetched again
  const w = world(); const a = w.open(); const movesBefore = w.log.moves.length;
  w.player.release(a); const b = w.open({ src: SRC2 });
  assert.equal(b.hosted, true); assert.equal(b.browser, a.browser, 'the same browser');
  assert.deepEqual(w.log.loads.map((l) => l.uri.replace(/\?.*/, '')), ['https://www.youtube-nocookie.com/embed/aaaaaaaaaaa', 'https://www.youtube-nocookie.com/embed/bbbbbbbbbbb'], 'ONE navigation per video: no about:blank in between');
  assert.deepEqual(w.log.restore, [], 'never put back in its tab in between');
  assert.deepEqual(w.log.activity, ['zen=true', 'shell=true', 'layers=true'], 'never switched off and on again');
  assert.equal(w.log.moves.length, movesBefore + 1, 'one mover call (a no-op when the card is the same), not park + move');
  await flush();
  assert.deepEqual(w.log.restore, [], 'and the pending park of the first lease never fires: it was adopted');
  assert.deepEqual(w.log.timers, [], 'no idle timer was ever needed'); assert.equal(w.log.removed, 0);
}
{ // 3c. a release that is NOT followed by an open in the same breath is parked right after, exactly as before
  const w = world(); const a = w.open(); w.player.release(a); await flush();
  assert.deepEqual(w.log.restore, ['zentral-video-embed']); assert.equal(w.log.loads.at(-1).uri, 'about:blank');
  const b = w.open({ src: SRC2 });                                       // a later open reuses the parked tab
  assert.equal(b.browser, a.browser); assert.deepEqual(w.log.cleared, [1], 'and cancels the idle timer');
  assert.deepEqual(w.log.activity.slice(-3), ['zen=true', 'shell=true', 'layers=true'], 'and wakes it up again');
}
{ // 3d. if the new open gets a DIFFERENT browser, the waiting one is parked at once (never leaked in the card)
  let calls = 0;
  const fresh = () => ({ isConnected: true, tag: 'other', isRemoteBrowser: true, setAttribute() {}, loadURI() {}, remove() {}, addEventListener() {}, removeEventListener() {}, _zentralMoveTo(p) { this.parentNode = p; } });
  const w = world({ acquire: () => (++calls === 1 ? { browser: w.hostBrowser, tab: {} } : { browser: fresh(), tab: {} }) });
  const a = w.open(); w.player.release(a); const b = w.open({ src: SRC2 });
  assert.equal(b.browser.tag, 'other'); assert.deepEqual(w.log.restore, ['zentral-video-embed'], 'the first browser was parked by the open that did not adopt it');
  await flush(); assert.equal(w.log.restore.length, 1, 'and only once');
}
{ // 4. a stale idle timer that still fires while a hosted player is playing closes nothing
  const w = world(); const a = w.open(); w.player.release(a); await flush(); const b = w.open({ src: SRC2 });
  assert.equal(b.hosted, true); assert.equal(b.browser, a.browser, 'one browser, one tab');
  w.log.timers[0].fn(); assert.deepEqual(w.log.release, [], 'a timer that fires during playback closes nothing');
}
{ // 5. idle for a minute: the tab is closed, exactly once
  const w = world(); const a = w.open(); w.player.release(a); await flush();
  w.log.timers[0].fn(); assert.deepEqual(w.log.release, ['zentral-video-embed']);
}
{ // 6. a park that fails closes the host instead of leaving a half-parked browser, and still never removes the browser itself
  const w = world({ restoreResult: false }); const a = w.open(); w.player.release(a); await flush();
  assert.deepEqual(w.log.release, ['zentral-video-embed']); assert.equal(w.log.removed, 0); assert.equal(w.log.timers.length, 0, 'no idle timer for a host that was closed');
  const x = world({ blankThrows: true }); const b = x.open(); x.player.release(b); await flush();
  assert.deepEqual(x.log.release, ['zentral-video-embed'], 'a failed navigation to about:blank also closes the host'); assert.equal(x.log.removed, 0);
}
{ // 7. the same entry handed to another host (card -> big view, notes -> queue) is moved by the bridge's mover and stays hosted
  const w = world(); const a = w.open(); a.browser.connectedMoveCallback = () => {};
  const other = { isConnected: true, moveBefore() { throw new Error('the plain move must not be used for a tab browser'); }, append() {} };
  const b = w.open({ host: other });
  assert.equal(b.browser, a.browser); assert.equal(b.hosted, true); assert.deepEqual(w.log.moves, [w.host, other]);
  assert.ok(!w.log.attrs.some(([n]) => n === 'class'), 'and its class is still not rewritten');
}
{ // 8. a hosted browser whose tab was closed behind our back is a dead lease: the next open builds a fresh one
  let calls = 0;
  const fresh = () => ({ isConnected: true, tag: 'hosted-2', setAttribute() {}, loadURI() {}, remove() {}, addEventListener() {}, removeEventListener() {}, _zentralMoveTo(p) { this.parentNode = p; } });
  const w = world({ acquire: () => (++calls === 1 ? { browser: w.hostBrowser, tab: {} } : { browser: fresh(), tab: {} }) });
  const a = w.open(); a.browser.isConnected = false;          // the tab was closed behind our back: the first browser is gone
  const b = w.open({ src: SRC2 });
  assert.equal(b.hosted, true); assert.equal(b.browser.tag, 'hosted-2', 'a brand new host tab, not the dead browser'); assert.equal(calls, 2, 'a new host was asked for');
}

{ // 10. N03: the status says what the host tab is doing and WHY the player was not hosted (it used to fall back in silence)
  const st = (w) => w.player.hostStatus();
  const w = world();
  assert.deepEqual(JSON.parse(JSON.stringify(st(w))), { state: 'none', reason: null, setting: null, bridge: true, idleTimer: false }, 'before any queue player');
  const a = w.open(); assert.equal(st(w).state, 'hosted'); assert.equal(st(w).setting, true); assert.equal(st(w).reason, null);
  w.player.release(a); assert.equal(st(w).state, 'releasing', 'released, park pending');
  await flush(); assert.equal(st(w).state, 'parked'); assert.equal(st(w).idleTimer, true);
  const b = w.open({ src: SRC2 }); assert.equal(st(w).state, 'hosted'); assert.equal(st(w).idleTimer, false, 'the idle timer is cancelled by the next open');
  w.player.release(b); await flush(); w.log.timers.at(-1).fn();
  assert.deepEqual([st(w).state, st(w).reason], ['closed', 'idle']);
  // every fallback names itself
  const cases = [
    ['setting-off', world({ prefValue: false }), { setting: false, bridge: true }],
    ['no-bridge', world({ bridge: false }), { setting: true, bridge: false }],
    ['bridge-refused', world({ acquire: () => null }), { setting: true, bridge: true }],
    ['acquire-failed', world({ acquire: () => { throw new Error('x'); } }), { setting: true, bridge: true }],
    ['no-mover', world({ acquire: () => ({ browser: { isConnected: true, setAttribute() {}, addEventListener() {}, removeEventListener() {} }, tab: {} }) }), { setting: true, bridge: true }],
    ['dead-browser', world({ acquire: () => ({ browser: { isConnected: false }, tab: {} }) }), { setting: true, bridge: true }],
  ];
  for (const [reason, c, extra] of cases) {
    c.open(); const s = st(c);
    assert.deepEqual([s.state, s.reason, s.setting, s.bridge], ['bare', reason, extra.setting, extra.bridge], 'fallback reason: ' + reason);
  }
  const pf = world({ restoreResult: false }); const p = pf.open(); pf.player.release(p); await flush();
  assert.deepEqual([st(pf).state, st(pf).reason], ['closed', 'park-failed']);
  // players that are not candidates (the Notes player, Twitch) change nothing: the status is about the queue's YouTube player
  const n = world(); n.open({ owner: 'notes' }); assert.equal(st(n).state, 'none');
  const tw = world(); tw.open({ src: 'https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true' }); assert.equal(st(tw).state, 'none');
  // and the card publishes it
  const preview = fs.readFileSync('additional/video/ZentralVideoPreview.uc.js', 'utf8');
  assert.match(preview, /tabHost: \(\(\) => \{ try \{ return window\.ZentralMediaPlayer\?\.hostStatus\?\.\(\) \|\| null; \} catch \(_\) \{ return null; \} \}\)\(\),/);
}

// 9. the bridge side: the facade, and the two places that would open or close a PANEL for a host record skip host-only ones.
{
  assert.match(bridgeSource, /window\.ZentralAddonHosts = zentralAddonHostsApi;/);
  assert.match(bridgeSource, /record\.browser\.setAttribute\("bgalazka-addon-host-browser", "true"\);\s*\n\s*return \{ browser: record\.browser, tab: record\.tab \};/, 'a lent browser carries the host marker discovery reads');
  assert.match(bridgeSource, /createAddonHostRecord\(\{ id: String\(appId\), name: String\(label \|\| appId\), hostOnly: true \}, 0\)/);
  assert.match(bridgeSource, /if \(!record \|\| record\.app\?\.hostOnly\) return;/, 'selecting a host-only tab opens no panel');
  assert.match(bridgeSource, /if \(!record\.app\?\.hostOnly\) window\.Zentral\?\.Apps\?\.closeApp\?\.\(record\.appId\);/, 'and closing it closes no panel');
  assert.match(bridgeSource, /for \(const \[appId, record\] of addonHostByAppId\) if \(!record\.app\?\.hostOnly\) ids\.add\(appId\);/, 'and it never reaches the panel recreate list');
  assert.match(bridgeSource, /if \(window\.ZentralAddonHosts === zentralAddonHostsApi\) delete window\.ZentralAddonHosts;/, 'the facade goes away with the bridge');
  assert.doesNotMatch(bridgeSource.slice(bridgeSource.indexOf('const zentralAddonHostsApi')), /return record;\s*\n\s*\},\s*\n\s*restore/, 'the facade never hands out the record');
}
})().then(() => console.log('video-tab-host (12 groups passed)')).catch((error) => { console.error(error); process.exit(1); });

'use strict';
/* tools/console/embed-in-tab-experiment.js opens ONE real tab with the queue's embed URL and the queue's referrer, so the owner
 * can compare a tab-backed embed with the bare-browser one (TODO U05). The experiment is only worth running if it is the SAME
 * load the queue does: same URL shape, same referrer (the setting, https only, the built-in default otherwise), same ORIGIN
 * policy. FAKE-SUBSET: Services, Cc/Ci and gBrowser are minimal fakes; only the members the snippet reads. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync('tools/console/embed-in-tab-experiment.js', 'utf8');
const player = fs.readFileSync('loader/ZentralMediaPlayer.js', 'utf8');

function run({ leased = 'LOYgHIc2JJw', pref, videoId = '', noWindow = false, addTabThrows = false } = {}) {
  const calls = { addTab: [], info: [], selected: null, prefWrites: 0 };
  const tab = { linkedBrowser: { getAttribute: () => 'content', remoteType: 'web' } };
  const gBrowser = { addTab(url, options) { if (addTabThrows) throw new Error('boom'); calls.addTab.push({ url, options }); return tab; },
    set selectedTab(t) { calls.selected = t; }, getTabForBrowser: () => tab };
  const win = { gBrowser, ZentralMediaPlayer: { current: leased ? { src: 'https://www.youtube-nocookie.com/embed/' + leased + '?autoplay=1' } : null } };
  const lines = [];
  const scope = {
    Services: { wm: { getMostRecentBrowserWindow: () => (noWindow ? null : win) }, io: { newURI: (s) => ({ spec: s }) },
      prefs: { getStringPref: (name, fallback) => (name === 'zen.workspace.zentral.video_preview.queue_referrer' && pref !== undefined ? pref : fallback),
        setStringPref() { calls.prefWrites++; }, setBoolPref() { calls.prefWrites++; } },
      scriptSecurityManager: { createNullPrincipal: () => ({ nullPrincipal: true }) } },
    Cc: { '@mozilla.org/referrer-info;1': { createInstance: () => ({ init(...a) { calls.info.push(a); } }) } },
    Ci: { nsIReferrerInfo: { ORIGIN: 7 } }, console: { log: (...a) => lines.push(a.join(' ')) }, String, JSON, Boolean,
  };
  const code = videoId ? src.replace("const VIDEO_ID = '';", "const VIDEO_ID = '" + videoId + "';") : src;
  const result = vm.runInNewContext(code, scope);
  return { result, calls, lines, tab };
}
const QUEUE_URL = (id) => 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&controls=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3';

{ // default: the video the queue is playing, the built-in referrer, one tab, selected
  const r = run();
  assert.equal(r.calls.addTab.length, 1, 'exactly one tab');
  assert.equal(r.calls.addTab[0].url, QUEUE_URL('LOYgHIc2JJw'));
  assert.equal(r.calls.selected, r.tab, 'it is selected, so the video can play');
  assert.equal(r.calls.addTab[0].options.referrerInfo.constructor, Object);
  assert.deepEqual(JSON.parse(JSON.stringify(r.calls.info[0])), [7, true, { spec: 'https://io.github.bgalazka186.zentral/' }], 'ORIGIN policy, the built-in referrer');
  assert.equal(r.calls.addTab[0].options.triggeringPrincipal.nullPrincipal, true, 'a null triggering principal, like the queue');
  assert.match(r.result, /^RESULT: a tab is open with the queue embed/);
  assert.ok(r.lines.some((l) => /opened ONE tab .* video LOYgHIc2JJw .* referrer https:\/\/io\.github\.bgalazka186\.zentral\//.test(l)));
}
{ // the referrer setting is honoured, and only if it is https (the same rule the queue applies)
  assert.deepEqual(JSON.parse(JSON.stringify(run({ pref: 'https://www.google.com/' }).calls.info[0])), [7, true, { spec: 'https://www.google.com/' }]);
  for (const bad of ['http://www.google.com/', 'javascript:alert(1)', 'google.com', 'https://a b/', '']) {
    assert.deepEqual(JSON.parse(JSON.stringify(run({ pref: bad }).calls.info[0])), [7, true, { spec: 'https://io.github.bgalazka186.zentral/' }], `${JSON.stringify(bad)} falls back to the built-in referrer`);
  }
}
{ // an explicit id wins over the queue's; a malformed one is ignored
  assert.equal(run({ videoId: 'aaaaaaaaaaa' }).calls.addTab[0].url, QUEUE_URL('aaaaaaaaaaa'));
  assert.equal(run({ videoId: 'short' }).calls.addTab[0].url, QUEUE_URL('LOYgHIc2JJw'));
}
{ // nothing to open: say so, open nothing
  const r = run({ leased: null });
  assert.equal(r.calls.addTab.length, 0); assert.match(r.result, /^RESULT: no video id/);
  assert.match(run({ noWindow: true }).result, /^RESULT: no browser window found/);
  assert.match(run({ addTabThrows: true }).result, /^RESULT: could not open the tab: Error: boom/);
}
{ // it is the SAME load the queue does: the queue's referrer call and URL shape are what this snippet copies
  assert.match(player, /info\.init\(Ci\.nsIReferrerInfo\.ORIGIN,true,services\.io\.newURI\(queueReferrer\(services\)\)\)/, 'the queue still uses ORIGIN with the setting');
  assert.match(player, /QUEUE_REFERRER_DEFAULT = 'https:\/\/io\.github\.bgalazka186\.zentral\/'/, 'and the same built-in default this snippet repeats');
  assert.equal(run().calls.prefWrites, 0, 'it writes no pref');
  assert.doesNotMatch(src.slice(src.indexOf('(() => {')), /set(?:Bool|String|Int)Pref|\.remove\(|removeTab|\.close\(/, 'and closes nothing: the tab is the owner\'s to close');
}
console.log('embed-in-tab-experiment (5 groups passed)');

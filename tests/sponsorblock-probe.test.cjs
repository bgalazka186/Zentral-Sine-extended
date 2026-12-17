'use strict';
/* tools/console/sponsorblock-probe.js answers TODO U02 ("SponsorBlock does nothing in the queue embed, the ad blocker
 * works") with numbers. A probe that prints a line is not a test; one that cannot tell a matching extension from a
 * non-matching one is a liability. This replays the shapes the owner's profile can be in and checks the verdict moves.
 * FAKE-SUBSET: Services, WebExtensionPolicy and the browser window are minimal fakes; only the members the probe reads.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'sponsorblock-probe.js'), 'utf8');

const glob = (pattern) => new RegExp('^' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
const extension = (name, patterns, extra = {}) => ({
  name, id: name.toLowerCase().replace(/\W+/g, '') + '@test', privateBrowsingAllowed: extra.privateAllowed ?? true,
  contentScripts: [{ allFrames: true, matches: { patterns: patterns.map((pattern) => ({ pattern })) },
    matchesURI: (uri) => patterns.some((pattern) => glob(pattern).test(uri.spec)) }],
  canAccessURI: (uri) => patterns.some((pattern) => glob(pattern).test(uri.spec)),
});
function run({ embed = 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=0', extensions = [], isPrivate = false } = {}) {
  const lines = [];
  const browser = embed === null ? null : { currentURI: { spec: embed }, isRemoteBrowser: true, remoteType: 'webIsolated=youtube-nocookie.com',
    getAttribute: (name) => ({ type: 'content', usercontextid: null, messagemanagergroup: null })[name] ?? null, hasAttribute: () => false };
  const tab = { getAttribute: (name) => ({ type: 'content', messagemanagergroup: 'browsers' })[name] ?? null, hasAttribute: () => false, isRemoteBrowser: true, remoteType: 'webIsolated=youtube.com' };
  const win = { ZentralMediaPlayer: { current: browser ? { browser, src: embed } : null }, gBrowser: { selectedBrowser: tab, getTabForBrowser: (b) => (b === tab ? {} : null) } };
  const scope = {
    Services: { wm: { getMostRecentBrowserWindow: () => win }, io: { newURI: (spec) => ({ spec }) },
      prefs: { getBoolPref: () => true, getStringPref: () => 'addons.mozilla.org' } },
    WebExtensionPolicy: { getActiveExtensions: () => extensions },
    PrivateBrowsingUtils: { isWindowPrivate: () => isPrivate },
    console: { log: (...a) => lines.push(a.join(' ')), warn() {}, error() {}, info() {} },
  };
  const result = String(vm.runInNewContext(src, scope));
  return { result, lines };
}
const SB = ['https://*.youtube.com/*', 'https://www.youtube-nocookie.com/embed/*'];
const UBO = ['http://*/*', 'https://*/*'];

{ // nothing loaded: the probe says what to do, and does not claim anything about SponsorBlock
  const { result } = run({ embed: null, extensions: [extension('SponsorBlock for YouTube', SB)] });
  assert.match(result, /^RESULT: no queue embed is open/, result);
}
{ // not installed
  const { result } = run({ extensions: [extension('uBlock Origin', UBO)] });
  assert.match(result, /^RESULT: no active extension named like SponsorBlock \(1 active\)/, result);
}
{ // installed, but its patterns do not reach the embed: the verdict names the URL, and says the watch page does match
  const { result } = run({ extensions: [extension('SponsorBlock for YouTube', ['https://*.youtube.com/*'])] });
  assert.match(result, /^RESULT: SponsorBlock is active but NO content script of it matches the embed URL \(https:\/\/www\.youtube-nocookie\.com\/embed\/aaaaaaaaaaa\)/, result);
  assert.match(result, /while it does match a normal youtube\.com\/watch page/, result);
  assert.doesNotMatch(result, /autoplay/, 'the verdict never prints the query');
}
{ // installed and matching: the URL is exonerated, and a browser-attribute difference is reported as a diff
  const { result, lines } = run({ extensions: [extension('SponsorBlock for YouTube', SB), extension('uBlock Origin', UBO)] });
  assert.match(result, /^RESULT: SponsorBlock content script MATCHES the embed URL \(1 script\(s\)\)/, result);
  assert.match(result, /differs from a tab in messageManagerGroup \(null vs browsers\)/, result);
  assert.ok(lines.some((l) => l.includes('ADBLOCK') && l.includes('uBlock Origin')), 'the ad blocker is tabulated as the baseline');
  assert.ok(lines.some((l) => l.includes('SPONSORBLOCK') && l.includes('"embed":1')), 'the sponsor row carries its per-URL match counts');
}
{ // private window without permission
  const { result } = run({ isPrivate: true, extensions: [extension('SponsorBlock for YouTube', SB, { privateAllowed: false })] });
  assert.match(result, /^RESULT: this window is private and SponsorBlock is not allowed/, result);
}
{ // read-only: the probe has no write path
  assert.doesNotMatch(src.slice(src.indexOf('(() => {')), /\.setAttribute\(|\.loadURI\(|setBoolPref|setStringPref|\.remove\(|\.append\(/);
}
console.log('sponsorblock-probe (6 passed)');

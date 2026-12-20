'use strict';
/* tools/console/sponsorblock-live-probe.js (TODO U02, step 2): the verdict has to move with what was observed, and the frame
 * script it injects has to report the facts the verdict relies on. FAKE-SUBSET: Services.obs, the browser's message manager,
 * the timers and the page the frame script reads are minimal fakes; the SHA-256 is the real one. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'console', 'sponsorblock-live-probe.js'), 'utf8');
const prefixOf = (id) => crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);

const el = (o) => ({ getAttribute: (n) => o.attrs?.[n] ?? null, textContent: o.text || '', className: o.cls || '', id: o.id || '', localName: o.tag || 'div',
    getBoundingClientRect: () => ({ width: o.w || 0, height: o.h || 0 }), classList: { contains: () => false }, offsetParent: o.visible ? {} : null,
    paused: false, currentTime: 12.34, duration: 200 });
function frameScriptRun(frameSource, page) {
  const listeners = {}, sent = [];
  const d = { URL: 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa?autoplay=1&controls=1', querySelector: () => ({ className: 'html5-video-player ytp-embed ytp-small-mode', children: [{ className: 'html5-video-container', localName: 'div' }, { className: '', localName: 'canvas' }] }), readyState: 'complete', hidden: false, visibilityState: 'visible',
    querySelectorAll: (sel) => page[sel] || [], referrer: 'https://www.youtube.com/', documentElement: { innerHTML: '<script>ytcfg.set({"controlsType":3,"showinfo":0,"controlsType":3})</script>' } };
  vm.runInNewContext(frameSource, { addMessageListener: (n, f) => { listeners[n] = f; }, sendAsyncMessage: (n, data) => sent.push(data),
    content: { document: d, innerWidth: 800, innerHeight: 600, get top() { return this; }, URL, getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) }, Math, Array, String });
  listeners['zsb:snap']();
  return { sent };
}

function run({ events = [], page = null, noBrowser = false, holderId = 'holder' } = {}) {
  const lines = [], timers = [];
  let observer = null, clip = null;
  // Written as methods with an empty signature on purpose: tests/fake-vs-real.test.cjs audits every fake message manager by
  // member name, and a fake may only offer what the real bridge calls. One manager per browser, like the real player: every
  // video gets a NEW <browser> and the old one is removed.
  const managers = [];
  const makeManager = () => {
    const messageManager = {
      addMessageListener() { messageManager.listener = arguments[1]; },
      removeMessageListener() { messageManager.listener = null; },
      loadFrameScript() { messageManager.loaded = (messageManager.loaded || 0) + 1; messageManager.frame = decodeURIComponent(arguments[0].replace(/^data:[^,]*,/, '')); },
      sendAsyncMessage() { messageManager.sent = (messageManager.sent || 0) + 1; if (page) messageManager.listener?.receiveMessage({ data: page }); },
    };
    managers.push(messageManager);
    return messageManager;
  };
  let browser = noBrowser ? null : { messageManager: makeManager() };
  const channel = (u) => { const url = new URL(u); return { QueryInterface: () => channel(u), URI: { host: url.hostname, filePath: url.pathname, spec: u },
    loadInfo: { loadingPrincipal: { originNoSuffix: 'moz-extension://abc' }, browsingContext: { top: { embedderElement: { id: holderId } } } } }; };
  const win = { gBrowser: { getTabForBrowser: (b) => (b && b.id === 'tab-holder' ? {} : null) }, ZentralVideoPreview: { diagnostics: () => ({ build: 'video-preview-test-build' }) },
    get ZentralMediaPlayer() { return { current: browser ? { browser } : null }; }, crypto: crypto.webcrypto };
  const scope = {
    Services: { wm: { getMostRecentBrowserWindow: () => win }, obs: { addObserver: (o) => { observer = o; }, removeObserver: () => { observer = null; } } },
    Ci: { nsIHttpChannel: {} }, TextEncoder, Uint8Array, Array, Promise, Date, JSON, Math, String,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    console: { log: (...a) => lines.push(a.join(' ')) },
    Cc: { '@mozilla.org/widget/clipboardhelper;1': { getService: () => ({ copyString: (text) => { clip = text; } }) } },
  };
  scope.Ci.nsIClipboardHelper = {};
  const returned = vm.runInNewContext(src, scope);
  for (const e of events) { if (typeof e === 'string') observer.observe(channel(e)); else { holderId = e.holderId; observer.observe(channel(e.url)); } }
  return { returned, lines, timers, managers, messageManager: managers[0], get copied() { return clip !== null; }, get clip() { return clip; }, held: () => scope.__pasteLog.held,
    swapBrowser() { browser = { messageManager: makeManager() }; },
    async finish() { for (const t of timers.filter((x) => x.ms === 75000)) await t.fn(); } };
}
const ID = 'LOYgHIc2JJw';
const EMBED = 'https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1&controls=0&disablekb=1';
const EMBED1 = 'https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1&controls=1';
const LOOKUP = (prefix) => 'https://sponsor.ajay.app/api/skipSegments/' + prefix + '?categories=%5B%22sponsor%22%5D';

(async () => {
  { // embed loads, SponsorBlock never asks: the verdict says it never learned the video; and notes a missing title link
    const r = run({ events: [EMBED], page: { url: 'x', titleSelectorMatches: 0, videos: [], titleLinks: [] } });
    assert.match(r.returned, /^RESULT: listening for 75 s/);
    assert.equal(r.held(), true, 'the clipboard is held while it listens');
    assert.equal(r.copied, false, 'nothing is copied before the listening ends');
    assert.ok(r.timers.some((t) => t.ms === 2000) && r.timers.some((t) => t.ms === 60000), 'two page snapshots are scheduled');
    for (const t of r.timers.filter((x) => [2000, 6000, 14000, 60000].includes(x.ms))) t.fn();
    await r.finish();
    const text = r.lines.join('\n');
    assert.match(text, new RegExp('load @[\\d.]+s: embed ' + ID + ' \\(hash prefix ' + prefixOf(ID) + '\\)'), 'the prefix is the real sha256 prefix');
    assert.match(text, /RESULT: SponsorBlock NEVER asked its server about the embed video \(1 load\(s\)\)/);
    assert.match(text, /mod build: video-preview-test-build/);
    assert.match(text, /load @[\d.]+s: embed .* \[controls=0 disablekb=1\] in a bare browser/, 'the surface each embed was asked for is on its load line');
    assert.match(text, /the embed was loaded with controls=0, which removes the title link/);
    assert.match(text, /the newest page snapshot has NO player title link/);
    assert.ok(r.timers.filter((x) => x.ms === 6000).length === 1 && r.timers.filter((x) => x.ms === 14000).length === 1, 'each embed load schedules a snapshot of the page it produced');
    assert.ok(r.copied && /RESULT: SponsorBlock NEVER asked/.test(r.clip), 'the report is copied when the listening ends');
  }
  { // it asked, about the right prefix, from the extension background
    const r = run({ events: [EMBED1, LOOKUP(prefixOf(ID))], page: { titleSelectorMatches: 1 } });
    for (const t of r.timers.filter((x) => [2000, 6000, 14000, 60000].includes(x.ms))) t.fn();
    await r.finish();
    const text = r.lines.join('\n');
    assert.match(text, new RegExp('SponsorBlock lookup @[\\d.]+s: sponsor\\.ajay\\.app prefix ' + prefixOf(ID) + ' from an extension'));
    assert.match(text, /RESULT: SponsorBlock asked about 1\/1 embed load\(s\) -- it knows the video; the failure is after the lookup/);
  }
  { // controls=1 and a title link, still no lookup: the report must not blame controls, and says the title link is there
    const r = run({ events: [EMBED1], page: { titleSelectorMatches: 1 } });
    for (const t of r.timers.filter((x) => [2000, 60000].includes(x.ms))) t.fn();
    await r.finish();
    const text = r.lines.join('\n');
    assert.match(text, /\[controls=1 disablekb=-\]/);
    assert.doesNotMatch(text, /controls=0, which removes/);
    assert.match(text, /the newest page snapshot HAS the title link, so the missing step is elsewhere/);
  }
  { // the page snapshot asked for AFTER the probe ended is ignored (no late write into a finished report)
    const r = run({ events: [EMBED1] });
    await r.finish();
    const before = r.lines.length;
    for (const t of r.timers.filter((x) => x.ms === 6000 || x.ms === 14000)) t.fn();
    assert.equal(r.lines.length, before, 'nothing happens after the end');
  }
  { // a lookup for a DIFFERENT video does not count for this one
    const r = run({ events: [EMBED, LOOKUP('0000')] });
    await r.finish();
    assert.match(r.lines.join('\n'), /RESULT: SponsorBlock NEVER asked/);
  }
  { // THE FIRST REAL RUN: the embed loads, then a normal tab loads the same video, then ONE lookup arrives. It belongs to the
    // tab. Counting it for the embed produced "it knows the video" for an embed SponsorBlock had never looked at.
    const tab = 'https://www.youtube.com/watch?v=' + ID;
    const r = run({ events: [EMBED, tab, tab, LOOKUP(prefixOf(ID))] });
    await r.finish();
    const text = r.lines.join('\n');
    assert.match(text, /load @[\d.]+s: watch tab/);
    assert.match(text, /lookup @[\d.]+s: sponsor\.ajay\.app prefix [0-9a-f]{4} from an extension \(its background\) -- follows the watch tab load/);
    assert.match(text, /RESULT: SponsorBlock NEVER asked its server about the embed video \(1 load\(s\)\), while it DID ask after the normal tab load/);
  }
  { // the other order: the lookup follows the embed, and a later tab load does not take it away
    const tab = 'https://www.youtube.com/watch?v=' + ID;
    const r = run({ events: [EMBED, LOOKUP(prefixOf(ID)), tab] });
    await r.finish();
    const text = r.lines.join('\n');
    assert.match(text, /-- follows the embed load/);
    assert.match(text, /RESULT: SponsorBlock asked about 1\/1 embed load\(s\)/);
  }
  { // THE COMPARISON: the same video in the bare browser (no lookup follows) and then in a real tab (a lookup follows)
    const r = run({ events: [{ url: EMBED1, holderId: 'holder' }, { url: EMBED1.replace('autoplay=1', 'autoplay=1&x=1'), holderId: 'tab-holder' }, LOOKUP(prefixOf(ID))] });
    await r.finish();
    const text = r.lines.join('\n');
    assert.match(text, /by host: embed in a bare browser: 1 load\(s\), SponsorBlock asked after 0/);
    assert.match(text, /by host: embed in a tab: 1 load\(s\), SponsorBlock asked after 1/);
  }
  { // the same embed loaded in a REAL TAB is reported as such: that is the comparison the tab-id theory needs
    const r = run({ events: [EMBED1], holderId: 'tab-holder' });
    await r.finish();
    assert.match(r.lines.join('\n'), /load @[\d.]+s: embed .* \[controls=1 disablekb=-\] in a tab/);
  }
  { // nothing loaded in the window: say what to do instead of a verdict about SponsorBlock
    const r = run({ events: [] });
    await r.finish();
    assert.match(r.lines.join('\n'), /RESULT: the embed did not load a video during the window/);
  }
  { // no embed at all: it still listens, and says so
    const r = run({ noBrowser: true, events: [EMBED] });
    await r.finish();
    assert.match(r.lines.join('\n'), /no queue embed is loaded right now/);
  }
  { // THE SECOND-SNAPSHOT BUG: every video gets a new <browser>. The probe must attach to the one that is current when it asks,
    // not keep talking to the first one.
    const r = run({ events: [EMBED1], page: { titleSelectorMatches: 1 } });
    assert.equal(r.managers.length, 1); assert.equal(r.managers[0].loaded, 1, 'the first browser got the frame script once');
    r.swapBrowser();                                                    // the player opened a new browser for the new video
    const askAfterLoad = r.timers.find((x) => x.ms === 6000);
    askAfterLoad.fn();
    assert.equal(r.managers.length, 2);
    assert.equal(r.managers[1].loaded, 1, 'the NEW browser got the listener and the frame script');
    assert.ok(!r.managers[1].sent, 'the message waits for the script to load');
    r.timers.filter((x) => x.ms === 1500).pop().fn();
    assert.equal(r.managers[1].sent, 1, 'and is then sent to it, not to the removed browser');
    askAfterLoad.fn();                                                  // a second ask on the same browser does not load the script again
    assert.equal(r.managers[1].loaded, 1);
    await r.finish();
    assert.equal(r.managers[1].listener, null, 'every attached browser is released at the end');
    assert.equal(r.managers[0].listener, null);
  }
  { // the frame script: reports the title selector count, video visibility facts and SponsorBlock's own nodes
    const r = run({ page: null, events: [] });
    const e = frameScriptRun(r.messageManager.frame, {
      'video': [el({ w: 640, h: 360, visible: true, cls: 'html5-main-video' })],
      'a.ytp-title-link': [el({ attrs: { href: '/watch?v=x', 'data-sessionlink': 'feature=player-title' }, text: 'A title' })],
      "a.ytp-title-link[data-sessionlink='feature=player-title']:not(.cbCustomTitle)": [el({})],
      '.ytp-chrome-top': [el({})], '.ytp-title': [el({})], '.ytp-chrome-bottom': [el({}), el({})], '[id*="sponsor" i],[class*="sponsor" i]': [el({ id: 'sponsorBlockPreviewBar', tag: 'div' })],
    });
    const data = e.sent[0];
    assert.equal(data.query, 'controls=1 disablekb=-');
    assert.equal(data.size, '800x600'); assert.equal(data.framed, false); assert.ok(Array.isArray(data.playerChildren)); assert.equal(JSON.stringify(data.configHints), JSON.stringify(['controlsType=3', 'showinfo=0']), 'the page config keys that mention controls, de-duplicated');
    assert.equal(JSON.stringify(data.playerChildren), JSON.stringify(['html5-video-container', 'canvas']));
    assert.equal(data.titleSelectorMatches, 1); assert.equal(data.chromeTop, 1); assert.equal(data.url, 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa');
    assert.equal(data.videos[0].size, '640x360'); assert.equal(data.videos[0].offsetParent, true); assert.equal(data.titleLinks[0].text, 'A title');
    assert.match(data.sponsorNodes[0], /sponsorBlockPreviewBar/);
  }
  { // read-only: nothing in the probe writes a pref, a page or a URL
    assert.doesNotMatch(src.slice(src.indexOf('(() => {')), /\.setAttribute\(|\.loadURI\(|setBoolPref|setStringPref|\.append\(|\.innerHTML\s*=|\.dispatchEvent\(/);
  }
  console.log('sponsorblock-live-probe (14 passed)');
})().catch((e) => { console.error(e); process.exit(1); });

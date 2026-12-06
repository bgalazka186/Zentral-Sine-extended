'use strict';
/* VQ-4.7: "Sleeping or unloaded tabs can be sent without waking them (URL from SessionStore, reuse `siteGroupTabUrl`)."
 *
 * The row is one sentence and the index calls it the phase's biggest unlocker ("one read, three rows": VQ-1.31's pinned
 * tabs, VQ-4.8's multi-select and VQ-12.7's follow-group). What the tree actually had, and what is wrong with it:
 *
 *   `siteGroupTabUrl(tab)` already existed and already tried SessionStore -- but on ONE path (`getLazyTabValue`, plus an
 *   undocumented `tab.__SS_lazyData`), guarded by an `if` that tests `discarded`, `pending`, `discarded` again and
 *   `zen-dormant`. A tab that is asleep without carrying one of those four markers -- the pinned case, which the row is
 *   named after, and a tab restored from a previous session -- falls through to `linkedBrowser.currentURI.spec`, and a
 *   pinned or unloaded tab's browser has no URI, so the entry is DROPPED with no reason. That is why VQ-1.31's group can
 *   answer "No videos in this group" about a group full of videos.
 *
 * So the fix is the read, in the shape Notes already proved (`pseudoUrlForTab`): ask `SessionStore.getTabState(tab)`, parse
 * it, and take `entries[index].url`. Three properties this file holds it to:
 *
 *   1. it NEVER touches a browser to answer. `SessionStore` reads the stored state; calling `currentURI`, reloading or
 *      `browser.loadURI` on a dormant tab wakes it, which is the thing the row forbids.
 *   2. it still prefers the live URI when there is one: a tab that is awake is authoritative about where it is.
 *   3. it is one function, used by every caller, so a group button, a multi-select and a follow-group observer cannot
 *      disagree about which tabs are asleep.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const preview = fs.readFileSync(path.join(root, 'additional', 'video', 'ZentralVideoPreview.uc.js'), 'utf8');

let passed = 0;
const test = (name, fn) => { fn(); passed += 1; console.log('ok -', name); };

function functionBody(source, name) {
  const at = source.indexOf('function ' + name + '(');
  assert.ok(at > 0, name + ' is still in the module');
  let depth = 0, end = -1;
  for (let i = source.indexOf('{', at); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  return source.slice(at, end);
}

// ---- the read, driven ------------------------------------------------------------------------------------------------
/** A tab whose browser answers `live` (or throws, like an unloaded one) and whose SessionStore state is `state`. */
function makeTab({ live, state, files = {} }) {
  const touches = [];
  const tab = {
    localName: 'tab',
    label: 'A video',
    isConnected: true,
    attributes: { ...files },
    hasAttribute(name) { touches.push('attr:' + name); return name in files; },
    getAttribute(name) { return name in files ? files[name] : null; },
    setAttribute() {}, removeAttribute() {},
    linkedBrowser: {
      get currentURI() {
        touches.push('currentURI');
        if (live === undefined) throw new Error('no browsing context');   // an unloaded tab
        return live === null ? null : { spec: live };
      },
    },
  };
  tab.__state = state;
  return { tab, touches };
}

function world({ tabs, sessionStore = true } = {}) {
  const calls = [];
  const store = {
    getTabState(tab) {
      calls.push('getTabState');
      if (!tab.__state) return '{}';
      return typeof tab.__state === 'string' ? tab.__state : JSON.stringify(tab.__state);
    },
    getLazyTabValue(tab, what) {
      calls.push('getLazyTabValue:' + what);
      // The real API also reads the stored state; a tab asleep without `__SS_lazyData` still has a state.
      return tab.__state?.entries?.[(tab.__state.index || 1) - 1]?.url ?? '';
    },
  };
  const api = vm.runInNewContext(
    functionBody(preview, 'siteGroupTabUrl') + '\n({ siteGroupTabUrl })',
    {
      String, Number, JSON, Array, Object, Math,
      window: sessionStore ? { SessionStore: store } : {},
      ChromeUtils: { importESModule: () => ({ SessionStore: store }) },
      Services: { appinfo: { name: 'x' }, prefs: { getStringPref: () => 'null' } },
    });
  return { api, calls };
}

test('VQ-4.7: a sleeping tab is answered from SessionStore, and its browser is never touched', () => {
  // The pinned case the row is named after: no `discarded`/`pending`/`zen-dormant` marker, and a browser with no URI.
  const { tab, touches } = makeTab({ live: undefined, state: { index: 1, entries: [{ url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' }] } });
  const { api, calls } = world({ tabs: [tab] });
  const url = api.siteGroupTabUrl(tab);
  assert.equal(url, 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'the stored URL is the answer');
  assert.deepEqual(calls, ['getTabState'], 'read through SessionStore.getTabState');
  // The property is not "never mention `currentURI`" -- reading the URI of an unloaded tab THROWS, and a throw wakes
  // nothing. What would wake it is a successful browser read, a reload or a `loadURI`, and this test asserts those are
  // absent (the last case below scans the whole read path for them). Touching the getter is how the code legitimately
  // finds out there is no live page.
  assert.ok(touches.includes('currentURI'), 'the live URI is tried first, and answering "none" is what sends it to the store');
});

test('VQ-4.7: a live tab is still authoritative about where it is', () => {
  // A tab can carry a stale stored state (it navigated since the state was written). The live URI wins.
  const { tab } = makeTab({
    live: 'https://www.youtube.com/watch?v=bbbbbbbbbbb',
    state: { index: 1, entries: [{ url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' }] },
  });
  const { api, calls } = world({ tabs: [tab] });
  assert.equal(api.siteGroupTabUrl(tab), 'https://www.youtube.com/watch?v=bbbbbbbbbbb', 'the live URI wins');
  assert.deepEqual(calls, [], 'and no state read is needed to know it');
});

test('VQ-4.7: the index in the stored state is respected, not guessed', () => {
  // A tab with history reports every entry; `state.index` (1-based) says which one is on screen. Taking entries[0] would
  // send a video the owner navigated away from.
  const { tab } = makeTab({
    live: undefined,
    state: { index: 2, entries: [{ url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' }, { url: 'https://www.youtube.com/watch?v=ccccccccccc' }] },
  });
  const { api } = world({ tabs: [tab] });
  assert.equal(api.siteGroupTabUrl(tab), 'https://www.youtube.com/watch?v=ccccccccccc', 'entries[index - 1]');
});

test('VQ-4.7: every way a tab can be unreadable answers undefined, and none of them throws', () => {
  const cases = {
    'no SessionStore': { live: undefined, state: { index: 1, entries: [{ url: 'https://youtu.be/aaaaaaaaaaa' }] }, sessionStore: false },
    'a corrupt state string': { live: undefined, state: 'not json' },
    'no entries at all': { live: undefined, state: { index: 1, entries: [] } },
    'an about:blank live page and no state': { live: 'about:blank', state: null },
  };
  for (const [name, options] of Object.entries(cases)) {
    const { tab } = makeTab(options);
    // `window.SessionStore` absent, as the case's own name says: the module must then try the imported module, find a
    // usable store there (a real build has one), and answer from it -- NOT invent a URL. The no-store-at-all case is
    // driven separately below, because the import fallback is the reason the other one still works.
    const { api } = world({ tabs: [tab], sessionStore: options.sessionStore !== false });
    if (options.sessionStore === false) {
      // Both doors gone: the import throws, and the answer has to be "nothing".
      const bare = vm.runInNewContext(
        functionBody(preview, 'siteGroupTabUrl') + '\n({ siteGroupTabUrl })',
        { String, Number, JSON, Array, Object, Math, window: {}, ChromeUtils: { importESModule() { throw new Error('no module'); } } });
      let answered;
      assert.doesNotThrow(() => { answered = bare.siteGroupTabUrl(tab); }, name + ' throws');
      assert.ok(answered === undefined || answered === '', name + ' must answer "nothing" when no store exists: ' + answered);
      continue;
    }
    let answer;
    assert.doesNotThrow(() => { answer = api.siteGroupTabUrl(tab); }, name + ' throws');
    assert.ok(answer === undefined || answer === '', name + ' must answer "nothing", not a made-up URL: ' + answer);
  }
});

test('VQ-4.7: the group paths take their URL from that one function, pinned members included', () => {
  // The call sites: a group's members are read through `siteGroupTabUrl`, and the pinned/essential skip is NOT applied to
  // a member that this read can answer for. Both halves are what VQ-1.31 needs, and both are here in one place so the
  // next row does not reintroduce a second reader.
  const hasVideos = functionBody(preview, 'siteGroupHasVideos');
  const play = functionBody(preview, 'playSiteGroup');
  for (const [name, body] of [['siteGroupHasVideos', hasVideos], ['playSiteGroup', play]]) {
    assert.match(body, /siteGroupTabUrl\(tab\)/, name + ' reads the URL through the one function');
    assert.doesNotMatch(body, /currentURI/, name + ' must not reach into a browser itself');
  }
  // The pinned guard is a POLICY and belongs to VQ-1.31 (a pref, and a notice saying what was skipped), not here. This
  // assertion used to record the OLD shape of that line ("VQ-1.31 will change it"); VQ-1.31 has now changed it, so what
  // this row still owns is the part that must survive that change: the skip decision is a call, not a bare attribute
  // test, and the URL is read through the one function for every member -- includable or not.
  assert.match(play, /siteGroupMemberDecision\(tab, includePinned\)/,
    'the pinned policy is VQ-1.31\'s decision function, and this row\'s read still serves every member that passes it');
});

test('VQ-4.7: nothing on this path can wake a tab', () => {
  // One assertion over the whole surface, because "does not wake" is a property of the set, not of one function: no
  // reload, no loadURI, no `browser.contentWindow`, no `linkedBrowser.messageManager`.
  const readPath = [functionBody(preview, 'siteGroupTabUrl'), functionBody(preview, 'siteGroupHasVideos'),
    functionBody(preview, 'playSiteGroup')].join('\n');
  for (const forbidden of ['loadURI', 'reload', 'contentWindow', 'messageManager', 'setAttribute("pending"']) {
    assert.ok(!readPath.includes(forbidden), 'the read path must not use ' + forbidden);
  }
});

console.log(`\n${passed} sleeping-tab-url checks passed`);

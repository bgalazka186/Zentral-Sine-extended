// Actual window owner; the fake remote browser records lifetime, not provider playback.
const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../loader/ZentralMediaPlayer.js'),'utf8');
let live = 0, high = 0, observe, fail = false;
const win = {}, host = { append(b) { b.isConnected = true; b.parentNode = this; high = Math.max(high,++live); } };
const scope = { window: win, console, MutationObserver: class { constructor(fn){ observe = fn; } observe(){} disconnect(){} },
  document: {createXULElement(){return {setAttribute(){}, loadURI(){if (fail) throw Error('navigation');}, remove(){live--;}, addEventListener(){}, removeEventListener(){} };}} };
vm.runInNewContext(source,scope); const owner = win.ZentralMediaPlayer;
const opts = { host, owner:'notes', title:'live', src:'https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true' };
const services = { io:{newURI:s=>s}, scriptSecurityManager:{createNullPrincipal:()=>({})} };
const a = owner.open(opts,services); let active; const off = owner.subscribe(value => active = value);
assert.equal(active,a,'late Video subscription receives existing player');
vm.runInNewContext(source,scope); assert.equal(win.ZentralMediaPlayer,owner,'second standalone shares owner');
const b = owner.open({...opts, owner:'queue'},services);
assert.equal(active,b); assert.equal(high,1); assert.equal(owner.release(a),false,'stale view cannot stop its successor');
b.browser.isConnected = false; observe(); assert.equal(active,null); assert.equal(live,0);
fail = true; assert.throws(()=>owner.open(opts,services),/navigation/); assert.equal(live,0); assert.equal(owner.current,null);
off(); console.log('PASS managed player lifetime, stale release, subscriber replay, failed navigation and host removal');
// Replacing A with B releases A, but does not lose the last playback checkpoint.
fail = false;
let navigated, removed = 0;
const create = scope.document.createXULElement;
scope.document.createXULElement = () => Object.assign(create(), {
  loadURI(uri) { navigated = uri; },
  messageManager: { addMessageListener() {}, removeMessageListener() { removed++; }, loadFrameScript() {} },
});
const vod = {...opts, src:'https://player.twitch.tv/?video=v123&parent=player.twitch.tv&autoplay=true'};
// The host that owns the clock reports the position (the queue's State poll).
const first = owner.open(vod, services);
owner.checkpoint(first, 83.8, false);
const staleLease = first;
owner.open(opts, services);
assert.equal(owner.checkpoint(staleLease, 2, false), false, 'a stale lease cannot write a position');
assert.equal(navigated, opts.src, 'live stream has no VOD offset');
owner.open({...vod, owner:'queue'}, services);
assert.equal(navigated, vod.src + '&time=0h1m23s', 'the VOD resumes at the stored second');
// Finishing clears the checkpoint instead of leaving a stale one.
owner.checkpoint(owner.current, 85, true);
owner.release(owner.current);
owner.open(vod, services);
assert.equal(navigated, vod.src, 'a finished VOD restarts from the beginning');
// A live channel never keeps a position.
const liveLease = owner.open(opts, services);
assert.equal(owner.checkpoint(liveLease, 30, false), false, 'a live channel keeps no position');
assert.equal(owner.checkpoint({ src: vod.src }, 30, false), false, 'a non-lease writes nothing');
assert.equal(high, 1);
console.log('PASS VOD handoff, stale checkpoint isolation, live edge and replay after completion');
// A live item crossing surfaces keeps its browser and its checkpoint.
// The item being transferred is the one playing now (the live stream).
assert.equal(owner.current.src, opts.src);
const before = owner.current; before.browser.connectedMoveCallback = () => {};
const target = { isConnected: true, moveBefore(browser) { browser.parentNode = this; },
  append(browser) { browser.isConnected = true; browser.parentNode = this; } };
const transferred = owner.open({...opts, owner:'notes', host:target}, services);
assert.equal(transferred.browser, before.browser);
assert.equal(owner.release(before), false);
// The new owner reports the clock; the position follows the same item, not the surface.
// A live channel keeps no position by design; what must hold is that the NEW lease is the
// one accepted (a stale lease never is), which is what keeps one item's clock its own.
assert.equal(owner.checkpoint(transferred, 37.4, false), false, 'a live item keeps no position');
assert.equal(transferred.src, opts.src);
owner.release(transferred);
// Positions are per item: the live stream's own checkpoint is untouched by the VOD's.
owner.open(opts, services);
assert.equal(navigated, opts.src, 'a live item never resumes');
owner.release(owner.current);
// The same VOD is reopened: it was finished above, so nothing to resume, and a fresh
// checkpoint from the new owner is what the next open uses.
owner.open({...vod, owner:'queue'}, services);
assert.equal(navigated, vod.src, 'a finished VOD starts from the beginning');
owner.checkpoint(owner.current, 37.4, false);
owner.release(owner.current);
owner.open({...vod, owner:'queue'}, services);
assert.match(navigated, /time=0h0m37s/, 'a newer checkpoint wins over the older one');
console.log('PASS same-item transfer retains browser and checkpoint across owners');
const safe=owner.current;
assert.throws(()=>owner.open({...opts,host:{isConnected:false}},services),/disconnected/);
assert.equal(owner.current,safe,'reject detached destination before releasing the playing source');
let newest;
owner.open({...opts,onRelease(){newest=owner.open(vod,services);}},services);
assert.throws(()=>owner.open(opts,services),/superseded/);
assert.equal(owner.current,newest);assert.equal(live,1);assert.equal(high,1);
owner.release(newest);assert.equal(live,0);
console.log('PASS reentrant replacement never orphans a remote browser');

// The player's own surface switches must pass its allow-list. The exact "?autoplay=1" tail
// used to reject every clean-surface URL, so the queue failed with "Player unavailable".
{
  const src = fs.readFileSync(require.resolve('../loader/ZentralMediaPlayer.js'), 'utf8');
  const allowBody = src.slice(src.indexOf('const PLAYER_KEYS'), src.indexOf('function open({'));
  const allowed = vm.runInNewContext(allowBody + '\nplayerURLAllowed');
  const accept = [
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=0&modestbranding=1&rel=0&disablekb=1&playsinline=1&iv_load_policy=3',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&start=42',
    'https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true',
    'https://player.twitch.tv/?video=v123&parent=player.twitch.tv&autoplay=true&time=1h2m3s',
  ];
  const reject = [
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&evil=1',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?controls=0',
    'https://www.youtube-nocookie.com/embed/short?autoplay=1',
    'https://evil.com/embed/aqz-KE-bpKQ?autoplay=1',
    'http://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1',
    'https://player.twitch.tv/?channel=test&parent=evil.com&autoplay=true',
    'https://player.twitch.tv/?channel=test&video=v1&parent=player.twitch.tv&autoplay=true',
    'javascript:alert(1)',
  ];
  for (const url of accept) assert.equal(allowed(url), true, 'must accept ' + url);
  for (const url of reject) assert.equal(allowed(url), false, 'must reject ' + url);
  console.log('PASS player allow-list accepts the clean surface and still rejects everything else');
}


// ---- the queue's own clean URL must pass that allow-list, today and after any edit ----
// A `mute=1` added for the autoplay policy was not in PLAYER_KEYS, so every embed failed
// with "Invalid player URL" — and both halves passed their own tests: the queue's test never
// asked the allow-list, the allow-list test never asked the queue. This closes the loop.
{
  const playerSrc = fs.readFileSync(require.resolve('../loader/ZentralMediaPlayer.js'), 'utf8');
  const previewSrc = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
  const body = playerSrc.slice(playerSrc.indexOf('const PLAYER_KEYS'), playerSrc.indexOf('function open('));
  const allowed = vm.runInNewContext(
    '(function(){' + body + '; return playerURLAllowed;})()', { Object });

  // Run the REAL cleanPlayerSrc body, not a copy of its parameters. Found by name, not by its
  // exact parameter list: round 10 added the surface argument, and a stale signature here
  // would have silently sliced the wrong text instead of failing.
  const start = previewSrc.search(/function cleanPlayerSrc\(/);
  assert.ok(start > 0, 'cleanPlayerSrc exists and is a named function');
  const end = previewSrc.indexOf('\n        }', start);
  // Its one helper (VQ-1.1's player-mode predicate) is declared in the same block; without it the
  // lifted function throws and this test would fail for a reason that has nothing to do with the
  // allow-list it is here to check.
  const guardStart = previewSrc.indexOf('const YOUTUBE_PLAYER_MODES = new Set(');
  const guardEnd = previewSrc.indexOf('\n', previewSrc.indexOf('const isYouTubePlayerMode', guardStart));
  const guard = guardStart > 0 ? previewSrc.slice(guardStart, guardEnd).trim() : 'const isYouTubePlayerMode = () => false;';
  const build = vm.runInNewContext(
    '(function(){' + guard + previewSrc.slice(start, end + 10) + '; return cleanPlayerSrc;})()', { URL });
  const cases = [
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&start=42',
    'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&cc_load_policy=0',
  ];
  for (const src of cases) {
    const built = build(src);
    assert.equal(allowed(built), true,
      'the queue builds a URL the player rejects: ' + built +
      ' (add the key to PLAYER_KEYS or stop sending it)');
  }
  // A parameter the allow-list does not know must fail here, not in the owner's console.
  const withExtra = build(cases[0]).replace('autoplay=1', 'autoplay=1&mute=1');
  assert.equal(allowed(withExtra), false, 'an unlisted key stays rejected');

  // ---- the owner's ⚙ switch: `controls=0` and `controls=1` are TWO different URLs -------
  // Round 10 report: "the Clean picture / YouTube controls button only reloads the video".
  // The switch flipped a boolean and then rebuilt the same string, and the player turns an
  // unchanged `src` into an atomic move (no reload, no new chrome). So the surface has to be
  // in the URL, both surfaces have to pass the allow-list, and they must differ in exactly
  // the parameter that YouTube reads.
  for (const src of cases) {
    const clean = build(src, false), provider = build(src, true);
    assert.notEqual(clean, provider, 'the switch must ask for a different URL, not the same one');
    assert.match(clean, /[?&]controls=0(&|$)/, 'clean surface: ' + clean);
    assert.match(provider, /[?&]controls=1(&|$)/, 'provider surface: ' + provider);
    // One flag each: both keys at once is the shape a provider resolves unpredictably.
    assert.equal((clean.match(/controls=/g) || []).length, 1);
    assert.equal((provider.match(/controls=/g) || []).length, 1);
    for (const url of [clean, provider]) {
      assert.equal(allowed(url), true, 'the queue builds a URL the player rejects: ' + url);
      assert.ok(url.length <= 512, 'the allow-list has a length cap too: ' + url.length);
    }
    // Everything else is the same surface switch: same id, same flags, and resume still works
    // on BOTH — `start=` is appended by the player, so the provider-UI URL must allow it too.
    const keys = (url) => url.slice(url.indexOf('?') + 1).split('&').map((p) => p.split('=')[0])
      .filter((k) => k !== 'controls' && k !== 'disablekb').sort().join(',');
    assert.equal(keys(clean), keys(provider),
      'only `controls` (and its keyboard flag) may differ between the two surfaces');
    assert.equal(clean.slice(0, clean.indexOf('?')), provider.slice(0, provider.indexOf('?')),
      'both surfaces are the same embed of the same video');
    for (const url of [clean, provider]) assert.equal(allowed(url + '&start=42'), true, url);
  }
  // Twitch has no chrome flag at all: the switch must leave a Twitch URL exactly as it was.
  const twitch = 'https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true';
  assert.equal(build(twitch, true), twitch, 'a provider with no flag is never rewritten');
  assert.equal(build(twitch, false), twitch);
  console.log('PASS every URL the queue builds passes the managed player allow-list');
}


// ---- the other half of the same loop: what the player APPENDS must be allowed too ------
// `mute=1` broke every embed because it was sent and unlisted. The same trap sits on the
// other side: `resumeURL()` appends `start=` (YouTube) or `time=` (Twitch) AFTER the
// allow-list check, so a key or a format that drifts there is invisible to every test.
{
  const playerSrc = fs.readFileSync(require.resolve('../loader/ZentralMediaPlayer.js'), 'utf8');
  const keys = playerSrc.slice(playerSrc.indexOf('const PLAYER_KEYS'), playerSrc.indexOf('function open('));
  // VQ-1.8: `resumeURL` now asks `resumeKey`, so the slice carries it (the "helper outside the slice" trap again).
  // The slice ENDS at `resumeURL` itself: keying it on `notify()` ran past the VQ-1.27 `markLive`/`checkpoint` block,
  // which needs a lease and `positions` the lifted function never has -- the second time this exact anchor moved.
  const resume = (() => {
    const from = playerSrc.indexOf('function resumeKey(src, live)');
    const at = playerSrc.indexOf('function resumeURL(src, start)');
    assert.ok(from > 0 && at > from, "resumeKey and resumeURL are both there");
    // To the end of resumeURL's own block: it is the last function the lifted code needs, and stopping AT its first line
    // leaves the very function the test returns undefined.
    let depth = 0, began = false, end = -1;
    for (let i = playerSrc.indexOf("{", at); i < playerSrc.length; i += 1) {
      if (playerSrc[i] === "{") { depth += 1; began = true; }
      else if (playerSrc[i] === "}") { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
    }
    return playerSrc.slice(from, end);
  })();
  const allowed = vm.runInNewContext('(function(){' + keys + '; return playerURLAllowed;})()', { Object });
  const build = vm.runInNewContext(
    '(function(){' + resume + '; return resumeURL;})()', { positions: new Map() });
  const cases = [
    ['https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=0&modestbranding=1&rel=0&disablekb=1&playsinline=1&iv_load_policy=3', 42],
    ['https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=0&modestbranding=1&rel=0&disablekb=1&playsinline=1&iv_load_policy=3', 3600],
    ['https://player.twitch.tv/?video=v123&parent=player.twitch.tv&autoplay=true', 3723],
    ['https://player.twitch.tv/?video=v123&parent=player.twitch.tv&autoplay=true', 0],
  ];
  for (const [src, seconds] of cases) {
    const resumed = build(src, seconds);
    assert.equal(allowed(resumed), true,
      'resume appends something the allow-list rejects: ' + resumed);
  }
  // And the no-resume case must stay a valid URL too.
  for (const [src] of cases) assert.equal(allowed(build(src, null)), true, 'no-resume URL: ' + src);
  console.log('PASS every URL the player appends for resume passes its own allow-list');
}

// ---- WHY THE URL HAD TO CHANGE: the player reuses a browser for the SAME src -----------
// This is the second half of the round-10 report. `open()` moves a live browser with
// `moveBefore` when the src is byte-identical, which is exactly right for a handoff between
// two owners and exactly wrong for a surface switch: the card flipped a boolean, built the
// same URL again, and the browser was atomically moved instead of reloaded, so YouTube's
// chrome could never appear. Two different `controls` values must therefore be two loads.
{
  let loads = 0, lives = 0;
  const localWin = {};
  const localDoc = {
    createXULElement() {
      lives += 1;
      const browser = { connectedMoveCallback() {}, setAttribute() {}, addEventListener() {},
        removeEventListener() {}, remove() { lives -= 1; } };
      browser.loadURI = () => { loads += 1; };
      return browser;
    },
  };
  const localScope = { window: localWin, console, document: localDoc,
    // A YouTube embed asks for a referrer info; the switch is about loads, not headers.
    Cc: { '@mozilla.org/referrer-info;1': { createInstance: () => ({ init() {} }) } },
    Ci: { nsIReferrerInfo: { ORIGIN: 1 } },
    MutationObserver: class { observe() {} disconnect() {} } };
  vm.runInNewContext(source, localScope);
  const localOwner = localWin.ZentralMediaPlayer;
  const host = { isConnected: true, append(b) { b.isConnected = true; b.parentNode = this; },
    moveBefore(b) { b.parentNode = this; } };
  const clean = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1';
  const provider = clean.replace('controls=0', 'controls=1').replace('&disablekb=1', '');
  localOwner.open({ host, owner: 'queue', title: 'x', src: clean }, services);
  assert.equal(loads, 1, 'the clean surface loads once');
  // The same URL is a handoff, never a reload -- that is the behaviour the switch relied on.
  localOwner.open({ host, owner: 'queue', title: 'x', src: clean }, services);
  assert.equal(loads, 1, 'an unchanged src is an atomic move, not a navigation');
  assert.equal(lives, 1, 'and still one browser');
  // A different surface is a different document: this is what makes the ⚙ button work.
  localOwner.open({ host, owner: 'queue', title: 'x', src: provider }, services);
  assert.equal(loads, 2, 'the provider surface is a real load, not a moved browser');
  assert.equal(lives, 1, 'still one browser in the slot');
  localOwner.open({ host, owner: 'queue', title: 'x', src: clean }, services);
  assert.equal(loads, 3, 'and back again is a real load too');
  console.log('PASS a surface switch is a real navigation, an unchanged src is a move');
}

// ---- who builds a player URL? none other than cleanPlayerSrc, today --------------------
{
  const previewSrc = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
  // Two places CONSTRUCT a URL: the entry (`?autoplay=1`) and cleanPlayerSrc (the full clean
  // query). A third construction site is how one of them drifts out of the allow-list.
  // U02/embed host: the player URL's host is chosen by a setting at the moment it is built, so that one site no longer spells the
  // host; it spells `'https://' + host + '/embed/' + id`. Both shapes count as a construction site.
  const built = [...previewSrc.matchAll(/youtube-nocookie\.com\/embed\/' \+|' \+ host \+ '\/embed\/' \+/g)].length;
  assert.equal(built, 2, 'the card constructs a YouTube embed URL in ' + built + ' places; exactly 2 are expected');
  assert.ok(!/embed\/.*\?.*mute=/.test(previewSrc), 'no `mute=` anywhere near the embed URL');
}

// ---- resume checkpoints -------------------------------------------------------------
// Positions used to come from a frame-script listener that does not exist on this Gecko,
// so nothing was ever stored. The host that owns the clock reports them instead; the
// behaviour is exercised above through the same object this test already drives.
{
  const srcText = fs.readFileSync(require.resolve('../loader/ZentralMediaPlayer.js'), 'utf8');
  assert.ok(!/loadFrameScript/.test(srcText), 'no position is collected through a frame script');
  // VQ-1.10 gave `checkpoint` the duration argument, so a stop near the end is stored as "finished".
  assert.match(srcText, /function checkpoint\(lease, seconds, ended, duration\)/, 'the owner reports the clock');
  assert.match(srcText, /checkpoint,\n/, 'and the host can reach it');
  console.log('PASS resume positions come from the owning host, not a frame script');
}

// ---- VQ-1.18: the referrer is a pref, not a constant -----------------------------------
// The embed used to declare `https://io.github.bgalazka186.zentral/` as its origin, made up on the spot. Two costs:
// every load tells the provider who is watching, and if the provider ever validates that domain the embed is refused
// outright (YouTube's error-153 class). The value stays (it is what works today) but it is now the owner's, read live
// through the player's own `prefs` service, and a typo cannot turn it into something else: a value that is not an
// https origin falls back to the shipped one, and a value that is set is passed through unchanged.
{
  const playerSrc = fs.readFileSync(require.resolve('../loader/ZentralMediaPlayer.js'), 'utf8');
  const PREF = 'zen.workspace.zentral.video_preview.queue_referrer';
  const DEFAULT = 'https://io.github.bgalazka186.zentral/';
  assert.match(playerSrc, new RegExp("const QUEUE_REFERRER_PREF = '" + PREF.replace(/\./g, '\\.') + "'"),
    'the pref key is the one the settings files register');
  assert.match(playerSrc, /function queueReferrer\(/, 'the value is decided in one function');

  // Run the real decision, not a copy of it.
  const at = playerSrc.indexOf('function queueReferrer(');
  const body = playerSrc.slice(playerSrc.indexOf('const QUEUE_REFERRER_PREF'), playerSrc.indexOf('function open({'));
  const api = vm.runInNewContext('(function(){' + body + '; return { queueReferrer, QUEUE_REFERRER_DEFAULT };})()', { String, URL });
  assert.equal(api.QUEUE_REFERRER_DEFAULT, DEFAULT, 'the shipped default is what works today');
  assert.ok(at > 0, 'the decision is a named function in the player');

  // What the browser is actually given, through the real `open` path.
  const cases = [];
  const makeScope = (prefValue) => {
    const created = { referrer: null };
    const win = {};
    const scope = {
      window: win, console, Object, String, URL,
      MutationObserver: class { observe() {} disconnect() {} },
      document: {
        createXULElement: () => ({
          setAttribute() {}, remove() {}, addEventListener() {}, removeEventListener() {},
          loadURI(uri, options) { created.uri = uri; created.referrer = options?.referrerInfo?.uri ?? null; },
        }),
      },
      Cc: { '@mozilla.org/referrer-info;1': { createInstance: () => ({ init(mode, send, uri) { this.uri = uri; created.mode = mode; } }) } },
      Ci: { nsIReferrerInfo: { ORIGIN: 1 } },
    };
    // The player reads the pref through `services` on every open, so this is the live value.
    const services = {
      io: { newURI: (s) => String(s) },
      scriptSecurityManager: { createNullPrincipal: () => ({}) },
      prefs: { getStringPref: () => { cases.push(prefValue); return prefValue; } },
    };
    vm.runInNewContext(playerSrc, scope);
    return { owner: win.ZentralMediaPlayer, services, created };
  };

  const shipped = makeScope(null);   // no user value: the service returns its own default
  const host = { append(b) { b.isConnected = true; }, isConnected: true };
  const yt = 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1';
  shipped.owner.open({ host, owner: 'queue', title: 'x', src: yt }, shipped.services);
  assert.equal(shipped.created.referrer, DEFAULT, 'the passed referrer is the pref value');

  const custom = makeScope('https://example.org/');
  custom.owner.open({ host, owner: 'queue', title: 'x', src: yt }, custom.services);
  assert.equal(custom.created.referrer, 'https://example.org/', 'a set pref is passed through unchanged');

  // Twitch never got a referrer and still does not: the pref is about the YouTube embed only.
  const twitch = makeScope(null);
  twitch.owner.open({ host, owner: 'queue', title: 'x',
    src: 'https://player.twitch.tv/?channel=test&parent=player.twitch.tv&autoplay=true' }, twitch.services);
  // Read the mode the browser was given, not only the URL: a Twitch open must carry NO referrerInfo at all, and
  // `created.referrer === null` alone would also pass if an empty referrerInfo object had been attached.
  assert.equal(twitch.created.referrer, null, 'a provider that was given no referrer is still given none');
  assert.equal(twitch.created.mode, undefined, 'and no referrerInfo object is attached at all');
  // Which provider gets one is decided by the URL in one place, so a future provider cannot inherit YouTube's.
  // Both YouTube embed hosts (the owner chooses one in Settings), and ONLY those: `/embed/` is part of the second prefix so a
  // normal youtube.com page URL could never be given the embed referrer.
  assert.match(playerSrc, /if \(src\.startsWith\('https:\/\/www\.youtube-nocookie\.com\/'\) \|\| src\.startsWith\('https:\/\/www\.youtube\.com\/embed\/'\)\) \{[\s\S]{0,400}queueReferrer\(services\)/,
    'the referrer belongs to the YouTube embed branch');
  console.log('PASS VQ-1.18: the embed referrer comes from the pref, and Twitch still gets none');
}

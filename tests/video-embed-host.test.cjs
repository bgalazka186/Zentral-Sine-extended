'use strict';
/* The YouTube embed host toggle (Settings → Video → "YouTube host for the embedded player"). The owner wants to choose between
 * youtube-nocookie.com and youtube.com for the queue's embedded player, applied to the NEXT video loaded, with nothing reloaded.
 * The risks are all at the edges, and each gets a test here: the host is read when the URL is built (so a change needs no
 * reload); the managed player's allow-list still accepts nothing but an exact YouTube embed; resume positions and the actor's
 * identity check do not depend on the host; and the one thing that is deliberately NOT widened -- the autoplay permission the
 * mod grants per origin, which would apply to every normal youtube.com page -- is pinned so nobody widens it by accident.
 * FAKE-SUBSET: Services.prefs is a one-method fake; the sources are lifted by name from the real files. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');

const read = (file) => fs.readFileSync(file, 'utf8');
const preview = read('additional/video/ZentralVideoPreview.uc.js');
const player = read('loader/ZentralMediaPlayer.js');
const actor = read('additional/video/content/ZentralVideoActor.sys.mjs');
const ID = 'aaaaaaaaaaa';

// ---- 1. the URL builder reads the host when it builds, and only the exact word `youtube` changes it ------------------
function builder(prefValue, { throws = false } = {}) {
  const prefs = { value: prefValue };
  const services = { prefs: { getStringPref(name, fallback) {
    if (throws) throw new Error('no prefs');
    assert.equal(name, 'zen.workspace.zentral.video_preview.queue_embed_host', 'it reads exactly this pref');
    return prefs.value === undefined ? fallback : prefs.value;
  } } };
  const fn = vm.runInNewContext('(' + functionBlock(preview, 'cleanPlayerSrc').text + ')',
    { URL, Services: services, isYouTubePlayerMode: (id) => /^(?:videoseries|live_stream)$/i.test(id) });
  return { fn, prefs };
}
{
  const { fn, prefs } = builder(undefined);
  const nocookie = 'https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1&controls=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3';
  assert.equal(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true), nocookie, 'unset: the default host, exactly the URL the queue always built');
  prefs.value = 'nocookie'; assert.equal(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true), nocookie);
  // No reload: the SAME function, asked again after the pref changed, answers with the new host. Nothing observes the pref.
  prefs.value = 'youtube';
  assert.equal(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true), nocookie.replace('youtube-nocookie.com', 'youtube.com'), 'the next URL built uses the chosen host');
  prefs.value = 'nocookie'; assert.equal(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true), nocookie, 'and back again');
  for (const junk of ['', 'YOUTUBE', 'youtube.com', ' youtube', 'true', '1', 'null', '../evil']) {
    prefs.value = junk; assert.equal(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true), nocookie, `a pref value of ${JSON.stringify(junk)} is the default, never an arbitrary host`);
  }
  assert.equal(builder('youtube', { throws: true }).fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true), nocookie, 'a pref that cannot be read is the default');
  // Same flags on both hosts: only the origin differs.
  prefs.value = 'youtube';
  assert.equal(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', false),
    'https://www.youtube.com/embed/' + ID + '?autoplay=1&controls=0&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1');
  assert.match(fn('https://www.youtube-nocookie.com/embed/' + ID + '?autoplay=1', true, { enabled: true, language: 'pl' }), /^https:\/\/www\.youtube\.com\/embed\/aaaaaaaaaaa\?autoplay=1&controls=1.*&cc_load_policy=1&hl=pl$/);
  // An entry that already carries the other host is normalised to the chosen one; anything else on youtube.com is NOT touched.
  assert.equal(fn('https://www.youtube.com/embed/' + ID + '?autoplay=1', true), 'https://www.youtube.com/embed/' + ID + '?autoplay=1&controls=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3');
  const watch = 'https://www.youtube.com/watch?v=' + ID;
  assert.equal(fn(watch, true), watch, 'a youtube.com page URL is returned as it came, never turned into a player');
  assert.equal(fn('https://www.youtube.com.evil.example/embed/' + ID + '?autoplay=1', true), 'https://www.youtube.com.evil.example/embed/' + ID + '?autoplay=1', 'a look-alike host is left alone');
  assert.equal(fn('https://www.youtube.com/embed/videoseries?autoplay=1', true), null, 'player modes stay refused on the new host');
}

// ---- 2. the managed player's allow-list: both exact embed origins, nothing else -----------------------------------
const table = player.slice(player.indexOf('const PLAYER_KEYS'), player.indexOf('function open('));
const allowed = vm.runInNewContext('(function(){' + table + '; return playerURLAllowed;})()', { Object });
const base = 'autoplay=1&controls=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3';
for (const host of ['www.youtube-nocookie.com', 'www.youtube.com']) {
  const u = (p) => 'https://' + host + '/embed/' + p;
  assert.equal(allowed(u(ID + '?' + base)), true, host + ': the queue URL passes');
  assert.equal(allowed(u(ID + '?' + base + '&disablekb=1&cc_load_policy=1&hl=pl&start=42')), true, host + ': every flag the card sends passes');
  assert.equal(allowed(u(ID + '?' + base + '&mute=1')), false, host + ': an unknown key still fails the whole URL');
  assert.equal(allowed(u(ID + '?' + base + '&controls=1')), false, host + ': a repeated key fails');
  assert.equal(allowed(u(ID + '?controls=1')), false, host + ': no autoplay fails');
  assert.equal(allowed(u(ID)), false, host + ': no query fails');
  assert.equal(allowed(u('videoseries?' + base)), false, host + ': a player mode is not a video');
  assert.equal(allowed(u('live_stream?' + base)), false);
  assert.equal(allowed(u('short?' + base)), false, host + ': the id shape is exact');
  assert.equal(allowed(u(ID + '/x?' + base)), false, host + ': no extra path');
}
for (const bad of [
  'https://www.youtube.com/watch?v=' + ID + '&autoplay=1',                     // a normal page is not a player
  'https://www.youtube.com/?' + base,
  'https://www.youtube.com/embed?' + base,
  'https://youtube.com/embed/' + ID + '?' + base,                               // the bare host is a different origin
  'https://m.youtube.com/embed/' + ID + '?' + base, 'https://music.youtube.com/embed/' + ID + '?' + base,
  'https://www.youtube.com.evil.example/embed/' + ID + '?' + base,              // look-alikes
  'https://www.youtube.com@evil.example/embed/' + ID + '?' + base,
  'http://www.youtube.com/embed/' + ID + '?' + base,                            // not https
  'https://www.youtube-nocookie.com.evil.example/embed/' + ID + '?' + base,
]) assert.equal(allowed(bad), false, 'refused: ' + bad);

// ---- 3. resume positions do not depend on the host --------------------------------------------------------------
{
  const from = player.indexOf('function resumeKey(src, live)'), at = player.indexOf('function resumeURL(src, start)');
  let depth = 0, began = false, end = -1;
  for (let i = player.indexOf('{', at); i < player.length; i += 1) {
    if (player[i] === '{') { depth += 1; began = true; } else if (player[i] === '}') { depth -= 1; if (began && depth === 0) { end = i + 1; break; } }
  }
  const positions = new Map([['yt:' + ID, 83]]);
  const api = vm.runInNewContext('(function(){' + player.slice(from, end) + '; return { resumeKey, resumeURL };})()', { positions });
  const a = 'https://www.youtube-nocookie.com/embed/' + ID + '?' + base, b = 'https://www.youtube.com/embed/' + ID + '?' + base;
  assert.equal(api.resumeKey(a), 'yt:' + ID); assert.equal(api.resumeKey(b), 'yt:' + ID, 'one video, one key, whichever host loaded it');
  assert.equal(api.resumeURL(a, 0), a + '&start=83'); assert.equal(api.resumeURL(b, 0), b + '&start=83', 'the saved position is applied on both hosts');
  assert.equal(api.resumeKey('https://www.youtube.com/watch?v=' + ID), '', 'a page URL is not a resume key');
  assert.equal(api.resumeKey(b, true), '', 'a live stream still has no position');
}

// ---- 4. the actor's identity check: the host is either embed host, the path still pins one video -------------------
{
  const identity = vm.runInNewContext('(' + functionBlock(actor, 'queueYouTubeIdentity').text + ')', { URL });
  const media = {}, player2 = { contains: () => true, getVideoUrl: () => 'https://www.youtube.com/watch?v=' + ID };
  const doc = (hostname, pathname) => ({ location: { hostname, pathname }, getElementById: () => player2 });
  assert.equal(identity(doc('www.youtube-nocookie.com', '/embed/' + ID), media, ID), 'match');
  assert.equal(identity(doc('www.youtube.com', '/embed/' + ID), media, ID), 'match', 'the new host is identified the same way');
  assert.equal(identity(doc('www.youtube.com', '/embed/bbbbbbbbbbb'), media, ID), 'mismatch', 'a different video is still a mismatch');
  assert.equal(identity(doc('www.youtube.com.evil.example', '/embed/' + ID), media, ID), 'unknown', 'a look-alike document is not identified');
  assert.equal(identity(doc('m.youtube.com', '/embed/' + ID), media, ID), 'unknown');
}

// ---- 5. what is deliberately NOT widened -------------------------------------------------------------------------
{
  const origins = /const QUEUE_AUTOPLAY_ORIGINS = \[([^\]]*)\]/.exec(preview)[1];
  assert.doesNotMatch(origins, /www\.youtube\.com/, 'the autoplay permission is granted per origin and kept; for www.youtube.com it would apply to every normal YouTube page, so it is NOT managed for the new host (README says so)');
  assert.match(origins, /youtube-nocookie\.com/, 'and the default host keeps what it had');
  assert.doesNotMatch(preview, /addObserver\([^)]*queue_embed_host/, 'nothing observes the pref: it is read when a URL is built, so there is no reload and no listener');
}

// ---- 6. the setting is declared everywhere a setting has to be ---------------------------------------------------
{
  const key = 'zen.workspace.zentral.video_preview.queue_embed_host';
  const schema = JSON.parse(read('additional/video/settings.json'));
  const row = schema.settings?.[key] ? schema.preferences?.find?.((p) => p.property === key) : null;
  const list = (schema.preferences || schema.items || Object.values(schema).find(Array.isArray)).find((p) => p.property === key);
  assert.ok(list, 'declared in the video settings');
  assert.equal(list.type, 'dropdown'); assert.equal(list.defaultValue, 'nocookie');
  assert.deepEqual(list.options.map((o) => o.value), ['nocookie', 'youtube']);
  assert.equal(schema.settings[key].section, 'Embedded player');
  assert.ok(read('extension/settings/layout.json').includes('"' + key + '"'), 'placed in the settings layout');
  const pl = JSON.parse(read('extension/settings/i18n/pl.json'));
  for (const text of [list.label, ...list.options.map((o) => o.label)]) assert.ok(pl[text], 'Polish for: ' + text);
  const generated = JSON.parse(read('additional/video/preferences.json')).find((p) => p.property === key);
  assert.ok(generated && generated.defaultValue === 'nocookie', 'generated into the standalone preferences');
  assert.ok(JSON.parse(read('preferences.json')).some((p) => p.property === key), 'and into the full preferences');
  void row;
}
console.log('video-embed-host (6 groups passed)');

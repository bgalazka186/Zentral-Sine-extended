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

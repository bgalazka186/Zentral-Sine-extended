'use strict';
// Exercise the actual card handlers with an observable single-player owner, no provider I/O.
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { document, Ev } = require('./helpers/fake-dom.cjs')();
const src = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const root = document.documentElement, box = { parentNode: root, after: el => root.append(el) };
let active, starts = 0, end;
const owner = {
  open(opts) {
    assert.ok(!active); starts++;
    const browser = document.createElement('browser'); opts.host.append(browser);
    browser.messageManager = { addMessageListener(_, cb) { end = cb; }, removeMessageListener() {}, loadFrameScript() {} };
    return active = { ...opts, browser };
  },
  release(lease) { if (!lease || active !== lease) return; active = null; lease.browser.remove(); lease.onRelease(); },
};
const q = vm.runInNewContext(src.slice(src.indexOf('        const queueEndHooks ='), src.indexOf('        const onPref = () =>', src.indexOf('const queueEndHooks ='))) + '\nwatchQueue',
  { disposed:false, t: text => text, window: { ZentralMediaPlayer: owner }, document, URL, enabled: () => true, mount() {}, Services: {}, box, Math: Object.assign(Object.create(Math), { random: () => 0 }) });
const items = ['aaaaaaaaaaa','bbbbbbbbbbb','ccccccccccc','ddddddddddd'].map((id,i) => ({ title: String(i), url: 'https://youtu.be/'+id }));
assert.equal(q.start(items), true);
assert.equal(q.start(null),false);
box.parentNode=null;
assert.equal(q.start(items.slice(1)),false,'missing sidebar anchor cannot replace the working queue');
assert.equal(q.state().length,4); assert.equal(starts,1);
box.parentNode=root;
const card = root.querySelector('#zentral-video-watch-queue');
const btn = text => card.all().find(el => el.tag === 'button' && el.textContent === text);
const details = card.querySelector('details'), list = card.querySelector('select');
assert.equal(list.children.length, 0, 'collapsed playlist creates no option nodes');
document.createDocumentFragment = () => document.createElement('fragment');
details.open = true; details.dispatchEvent(new Ev('toggle'));
const options = () => list.all().filter(el => el.tag === 'option').map(el => el.textContent);
btn('Mark watched').click(); btn('Shuffle upcoming').click();
assert.deepEqual(options(), ['✓ 1. 0','2. 2','3. 3','4. 1']); assert.equal(starts, 1);
q.next(); const playing = active; assert.match(playing.src, /ccccccccccc/);
end(); assert.equal(q.state().index, 2); assert.equal(options()[1], '✓ 2. 2');
list.value = '0'; list.dispatchEvent(new Ev('change')); assert.equal(q.state().index, 0);
btn('Mark unwatched').click(); assert.equal(options()[0], '1. 0');
q.unload(); assert.equal(active, null); assert.equal(q.state().length, 4);
q.close(); assert.equal(q.state().length, 0); assert.equal(root.querySelector('#zentral-video-watch-queue'), null);
console.log('PASS playlist jump, shuffle, watched state, no player churn and cleanup');

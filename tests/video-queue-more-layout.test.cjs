'use strict';
// FAKE-SUBSET: CSS contract, not proof of Gecko layout or remote browser behavior.
const fs=require('node:fs'),assert=require('node:assert/strict');
const css=fs.readFileSync('additional/video/ZentralVideoPreview.css','utf8');
const main=css.match(/#zentral-video-watch-queue \.zvp-queue-controls \{([^}]*)\}/g)?.find(x=>x.includes('order: 3'))||'';
const extra=css.match(/#zentral-video-watch-queue \.zvp-queue-row-extra \{([^}]*)\}/)?.[1]||'';
assert.match(main,/display:\s*grid/,'primary toolbar has explicit two-row grid');
assert.match(main,/grid-template-columns:/,'main groups share the first row');
assert.match(main,/grid-template-columns:\s*minmax\(0,\s*5fr\)\s+minmax\(0,\s*4fr\)/,'both primary groups get shrinkable width proportional to their maximum button count');
assert.match(css,/#zentral-video-watch-queue \.zvp-queue-row-more \{[^}]*width:\s*100%/, 'secondary primary group fits its grid track instead of overflowing');
assert.match(css,/button\[data-zvp-action="more"\] \{[^}]*flex:\s*0 1 26px/, 'More can shrink with the other primary controls');
assert.match(extra,/grid-column:\s*1\s*\/\s*-1/,'extra controls occupy an explicit second row');
assert.match(extra,/overflow-x:\s*auto/,'narrow extra row remains reachable by horizontal scrolling');
assert.match(css,/#zentral-video-watch-queue \.zvp-queue-row-extra\[hidden\] \{\s*display:\s*none\s*!important;\s*\}/,'collapsed row consumes no space');
assert.doesNotMatch(css,/#zentral-video-watch-queue\[data-enlarged\] \.zvp-queue-controls\s*\{[^}]*display:\s*flex/,'Big view does not override the two-row grid');
console.log('task 0 fake-only explicit secondary toolbar layout passed');

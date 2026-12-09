'use strict';
// Source/stylesheet checks and fake layout only, not browser-compositor proof.
const assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync(process.env.CHAT_LAYOUT_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const css=fs.readFileSync(process.env.CHAT_LAYOUT_CSS || 'additional/video/ZentralVideoPreview.css','utf8');
const fullscreen=css.match(/#zentral-video-watch-queue\[data-enlarged-fullscreen\]\[data-chat-layout="fullscreen"\]\s*\{([^}]+)\}/);
assert.ok(fullscreen,'fullscreen has an explicit chat layout');assert.match(fullscreen[1],/grid-template-columns:\s*auto\s+minmax\(0,1fr\)\s+24px\s+minmax/,'fullscreen reserves video, toggle and right chat columns');
assert.match(css,/data-chat-layout="fullscreen"\] \.zvp-chat-slot\s*\{[^}]*grid-column:\s*4/s,'chat occupies its own right-hand column');
assert.match(css,/data-enlarged-fullscreen\] \.zvp-chat-fullscreen-toggle\s*\{[^}]*grid-column:\s*3/s,'toggle occupies its own right-hand column');
assert.match(css,/\.zvp-chat-slot\s*\{[^}]*order:\s*5/s,'sidebar slot follows video stage');
assert.match(css,/data-chat-layout="sidebar"[^\{]*\{[^}]*overflow-y:\s*auto/s,'bounded sidebar scrolls to the chat instead of clipping it permanently');
assert.match(css,/data-chat-layout="side"[\s\S]*?\.zvp-chat-slot\s*\{[^}]*grid-column:\s*2/s,'big side layout reserves a separate chat column');
assert.match(src,/host\.append\(head, browser\);\s*\(document\.documentElement \|\| document\.body\)\.append\(host\)/,'chat browser lives in an independent root host');
assert.match(src,/watchCard\?\.remove\(\); watchCard = null;[\s\S]{0,150}queueChatSync\(\)/,'queue removal leaves chat controller and resynchronizes');
assert.match(src,/closeWatch\(\{preserveRemembered:true\}\);\s*if \(typeof queueChatClose === 'function'\) queueChatClose\(\)/,'feature teardown closes chat');
assert.match(src,/queueChatClose[\s\S]*removeProgressListener[\s\S]*chat\.host\.remove\(\)/,'chat cleanup detaches progress and destroys only its own host');
console.log('fake chat layout and separate lifecycle structure passed');

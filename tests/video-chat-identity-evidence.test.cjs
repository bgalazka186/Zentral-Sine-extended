'use strict';
// VQ-12.12 design evidence only: lift Video's actual canonical parser, not a chat implementation.
// Queue URL identity is not proof of the provider's current video or chat availability.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/ZentralVideoPreview.uc.js','utf8');
const start=src.indexOf('        const MEDIA_KEY_YOUTUBE_MODES ='), end=src.indexOf('        function canonicalMediaKey(',start);
assert.ok(start>=0&&end>start,'Video canonical-key tables exist');
const key=vm.runInNewContext(src.slice(start,end)+functionBlock(src,'canonicalMediaKey').text+'\ncanonicalMediaKey',{URL,Set});
for(const [url,want] of [
 ['https://www.youtube.com/watch?v=abcdefghijk','yt:abcdefghijk'],
 ['https://youtu.be/abcdefghijk?t=42','yt:abcdefghijk'],
 ['https://www.twitch.tv/Example_Channel','tw:c:example_channel'],
 ['https://www.twitch.tv/Example_Channel/clip/ClipSlug','tw:clip:ClipSlug'],
 ['https://clips.twitch.tv/ClipSlug','tw:clip:ClipSlug'],
 ['https://www.twitch.tv/videos/123456','tw:v:123456'],
 ['https://www.twitch.tv/directory',null],
 ['https://youtube.com/embed/videoseries',null],
 ['https://youtube.com/clip/UgFake',null],
 ['https://youtube.com.evil.test/watch?v=abcdefghijk',null],
 ['https://user@twitch.tv/example',null],
 ['http://twitch.tv/example',null],
]) assert.equal(key(url),want,'canonical queue identity for '+url);
console.log('VQ-12.12 fake-only identity evidence: a key does not establish live chat');

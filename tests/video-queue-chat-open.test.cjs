'use strict';
// FAKE ONLY: explicit selected-item chat, browser-context isolation and confirmation races.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.VIDEO_CHAT_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queueChatAddress','queueOpenChat'];
function world(){
 const opened=[], notices=[];let confirm=()=>true;
 const attrs={userContextId:2,privateBrowsingId:1,firstPartyDomain:'',partitionKey:''};
 const browser={contentPrincipal:{originAttributes:attrs}},global={},entry={url:'https://youtu.be/abcdefghijk'},lease={browser};
 const ctx={watchItems:[entry],watchIndex:0,watchSession:4,watchBrowser:browser,watchLease:lease,disposed:false,
  queueGlobal:()=>global,canonicalMediaKey:raw=>raw.includes('youtu')?'yt:abcdefghijk':raw.includes('/videos/')?'tw:v:123':'tw:c:example',
  MEDIA_KEY_YOUTUBE_MODES:new Set(['videoseries','live_stream']),MEDIA_KEY_TWITCH_RESERVED:new Set(['directory']),
  t:s=>s,notifyQueue:s=>notices.push(s),Services:{prompt:{confirm:(...args)=>confirm(...args)},scriptSecurityManager:{getSystemPrincipal:()=>({})}},
  window:{gBrowser:{selectedBrowser:{contentPrincipal:{originAttributes:{...attrs}}},addTab:(url,opts)=>opened.push({url,opts})}},Number};
 const api=vm.runInNewContext(names.map(n=>functionBlock(src,n).text).join('\n')+'\n({queueChatAddress,queueOpenChat})',ctx);
 return {ctx,api,entry,browser,attrs,opened,notices,setConfirm:f=>{confirm=f}};
}
let w=world();assert.equal(w.api.queueOpenChat(),true);assert.equal(w.opened.length,1);assert.equal(w.opened[0].url,'https://www.youtube.com/live_chat?is_popout=1&v=abcdefghijk');assert.equal(w.opened[0].opts.userContextId,2,'container follows the player');
w=world();w.entry.url='https://www.twitch.tv/example';assert.equal(w.api.queueOpenChat(),true);assert.equal(w.opened[0].url,'https://www.twitch.tv/popout/example/chat?popout=');
w=world();w.entry.url='https://www.twitch.tv/videos/123';assert.equal(w.api.queueOpenChat(),false);assert.equal(w.opened.length,0,'VOD has no inferable channel');
w=world();w.setConfirm(()=>false);assert.equal(w.api.queueOpenChat(),false);assert.equal(w.opened.length,0,'declining disclosure makes no navigation');
w=world();w.setConfirm(()=>{w.ctx.watchItems=[{url:'another'}];return true});assert.equal(w.api.queueOpenChat(),false);assert.equal(w.opened.length,0,'queue change during modal refuses stale target');
w=world();w.ctx.window.gBrowser.selectedBrowser.contentPrincipal.originAttributes.privateBrowsingId=0;assert.equal(w.api.queueOpenChat(),false);assert.equal(w.opened.length,0,'private contexts cannot silently move to normal');
w=world();delete w.browser.contentPrincipal;assert.equal(w.api.queueOpenChat(),false,'missing isolation evidence refuses');
w=world();w.attrs.firstPartyDomain='isolated.example';assert.equal(w.api.queueOpenChat(),false,'unknown isolation cannot be flattened');
assert.equal(w.api.queueChatAddress('yt:videoseries'),null,'reserved pseudo-ID is refused');assert.equal(w.api.queueChatAddress('tw:c:directory'),null,'reserved Twitch routes are refused');
const card=functionBlock(src,'buildWatchCard').text;assert.match(card,/event\.isTrusted[\s\S]{0,100}queueOpenChat\(\)/,'chat opens only on trusted click');
console.log('fake selected-item chat, privacy and race safeguards passed');

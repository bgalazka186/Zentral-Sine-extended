'use strict';
// FAKE ONLY. Rule change: work/stream-chat-implementation-plan.md replaces the
// former confirmed-tab action with trusted one-click, independently owned chat.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.VIDEO_CHAT_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queueChatAddress','queueChatIsolation','queueChatContextMatches','queueChatLayout','queueChatCapture','queueChatCaptureCurrent','queueChatTopLevelAllowed','queueChatClose','queueChatSync','queueChatSwitch','queueOpenChat'];
function world(chatContext = {userContextId:2,privateBrowsingId:1}){
 const opened=[],notices=[],nodes=[],frames=[];
 const attrs={userContextId:2,privateBrowsingId:1,firstPartyDomain:'',partitionKey:''};
 const b={contentPrincipal:{originAttributes:attrs}},global={},entry={url:'https://youtu.be/abcdefghijk'},lease={browser:b};
 function node(tag){const n={tag,style:{},attrs:{},children:[],listeners:{},hidden:false,disabled:false,isConnected:true,
 setAttribute(k,v){this.attrs[k]=v},append(...items){this.children.push(...items)},remove(){this.isConnected=false},
 addEventListener(k,f){this.listeners[k]=f},showPopover(){this.shown=true},hidePopover(){this.shown=false}};
 if(tag==='browser'){n.browsingContext={originAttributes:chatContext};n.webProgress={addProgressListener(v){n.progress=v},removeProgressListener(){n.progress=null}};
 n.loadURI=(uri,options)=>opened.push({uri,options,browser:n});}nodes.push(n);return n;}
 const root=node('root');
 const ctx={watchItems:[entry],watchIndex:0,watchSession:4,watchBrowser:b,watchLease:lease,watchCard:null,disposed:false,queueChatSurface:null,queueChatFrame:null,
 queueGlobal:()=>global,canonicalMediaKey:raw=>raw?.includes('youtu')?'yt:abcdefghijk':raw?.includes('/videos/')?'tw:v:123':'tw:c:example',
 MEDIA_KEY_YOUTUBE_MODES:new Set(['videoseries','live_stream']),MEDIA_KEY_TWITCH_RESERVED:new Set(['directory']),
 t:s=>s,notifyQueue:s=>notices.push(s),watchControls(){},
 Services:{scriptSecurityManager:{createNullPrincipal:origin=>({origin})},io:{newURI:uri=>uri}},
 Ci:{nsIWebProgressListener:{STATE_START:1},nsIWebProgress:{NOTIFY_STATE_NETWORK:1,NOTIFY_STATE_DOCUMENT:2},nsIChannel:{}},Cr:{NS_BINDING_ABORTED:1},ChromeUtils:{generateQI:()=>()=>{}},
 window:{innerWidth:1000,innerHeight:800,ZentralMediaPlayer:{current:lease},gBrowser:{selectedBrowser:{contentPrincipal:{originAttributes:{...attrs}}},addTab(){throw Error('must not open tab')}},
 requestAnimationFrame(f){frames.push(f);return frames.length},cancelAnimationFrame(){},addEventListener(){},removeEventListener(){}},
 document:{documentElement:root,createElement:node,createXULElement:node},Number,Math,URL};
 const api=vm.runInNewContext(names.map(n=>functionBlock(src,n).text).join('\n')+'\n({queueChatAddress,queueChatCapture,queueChatCaptureCurrent,queueChatTopLevelAllowed,queueChatClose,queueChatSync,queueChatSwitch,queueOpenChat})',ctx);
 return {ctx,api,entry,b,lease,global,attrs,opened,notices,nodes,frames};
}
const trusted={isTrusted:true},synthetic={isTrusted:false};
let badContext=world({userContextId:0,privateBrowsingId:0});assert.equal(badContext.api.queueOpenChat(trusted),false,'actual chat context mismatch must refuse');assert.equal(badContext.opened.length,0,'mismatch makes no provider request');
badContext=world(null);assert.equal(badContext.api.queueOpenChat(trusted),false,'unknown actual chat context must refuse');assert.equal(badContext.opened.length,0);
let w=world();assert.equal(w.api.queueOpenChat(synthetic),false);assert.equal(w.opened.length,0,'synthetic click makes no request');
assert.equal(w.api.queueOpenChat(trusted),true);assert.equal(w.opened.length,1);assert.equal(w.opened[0].uri,'https://www.youtube.com/live_chat?is_popout=1&v=abcdefghijk');
let cancelled=false;const bad={QueryInterface(){return {URI:{spec:'https://www.youtube.com/watch?v=abcdefghijk'}}},cancel(){cancelled=true}};
w.ctx.queueChatSurface.progress.onStateChange({isTopLevel:true},bad,1);assert.equal(cancelled,true,'top-level player navigation is blocked');
w.api.queueChatSync();assert.match(w.ctx.queueChatSurface.status.textContent,/blocked/i,'blocked navigation remains visible after normal refresh');
assert.equal(w.opened[0].options.triggeringPrincipal.origin.userContextId,2,'principal follows container');assert.equal(w.opened[0].browser.attrs.privatebrowsing,'true');
assert.equal(w.api.queueOpenChat(trusted),true);assert.equal(w.ctx.queueChatSurface,null,'second click closes owned surface');
w=world();w.entry.url='https://www.twitch.tv/example';assert.equal(w.api.queueOpenChat(trusted),true);assert.equal(w.opened[0].uri,'https://www.twitch.tv/popout/example/chat?popout=');
w=world();w.entry.url='https://www.twitch.tv/videos/123';assert.equal(w.api.queueOpenChat(trusted),false);assert.equal(w.opened.length,0,'VOD has no inferable channel');
w=world();w.ctx.window.gBrowser.selectedBrowser.contentPrincipal.originAttributes.privateBrowsingId=0;assert.equal(w.api.queueOpenChat(trusted),false);assert.equal(w.opened.length,0,'private context cannot move to normal');
w=world();delete w.b.contentPrincipal;assert.equal(w.api.queueOpenChat(trusted),false,'missing isolation evidence refuses');
w=world();w.attrs.firstPartyDomain='isolated.example';assert.equal(w.api.queueOpenChat(trusted),false,'unknown isolation cannot be flattened');
w=world();assert.equal(w.api.queueOpenChat(trusted),true);const surface=w.ctx.queueChatSurface;
w.ctx.watchItems=[{url:'https://www.twitch.tv/example'}];w.api.queueChatSync();assert.equal(w.opened.length,1,'queue change never navigates chat');assert.equal(surface.switchButton.hidden,false,'old chat is marked stale');
assert.equal(w.api.queueChatSwitch(synthetic),false);assert.equal(w.opened.length,1,'synthetic switch cannot navigate');
surface.browser.browsingContext.originAttributes.privateBrowsingId=0;assert.equal(w.api.queueChatSwitch(trusted),false,'switch refuses changed actual context');assert.equal(w.opened.length,1);surface.browser.browsingContext.originAttributes.privateBrowsingId=1;
assert.equal(w.api.queueChatSwitch(trusted),true);assert.equal(w.opened.length,2,'trusted switch opens current item');
w.ctx.watchItems=[];w.ctx.watchBrowser=null;w.ctx.watchLease=null;w.api.queueChatSync();assert.equal(w.ctx.queueChatSurface,surface,'queue closure retains chat');assert.equal(surface.switchButton.disabled,true,'no queue means no switch');
assert.equal(w.api.queueChatTopLevelAllowed('https://evil.example/','https://www.youtube.com/live_chat?v=abcdefghijk'),false);assert.equal(w.api.queueChatTopLevelAllowed('https://www.youtube.com/live_chat?v=abcdefghijk','https://www.youtube.com/live_chat?v=abcdefghijk'),true);
assert.equal(w.api.queueChatTopLevelAllowed('https://www.youtube.com/watch?v=abcdefghijk','https://www.youtube.com/live_chat?v=abcdefghijk'),false,'chat cannot navigate into a second video player');
assert.equal(w.api.queueChatTopLevelAllowed('https://www.youtube.com/live_chat?v=zzzzzzzzzzz','https://www.youtube.com/live_chat?v=abcdefghijk'),false,'provider navigation cannot silently change selected chat');
assert.equal(w.api.queueChatAddress('yt:videoseries'),null);assert.equal(w.api.queueChatAddress('tw:c:directory'),null);
// An admission reentrancy cannot navigate an obsolete queue item.
w=world();w.ctx.Services.scriptSecurityManager.createNullPrincipal=origin=>{w.ctx.watchSession++;return {origin}};
assert.equal(w.api.queueOpenChat(trusted),false);assert.equal(w.opened.length,0,'session change before load rejects stale target');
w=world();assert.equal(w.api.queueOpenChat(trusted),true);const s=w.ctx.queueChatSurface;
w.ctx.watchItems=[{url:'https://www.twitch.tv/example'}];w.ctx.window.gBrowser.selectedBrowser.contentPrincipal.originAttributes.privateBrowsingId=0;
assert.equal(w.api.queueChatSwitch(trusted),false);assert.equal(w.opened.length,1,'unsafe context switch preserves original chat');assert.equal(w.ctx.queueChatSurface,s);
const card=functionBlock(src,'buildWatchCard').text;assert.match(card,/queueOpenChat\(event\)/,'UI passes the real event');
console.log('fake one-click chat, privacy, stale selection and lifecycle safeguards passed');
// Layout uses a slot in the card while the one chat browser stays in its
// independent root host; these fake rectangles do not prove Gecko compositing.
w=world();let big=false,full=false,cardWidth=1300,cardHeight=500;
const cardAttrs={},slot={getBoundingClientRect:()=>({left:700,top:40,width:300,height:450,right:1000,bottom:490})};
w.ctx.watchCard={_controls:{chatSlot:slot},hasAttribute:k=>k==='data-enlarged'?big:k==='data-enlarged-fullscreen'?full:false,
 getAttribute:k=>cardAttrs[k],setAttribute:(k,v)=>{cardAttrs[k]=v},removeAttribute:k=>{delete cardAttrs[k]},
 getBoundingClientRect:()=>({width:cardWidth,height:cardHeight})};
assert.equal(w.api.queueOpenChat(trusted),true);let panel=w.ctx.queueChatSurface, owned=panel.browser;
w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'sidebar');assert.equal(panel.browser,owned);
w.api.queueChatSync();assert.equal(w.frames.length,0,'clock refresh without geometry change does not schedule another layout read');
big=true;w.api.queueChatSync();w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'side');assert.equal(panel.browser,owned,'Big does not replace chat browser');
cardWidth=650;cardHeight=1100;w.api.queueChatSync(true);w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'below');
full=true;w.api.queueChatSync();w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'fullscreen');assert.equal(panel.browser,owned,'fullscreen does not replace chat browser');
w.ctx.watchCard=null;w.ctx.watchItems=[];w.ctx.watchBrowser=null;w.ctx.watchLease=null;w.api.queueChatSync();w.frames.shift()();assert.equal(w.ctx.queueChatSurface.browser,owned,'closing the queue does not destroy chat');
assert.equal(w.api.queueChatClose(),true);assert.equal(panel.host.isConnected,false);assert.equal(panel.browser.progress,null,'close disconnects the progress listener');
console.log('fake chat geometry and independent browser lifetime passed');
// A late layout callback from a closed panel must not clear the newer panel's
// pending-frame ownership or reposition the replacement surface.
w=world();assert.equal(w.api.queueOpenChat(trusted),true);const oldFrame=w.frames.shift();w.api.queueChatClose();
assert.equal(w.api.queueOpenChat(trusted),true);const newFrame=w.ctx.queueChatFrame;oldFrame();
assert.equal(w.ctx.queueChatFrame,newFrame,'stale layout callback cannot clear a newer pending frame');
console.log('fake stale chat layout callback does not touch a newer surface');

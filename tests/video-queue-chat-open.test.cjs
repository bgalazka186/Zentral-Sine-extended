'use strict';
// FAKE ONLY. Rule change: work/stream-chat-implementation-plan.md replaces the
// former confirmed-tab action with trusted one-click, independently owned chat.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.VIDEO_CHAT_SOURCE||'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queueChatAddress','queueChatIsolation','queueZoomPreference','queueApplyChatFullZoom','queueChatTextZoomPercent','queueApplyChatTextZoom','queueAdjustChatTextZoom','queueChatContextMatches','queueChatLayout','queueChatCompactHidden','queueChatCapture','queueChatCaptureCurrent','queueChatTopLevelAllowed','queueChatClose','queueChatSync','queueChatSwitch','queueOpenChat'];
function world(chatContext = {userContextId:2,privateBrowsingId:1}){
 const opened=[],notices=[],nodes=[],frames=[];
 const attrs={userContextId:2,privateBrowsingId:1,firstPartyDomain:'',partitionKey:''};
 const b={contentPrincipal:{originAttributes:attrs}},global={},entry={url:'https://youtu.be/abcdefghijk'},lease={browser:b};
 function node(tag){const n={tag,style:{},attrs:{},children:[],listeners:{},hidden:false,disabled:false,isConnected:true,
 setAttribute(k,v){this.attrs[k]=v},append(...items){this.children.push(...items)},remove(){this.isConnected=false},
 addEventListener(k,f){this.listeners[k]=f},showPopover(){this.shown=true},hidePopover(){this.shown=false}};
 if(tag==='browser'){n.browsingContext={originAttributes:chatContext,textZoom:1};n.webProgress={addProgressListener(v){n.progress=v},removeProgressListener(){n.progress=null}};
 n.loadURI=(uri,options)=>opened.push({uri,options,browser:n});}nodes.push(n);return n;}
 const root=node('root');
 const ctx={watchItems:[entry],watchIndex:0,watchSession:4,watchBrowser:b,watchLease:lease,watchCard:null,disposed:false,queueChatSurface:null,queueChatFrame:null,
 queueGlobal:()=>global,canonicalMediaKey:raw=>raw?.includes('youtu')?'yt:abcdefghijk':raw?.includes('/videos/')?'tw:v:123':'tw:c:example',
 MEDIA_KEY_YOUTUBE_MODES:new Set(['videoseries','live_stream']),MEDIA_KEY_TWITCH_RESERVED:new Set(['directory']),
 t:s=>s,notifyQueue:s=>notices.push(s),watchControls(){},applyQueueBigRect(){},watchFailed(){},
 Services:{prefs:{getIntPref:(_key,def)=>def},scriptSecurityManager:{createNullPrincipal:origin=>({origin})},io:{newURI:uri=>uri}},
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
assert.equal(w.opened[0].browser.browsingContext.fullZoom,0.7,'chat provider is scaled without changing the video browser');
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
w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'sidebar');assert.equal(panel.browser,owned);assert.equal(owned.browsingContext.fullZoom,.7,'sidebar interface zoom');
w.api.queueChatSync();assert.equal(w.frames.length,0,'clock refresh without geometry change does not schedule another layout read');
big=true;w.api.queueChatSync();w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'side');assert.equal(panel.browser,owned,'Big does not replace chat browser');assert.equal(owned.browsingContext.fullZoom,.8,'Big interface zoom');
cardWidth=500;cardHeight=1100;w.api.queueChatSync(true);w.frames.shift()();assert.equal(cardAttrs['data-chat-layout'],'below');
full=true;w.api.queueChatSync();w.frames.shift()();assert.ok(/^fullscreen(-below)?$/.test(cardAttrs['data-chat-layout']),'fullscreen uses the side or the below arrangement');assert.equal(panel.browser,owned,'fullscreen does not replace chat browser');assert.equal(owned.browsingContext.fullZoom,.9,'fullscreen interface zoom');
w.ctx.watchCard=null;w.ctx.watchItems=[];w.ctx.watchBrowser=null;w.ctx.watchLease=null;w.api.queueChatSync();w.frames.shift()();assert.equal(w.ctx.queueChatSurface.browser,owned,'closing the queue does not destroy chat');assert.equal(owned.browsingContext.fullZoom,.7,'detached interface zoom');
assert.equal(w.api.queueChatClose(),true);assert.equal(panel.host.isConnected,false);assert.equal(panel.browser.progress,null,'close disconnects the progress listener');
console.log('fake chat geometry and independent browser lifetime passed');
// A late layout callback from a closed panel must not clear the newer panel's
// pending-frame ownership or reposition the replacement surface.
w=world();assert.equal(w.api.queueOpenChat(trusted),true);const oldFrame=w.frames.shift();w.api.queueChatClose();
assert.equal(w.api.queueOpenChat(trusted),true);const newFrame=w.ctx.queueChatFrame;oldFrame();
assert.equal(w.ctx.queueChatFrame,newFrame,'stale layout callback cannot clear a newer pending frame');
console.log('fake stale chat layout callback does not touch a newer surface');
// Position-only Big moves cannot rely on ResizeObserver; the geometry writer
// must schedule a chat sync after it applies the new rectangle.
{
 const bigWriter=functionBlock(src,'applyQueueBigRect').text;
 let calls=0, props={};
 const card={hasAttribute:n=>n==='data-enlarged',getAttribute:()=>null,setAttribute(){}};
 const context={watchCard:card,queueBigRect:{x:12,y:34,w:500,h:400},queueBigBounds:r=>r,queueBigDefaultRect:()=>null,
  setBigVar:(node,key,val)=>{props[key]=val},queueChatSurface:null,queueBigVideoBox:()=>({aux:'below',width:300,height:168.75}),queueChatSync:force=>{assert.equal(force,true);assert.equal(props['--zvp-big-x'],'12px');assert.equal(props['--zvp-big-y'],'34px');calls++},Math};
 vm.runInNewContext('('+bigWriter+')',context)();
 assert.equal(calls,1,'Big geometry updates schedule the independent chat after the card moves');
}
// Scrolling a slot partly offscreen must not move its chat back over the card.
w=world();
let partial={left:-80,top:30,width:300,height:320,right:220,bottom:350};
const slot2={getBoundingClientRect:()=>partial};
w.ctx.watchCard={_controls:{chatSlot:slot2},hasAttribute:()=>false,getAttribute:()=>null,setAttribute(){},removeAttribute(){},
 getBoundingClientRect:()=>({left:-100,top:0,right:250,bottom:400,width:350,height:400})};
assert.equal(w.api.queueOpenChat(trusted),true);w.frames.shift()();
assert.equal(w.ctx.queueChatSurface.host.style.left,'-80px','attached surface stays at the actual slot, even outside the viewport');
assert.equal(w.ctx.queueChatSurface.host.style.width,'300px','viewport cropping does not resize or shift the chat');
console.log('fake moving and partly offscreen chat placement passed');
// A queued late notification from a destroyed browser must be inert even if a
// replacement is already open and has a different destination.
w=world();w.api.queueOpenChat(trusted);const prior=w.ctx.queueChatSurface.progress;w.api.queueChatClose();w.entry.url='https://www.twitch.tv/example';w.api.queueOpenChat(trusted);
let lateCancelled=false;prior.onStateChange({isTopLevel:true},{QueryInterface(){return {URI:{spec:'https://www.youtube.com/watch'}}},cancel(){lateCancelled=true}},1);
assert.equal(lateCancelled,false,'stale progress callbacks do not act after close');
console.log('fake closed chat progress callback remains inert');
// A slot extending below the queue's clipped box must not paint over other UI.
w=world();let clippedSlot={left:50,top:260,right:350,bottom:580,width:300,height:320};
w.ctx.watchCard={_controls:{chatSlot:{getBoundingClientRect:()=>clippedSlot}},hasAttribute:()=>false,getAttribute:()=>null,setAttribute(){},removeAttribute(){},
 getBoundingClientRect:()=>({left:0,top:0,right:400,bottom:400,width:400,height:400})};
w.api.queueOpenChat(trusted);w.frames.shift()();
assert.equal(w.ctx.queueChatSurface.host.style.clipPath,'inset(0px 0px 180px 0px)','chat is clipped to its queue card instead of painting over the rest of the UI');
clippedSlot={left:50,top:410,right:350,bottom:730,width:300,height:320};w.api.queueChatSync(true);w.frames.shift()();
assert.equal(w.ctx.queueChatSurface.host.style.visibility,'hidden','fully clipped slot hides the independent surface');
console.log('fake card-clipped chat stays within its reserved slot');
// Clock paints and unchanged resize notifications must not rewrite text,
// boolean state or geometry on a live remote-browser host.
w=world();let staticSlot={left:100,top:100,width:250,height:300,right:350,bottom:400};
w.ctx.watchCard={_controls:{chatSlot:{getBoundingClientRect:()=>staticSlot}},hasAttribute:()=>false,getAttribute:()=>null,setAttribute(){},removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:500,bottom:500,width:500,height:500})};
w.api.queueOpenChat(trusted);w.frames.shift()();let p=w.ctx.queueChatSurface, writes=0;
for(const [obj,key] of [[p.status,'textContent'],[p.switchButton,'hidden'],[p.switchButton,'disabled'],[p.switchButton,'title']]){
 let value=obj[key];Object.defineProperty(obj,key,{get(){return value},set(v){writes++;value=v},configurable:true});
}
const style=p.host.style;p.host.style=new Proxy(style,{set(o,k,v){writes++;o[k]=v;return true}});
w.api.queueChatSync();assert.equal(w.frames.length,0);w.api.queueChatSync(true);w.frames.shift()();
assert.equal(writes,0,'unchanged clock/resize does not rewrite chat UI or host geometry');
console.log('fake redundant chat paint and geometry writes suppressed');
// Sidebar scrolling can clip the card itself. A root-level popover must honor
// the clipping ancestor instead of covering unrelated sidebar content.
w=world();let parent={parentElement:null,getBoundingClientRect:()=>({left:0,top:0,right:500,bottom:320,width:500,height:320})};
w.ctx.window.getComputedStyle=n=>n===parent?{overflowX:'hidden',overflowY:'auto'}:{visibility:'visible',display:'block',overflowX:'visible',overflowY:'visible'};
w.ctx.watchCard={parentElement:parent,_controls:{chatSlot:{getBoundingClientRect:()=>({left:100,top:200,right:350,bottom:500,width:250,height:300})}},hasAttribute:()=>false,getAttribute:()=>null,setAttribute(){},removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:500,bottom:600,width:500,height:600})};
w.api.queueOpenChat(trusted);w.frames.shift()();assert.equal(w.ctx.queueChatSurface.host.style.clipPath,'inset(0px 0px 180px 0px)','scrolling sidebar ancestor clips the independently hosted browser');
console.log('fake sidebar ancestor clipping passed');
// Changing Big's side/below decision on resize must not hide and re-show the
// live chat popover (which can steal focus) when top-layer ownership is unchanged.
w=world();let dims={width:1300,height:500}, attributes={};
w.ctx.watchCard={_controls:{chatSlot:{getBoundingClientRect:()=>({left:700,top:40,right:1000,bottom:490,width:300,height:450})}},hasAttribute:k=>k==='data-enlarged',getAttribute:k=>attributes[k],setAttribute:(k,v)=>{attributes[k]=v},removeAttribute:k=>delete attributes[k],getBoundingClientRect:()=>dims};
w.api.queueOpenChat(trusted);w.frames.shift()();p=w.ctx.queueChatSurface;let hideCount=0,showCount=0;p.host.hidePopover=()=>hideCount++;p.host.showPopover=()=>showCount++;
dims={width:500,height:1100};w.api.queueChatSync(true);w.frames.shift()();assert.equal(attributes['data-chat-layout'],'below');assert.equal(hideCount,0,'resize must not hide chat when it stays in Big');assert.equal(showCount,0);
console.log('fake Big layout switching preserves open popover');
// A delivery already queued before disconnection belongs to the old chat, not
// a replacement that happens to have opened before the callback runs.
w=world();let oldObserver;
w.ctx.ResizeObserver=class {constructor(fn){this.fn=fn;oldObserver=this}observe(){}disconnect(){}};
w.api.queueOpenChat(trusted);let staleResize=oldObserver.fn;w.api.queueChatClose();w.api.queueOpenChat(trusted);
while(w.frames.length) w.frames.shift()();staleResize();assert.equal(w.frames.length,0,'old resize callback must not schedule layout for replacement chat');
console.log('fake old ResizeObserver callback remains inert after replacement');
// Big's popover is no longer inside the old sidebar's visual clipping chain.
w=world();parent={parentElement:null,getBoundingClientRect:()=>({left:0,top:0,right:200,bottom:200,width:200,height:200})};
w.ctx.window.getComputedStyle=n=>n===parent?{overflowX:'hidden',overflowY:'hidden'}:{visibility:'visible',display:'block',overflowX:'visible',overflowY:'visible'};
w.ctx.watchCard={parentElement:parent,_controls:{chatSlot:{getBoundingClientRect:()=>({left:700,top:40,right:1000,bottom:490,width:300,height:450})}},hasAttribute:k=>k==='data-enlarged',getAttribute:()=>null,setAttribute(){},removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:1000,bottom:500,width:1000,height:500})};
w.api.queueOpenChat(trusted);w.frames.shift()();assert.equal(w.ctx.queueChatSurface.host.style.visibility,'visible','Big is not clipped by former sidebar ancestor');
console.log('fake Big top layer ignores sidebar clipping ancestors');
// A fixed-size card does not emit a resize when its playlist expands. The
// observed details node does, and the slot must move before it can cover it.
w=world();let callback,observed=[];
w.ctx.ResizeObserver=class {constructor(fn){callback=fn}observe(node){observed.push(node)}disconnect(){}};
let slotTop=400;const details={};const detailsSlot={getBoundingClientRect:()=>({left:20,top:slotTop,right:220,bottom:slotTop+200,width:200,height:200})};
const attrs2={};w.ctx.watchCard={_controls:{chatSlot:detailsSlot,details},hasAttribute:()=>false,getAttribute:k=>attrs2[k],setAttribute:(k,v)=>attrs2[k]=v,removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:300,bottom:700,width:300,height:700})};
w.api.queueOpenChat(trusted);w.frames.shift()();assert.ok(observed.includes(details),'playlist details are observed directly');assert.ok(observed.length<=8,'chat observer watches at most eight nodes');
slotTop=480;callback();callback();assert.equal(w.frames.length,1,'playlist resize coalesces into one frame');w.frames.shift()();assert.equal(w.ctx.queueChatSurface.host.style.top,'480px','chat follows moved slot instead of covering playlist controls');
console.log('fake playlist expansion repositions chat and coalesces');
// Zoom application must not authorize a stale item if Gecko synchronously
// delivers an event that changes the queue before the first provider request.
w=world();const makeBrowser=w.ctx.document.createXULElement;
w.ctx.document.createXULElement=tag=>{const n=makeBrowser(tag);Object.defineProperty(n.browsingContext,'fullZoom',{set(){w.ctx.watchSession++}});return n};
assert.equal(w.api.queueOpenChat(trusted),false,'queue change during chat zoom refuses the obsolete request');assert.equal(w.opened.length,0);
console.log('fake reentrant chat zoom cannot load a stale queue item');
// A scrolling body inside the queue must clip the independent chat popover.
w=world();
const body={parentElement:null,getBoundingClientRect:()=>({left:0,top:150,right:500,bottom:400,width:500,height:250})};
const innerSlot={parentElement:body,getBoundingClientRect:()=>({left:100,top:300,right:350,bottom:600,width:250,height:300})};
const innerCard={parentElement:null,_controls:{chatSlot:innerSlot},hasAttribute:()=>false,getAttribute:()=>null,setAttribute(){},removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:500,bottom:600,width:500,height:600})};
body.parentElement=innerCard;w.ctx.watchCard=innerCard;
w.ctx.window.getComputedStyle=n=>n===body?{overflowX:'hidden',overflowY:'auto'}:{visibility:'visible',display:'block',overflowX:'visible',overflowY:'visible'};
w.api.queueOpenChat(trusted);w.frames.shift()();assert.equal(w.ctx.queueChatSurface.host.style.clipPath,'inset(0px 0px 200px 0px)','inner body scrollport clips chat, not only outer card');
console.log('fake inner-scrollport clipping passed');
// Unrelated chrome scrolls must not trigger a chat layout. Scrolls of the
// slot's actual body/ancestor coalesce into a single frame.
w=world();const perfSlot={getBoundingClientRect:()=>({left:10,top:20,width:200,height:200,right:210,bottom:220})};
const perfCard={_controls:{chatSlot:perfSlot},hasAttribute:()=>false,getAttribute:()=>null,setAttribute(){},removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:400,bottom:500,width:400,height:500})};
w.ctx.watchCard=perfCard;w.api.queueOpenChat(trusted);w.frames.shift()();const perf=w.ctx.queueChatSurface;
assert.equal(typeof perf.scrollReposition,'function','chat has a filtered scroll listener');
for(let i=0;i<100;i++)perf.scrollReposition({target:{contains:()=>false}});assert.equal(w.frames.length,0,'100 unrelated scrolls trigger zero layout frames');
const scrollBody={contains:node=>node===perfSlot};for(let i=0;i<100;i++)perf.scrollReposition({target:scrollBody});assert.equal(w.frames.length,1,'body scrolls coalesce to one frame');w.frames.shift()();
perf.scrollReposition({target:w.ctx.document});assert.equal(w.frames.length,1,'document scroll is relevant');w.frames.shift()();
w.api.queueChatClose();perf.scrollReposition({target:scrollBody});assert.equal(w.frames.length,0,'closed chat ignores a stale scroll callback');
console.log('fake filtered scroll and frame coalescing passed');

// The ancestor list is walked once per slot/card/mode, not on every scroll.
w=world();let walkCount=0,modeBig=false;const cacheCard={parentElement:null,_controls:{},hasAttribute:n=>n==='data-enlarged'&&modeBig,getAttribute:()=>null,setAttribute(){},removeAttribute(){},getBoundingClientRect:()=>({left:0,top:0,right:500,bottom:500,width:500,height:500})};
const cacheBody={get parentElement(){walkCount++;return cacheCard},getBoundingClientRect:()=>({left:0,top:0,right:500,bottom:500,width:500,height:500})};
const cacheSlot={parentElement:cacheBody,getBoundingClientRect:()=>({left:10,top:20,right:210,bottom:220,width:200,height:200})};cacheCard._controls.chatSlot=cacheSlot;w.ctx.watchCard=cacheCard;w.ctx.window.getComputedStyle=()=>({display:'block',visibility:'visible',overflowX:'visible',overflowY:'visible'});
w.api.queueOpenChat(trusted);w.frames.shift()();assert.equal(walkCount,1,'initial ancestor walk');
for(let i=0;i<4;i++){w.api.queueChatSync(true);w.frames.shift()()}assert.equal(walkCount,1,'repeat layout does not rewalk ancestors');
modeBig=true;w.api.queueChatSync(true);w.frames.shift()();assert.equal(walkCount,2,'mode change invalidates the chain once');
console.log('fake bounded ancestor-chain cache passed');
// Text controls share the same preference and never write through synthetic events.
w=world();let textPref=145, prefWrites=0;
w.ctx.Services.prefs.getIntPref=(key, fallback)=>key.endsWith('.chat_text_zoom')?textPref:fallback;
w.ctx.Services.prefs.setIntPref=(key, value)=>{assert.match(key,/\.chat_text_zoom$/);prefWrites++;textPref=value};
assert.equal(w.api.queueOpenChat(trusted),true);const textSurface=w.ctx.queueChatSurface;
const minus=textSurface.host.children[0].children.find(n=>n.textContent==='A−');
const plus=textSurface.host.children[0].children.find(n=>n.textContent==='A+');
assert.ok(minus&&plus,'chat header exposes both text controls');
assert.ok(Math.abs(textSurface.browser.browsingContext.textZoom-1.45)<1e-6,'open applies the saved text preference');
plus.listeners.click(synthetic);assert.equal(prefWrites,0,'synthetic text control does not change preference');
plus.listeners.click(trusted);assert.equal(textPref,155);assert.ok(Math.abs(textSurface.browser.browsingContext.textZoom-1.55)<1e-6);
minus.listeners.click(trusted);assert.equal(textPref,145);assert.equal(prefWrites,2);
textSurface.browser.browsingContext.originAttributes.privateBrowsingId=0;plus.listeners.click(trusted);
assert.equal(prefWrites,2,'refused context cannot change text size');
console.log('fake trusted chat text buttons and context guards passed');

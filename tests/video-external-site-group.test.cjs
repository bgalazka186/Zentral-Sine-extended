'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const s=fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'),'utf8');
let queued=null, probes=0;
const section={matches:q=>q==='.zen-workspace-normal-tabs-section',children:[]};
const node=(type,attrs={})=>({localName:type,isConnected:true,parentElement:section,
 getAttribute:k=>attrs[k]??null,hasAttribute:k=>k in attrs,matches:q=>type==='hbox' && attrs.context==='zsg-header-menu' && q.includes('.zsg-header')});
const head=node('hbox',{context:'zsg-header-menu','data-label':'Movies'});
const tab=(id,group,more)=>Object.assign(node('tab',{'zsg-group':group,...more}),{linkedBrowser:{currentURI:{spec:'https://youtu.be/'+id}},label:id});
const sleeping=tab('aaaaaaaaaaa','Movies',{pending:''});sleeping.__SS_lazyData={url:'https://youtu.be/aaaaaaaaaaa'};
Object.defineProperty(sleeping,'linkedBrowser',{get(){throw Error('woke sleeping tab');}});
const split=node('tab-split-view-wrapper',{'zsg-split':'Movies'});split.querySelectorAll=()=>[tab('bbbbbbbbbbb','Movies')];
const native=node('tab-group');native.querySelectorAll=()=>{throw Error('traversed native group');};
section.children=[head,tab('ccccccccccc','Other'),native,sleeping,split];
// The queue's OWN lease is ours to replace; a foreign one is what actually blocks.
let lease=null;
// The player owner hangs off `window`, exactly as it does in the browser.
const win={};
Object.defineProperty(win,'ZentralMediaPlayer',{get(){ return { get current(){ return lease; } }; }});
const cardFile=fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'),'utf8');
const CLEAN_TAB_TITLE=(()=>{const at=cardFile.indexOf('function cleanTabTitle(');let d=0;for(let i=cardFile.indexOf('{',at);i<cardFile.length;i++){if(cardFile[i]==='{')d++;else if(cardFile[i]==='}'){d--;if(d===0)return cardFile.slice(cardFile.indexOf('const TAB_TITLE_SUFFIX'),i+1);}}throw Error('cleanTabTitle has no end');})();
const ctx={disposed:false,Services:{prefs:{getStringPref:()=>JSON.stringify([{name:'Movies',sites:['youtube.com']}])}},window:win,watchItems:[],handoffBusy:false,enabled:()=>true,t:x=>x,
 watchEntry:({url})=>{probes++;return {src:'https://www.youtube-nocookie.com/embed/'+url.split('/').pop()};},watchQueue:{start(items){queued=items.map(i=>i.title).join(',');return true;}}};
const play=vm.runInNewContext(CLEAN_TAB_TITLE+s.slice(s.indexOf('        const siteSection ='),s.indexOf('        function decorateSiteHeader'))+'\nplaySiteGroup',ctx);
assert.equal(play(native),'');assert.equal(probes,0);assert.equal(play(head),'');assert.equal(queued,'aaaaaaaaaaa,bbbbbbbbbbb');
// A queue opened by this very button is replaceable: a second press must never refuse.
ctx.watchItems.push({});
lease={owner:'queue'};assert.equal(play(head),'', 'our own queue is replaced, not refused');
// A foreign player is handed over once: resetRendering releases it, then this press works.
lease={owner:'notes'};ctx.resetRendering=()=>{ lease=null; };
assert.equal(play(head),'', 'the preview hands its one surface over');
ctx.resetRendering=()=>{};
// (The fake window keeps its own lease value; the real one is released by resetRendering.)
// A foreign player that refuses to go away still blocks, with a readable reason.
lease={owner:'notes'};
const stuckWin={};
Object.defineProperty(stuckWin,'ZentralMediaPlayer',{get(){ return { get current(){ return { owner:'notes' }; } }; }});
const stuck=vm.runInNewContext(
  s.slice(s.indexOf('        const siteSection ='),s.indexOf('        function decorateSiteHeader'))+'\nplaySiteGroup',
  { ...ctx, window:stuckWin, resetRendering() { /* the preview cannot free the lease */ } });
assert.match(stuck(head),/Close/, 'a player that cannot be released is reported, not ignored');
console.log('PASS external provider scope, renamed section, DOM order, folded/sleeping and split members, native group exclusion, own-queue replacement and a foreign lease handed over once');

// The playlist must open in ONE press. The transport bug meant openWatch threw, closeWatch
// cleared the list, and the owner had to press the group header twice.
{
  const src = fs.readFileSync(require.resolve('../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
  const create = src.slice(src.indexOf("watchCard.id = 'zentral-video-watch-queue'"), src.indexOf('watchCard.hidden = false;'));
  assert.ok(/buildWatchCard\(watchCard\)/.test(create),
    'the card (and its stage) exists before mount: a disconnected host refused the player');
  const seek = src.slice(src.indexOf("function queueControl(kind, value)"), src.indexOf('function sendTransport(command)'));
  assert.ok(!/time:/.test(seek), 'the seek argument matches what the actor reads');
}
console.log('PASS one-press playlist, the card is built before its player');

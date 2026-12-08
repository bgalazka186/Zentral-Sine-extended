'use strict';
// FAKE ONLY: bounded queue decision and actor command; not proof of Gecko autoplay.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync(process.env.AUTOPLAY_RETRY_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const actor=fs.readFileSync(process.env.AUTOPLAY_RETRY_ACTOR || 'additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const fn=functionBlock(src,'maybeStartQueuePlayback').text;
function world({enabled=true}={}) {
 const calls=[],browser={},global={},lease={browser},ctx={watchBrowser:browser,watchLease:lease,watchAutoStartFor:null, queueSettings:{learned:false},
 Services:{prefs:{getBoolPref:()=>enabled}}, queueGlobal:()=>global,
 actorQuery:(name,data)=>{calls.push({name,data});return Promise.resolve(null)}};
 const api=vm.runInNewContext(fn+'\n({maybeStartQueuePlayback})',ctx);
 const m={id:1,pageMediaKey:'key',currentSrc:'src',paused:true,currentTime:0,ended:false,adShowing:false};
 return {ctx,api,calls,browser,global,lease,m};
}
let w=world();w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1);assert.equal(w.calls[0].data.action,'playIfPausedAtStart');assert.equal(w.calls[0].data.currentSrc,'src');w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,1,'one attempt per browser');
for(const patch of [{paused:false},{currentTime:1},{ended:true},{adShowing:true},{paused:null},{adShowing:null}]) {w=world();w.api.maybeStartQueuePlayback({...w.m,...patch},w.browser,w.global);assert.equal(w.calls.length,0,JSON.stringify(patch));w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,0,'does not retry after initial observation');}
w=world();w.ctx.queueSettings={learned:true,muted:true,volume:0.3};w.api.maybeStartQueuePlayback({...w.m,muted:false,volume:1},w.browser,w.global);assert.equal(w.calls.length,0,'does not start before a chosen mute or volume is applied');
w=world();w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);const nextBrowser={},nextGlobal={};w.ctx.watchBrowser=nextBrowser;w.ctx.watchLease={browser:nextBrowser};w.ctx.queueGlobal=()=>nextGlobal;w.api.maybeStartQueuePlayback(w.m,nextBrowser,nextGlobal);assert.equal(w.calls.length,2,'new queue entry gets its own attempt');
w=world({enabled:false});w.api.maybeStartQueuePlayback(w.m,w.browser,w.global);assert.equal(w.calls.length,0);
w=world();w.api.maybeStartQueuePlayback(w.m,{},w.global);assert.equal(w.calls.length,0,'old browser ignored');w.api.maybeStartQueuePlayback(w.m,w.browser,{});assert.equal(w.calls.length,0,'old document ignored');
const match=actor.match(/case "playIfPausedAtStart":([\s\S]*?)\n\s*break;/);assert.ok(match,'actor implements play-only action');
const body=match[1];let plays=0,pauses=0;
const m={paused:true,currentTime:0,ended:false,ownerDocument:{},play(){plays++;return Promise.resolve()},pause(){pauses++},muted:false};
const run=vm.runInNewContext('(media, adShowingIn)=>{'+body+'}',{});
run(m,()=>false);assert.equal(plays,1);assert.equal(pauses,0);assert.equal(m.muted,false);
for(const patch of [{paused:false},{currentTime:2},{ended:true}]) {Object.assign(m,{paused:true,currentTime:0,ended:false},patch);run(m,()=>false);assert.equal(plays,1);}
Object.assign(m,{paused:true,currentTime:0,ended:false});run(m,()=>true);assert.equal(plays,1,'ads are not touched');
assert.doesNotMatch(body,/muted\s*=|\.pause\(/,'no mute or pause side effects');
assert.match(src,/maybeStartQueuePlayback\(media, browser, global\)/);
console.log('one-shot play-only autoplay fake safeguards passed');

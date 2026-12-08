'use strict';
// FAKE-SUBSET: lift actual remember functions and the Video settings observer with fake prefs/microtasks.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {functionBlock,balanced}=require('./helpers/source-blocks.cjs');
const root=process.env.VQ_REMEMBER_PREF_ROOT||path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const marker='const onVideoSetting = (_subject, _topic, key) => {';
const at=src.indexOf(marker);assert.ok(at>=0,'Video settings observer exists');
const brace=src.indexOf('{',at+marker.indexOf('=>'));const observer=src.slice(at,balanced(src,brace))+';';
let enabled=false,stored='',writes=0,renders=0,refreshes=0;const micro=[];
const scope={watchItems:[{url:'https://youtu.be/aaaaaaaaaaa',title:'A'}],watchIndex:0,queueRememberSeen:'',
 QUEUE_REMEMBER_PREF:'remember',QUEUE_REMEMBER_KEY:'saved',QUEUE_REMEMBER_MAX:200,
 Services:{prefs:{getBoolPref:(key,fallback)=>key==='remember'?enabled:fallback,setStringPref:(_,value)=>{stored=value;writes++},clearUserPref:()=>{stored=''}}},
 disposed:false,videoSettingFromMenu:false,directlyObservedVideoPrefs:new Set(),changedVideoPrefs:new Set(),videoSettingsQueued:false,
 queueMicrotask:fn=>micro.push(fn),readInt:()=>0,POWER_PREFS:[],scanTimer:null,enabled:()=>false,
 fitPicture(){},refreshCard(){refreshes++},updatePaintTimer(){},injectSetting(){},heightPx:0,radiusPx:0,widthPercent:0,videoHidden:false,cardCompact:false};
for(const n of ['HEIGHT_PREF','RADIUS_PREF','WIDTH_PREF','VIDEO_HIDDEN_PREF','COMPACT_STATE_PREF','STRICT_MODE_PREF','KEEP_VISIBLE_PREF','SCAN_INTERVAL_PREF','CAPTION_POLL_PREF','CAPTIONS_PREF','CANVAS_STREAM_WIDTH_PREF','CANVAS_STREAM_FPS_PREF','PIN_BUTTON_PREF','ADAPTIVE_DETAIL_PREF','CAPTURE_WIDTH_PREF','DISPLAY_CAP_PREF','FRAME_AWARE_PREF','CAPTION_EVENTS_PREF','AUTO_SHOW_PREF','HIDE_DUPLICATES_PREF','REQUIRE_AUDIO_PREF','AUDIO_CACHE_PREF'])scope[n]=n;
const names=['queueRememberOn','queueRememberSave','queueRememberClear','queueRememberSignature','queueRememberTouch'];
const api=vm.runInNewContext(names.map(n=>functionBlock(src,n).text).join('\n')+'\n'+observer+'\n({queueRememberTouch,onVideoSetting})',scope);
scope.watchControls=()=>{renders++;return api.queueRememberTouch()};
const flush=()=>{while(micro.length)micro.shift()()};
assert.equal(api.queueRememberTouch(),false,'disabled remembering does not write');assert.equal(writes,0);
enabled=true;api.onVideoSetting(null,null,'remember');flush();
assert.equal(writes,1,'enabling remembering saves an unchanged poster queue without waiting for playback');
assert.equal(JSON.parse(stored).items[0].title,'A');
assert.equal(api.queueRememberTouch(),false,'unchanged polls do not write again');assert.equal(writes,1);
enabled=false;api.onVideoSetting(null,null,'remember');flush();assert.equal(writes,1,'disabling never writes a queue');
scope.watchItems[0].title='B';assert.equal(api.queueRememberTouch(),false,'edits while disabled are not persisted');
enabled=true;api.onVideoSetting(null,null,'remember');flush();assert.equal(writes,2,'re-enabling saves the current queue once');assert.equal(JSON.parse(stored).items[0].title,'B');
const count=renders;api.onVideoSetting(null,null,'unrelated');flush();assert.equal(renders,count,'unrelated preferences do not trigger a queue render');assert.ok(refreshes>0,'normal Video settings refresh remains');
console.log('fake remembered-queue preference changes passed');

'use strict';
// FAKE-SUBSET: reports only safe primitives and does not exercise Zen or actual layout.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(process.env.OWNER_GENERAL_PROBE || 'tests/console/owner-general-check.js','utf8');
function run({windowAvailable=true,throws=false}={}) {
 const copied=[],logs=[],writes=[];
 const nodes={'zentral-sidebar-widgets':{isConnected:true,hidden:false},'zentral-boost-widget':{isConnected:true,hidden:false},'zentral-video-preview':{isConnected:true,hidden:false}};
 const w={gBrowser:{tabs:[{},{}]},innerWidth:1000,innerHeight:700,document:{documentElement:{hasAttribute:()=>false},getElementById:id=>nodes[id]||null},
  ZentralRuntime:{snapshot:()=>{if(throws)throw Error('SECRET');return {features:[{id:'SECRET',state:'active'},{state:'failed',reason:'https://secret.invalid'}]}}},
  ZentralBoost:{gameModeState:()=>({on:true,snapshot:{panels:2,tabs:3},kept:[{id:'SECRET'}]})},
  ZentralMediaPlayer:{current:{owner:'queue',url:'https://secret.invalid',title:'SECRET'}},
  setTimeout:()=>writes.push('timer'),addEventListener:()=>writes.push('listener')};
 const ctx={Services:{wm:{getMostRecentWindow:()=>windowAvailable?w:null}},Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:s=>copied.push(s)})}},Ci:{nsIClipboardHelper:{}},console:{log:(...a)=>logs.push(a.join(' '))}};
 vm.runInNewContext(src,ctx);return {report:copied.at(-1),logs,writes};
}
let a=run();assert.match(a.report,/tabs=2/);assert.match(a.report,/features-active=1/);assert.match(a.report,/features-failed=1/);assert.match(a.report,/restore-panels=2/);assert.match(a.report,/restore-tabs=3/);assert.match(a.report,/media-owner=queue/);assert.doesNotMatch(a.report,/SECRET|https?:|title|url/i);assert.deepEqual(a.writes,[]);
a=run({throws:true});assert.match(a.report,/features-active=unknown/);assert.doesNotMatch(a.report,/SECRET/i);
a=run({windowAvailable:false});assert.match(a.report,/SKIP.*window/i);
console.log('owner general probe fake privacy and safe read checks passed');

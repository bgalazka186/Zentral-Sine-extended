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
const ctx={disposed:false,Services:{prefs:{getStringPref:()=>JSON.stringify([{name:'Movies',sites:['youtube.com']}])}},window:{},watchItems:[],handoffBusy:false,enabled:()=>true,t:x=>x,
 watchEntry:({url})=>{probes++;return {src:'https://www.youtube-nocookie.com/embed/'+url.split('/').pop()};},watchQueue:{start(items){queued=items.map(i=>i.title).join(',');return true;}}};
const play=vm.runInNewContext(s.slice(s.indexOf('        const siteSection ='),s.indexOf('        function decorateSiteHeader'))+'\nplaySiteGroup',ctx);
assert.equal(play(native),'');assert.equal(probes,0);assert.equal(play(head),'');assert.equal(queued,'aaaaaaaaaaa,bbbbbbbbbbb');
ctx.watchItems.push({});assert.match(play(head),/Close/);assert.equal(probes,2);
console.log('PASS external provider scope, renamed section, DOM order, folded/sleeping and split members, native group exclusion and occupied queue');

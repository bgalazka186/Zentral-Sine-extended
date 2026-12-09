'use strict';
// Fake-only: the probe never reads URLs, titles, messages or provider documents.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tests/console/video-chat-layout-probe.js','utf8');
let line='';const r=(l,t,w,h)=>({left:l,top:t,width:w,height:h,right:l+w,bottom:t+h});
const attrs={userContextId:2,privateBrowsingId:1};
const video={contentPrincipal:{originAttributes:attrs},getBoundingClientRect:()=>r(0,0,600,400)};
const slot={getBoundingClientRect:()=>r(624,0,300,400)};
const cb={isConnected:true,contentPrincipal:{originAttributes:{...attrs}}};
const chat={isConnected:true,querySelector:s=>s==='.zvp-chat-browser'?cb:null,matches:()=>true,getBoundingClientRect:()=>r(624,0,300,400)};
const card={hasAttribute:n=>n==='data-enlarged-fullscreen',getAttribute:()=> 'fullscreen',querySelector:s=>s==='.zvp-queue-browser'?video:s==='.zvp-chat-slot'?slot:null};
const document={querySelectorAll:()=>[chat],getElementById:()=>card};
const context={Services:{wm:{getMostRecentWindow:()=>({document})}},console:{log:x=>line=x},Cc:{},Ci:{},Number,Math};
vm.runInNewContext(src,context);assert.match(line,/mode=fullscreen layout=fullscreen surfaces=1 chat-browser=connected popover=yes slot-aligned=yes video-overlap=no context=match/);
cb.contentPrincipal.originAttributes.privateBrowsingId=0;vm.runInNewContext(src,context);assert.match(line,/context=mismatch/);
assert.doesNotMatch(src,/\.currentURI|\.contentDocument|\.textContent|\.loadURI|fetch\(/,'probe does not expose or load private provider content');
console.log('fake read-only chat geometry probe passed');

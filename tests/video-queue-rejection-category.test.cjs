'use strict';
// Fake DOMException names only: no message or provider URL may escape.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const src=fs.readFileSync('additional/video/content/ZentralVideoActor.sys.mjs','utf8');
const classify=vm.runInNewContext('('+functionBlock(src,'queuePlayRejection').text+')');
for(const [name,expected] of [['NotAllowedError','policy'],['NotSupportedError','unsupported'],['AbortError','interrupted'],['SecurityError','security'],['anything private','other']]) assert.equal(classify({name,message:'private URL'}),expected);
assert.equal(classify(null),'other');assert.equal(classify({get name(){throw Error('private')}}),'other');
const toggle=vm.runInNewContext('('+functionBlock(src,'queueAudibleToggle').text+')',{adShowingIn:()=>false});
(async()=>{let category='none',plays=0;const m={paused:true,muted:false,ownerDocument:{},play(){plays++;return Promise.reject({name:'NotAllowedError',message:'private URL'})}};
assert.equal(await toggle(m,error=>{category=classify(error)}),'refused');assert.equal(category,'policy');assert.equal(plays,1);assert.equal(m.muted,false);
console.log('queue play rejection categories are bounded and sanitized');})().catch(e=>{console.error(e);process.exitCode=1});

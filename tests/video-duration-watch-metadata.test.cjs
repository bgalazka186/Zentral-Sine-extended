'use strict';
// FAKE ONLY: validate public watch-page metadata without executing page code or contacting a provider.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {functionBlock}=require('./helpers/source-blocks.cjs');
const source=fs.readFileSync(process.env.VIDEO_DURATION_SOURCE || 'additional/video/ZentralVideoPreview.uc.js','utf8');
const names=['queueReadPlayerResponse','queueDurationFromWatchPage'];
const api=vm.runInNewContext(names.map(n=>functionBlock(source,n).text).join('\n')+'\n({queueReadPlayerResponse,queueDurationFromWatchPage})',{JSON,Number,Math});
const id='abcdefghijk', page=x=>'<script>var ytInitialPlayerResponse = '+JSON.stringify(x)+';</script>';
const ok={playabilityStatus:{status:'OK'},videoDetails:{videoId:id,lengthSeconds:'123',isLiveContent:false,title:'a } \\\" quote'}};
assert.equal(api.queueDurationFromWatchPage(page(ok),id),123,'matches exact requested video and finite VOD');
assert.equal(api.queueDurationFromWatchPage(page(ok),'ABCDEFGHIJK'),null,'mismatched ID is rejected');
for(const item of [
 {...ok,playabilityStatus:{status:'LOGIN_REQUIRED'}},
 {...ok,videoDetails:{...ok.videoDetails,isLiveContent:true}},
 {...ok,videoDetails:{...ok.videoDetails,isLive:true}},
 {...ok,videoDetails:{...ok.videoDetails,isUpcoming:true}},
 {...ok,microformat:{playerMicroformatRenderer:{liveBroadcastDetails:{isLiveNow:true}}}},
 {...ok,videoDetails:{...ok.videoDetails,lengthSeconds:'0'}},
 {...ok,videoDetails:{...ok.videoDetails,lengthSeconds:'9e7'}},
 {...ok,videoDetails:{...ok.videoDetails,lengthSeconds:'999999999999999999'}},
]) assert.equal(api.queueDurationFromWatchPage(page(item),id),null,'non-VOD or invalid metadata remains unknown');
assert.equal(api.queueDurationFromWatchPage('<script>var ytInitialPlayerResponse = {not valid};</script>',id),null);
assert.equal(api.queueDurationFromWatchPage(page(ok)+page(ok),id),null,'ambiguous page response rejected');
assert.equal(api.queueDurationFromWatchPage('<script>var ytInitialPlayerResponse = '+JSON.stringify(ok).slice(0,-2),id),null);
assert.equal(api.queueDurationFromWatchPage('<script>ytInitialPlayerResponse = (dangerousCode())</script>',id),null,'page JavaScript is never executed');
console.log('fake public watch-page duration validation passed');

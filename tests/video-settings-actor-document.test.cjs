'use strict';
// FAKE-SUBSET: actual queue poll/settings functions, actor IDs local to each document.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.VQ129_DOCUMENT_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const actor = fs.readFileSync(path.join(root, 'additional/video/content/ZentralVideoActor.sys.mjs'), 'utf8');
assert.match(actor, /this\.nextId \?\?= 1/, 'IDs are initialized in each actor, not globally');
const base = ['queueSettingsReset','queuePlayerLive','queueSettingsLearn','queueSettingsWanted','queueSettingsApply','detachTransport','refreshQueueClock'];
// Before the fix there is no document helper: the real polling path remains runnable and fails on the collision.
if (source.includes('function queueSettingsDocument(')) base.push('queueSettingsDocument');
const firstGlobal = {};
let currentGlobal = firstGlobal, media = {id:1,volume:0.35,playbackRate:1.25,muted:false,adShowing:true};
const pending = [], writes = [];
const browser = {}, lease = {browser};
const scope = {queueSettings:null,settingsAnswered:new Set(),settingsApplied:new Set(),settingsSettle:null,settingsGlobal:null,
  watchBrowser:browser,watchLease:lease,watchMedia:null,watchObservedAudio:null,watchPoll:null,watchPollBusy:false,
  watchPollCount:0,watchClockFailures:0,watchState:{},watchAutoplay:null,watchAutoplayReads:0,watchActivationFor:null,
  watchPosterWarned:false,watchEnded:false,watchOpenedAt:0,queueRatePending:null,queueVolumePending:null,queueVolumeUntil:0,queueLoopState:null,
  clearTimeout(){},queueGlobal:()=>currentGlobal,queueMedia:()=>scope.watchMedia,carryUserActivation(){},recordAutoplay(){},
  queueStartMuteApply(){},maybeStartQueuePlayback(){},queueApplyGameQuality(){},announceEntryState(){},watchControls(){},
  actorQuery(name, data){if(name==='State') return Promise.resolve({...media}); writes.push(data);return new Promise((resolve,reject)=>pending.push({resolve,reject}));},
  Number,Math,Set,Promise};
const api = vm.runInNewContext(base.map(n=>functionBlock(source,n).text).join('\n')+
  '\n({queueSettingsReset,detachTransport,refreshQueueClock})',scope);
const drain = async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
(async()=>{
  api.queueSettingsReset(); api.refreshQueueClock(); await drain();
  assert.equal(scope.queueSettings.volume,0.35,'first document seeds the session');
  assert.equal(scope.watchMedia.global,firstGlobal,'poll attaches the actor document to the media descriptor');
  assert.equal(writes.length,0,'seeding media is not written back');
  // A transport reattach to the same actor must preserve its identity and learn a later owner change.
  api.detachTransport(); media={...media,volume:0.45}; api.refreshQueueClock(); await drain();
  assert.equal(scope.queueSettings.volume,0.45,'same document reattach still learns owner volume');
  assert.equal(writes.length,0,'same document reattach does not reapply settings');
  // A new actor may use the same local ID, even within the same browser and lease.
  currentGlobal={}; media={...media,volume:1,playbackRate:1}; api.refreshQueueClock(); await drain();
  assert.equal(scope.queueSettings.volume,0.45,'fresh actor same local id cannot overwrite carried volume with provider default');
  assert.deepEqual(writes.map(x=>[x.action,x.value]),[['setVolume',0.45],['setRate',1.25]],'fresh actor with same local id receives carried settings');
  assert.equal(scope.settingsSettle.notBefore,0,'new document starts with its own settle guard');
  // A further navigation with the same id creates a new guard. Old asynchronous writes must not stamp it.
  currentGlobal={}; api.refreshQueueClock(); await drain();
  assert.equal(writes.length,4,'third actor receives the settings once');
  pending[0].resolve({selfActionAt:999}); await drain();
  assert.equal(scope.settingsSettle.notBefore,0,'old document setting reply cannot stamp new document guard');
  pending[2].resolve({selfActionAt:42}); await drain();
  assert.equal(scope.settingsSettle.notBefore,42,'current document setting reply stamps its own guard');
  currentGlobal=firstGlobal; media={...media,volume:0.30,playbackRate:1.25}; api.refreshQueueClock(); await drain();
  assert.equal(scope.queueSettings.volume,0.30,'returning to the same actor still learns owner volume');
  assert.equal(writes.length,4,'returning to a previously seen actor does not reapply settings');
  api.queueSettingsReset(); media={...media,volume:0.8}; api.refreshQueueClock(); await drain();
  assert.equal(scope.queueSettings.volume,0.8,'new queue session reseeds even when the actor was seen before');
  assert.equal(writes.length,4,'new session does not overwrite its seed');
  pending[1].resolve({selfActionAt:888}); await drain();
  assert.equal(scope.settingsSettle,null,'a reply from the prior session cannot arm a new session guard');
  console.log('fake actor-local settings identity and late-reply ownership passed');
})().catch(error=>{console.error(error);process.exitCode=1;});

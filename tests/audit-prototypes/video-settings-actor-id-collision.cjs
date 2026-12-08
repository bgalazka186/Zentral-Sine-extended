'use strict';
// Real queue functions with two fake actor instances: IDs are local to each actor.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('../helpers/source-blocks.cjs');
const source = fs.readFileSync(path.join(__dirname, '../../additional/video/ZentralVideoPreview.uc.js'), 'utf8');
const names = ['queueSettingsReset','queuePlayerLive','queueSettingsLearn','queueSettingsWanted','queueSettingsApply','detachTransport'];
const scope = { queueSettings: null, settingsAnswered: new Set(), settingsApplied: new Set(), settingsSettle: null,
  watchBrowser: {}, watchLease: {}, watchMedia: {id:1}, watchPoll: null, watchPollBusy: false, watchPollCount: 0,
  clearTimeout() {}, queueRatePending:null, queueVolumePending:null, queueVolumeUntil:0, queueLoopState:null,
  watchOpenedAt:0, watchAutoplay:null, watchAutoplayReads:0, watchActivationFor:null, watchPosterWarned:false, watchEnded:false,
  sent: [], actorQuery(name, data) { scope.sent.push(data); return Promise.resolve({selfActionAt:1}); },
  queueMedia() { return scope.watchMedia; }, Number, Math, Set, Promise };
const code = names.map(n => functionBlock(source, n).text).join('\n');
const api = vm.runInNewContext(code + '\n({queueSettingsReset,queueSettingsLearn,queueSettingsApply,detachTransport})', scope);
api.queueSettingsReset();
api.queueSettingsLearn({id:1,volume:0.35,playbackRate:1.25,muted:false});
api.detachTransport();
scope.watchBrowser={}; scope.watchLease={}; scope.watchMedia={id:1};
api.queueSettingsLearn({id:1,volume:1,playbackRate:1,muted:false});
assert.equal(scope.queueSettings.volume,0.35,'fresh actor same local id cannot overwrite carried volume with provider default');
assert.equal(api.queueSettingsApply({id:1}),true,'fresh actor same local id receives carried settings');
assert.deepEqual(scope.sent.map(x=>x.action),['setVolume','setRate']);
console.log('actor-local settings identity fake passed');

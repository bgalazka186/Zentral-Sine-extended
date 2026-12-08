'use strict';
// Fake asynchronous actor refusal must not escape the best-effort settings applier.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('./helpers/source-blocks.cjs');
const root = process.env.VQ129_ROOT || path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root,'additional/video/ZentralVideoPreview.uc.js'),'utf8');
const functions = ['queuePlayerLive', 'queueSettingsWanted', 'queueSettingsApply'].map(n => functionBlock(source,n).text).join('\n');
(async () => {
  const sent = [], unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const scope = {watchBrowser:{},watchLease:{},watchMedia:{id:2},
      queueSettings:{learned:true,volume:0.5,rate:1.25,seededFrom:1},settingsApplied:new Set(),settingsSettle:null,
      queueMedia:()=>({id:2,pageMediaKey:'key',currentSrc:'source'}),
      actorQuery:(name, payload)=>{sent.push(payload.action);return Promise.reject(new Error('actor refused settings'));}, Number,Math};
    const api = vm.runInNewContext(functions+'\n({queueSettingsApply})',scope);
    assert.equal(api.queueSettingsApply({id:2}),true,'both writes were attempted');
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(sent,['setVolume','setRate'],'both requested settings retain their actions');
    assert.equal(unhandled.length,0,'asynchronous setting refusals do not become unhandled rejections');
    assert.equal(api.queueSettingsApply({id:2}),false,'refusal does not turn one-shot settings into a polling retry');
  } finally { process.removeListener('unhandledRejection',onUnhandled); }
  console.log('fake asynchronous settings rejection handled');
})().catch(error=>{console.error(error);process.exitCode=1;});

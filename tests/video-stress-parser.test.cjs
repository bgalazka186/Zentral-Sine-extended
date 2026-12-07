'use strict';
// VQ-10.8: run the self-contained parser scenarios against the real Video fake seam and missing features.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const { bootVideo } = require('./helpers/boot-video.cjs');
const root = process.env.VQ108_ROOT || path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'tools/console/video-stress.js'), 'utf8');
const code = src.slice(src.indexOf('(async () => {'));
async function run(seam, notes) {
  const reports = [], logs = [], browser = {__zentralVideoTestSeam:seam, __zentralNotesTestSeam:notes};
  const ctx = {window:{}, Services:{wm:{getMostRecentWindow:()=>browser,getEnumerator:()=>({hasMoreElements:()=>false})}},
    Date, Promise, setTimeout, clearTimeout, console:{log:x=>logs.push(String(x))}, __pasteLog:{restore(){}},
    Cc:{'@mozilla.org/widget/clipboardhelper;1':{getService:()=>({copyString:x=>reports.push(x)})}}, Ci:{nsIClipboardHelper:{}}};
  await vm.runInNewContext(code, ctx); return {report:reports[0],logs};
}
(async()=>{
  const absent = await run(null,null);
  for (const name of ['parser-explain','parser-key','parser-entry','notes-title-roundtrip']) assert.match(absent.report,new RegExp('SKIP '+name+' .*missing-'));
  assert.match(absent.report, /STRESS RESULT: 0 pass, 0 fail, 4 skip, 0 problems/, 'only the four implemented parser scenarios are default');
  const {seam} = bootVideo();
  const real = await run(seam,null);
  assert.match(real.report,/PASS parser-explain/); assert.match(real.report,/PASS parser-key/);
  assert.match(real.report,/SKIP parser-entry .*missing-watch-entry/); assert.match(real.report,/SKIP notes-title-roundtrip .*missing-notes-title-functions/);
  assert.doesNotMatch(real.report,/https:\/\//, 'fixtures are not leaked into report');
  const faulty = await run({...seam,canonicalMediaKey:()=>null},null); assert.match(faulty.report,/FAIL parser-key/);
  const withEntry = {...seam, watchEntry:item => seam.explainEntry(item).ok ? {title:item.title.slice(0,160)} : null};
  assert.match((await run(withEntry,null)).report,/PASS parser-entry/);
  assert.match((await run({...withEntry,watchEntry:()=>({title:'wrong'})},null)).report,/FAIL parser-entry/);
  const notes = {core:{playlistNoteBody(items){ return items; },playlistNoteEntries(body){ return body; }}};
  const withNotes = await run(seam,notes); assert.match(withNotes.report,/PASS notes-title-roundtrip/);
  const brokenNotes = {core:{playlistNoteBody:()=>[],playlistNoteEntries:()=>[]}};
  assert.match((await run(seam,brokenNotes)).report,/FAIL notes-title-roundtrip/);
  console.log('VQ-10.8: parser table, feature skips and Notes seam contract passed (fake only)');
})().catch(e=>{console.error(e);process.exitCode=1;});

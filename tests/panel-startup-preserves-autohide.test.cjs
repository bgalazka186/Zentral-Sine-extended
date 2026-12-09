'use strict';
// Structural guard for both startup owners. Runtime fake integration for the
// self-sufficient Triple View path lives in notes-triple-view-ow30.test.cjs.
const fs=require('node:fs'),assert=require('node:assert/strict');
const main=fs.readFileSync(process.env.PANEL_STARTUP_MAIN || 'extension/panels/ZentralPanels.uc.js','utf8');
const secondary=fs.readFileSync(process.env.PANEL_STARTUP_SECONDARY || 'extension/panels/secondary-views/ZentralSecondaryViews.uc.js','utf8');
const coordinator=main.slice(main.indexOf('if (readStartupPanel()) {'),main.indexOf('const openSavedPanel = () => {',main.indexOf('if (readStartupPanel()) {')));
const fallback=secondary.slice(secondary.indexOf('const initialSelection = readStartup();'),secondary.indexOf('const trySelfRestore = () => {',secondary.indexOf('const initialSelection = readStartup();')));
assert.match(coordinator,/startupFinished/);assert.match(fallback,/initialSelection/);
for(const [name,section] of [['coordinator',coordinator],['secondary fallback',fallback]])
 assert.doesNotMatch(section,/setPref\s*\(|setBoolPref\s*\(/,name+' must not overwrite either saved autohide value at startup');
console.log('startup panel owners leave saved autohide preference untouched');

'use strict';
const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const handlers=new Map(), listen={addEventListener:(k,f)=>handlers.set(k,f),removeEventListener(){}};
const pic={contains:el=>el===pic}, box={...listen,isConnected:true,focus(){}}, actions=[];
let tick=null, ui, source='a', open=false;
const win={...listen,ZentralModuleLoader:{define(_,create){ui=create({getBox:()=>box,getPicture:()=>pic,isOpen:()=>open,isPeeking:()=>false,
  isSuppressed:()=>false,getSourceKey:()=>source,Services:{prefs:{getBoolPref:()=>true,getIntPref:()=>500}},control:a=>actions.push(a)});}}};
vm.runInNewContext(fs.readFileSync(require.resolve('../additional/video/controllers/ZentralVideoPlayerInput.js'),'utf8'),{window:win,document:{documentElement:{getAttribute:()=>null}},setTimeout:f=>(tick=f,1),clearTimeout:()=>{tick=null;}});
ui.mount();const click=(target=pic,detail=1)=>handlers.get('click')({target,button:0,detail});
click();tick();assert.deepEqual(actions,['toggle']);click();handlers.get('dblclick')();assert.equal(tick,null);
click();source='b';tick();click();open=true;tick();assert.deepEqual(actions,['toggle']);
ui.cancel();open=false;click(box);click({closest:()=>true});assert.equal(tick,null);
ui.destroy();console.log('PASS centre toggle, double click cancellation, stale source/mode, and tool isolation');

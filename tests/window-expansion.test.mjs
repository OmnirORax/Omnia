import test from 'node:test';
import assert from 'node:assert/strict';
import {availableWindowBounds,centeredWindowBounds,createWindowExpansion,activateWindowExpansion,restoreCollateralExpansion} from '../src/ui/windowExpansion.ts';
const box=(left,top,width,height)=>({left,top,width,height});
const view=box(8,0,984,700);
test('finds the largest available area and centers the normal-size window within it',()=>{
 const free=availableWindowBounds(view,box(350,0,246,700),[box(8,0,300,700),box(850,0,142,700)]);
 assert.deepEqual(free,box(308,0,542,700));
 assert.deepEqual(centeredWindowBounds(free,box(350,0,246,700)),box(456,0,246,700));
 assert.deepEqual(availableWindowBounds(view,box(350,0,246,700),[]),view);
});
test('uses all free space in two dimensions without crossing any obstructing window',()=>{
 const current=box(400,200,100,100),occupied=[box(8,0,200,700),box(750,0,242,700),box(208,0,542,100),box(208,500,542,200)];
 assert.deepEqual(availableWindowBounds(view,current,occupied),box(208,100,542,400));
 assert.deepEqual(availableWindowBounds(view,current,[view]),undefined);
 assert.deepEqual(availableWindowBounds(view,current,[box(8,0,500,700)]),box(508,0,484,700));
});
test('document expansion is repeatable and records each geometry change through its owner',()=>{
 const previous={document:globalThis.document,getComputedStyle:globalThis.getComputedStyle};
 let current=box(350,0,246,700),records=[];
 const root={style:{cssText:'initial'},isConnected:true,setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect:()=>current};
 const neighbor={isConnected:true,setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect:()=>box(8,0,300,700)};
 Object.assign(globalThis,{document:{querySelectorAll:()=>[root,neighbor]},getComputedStyle:()=>({visibility:'visible'})});
 try{
  const toggle=createWindowExpansion(root,()=>view,before=>{records.push(before);current=box(...['left','top','width','height'].map(k=>parseFloat(root.style[k])));});
  toggle();assert.deepEqual(current,box(308,0,684,700));
  toggle();assert.equal(root.style.width,'984px');
  toggle();assert.deepEqual(current,box(486,0,328,700));
  toggle();assert.deepEqual(current,box(308,0,684,700));
  assert.equal(records.length,3);
 }finally{restoreCollateralExpansion();Object.assign(globalThis,previous);}
});

test('a fresh toggle closure detects an expanded window and recenters it from CSS geometry after reload',()=>{
 const previous={document:globalThis.document,getComputedStyle:globalThis.getComputedStyle};
 const props={left:'308px',top:'0px',right:'auto',width:'684px',height:'700px',minWidth:'0px',minHeight:'0px',maxWidth:'none'};
 const style=new Proxy({removeProperty(name){const key=name.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());delete props[key];}},{
  get(target,key){if(key==='cssText')return JSON.stringify(props);if(key in target)return target[key];return props[key];},
  set(target,key,value){if(key==='cssText'){for(const name of Object.keys(props))delete props[name];Object.assign(props,JSON.parse(value));return true;}props[key]=String(value);return true;}
 });
 const normal=box(350,0,246,700),expanded=box(308,0,684,700);
 const root={style,isConnected:true,setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect(){return props.width?box(parseFloat(props.left),parseFloat(props.top),parseFloat(props.width),parseFloat(props.height)):normal;}};
 const neighbor={isConnected:true,setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect:()=>box(8,0,300,700)};
 let current=expanded,records=[];
 Object.assign(globalThis,{
  document:{querySelectorAll:()=>[root,neighbor]},
  getComputedStyle:element=>({visibility:'visible',maxWidth:element?.style?.maxWidth||'calc(100vw - 16px)'})
 });
 try{
  // Simulate reload: the DOM still has maximized geometry, but all closure state is new.
  const toggle=createWindowExpansion(root,()=>view,before=>{
   records.push(before);current=box(...['left','top','width','height'].map(key=>parseFloat(root.style[key])));
  });
  toggle();assert.equal(root.style.width,'984px');
  toggle();
  assert.deepEqual(current,box(486,0,328,700));
  assert.equal(root.style.maxWidth,'calc(100vw - 16px)');
  assert.equal(records.length,1);
  toggle();
  assert.deepEqual(current,expanded);
  assert.equal(records.length,2);
 }finally{restoreCollateralExpansion();Object.assign(globalThis,previous);}
});

test('F2 activation clicks the actual frame-toggle control, including inside document windows',()=>{
 let clicked=0,selector='';
 const active={querySelector(value){selector=value;return value==='button[aria-label="Toggle window expansion"]'?{click(){clicked++;}}:null;}};
 assert.equal(activateWindowExpansion(active),true);assert.equal(selector,'button[aria-label="Toggle window expansion"]');assert.equal(clicked,1);
 assert.equal(activateWindowExpansion(null),false);
});

test('shared expansion bypasses both CSS size caps and restores them on collapse',()=>{
 const previous={document:globalThis.document,getComputedStyle:globalThis.getComputedStyle};
 let current=box(350,0,246,700),records=[];
 const root={style:{cssText:'initial',maxWidth:'calc(100vw - 16px)',maxHeight:'calc(100dvh - 16px)'},isConnected:true,setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect:()=>current};
 const neighbor={isConnected:true,setAttribute(){},removeAttribute(){},contains:()=>false,getBoundingClientRect:()=>box(8,0,300,700)};
 Object.assign(globalThis,{document:{querySelectorAll:()=>[root,neighbor]},getComputedStyle:()=>({visibility:'visible'})});
 try{
  const toggle=createWindowExpansion(root,()=>view,before=>{records.push(before);current=box(...['left','top','width','height'].map(k=>parseFloat(root.style[k])));});
  toggle();assert.equal(root.style.maxHeight,'none');assert.equal(root.style.maxWidth,'none');assert.deepEqual(current,box(308,0,684,700));
  toggle();assert.equal(root.style.width,'984px');
  toggle();assert.equal(root.style.maxHeight,'calc(100dvh - 16px)');assert.equal(root.style.maxWidth,'calc(100vw - 16px)');assert.deepEqual(current,box(486,0,328,700));
  assert.equal(records.length,2);
 }finally{restoreCollateralExpansion();Object.assign(globalThis,previous);}
});

test('horizontal arrow placement reuses expansion free-space bounds between neighboring windows',async()=>{
 const {horizontalWindowEdge}=await import('../src/ui/windowExpansion.ts');
 const current=box(350,170,246,280),view=box(8,0,984,700),neighbors=[box(8,0,300,700),box(850,0,142,700)];
 assert.deepEqual(horizontalWindowEdge(view,current,'left',neighbors),box(308,170,246,280));
 assert.deepEqual(horizontalWindowEdge(view,current,'right',neighbors),box(604,170,246,280));
});
test('horizontal arrow placement falls back to viewport edges when no neighboring windows exist',async()=>{
 const {horizontalWindowEdge}=await import('../src/ui/windowExpansion.ts');
 const current=box(240,170,360,280),view=box(40,20,900,640);
 assert.deepEqual(horizontalWindowEdge(view,current,'left'),box(40,170,360,280));
 assert.deepEqual(horizontalWindowEdge(view,current,'right'),box(580,170,360,280));
});

test('newcomers reserve space even when existing panels fill the viewport',async()=>{
 const {newcomerWindowBounds}=await import('../src/ui/windowExpansion.ts');
 const v=box(0,0,1000,700),current=box(300,100,250,300);
 assert.deepEqual(newcomerWindowBounds(v,current,[v]),{existing:[box(0,0,750,700)],newcomer:box(750,0,250,700)});
 assert.deepEqual(newcomerWindowBounds(v,current,[box(0,0,500,700),box(500,0,500,700)]),{existing:[box(0,0,375,700),box(375,0,375,700)],newcomer:box(750,0,250,700)});
 assert.equal(newcomerWindowBounds(v,current,[box(0,0,400,700)]),undefined);
});

test('collateral expansion spans the selected pair and hides only intersecting windows',async()=>{
 const {collateralWindowBounds}=await import('../src/ui/windowExpansion.ts');
 assert.deepEqual(collateralWindowBounds(box(0,0,100,200),box(200,0,100,200),[box(100,0,100,200),box(200,0,100,200),box(300,0,100,200),box(0,200,100,100)]),{bounds:box(0,0,300,200),collateral:[0,1]});
});

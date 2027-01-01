import {selectionLatch} from '../src/ui/selectionLatch.ts';
import {getSpatialValueDrag} from '../src/ui/spatialValueDrag.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {windowDrag,windowSelectionActive} from '../src/ui/windowDrag.ts';
import {resizeCorner,resizeEdge,resizeFromCorner,resizeSymmetry,windowResize} from '../src/ui/windowResize.ts';

const box={left:100,top:80,width:340,height:200},limits={minWidth:240,maxWidth:600,minHeight:40,maxHeight:500};
test('all four corners keep the opposite corner anchored',()=>{
 for(const [x,y,corner] of [[101,81,'nw'],[439,81,'ne'],[101,279,'sw'],[439,279,'se']])assert.equal(resizeCorner(box,x,y),corner);
 assert.equal(resizeCorner(box,270,81),undefined);assert.equal(resizeCorner(box,99,81),undefined);
 assert.deepEqual(resizeFromCorner(box,'nw',30,20,limits),{left:130,top:100,width:310,height:180});
 assert.deepEqual(resizeFromCorner(box,'ne',30,20,limits),{left:100,top:100,width:370,height:180});
 assert.deepEqual(resizeFromCorner(box,'sw',30,20,limits),{left:130,top:80,width:310,height:220});
 assert.deepEqual(resizeFromCorner(box,'se',30,20,limits),{left:100,top:80,width:370,height:220});
 assert.deepEqual(resizeFromCorner(box,'nw',999,999,limits),{left:200,top:240,width:240,height:40});
 assert.deepEqual(resizeFromCorner(box,'nw',-999,-999,limits),{left:-160,top:-220,width:600,height:500});
});

test('corner pointer capture commits once, preserves ordinary controls and restores on cancel',()=>{
 const previous={window:globalThis.window,document:globalThis.document,Element:globalThis.Element,getComputedStyle:globalThis.getComputedStyle,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element{closest(){return null;}}
 const listeners=new Map();const fire=(type,event={})=>{for(const fn of [...(listeners.get(type)??[])])fn({button:0,preventDefault(){},stopImmediatePropagation(){},...event});};
 Object.assign(globalThis,{window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}},document:{createElement:()=>({style:{},setAttribute(){}})},Element,getComputedStyle:()=>({minWidth:'240px',maxWidth:'600px',minHeight:'40px',maxHeight:'500px'}),innerWidth:800,innerHeight:600});
 try{
  const handlers=new Map(),attributes=new Map(),records=[];
  const root={scrollTop:0,style:{cssText:'baseline'},isConnected:true,getBoundingClientRect:()=>box,
   addEventListener:(type,fn)=>handlers.set(type,fn),getAttribute:key=>attributes.get(key)??null,setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k),
   setPointerCapture:id=>assert.equal(id,1),hasPointerCapture:()=>true,releasePointerCapture(){}};
  const dispose=windowResize(root,before=>records.push(before));
  const event={target:new Element(),button:0,buttons:1,pointerId:1,clientX:101,clientY:81,preventDefault(){},stopImmediatePropagation(){}};
  handlers.get('pointerdown')(event);
  fire('pointermove',{...event,clientX:131,clientY:101});
  assert.equal(root.style.left,'130px');assert.equal(root.style.width,'280px');
  root.style.cssText='changed';fire('pointerup',event);fire('pointerdown',event);assert.deepEqual(records,['baseline']);
  handlers.get('pointerdown')(event);root.style.cssText='another';fire('pointercancel',event);assert.equal(root.style.cssText,'changed');assert.equal(records.length,1);
  handlers.get('pointerdown')({...event,target:Object.assign(new Element(),{closest:()=>true})});
  root.style.cssText='control';fire('pointerup',event);fire('pointerdown',event);assert.equal(records.length,1);
  root.scrollTop=800;
  const lower={...event,clientX:439,clientY:279,target:Object.assign(new Element(),{closest:()=>true})};
  handlers.get('pointermove')({...lower,buttons:0});assert.equal(attributes.get('data-spatial-resize-cursor'),'nwse');
  handlers.get('pointerdown')(lower);fire('pointermove',{...lower,clientX:459,clientY:299});
  assert.equal(root.style.width,'380px');assert.equal(root.style.height,'240px');assert.equal(root.scrollTop,800);
  root.style.cssText='lower resized';fire('pointerup',lower);fire('pointerdown',lower);assert.deepEqual(records,['baseline','control']);
  root.scrollTop=1700;
  const lowerLeft={...event,clientX:101,clientY:279,target:new Element()};
  handlers.get('pointerdown')(lowerLeft);fire('pointermove',{...lowerLeft,clientX:81,clientY:299});
  assert.equal(root.style.left,'80px');assert.equal(root.style.width,'380px');assert.equal(root.style.height,'240px');
  assert.equal(root.scrollTop,1700);
  root.style.cssText='lower left resized';fire('pointerup',lowerLeft);fire('pointerdown',lowerLeft);assert.deepEqual(records,['baseline','control','lower resized']);
  handlers.get('pointerdown')(lowerLeft);fire('pointerup',lowerLeft);fire('pointermove',{...lowerLeft,clientX:71,buttons:0});root.style.cssText='exit resized';
  fire('pointerout',{relatedTarget:new Element()});assert.equal(records.length,3);
  fire('pointerout',{relatedTarget:null});assert.deepEqual(records,['baseline','control','lower resized','lower left resized']);
  const placed=root.style.width;fire('pointermove',{...lowerLeft,clientX:200,buttons:0});assert.equal(root.style.width,placed);
  dispose();
 }finally{Object.assign(globalThis,previous);}
});

test('straight frame edges resize only their own axis',()=>{
 for(const [x,y,edge] of [[101,180,'w'],[439,180,'e'],[270,81,'n'],[270,279,'s'],[101,81,'nw']])assert.equal(resizeEdge(box,x,y),edge);
 assert.equal(resizeEdge(box,110,180),undefined);assert.equal(resizeEdge(box,99,180),undefined);
 assert.deepEqual(resizeFromCorner(box,'w',30,20,limits),{left:130,top:80,width:310,height:200});
 assert.deepEqual(resizeFromCorner(box,'e',30,20,limits),{left:100,top:80,width:370,height:200});
 assert.deepEqual(resizeFromCorner(box,'n',30,20,limits),{left:100,top:100,width:340,height:180});
 assert.deepEqual(resizeFromCorner(box,'s',30,20,limits),{left:100,top:80,width:340,height:220});
 assert.deepEqual(resizeFromCorner(box,'w',999,999,limits),{left:200,top:80,width:240,height:200});
});

test('straight resize hit strips extend nine pixels inward on every edge',()=>{
 for(const [x,y,edge] of [[109,180,'w'],[431,180,'e'],[270,89,'n'],[270,271,'s']])assert.equal(resizeEdge(box,x,y),edge);
 for(const [x,y] of [[110,180],[430,180],[270,90],[270,270]])assert.equal(resizeEdge(box,x,y),undefined);
});

test('viewport-aligned axes resize from the grabbed edge while free axes remain symmetric',()=>{
 const view={left:0,top:0,width:800,height:600},right={left:460,top:80,width:340,height:200};
 const mode=resizeSymmetry(right,view);assert.deepEqual(mode,{x:false,y:true});
 assert.deepEqual(resizeFromCorner(right,'w',30,0,limits,mode),{left:490,top:80,width:310,height:200});
 assert.deepEqual(resizeFromCorner(right,'nw',30,20,limits,mode),{left:490,top:100,width:310,height:160});
 const full={left:0,top:0,width:800,height:600};assert.deepEqual(resizeSymmetry(full,view),{x:false,y:false});
 assert.deepEqual(resizeSymmetry(box,view),{x:true,y:true});
});

test('flush neighboring windows anchor only the contacting axis',()=>{
 const view={left:0,top:0,width:1000,height:800};
 const right={left:440,top:100,width:200,height:100};
 const below={left:150,top:280,width:200,height:100};
 const mode=resizeSymmetry(box,view,[right]);assert.deepEqual(mode,{x:false,y:true});
 assert.deepEqual(resizeFromCorner(box,'w',30,0,limits,mode),{left:130,top:80,width:310,height:200});
 assert.deepEqual(resizeSymmetry(box,view,[below]),{x:true,y:false});
 assert.deepEqual(resizeSymmetry(box,view,[right,below]),{x:false,y:false});
 assert.deepEqual(resizeSymmetry(box,view,[{...right,top:280},{...below,top:282}]),{x:true,y:true});
});

test('shared corners advertise and move all participants, preserving controls and resize elsewhere',()=>{
 const previous={window:globalThis.window,document:globalThis.document,Element:globalThis.Element,getComputedStyle:globalThis.getComputedStyle,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element{closest(){return null;}}
 const listeners=new Map(),records=[],cleanup=[];
 const event={target:new Element(),button:0,buttons:0,clientX:302,clientY:54,preventDefault(){},stopImmediatePropagation(){}};
 const fire=(type,props)=>{for(const fn of listeners.get(type)??[])fn({...event,...props});};
 Object.assign(globalThis,{Element,innerWidth:800,innerHeight:600,getComputedStyle:()=>({}),document:undefined,
  window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}}});
 const pulsing=new Set();
 function panel(left,top=50,width=200){
  const handlers={},attrs=new Map(),style={left:left+'px',top:top+'px',get cssText(){return this.left+' '+this.top;},set cssText(s){[this.left,this.top]=s.split(' ');}};
  const root={style,isConnected:true,animate(){
   assert.equal(pulsing.has(style),false);
   pulsing.add(style);return {cancel:()=>pulsing.delete(style)};
  },getBoundingClientRect:()=>({left:parseFloat(style.left),top:parseFloat(style.top),width,height:160}),
   addEventListener:(type,fn)=>handlers[type]=fn,getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
  const record=before=>records.push(before);
  cleanup.push(windowResize(root,record),windowDrag(root,{style:{}},record));
  return {style,handlers,hover(props){handlers.pointermove({...event,...props});return attrs.get('data-spatial-resize-cursor');}};
 }
 try{
  const a=panel(100),b=panel(300);
  assert.equal(b.hover(),'group-2');
  assert.equal(a.hover({clientX:298}),'group-2');
  assert.equal(b.hover({target:Object.assign(new Element(),{closest:()=>true})}),undefined);
  assert.equal(b.hover({clientY:110}),'ew');
  b.style.top='60px';assert.equal(a.hover({clientX:298}),'nesw');b.style.top='50px';
  b.handlers.pointerdown(event);
  fire('pointermove',{clientX:10,clientY:94});
  assert.deepEqual([a.style.cssText,b.style.cssText],['0px 90px','200px 90px']);
  fire('keydown',{key:'Escape'});
  assert.deepEqual([a.style.cssText,b.style.cssText,records],['100px 50px','300px 50px',[]]);
  a.handlers.pointerdown({...event,clientX:298});
  fire('pointerup');fire('pointermove',{clientX:318,clientY:74});fire('pointerdown');
  assert.deepEqual([a.style.cssText,b.style.cssText],['120px 70px','320px 70px']);
  assert.deepEqual(records,['100px 50px','300px 50px']);

  const c=panel(120,230),unrelated=panel(520,230);
  const hits=[{clientX:317,clientY:227},{clientX:323,clientY:227},{clientX:317,clientY:233},{clientX:323,clientY:233}];
  const windows=[a,b,c];
  const positions=()=>windows.map(w=>w.style.cssText);
  for(const count of [3,4]){
   if(count===4)windows.push(panel(320,230));
   for(const [index,entry] of windows.entries()){
    const hit=hits[index],before=positions();
    assert.equal(entry.hover(hit),'group-'+count);
    entry.handlers.pointerdown({...event,...hit});
    assert.deepEqual(pulsing,new Set(windows.map(w=>w.style)));
    fire('pointermove',{clientX:hit.clientX+30,clientY:hit.clientY+15});
    assert.deepEqual(positions(),['150px 85px','350px 85px','150px 245px','350px 245px'].slice(0,count));
    assert.equal(unrelated.style.cssText,'520px 230px');
    fire('keydown',{key:'Escape'});
    assert.deepEqual(positions(),before);
    assert.equal(pulsing.size,0);
   }
  }
  assert.equal(c.hover({clientX:122,clientY:232}),'group-2');
  const top=panel(120,0,400);
  top.style.top='-90px';
  assert.equal(top.hover({clientX:320,clientY:68}),'group-3');
  assert.equal(b.hover({clientX:322,clientY:72}),'group-3');
  windows[3].handlers.pointerdown({...event,...hits[3]});
  fire('pointermove',{clientX:1,clientY:1});
  assert.deepEqual(positions(),['0px 0px','200px 0px','0px 160px','200px 160px']);
  fire('keydown',{key:'Enter'});
  assert.equal(records.length,6);
  assert.equal(pulsing.size,0);
 }finally{cleanup.forEach(stop=>stop());Object.assign(globalThis,previous);}
});

function withResizePanels(run){
 const previous={window:globalThis.window,document:globalThis.document,Element:globalThis.Element,getComputedStyle:globalThis.getComputedStyle,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element{closest(){return null;}}
 const listeners=new Map(),records=[],cleanup=[];
 const event={target:new Element(),button:0,buttons:0,clientX:285,clientY:195,preventDefault(){},stopImmediatePropagation(){}};
 const fire=(type,props)=>{for(const fn of [...listeners.get(type)??[]])fn({...event,type,...props});};
 Object.assign(globalThis,{Element,innerWidth:800,innerHeight:600,getComputedStyle:root=>root.limits,document:undefined,
  window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}}});
 function panel(x,y,w=200,limits={}){
  const handlers={},attrs=new Map(),style={
   get cssText(){return [this.left,this.top,this.width,this.height].join(' ');},
   set cssText(s){[this.left,this.top,this.width,this.height]=s.split(' ');}
  };
  style.cssText=[x,y,w,160].map(n=>n+'px').join(' ');
  const heading={style:{},contains:node=>node===heading};
  const root={style,limits,isConnected:true,getClientRects:()=>[1],getBoundingClientRect:()=>({left:parseFloat(style.left),top:parseFloat(style.top),width:parseFloat(style.width),height:parseFloat(style.height)}),
   addEventListener:(type,fn)=>handlers[type]=fn,getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
  Object.setPrototypeOf(root,Element.prototype);Object.setPrototypeOf(heading,Element.prototype);heading.parentElement=root;
  const record=before=>records.push(before);
  cleanup.push(windowResize(root,record),windowDrag(root,heading,record));
  return {root,heading,hover:props=>handlers.pointermove({...event,...props}),cursor:()=>attrs.get("data-spatial-resize-cursor"),down:(props={})=>handlers.pointerdown({...event,...props}),rect:()=>style.cssText.split(' ').map(parseFloat)};
 }
 try{run(panel,fire,records);}finally{cleanup.forEach(stop=>stop());Object.assign(globalThis,previous);}
}

test('outward pulls at a bound fill only the free axis and reverse from pickup',()=>withResizePanels((panel,fire,records)=>{
 const top=panel(100,0,200,{maxHeight:'584px'}),beside=panel(400,200);
 top.down({clientX:200,clientY:5});
 fire('pointermove',{clientX:200,clientY:0});
 assert.deepEqual(top.rect(),[100,0,200,600]);
 assert.equal(top.root.style.maxHeight,'none');
 fire('pointermove',{clientX:200,clientY:15});
 assert.deepEqual(top.rect(),[100,10,200,150]);
 assert.equal(top.root.style.maxHeight,'');
 fire('keydown',{key:'Escape'});
 assert.deepEqual(top.rect(),[100,0,200,160]);
 assert.equal(records.length,0);
 const below=panel(150,450);
 top.down({clientX:200,clientY:4});
 fire('pointermove',{clientX:200,clientY:0});
 fire('keydown',{key:'Enter'});
 assert.deepEqual(top.rect(),[100,0,200,450]);
 assert.deepEqual(below.rect(),[150,450,200,160]);
 assert.equal(records.length,1);
 beside.down({clientX:599,clientY:280});
 fire('pointermove',{clientX:799,clientY:280});
 assert.deepEqual(beside.rect(),[300,200,500,160]);
 fire('pointercancel');
 assert.deepEqual(beside.rect(),[400,200,200,160]);
}));

test('shared resize keeps outer edges fixed and clamps the whole junction on each axis',()=>withResizePanels((panel,fire,records)=>{
  const a=panel(100,50),b=panel(300,50,200,{minWidth:'150px'}),c=panel(100,210,200,{minHeight:'140px'}),d=panel(300,210);
  const rects=()=>[a,b,c,d].map(w=>w.rect()),before=rects();
  a.down({clientX:298,clientY:120});
  assert.equal(getSpatialValueDrag(),undefined);fire('keydown',{key:'Shift'});
  const slider=getSpatialValueDrag();
  assert.deepEqual(slider.adapter.bounds(),{min:1,max:250});
  slider.adapter.input(300);
  assert.deepEqual(rects().slice(0,2),[[100,50,250,160],[350,50,150,160]]);
  slider.finish(true);assert.deepEqual(rects(),before);assert.equal(getSpatialValueDrag(),undefined);
  const junction={clientX:298,clientY:208};
  a.hover(junction);assert.equal(a.cursor(),'group-4');
  fire('keydown',{key:'Shift',shiftKey:true});assert.equal(a.cursor(),'nwse');
  fire('keyup',{key:'Shift',shiftKey:false});assert.equal(a.cursor(),'group-4');
  a.down({...junction,shiftKey:true});fire('keyup',{key:'Shift',shiftKey:false});
  fire('pointermove',{clientX:318,clientY:218});
  assert.deepEqual(rects(),[[100,50,220,170],[320,50,180,170],[100,220,220,150],[320,220,180,150]]);
  fire('pointercancel');assert.deepEqual(rects(),before);
  a.down();fire('pointermove',{clientX:385,clientY:295});
  assert.deepEqual(rects(),[[100,50,250,180],[350,50,150,180],[100,230,250,140],[350,230,150,140]]);
  fire('keydown',{key:'Escape'});assert.deepEqual(rects(),before);assert.equal(records.length,0);
  d.down({clientX:315,clientY:225});fire('pointermove',{clientX:295,clientY:215});
  assert.deepEqual(rects(),[[100,50,180,150],[280,50,220,150],[100,200,180,170],[280,200,220,170]]);
  fire('pointercancel');assert.deepEqual(rects(),before);
  a.down({clientX:298,clientY:120});fire('pointermove',{clientX:318,clientY:130});
  assert.deepEqual(rects(),[[100,50,220,160],[320,50,180,160],before[2],before[3]]);
  fire('pointercancel');
  c.root.hidden=d.root.hidden=true;
  b.down({clientX:302,clientY:52,shiftKey:true});fire('pointermove',{clientX:312,clientY:62});
  assert.deepEqual([a.rect(),b.rect()],[[100,60,210,150],[310,60,190,150]]);
  fire('pointercancel');
  const span=panel(100,210,400);
  span.down({clientX:300,clientY:212,shiftKey:true});fire('pointermove',{clientX:320,clientY:222});
  assert.deepEqual([a.rect(),b.rect(),span.rect()],[[100,50,220,170],[320,50,180,170],[100,220,400,150]]);
  fire('pointercancel');
  a.down();fire('pointermove',{clientX:305,clientY:205});
  assert.deepEqual([a.rect(),b.rect(),span.rect()],[[100,50,220,170],[320,50,180,170],[100,220,400,150]]);
  fire('pointercancel');
  a.down({clientX:200,clientY:209});fire('pointermove',{clientX:250,clientY:199});
  fire('keydown',{key:'Enter'});
  assert.deepEqual([a.rect(),b.rect(),span.rect()],[[100,50,200,150],[300,50,200,150],[100,200,400,170]]);
  assert.equal(records.length,3);
}));

test('window pulse fades continuously and preserves preview phase when retuned',async()=>{
 const {pulseWindow,validWindowPulse}=await import('../src/properties/windowPulse.ts');
 let frames,cancelled=false;
 const surface={animate(keys,timing){
  frames=keys;
  assert.equal(timing.duration,1000);
  assert.equal(timing.iterations,Infinity);
  assert.equal(timing.easing,'linear');
  return {effect:{getKeyframes:()=>frames,setKeyframes:keys=>{frames=keys;}},
   updatePlaybackRate(n){this.playbackRate=n;},cancel(){cancelled=true;}};
 }};
 const pulse=pulseWindow(surface);
 assert.deepEqual(frames,[{opacity:1},{opacity:.4},{opacity:1}]);
 assert.equal(pulse.playbackRate,1.25);
 assert.equal(pulseWindow(surface,{strength:200,speed:.5},pulse),pulse);
 assert.deepEqual(frames,[{opacity:1},{opacity:.2},{opacity:1}]);
 assert.equal(pulse.playbackRate,.5);
 assert.equal(pulseWindow(surface,{strength:0,speed:1},pulse),undefined);
 assert.equal(cancelled,true);
 assert.equal(validWindowPulse({strength:40,speed:0}),false);
});

test('Ctrl over a bar or edge locks the operation before sweeping across other windows',()=>withResizePanels((panel,fire,records)=>{
 const a=panel(50,100),b=panel(400,100),neighbor=panel(400,260);
 const attrs=new Map();
 globalThis.document={documentElement:{setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)},elementFromPoint:x=>x>400?b.root:null};
 const ctrl=()=>{
  selectionLatch.press('Control');
  fire('keydown',{key:'Control'});
  selectionLatch.release('Control');
  assert.equal(selectionLatch.control,false,'window Ctrl must not latch world selection');
 };
 function sweep(target,y){
  a.hover({target,clientX:140,clientY:y});ctrl();
  const cursor=target===a.heading?'move':'ns';
  assert.equal(attrs.get('data-window-selecting'),cursor);
  assert.equal(a.root.getAttribute('data-window-selected'),'');
  fire('pointermove',{clientX:320,clientY:150,ctrlKey:true});
  assert.equal(windowSelectionActive(),true,'crossing exposed canvas retains window ownership');
  fire('pointermove',{clientX:450,clientY:180});
  assert.equal(attrs.get('data-window-selecting'),cursor);
  ctrl();
  assert.equal(attrs.has('data-window-selecting'),false);
  assert.equal(b.root.getAttribute('data-window-selected'),'');
  fire('pointermove',{clientX:470,clientY:170});
 }
 sweep(a.heading,126);
 const move=getSpatialValueDrag();
 assert.equal(move.adapter.actual(),50);
 move.adapter.input(70);move.selectAxis('y');move.adapter.input(90);
 assert.deepEqual(a.rect(),[70,90,200,160]);assert.deepEqual(b.rect(),[420,90,200,160]);
 move.finish(true);
 assert.equal(windowSelectionActive(),false);
 sweep(a.root,101);
 const resize=getSpatialValueDrag();
 assert.equal(resize.adapter.actual(),160);resize.adapter.input(180);
 assert.deepEqual(a.rect(),[50,90,200,180]);
 assert.deepEqual(b.rect(),[400,90,200,170]);
 assert.deepEqual(neighbor.rect(),[400,260,200,160]);
 resize.adapter.input(200);
 assert.deepEqual(a.rect(),[50,80,200,200]);assert.deepEqual(b.rect(),[400,80,200,180]);
 getSpatialValueDrag().finish(false);
 assert.equal(records.length,2);assert.equal(b.root.getAttribute('data-window-selected'),null);
 assert.equal(windowSelectionActive(),false);
 a.hover({target:a.heading,clientX:130,clientY:126});ctrl();
 fire('keydown',{key:'Escape'});
 assert.equal(attrs.has('data-window-selecting'),false);
 assert.equal(windowSelectionActive(),false);
}));

test('Ctrl side and corner sweeps retain the grabbed axes and cancel together',()=>withResizePanels((panel,fire,records)=>{
 const a=panel(80,100),b=panel(430,100);
 globalThis.document={documentElement:{setAttribute(){},removeAttribute(){}},elementFromPoint:()=>b.root};
 for(const y of [170,259]){
  a.hover({target:a.root,clientX:279,clientY:y});fire('keydown',{key:'Control'});
  fire('pointermove',{clientX:450,clientY:180});fire('keydown',{key:'Control'});
  fire('pointermove',{clientX:460,clientY:190});
  const vertical=y===259,slider=getSpatialValueDrag();
  assert.equal(slider.adapter.actual(),200);
  slider.adapter.input(220);
  assert.equal(slider.selectAxis('y'),vertical);
  if(vertical)slider.adapter.input(180);
  assert.deepEqual(a.rect(),[70,vertical?90:100,220,vertical?180:160]);
  assert.deepEqual(b.rect(),[420,vertical?90:100,220,vertical?180:160]);
  slider.finish(true);
  assert.deepEqual(a.rect(),[80,100,200,160]);assert.deepEqual(b.rect(),[430,100,200,160]);
  assert.equal(records.length,0);
 }
}));

test('window bursts share a frame, commit the last sample and discard cancelled geometry',()=>withResizePanels((panel,fire,records)=>{
 const frames=new Map(),saved={requestAnimationFrame:globalThis.requestAnimationFrame,cancelAnimationFrame:globalThis.cancelAnimationFrame};
 let sequence=0;
 globalThis.requestAnimationFrame=fn=>{frames.set(sequence,fn);return sequence++;};
 globalThis.cancelAnimationFrame=id=>frames.delete(id);
 try{
  const a=panel(100,50),b=panel(300,50),c=panel(100,210),d=panel(300,210);
  const junction={clientX:298,clientY:208};
  const burst=()=>{for(let i=1;i<=100;i++)fire('pointermove',{clientX:298+i/5,clientY:208+i/10});};
  a.down(junction);burst();
  assert.equal(frames.size,1);assert.equal(sequence,1);
  assert.deepEqual(a.rect(),[100,50,200,160]);
  const paint=frames.get(0);frames.clear();paint();
  assert.deepEqual([a,b,c,d].map(p=>p.rect().slice(0,2)),[[120,60],[320,60],[120,220],[320,220]]);
  fire('pointermove',{clientX:338,clientY:248});fire('keydown',{key:'Escape'});
  assert.equal(frames.size,0);assert.equal(records.length,0);
  assert.deepEqual(a.rect(),[100,50,200,160]);
  a.down({...junction,shiftKey:true});burst();
  assert.equal(frames.size,1);
  fire('keydown',{key:'Enter'});
  assert.equal(frames.size,0);assert.equal(records.length,4);
  assert.deepEqual(a.rect(),[100,50,220,170]);assert.deepEqual(d.rect(),[320,220,180,150]);
 }finally{Object.assign(globalThis,saved);}
}));

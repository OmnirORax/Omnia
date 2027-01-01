import test from 'node:test';
import assert from 'node:assert/strict';
import {getSpatialValueDrag} from '../src/ui/spatialValueDrag.ts';
import {windowDrag,windowPickup} from '../src/ui/windowDrag.ts';

test('shared window drag moves from blank title space, clamps and restores on cancellation',()=>{
 const previous={window:globalThis.window,document:globalThis.document,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element {closest(){return null;}}
 const attrs=new Set();globalThis.document={documentElement:{setAttribute:name=>attrs.add(name),removeAttribute:name=>attrs.delete(name)}};
 const listeners=new Map();const fire=(type,event={})=>{for(const fn of [...(listeners.get(type)??[])])fn({button:0,preventDefault(){},stopImmediatePropagation(){},...event});};
 Object.assign(globalThis,{window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}},Element,innerWidth:800,innerHeight:600});
 try{
  const root={isConnected:true,style:{cssText:'original',left:'',top:'',right:'auto'},getBoundingClientRect:()=>({left:100,top:80})},heading={style:{},setPointerCapture:id=>{assert.equal(id,1);}};let committed;
  windowDrag(root,heading,before=>{committed=before;});
  const press={button:0,target:new Element(),pointerId:1,clientX:150,clientY:90,preventDefault(){}};
  heading.onpointerdown(press);assert.equal(attrs.has('data-window-repositioning'),true);fire('pointermove',{clientX:250,clientY:140});assert.equal(root.style.left,'200px');assert.equal(root.style.top,'130px');root.style.cssText='moved';fire('pointerup');fire('pointerdown');assert.equal(committed,'original');assert.equal(attrs.has('data-window-repositioning'),false);
  heading.onpointerdown(press);fire('pointermove',{clientX:9999,clientY:-999});assert.equal(root.style.left,'760px');assert.equal(root.style.top,'0px');fire('pointercancel');assert.equal(root.style.cssText,'moved');assert.equal(attrs.has('data-window-repositioning'),false);
 }finally{Object.assign(globalThis,previous);}
});

test('dial move handle translates its relative surface at the displayed scale and releases bindings',()=>{
 const previous={window:globalThis.window,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element{closest(){return this;}}
 const listeners=new Map();const fire=(type,event={})=>{for(const fn of [...(listeners.get(type)??[])])fn({button:0,preventDefault(){},stopImmediatePropagation(){},...event});};
 Object.assign(globalThis,{window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}},Element,innerWidth:800,innerHeight:600});
 try{
  const root={isConnected:true,style:{cssText:'baseline',translate:'10px 20px'},getBoundingClientRect:()=>({left:100,top:80})},handle=new Element();
  Object.assign(handle,{style:{},setPointerCapture(){}});
  const dispose=windowDrag(root,handle,undefined,{translateScale:()=>2});
  handle.onpointerdown({button:0,target:handle,pointerId:1,clientX:100,clientY:100,preventDefault(){},stopPropagation(){}});
  fire('pointermove',{clientX:140,clientY:120});assert.equal(root.style.translate,'30px 30px');
  fire('pointercancel');assert.equal(root.style.cssText,'baseline');
  dispose();assert.equal(handle.onpointerdown,null);
 }finally{Object.assign(globalThis,previous);}
});

test('drag clamps against the visible viewport rather than a larger layout viewport',()=>{
 const previous={window:globalThis.window,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight,visualViewport:globalThis.visualViewport};
 class Element{closest(){return null;}}
 const listeners=new Map();const fire=(type,event={})=>{for(const fn of [...(listeners.get(type)??[])])fn({button:0,preventDefault(){},stopImmediatePropagation(){},...event});};
 Object.assign(globalThis,{window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}},Element,innerWidth:1200,innerHeight:800,visualViewport:{offsetLeft:100,offsetTop:50,width:600,height:400}});
 try{const root={isConnected:true,style:{cssText:''},getBoundingClientRect:()=>({left:140,top:80})},heading={style:{},setPointerCapture(){}};windowDrag(root,heading);heading.onpointerdown({button:0,target:new Element(),pointerId:1,clientX:150,clientY:90,preventDefault(){}});fire('pointermove',{clientX:9999,clientY:9999});assert.equal(root.style.left,'660px');assert.equal(root.style.top,'420px');}finally{Object.assign(globalThis,previous);}
});

test('picked-up window exposes the selected axis bounds and commits both axes together',()=>{
 const previous={window:globalThis.window,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element{closest(){return null;}}
 const listeners=new Map();const fire=(type,event={})=>{for(const fn of [...(listeners.get(type)??[])])fn({button:0,preventDefault(){},stopImmediatePropagation(){},...event});};
 Object.assign(globalThis,{window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}},Element,innerWidth:800,innerHeight:600});
 try{
  const root={isConnected:true,style:{cssText:'baseline'},getBoundingClientRect:()=>({left:100,top:80,width:40,height:30})},heading={style:{}},records=[];
  const dispose=windowDrag(root,heading,before=>records.push(before));
  const pickup=()=>heading.onpointerdown({button:0,target:new Element(),clientX:150,clientY:100,preventDefault(){}});
  pickup();fire('pointerup');fire('pointermove',{clientX:200,clientY:140});
  assert.equal(getSpatialValueDrag(),undefined);fire('keydown',{key:'Shift'});
  const owner=getSpatialValueDrag(),adapter=owner.adapter;
  assert.equal(adapter.actual(),150);assert.deepEqual(adapter.bounds(),{min:0,max:760});
  owner.beginAdjustment();adapter.subdivide(380);assert.equal(root.style.left,'380px');assert.equal(root.style.top,'120px');
  assert.equal(owner.selectAxis('y'),true);assert.deepEqual(adapter.bounds(),{min:0,max:570});
  adapter.increment(10000);assert.equal(root.style.top,'570px');assert.equal(root.style.left,'380px');
  fire('pointermove',{clientX:0,clientY:0});assert.equal(root.style.top,'570px','position is retained while adjusting');
  adapter.input(0);assert.equal(root.style.top,'0px');
  root.style.cssText='changed';fire('keyup',{key:'Shift',shiftKey:true});assert.equal(getSpatialValueDrag(),owner);fire('keyup',{key:'Shift'});assert.deepEqual(records,['baseline']);assert.equal(getSpatialValueDrag(),undefined);
  pickup();fire('keydown',{key:'Shift'});getSpatialValueDrag().adapter.input(10000);getSpatialValueDrag().finish(true);fire('keyup',{key:'Shift'});assert.equal(root.style.cssText,'changed');assert.deepEqual(records,['baseline']);
  dispose();
 }finally{getSpatialValueDrag()?.finish(true);Object.assign(globalThis,previous);}
});

test('Ctrl sweep includes crossed windows once and picks up at the last pointer location',()=>{
 const previous={window:globalThis.window,document:globalThis.document,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 const listeners=new Map(),cleanup=[],records=[];
 class Element{
  attrs=new Set();isConnected=true;
  constructor(x=0){this.style={left:x+'px',top:'20px',get cssText(){return this.left+' '+this.top;},set cssText(s){[this.left,this.top]=s.split(' ');}};}
  closest(){return null;}
  getClientRects(){return [this.getBoundingClientRect()];}
  getBoundingClientRect(){return {left:parseFloat(this.style.left),top:parseFloat(this.style.top),width:100,height:90};}
  setAttribute(k){this.attrs.add(k);}
  removeAttribute(k){this.attrs.delete(k);}
 }
 const fire=(type,props={})=>{
  let stopped=false;
  for(const fn of [...listeners.get(type)??[]]){
   fn({button:0,clientX:40,clientY:40,preventDefault(){},stopImmediatePropagation(){stopped=true;},...props});
   if(stopped)break;
  }
 };
 const a=new Element(20),b=new Element(200),c=new Element(400),d=new Element(600);
 const html=new Element(),selected='data-window-selected';
 Object.assign(globalThis,{Element,innerWidth:800,innerHeight:600,document:{documentElement:html,elementFromPoint:x=>x>=400?c:x>=200?b:a},
  window:{addEventListener(k,f){if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(f);},removeEventListener(k,f){listeners.get(k)?.delete(f);}}});
 try{
  for(const root of [a,b,c,d])cleanup.push(windowDrag(root,{style:{}},before=>records.push(before)));
  const control=new Element();control.parentElement=a;control.closest=()=>control;a.contains=n=>n===control;
  fire('pointerdown',{target:control,ctrlKey:true});assert(!a.attrs.has(selected));
  const select=()=>{
   fire('pointerdown',{target:a,ctrlKey:true});fire('pointerup');fire('keyup',{key:'Control'});
   for(const clientX of [210,420,210])fire('pointermove',{clientX});
   assert.deepEqual([a,b,c,d].map(w=>w.attrs.has(selected)),[true,true,true,false]);
  };
  select();fire('keydown',{key:'Escape'});assert(!b.attrs.has(selected));
  select();fire('keydown',{key:'Control'});fire('pointermove',{clientX:240,clientY:60});
  assert.deepEqual([a,b,c,d].map(w=>w.style.cssText),['50px 40px','230px 40px','430px 40px','600px 20px']);
  fire('keydown',{key:'Escape'});assert.equal(c.style.cssText,'400px 20px');assert.deepEqual(records,[]);
  select();fire('keydown',{key:'Control'});fire('pointermove',{clientX:240});fire('pointerdown');
  assert.deepEqual(records,['20px 20px','200px 20px','400px 20px']);
  assert([a,b,c].every(w=>!w.attrs.has(selected)));
  select();fire('keydown',{key:'s'});assert(a.attrs.has(selected));assert.equal(records.length,3);
  fire('blur');assert(!a.attrs.has(selected));
  b.style.top='130px';
  const pair=()=>{
   fire('pointerdown',{target:a,ctrlKey:true});fire('pointerup');fire('keyup',{key:'Control'});
   fire('keydown',{key:'s'});assert(a.attrs.has(selected));
   fire('pointermove',{clientX:210});
  };
  pair();fire('keydown',{key:'s',ctrlKey:true});assert(b.attrs.has(selected));
  fire('keydown',{key:'s'});
  assert.deepEqual([a.style.cssText,b.style.cssText],['230px 130px','50px 20px']);
  assert.deepEqual(records.slice(3),['50px 20px','230px 130px']);
  assert(!a.attrs.has(selected)&&!b.attrs.has(selected));
  pair();fire('keydown',{key:'Control'});fire('pointermove',{clientX:260,clientY:100});
  fire('keydown',{key:'s'});
  assert.deepEqual([a.style.cssText,b.style.cssText],['50px 20px','230px 130px']);
  assert.deepEqual(records.slice(5),['230px 130px','50px 20px']);
  assert(!a.attrs.has(selected)&&!b.attrs.has(selected));
  assert.equal(listeners.get('keydown').size,4);

 }finally{cleanup.forEach(fn=>fn());Object.assign(globalThis,previous);}
});

test('position slider intersects the available travel of every picked-up window',()=>{
 const previous={window:globalThis.window,document:globalThis.document,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight,getComputedStyle:globalThis.getComputedStyle};
 const panel=(left,top,width,height)=>({style:{cssText:''},isConnected:true,contains:()=>false,getBoundingClientRect:()=>({left,top,width,height})});
 const a=panel(100,50,100,100),b=panel(300,200,150,90),wall=panel(510,220,10,10);
 const windows=[a,b,wall,panel(0,70,30,10),panel(250,160,50,40)];
 Object.assign(globalThis,{innerWidth:800,innerHeight:600,window:{addEventListener(){},removeEventListener(){}},document:{querySelectorAll:()=>windows},getComputedStyle:()=>({})});
 const dispose=windowDrag(a,{style:{}});
 try{
  windowPickup(a)({button:0,shiftKey:true,clientX:130,clientY:100,preventDefault(){}},[{root:b,box:b.getBoundingClientRect(),before:'',record(){}}]);
  const slider=getSpatialValueDrag();
  assert.deepEqual(slider.adapter.bounds(),{min:30,max:160});
  slider.beginAdjustment();slider.adapter.input(800);
  assert.deepEqual([a.style.left,b.style.left],['160px','360px']);
  slider.finish(true);
 }finally{dispose();Object.assign(globalThis,previous);}
});

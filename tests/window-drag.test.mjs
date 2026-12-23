import test from 'node:test';
import assert from 'node:assert/strict';
import {windowDrag} from '../src/ui/windowDrag.ts';

test('shared window drag moves from blank title space, clamps and restores on cancellation',()=>{
 const previous={window:globalThis.window,Element:globalThis.Element,innerWidth:globalThis.innerWidth,innerHeight:globalThis.innerHeight};
 class Element {closest(){return null;}}
 const listeners=new Map();const fire=(type,event={})=>{for(const fn of [...(listeners.get(type)??[])])fn({button:0,preventDefault(){},stopImmediatePropagation(){},...event});};
 Object.assign(globalThis,{window:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,new Set());listeners.get(type).add(fn);},removeEventListener(type,fn){listeners.get(type)?.delete(fn);}},Element,innerWidth:800,innerHeight:600});
 try{
  const root={isConnected:true,style:{cssText:'original',left:'',top:'',right:'auto'},getBoundingClientRect:()=>({left:100,top:80})},heading={style:{},setPointerCapture:id=>{assert.equal(id,1);}};let committed;
  windowDrag(root,heading,before=>{committed=before;});
  const press={button:0,target:new Element(),pointerId:1,clientX:150,clientY:90,preventDefault(){}};
  heading.onpointerdown(press);fire('pointermove',{clientX:250,clientY:140});assert.equal(root.style.left,'200px');assert.equal(root.style.top,'130px');root.style.cssText='moved';fire('pointerup');fire('pointerdown');assert.equal(committed,'original');
  heading.onpointerdown(press);fire('pointermove',{clientX:9999,clientY:-999});assert.equal(root.style.left,'760px');assert.equal(root.style.top,'0px');fire('pointercancel');assert.equal(root.style.cssText,'moved');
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

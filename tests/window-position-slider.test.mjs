import test from 'node:test';
import assert from 'node:assert/strict';
import {installValueDrag,registerValueDrag,sliderMetric} from '../src/ui/valueDrag.ts';
import {windowDrag} from '../src/ui/windowDrag.ts';
import {getSpatialValueDrag} from '../src/ui/spatialValueDrag.ts';

test('picked-up window routes backdrop bounds, fraction setup and arithmetic through the shared slider',()=>{
 const keys=['window','document','Element','Node','HTMLInputElement','innerWidth','innerHeight'],saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
 const handlers=new Map(),doc=new EventTarget();
 class Element{
  isConnected=true;dataset={};children=[];style={cssText:'baseline',cursor:'',setProperty(name,value){this[name]=value;},getPropertyPriority(){return '';}};
  closest(){return null;}contains(other){return other===this||this.children.includes(other);}hasPointerCapture(){return false;}
  getBoundingClientRect(){return {left:100,top:80,right:250,width:150,height:80};}
  append(child){this.children.push(child);child.isConnected=true;}remove(){this.isConnected=false;}
 }
 const backdrop=new Element(),heading=new Element(),root=new Element(),records=[];
 Object.assign(doc,{hidden:false,body:new Element(),documentElement:{classList:{add(){},remove(){}}},elementFromPoint:()=>backdrop,createElement:()=>new Element()});
 Object.assign(globalThis,{document:doc,Element,Node:Element,HTMLInputElement:class extends Element{},innerWidth:800,innerHeight:600,window:{addEventListener(type,fn){const list=handlers.get(type)??[];list.push(fn);handlers.set(type,list);},removeEventListener(type,fn){handlers.set(type,(handlers.get(type)??[]).filter(f=>f!==fn));}}});
 const send=(type,extra={})=>{const e={type,target:backdrop,pointerId:1,pointerType:'mouse',button:0,buttons:1,clientX:150,clientY:100,preventDefault(){},stopImmediatePropagation(){this.stopped=true;},...extra};for(const fn of handlers.get(type)??[]){fn(e);if(e.stopped)break;}if(!e.stopped&&type==='pointerdown'&&e.target===heading)heading.onpointerdown?.(e);return e;};
 try{
  installValueDrag();const dispose=windowDrag(root,heading,before=>records.push(before));
  const key=(key,extra={})=>send('keydown',{key,...extra});
  const click=button=>{send('pointerdown',{button,buttons:button===2?2:button===3?8:button===4?16:1});send('pointerup',{button,buttons:0});};
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});
  assert.ok(getSpatialValueDrag());click(4);assert.equal(root.style.left,'650px');
  key('ArrowUp');click(3);assert.equal(root.style.top,'0px');assert.equal(root.style.left,'650px');
  key('e',{shiftKey:true});key('4');click(0);key('2');
  assert.equal(root.style.top,'260px');assert.ok(getSpatialValueDrag(),'grid clicks do not place the window');
  click(2);assert.equal(Number.parseFloat(root.style.top),390);
  click(0);assert.equal(Number.parseFloat(root.style.top),260);
  key('w');click(2);assert.equal(Number.parseFloat(root.style.top),520,'W selects multiplication');
  key('q');click(0);assert.equal(Number.parseFloat(root.style.top),390,'Q selects grid increment');
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});assert.equal(Number.parseFloat(root.style.top),260,'left on the title steps the active grid');assert.ok(getSpatialValueDrag());
  key('ArrowDown');key('ArrowUp');assert.equal(Number.parseFloat(root.style.top),260);key('ArrowLeft');key('ArrowRight');assert.equal(root.style.left,'650px');click(3);assert.equal(root.style.left,'0px');assert.equal(root.style.top,'260px');
  root.style.cssText='changed';key('Enter');assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(records,['baseline']);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});click(4);key('Escape');assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(records,['baseline']);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});key('ArrowUp');send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});assert.ok(getSpatialValueDrag(),'clicking the title adjusts without placing');key('Enter');assert.equal(getSpatialValueDrag(),undefined);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});
  send('pointermove',{clientX:180,clientY:120,buttons:0});root.style.cssText='moved';
  send('pointerout',{relatedTarget:backdrop,buttons:0});assert.ok(getSpatialValueDrag());
  send('pointerout',{relatedTarget:null,buttons:0});assert.equal(getSpatialValueDrag(),undefined);
  const placed=root.style.left;send('pointermove',{clientX:300,buttons:0});assert.equal(root.style.left,placed);assert.deepEqual(records,['baseline','changed']);
  dispose();
  // Ordinary numeric fields use the same persistent fractional steps.
  const field=new Element();let value=32;doc.elementFromPoint=()=>field;
  field.closest=selector=>selector==='[data-value-drag]'?field:null;
  const release=registerValueDrag(field,{read:()=>({value,min:0,max:100,step:1}),actual:()=>value,bounds:()=>({min:0,max:100}),subdivide:n=>{value=n;return true;},input:n=>{value=n;},commit:n=>{value=n;},cancel:()=>{}});
  send('pointermove',{target:field});key('e',{shiftKey:true});key('6');send('pointerdown',{target:field});send('pointerup',{target:field,buttons:0});key('2');
  assert.ok(Math.abs(value-100/3)<1e-8);
  const fieldClick=button=>{send('pointerdown',{target:field,button,buttons:button===2?2:1});send('pointerup',{target:field,button,buttons:0});};
  fieldClick(2);assert.equal(value,50);fieldClick(0);assert.ok(Math.abs(value-100/3)<1e-8);fieldClick(0);assert.ok(Math.abs(value-100/6)<1e-8);
  key('ArrowRight');assert.ok(Math.abs(value-100/3)<1e-8);
  assert.equal(sliderMetric(field,value,0,100).text,'2/6');
  key('e');key('6');fieldClick(0);assert.ok(Math.abs(value-100/3)<1e-8,'setup does not move the value');key('3');assert.ok(Math.abs(value-100/6)<1e-8);fieldClick(0);assert.ok(Math.abs(value-100/9)<1e-8);fieldClick(2);assert.ok(Math.abs(value-100/6)<1e-8);
  key('e',{ctrlKey:true});key('2');fieldClick(0);key('1');assert.ok(Math.abs(value-125/9)<1e-8,'Ctrl E uses last two distinct values');
  key('e',{shiftKey:true});key('6');key('0');fieldClick(0);key('2');key('2');assert.ok(Math.abs(value-110/3)<1e-8);assert.equal(sliderMetric(field,value,0,100).text,'22/60');
  key('r');assert.ok(Math.abs(value-190/3)<1e-8,'R reflects without another click');
  const other=new Element();assert.equal(sliderMetric(other,50,20,80),undefined);key('a');assert.equal(sliderMetric(other,50,20,80).text,'1/2');key('a');assert.equal(sliderMetric(other,50,20,80),undefined);
  release();
 }finally{getSpatialValueDrag()?.finish(true);for(const [key,value] of Object.entries(saved)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});

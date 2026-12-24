import test from 'node:test';
import assert from 'node:assert/strict';
import {installValueDrag,registerValueDrag} from '../src/ui/valueDrag.ts';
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
  const key=key=>send('keydown',{key});
  const click=button=>{send('pointerdown',{button,buttons:button===2?2:button===3?8:button===4?16:1});send('pointerup',{button,buttons:0});};
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});
  assert.ok(getSpatialValueDrag());click(4);assert.equal(root.style.left,'650px');
  key('ArrowUp');click(3);assert.equal(root.style.top,'0px');assert.equal(root.style.left,'650px');
  key('x');key('2');click(0);key('4');click(0);
  assert.equal(root.style.top,'260px');assert.ok(getSpatialValueDrag(),'grid clicks do not place the window');
  click(2);assert.equal(Number.parseFloat(root.style.top),390);
  click(0);assert.equal(Number.parseFloat(root.style.top),260);
  send('keydown',{key:'Control',ctrlKey:true});send('keyup',{key:'Control'});send('keydown',{key:'Control',ctrlKey:true});send('keyup',{key:'Control'});click(2);assert.equal(Number.parseFloat(root.style.top),520,'Ctrl always selects multiplication');
  send('keydown',{key:'Alt',altKey:true});send('keyup',{key:'Alt'});click(0);assert.equal(Number.parseFloat(root.style.top),390,'Alt selects grid increment');
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});assert.equal(Number.parseFloat(root.style.top),260,'left on the title steps the active grid');assert.ok(getSpatialValueDrag());
  key('ArrowDown');key('ArrowUp');assert.equal(Number.parseFloat(root.style.top),260);key('ArrowLeft');key('ArrowRight');assert.equal(root.style.left,'650px');click(3);assert.equal(root.style.left,'0px');assert.equal(root.style.top,'260px');
  root.style.cssText='changed';key('Enter');assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(records,['baseline']);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});click(4);key('Escape');assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(records,['baseline']);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});key('ArrowUp');send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});assert.ok(getSpatialValueDrag(),'clicking the title adjusts without placing');key('Enter');assert.equal(getSpatialValueDrag(),undefined);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});
  send('pointermove',{clientX:180,clientY:120,buttons:0});root.style.cssText='moved';
  send('pointerout',{relatedTarget:backdrop,buttons:0});assert.ok(getSpatialValueDrag());
  send('pointerout',{relatedTarget:null,buttons:0});assert.equal(getSpatialValueDrag(),undefined);
  const placed=root.style.left;send('pointermove',{clientX:300,buttons:0});assert.equal(root.style.left,placed);assert.deepEqual(records,['baseline','baseline']);
  dispose();
  // Ordinary numeric fields use the same persistent fractional steps.
  const field=new Element();let value=32;doc.elementFromPoint=()=>field;
  field.closest=selector=>selector==='[data-value-drag]'?field:null;
  const release=registerValueDrag(field,{read:()=>({value,min:0,max:100,step:1}),actual:()=>value,bounds:()=>({min:0,max:100}),subdivide:n=>{value=n;return true;},input:n=>{value=n;},commit:n=>{value=n;},cancel:()=>{}});
  send('pointermove',{target:field});key('x');key('2');send('pointerdown',{target:field});send('pointerup',{target:field,buttons:0});key('6');send('pointerdown',{target:field});send('pointerup',{target:field,buttons:0});
  assert.ok(Math.abs(value-100/3)<1e-8);
  const fieldClick=button=>{send('pointerdown',{target:field,button,buttons:button===2?2:1});send('pointerup',{target:field,button,buttons:0});};
  fieldClick(2);assert.equal(value,50);fieldClick(0);assert.ok(Math.abs(value-100/3)<1e-8);fieldClick(0);assert.ok(Math.abs(value-100/6)<1e-8);
  key('ArrowRight');assert.ok(Math.abs(value-100/3)<1e-8);release();
 }finally{getSpatialValueDrag()?.finish(true);for(const [key,value] of Object.entries(saved)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});

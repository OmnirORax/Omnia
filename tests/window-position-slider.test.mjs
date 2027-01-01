import {windowResize} from '../src/ui/windowResize.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {installValueDrag,registerValueDrag,sliderMetric} from '../src/ui/valueDrag.ts';
import {windowDrag} from '../src/ui/windowDrag.ts';
import {getSpatialValueDrag} from '../src/ui/spatialValueDrag.ts';

test('picked-up window routes backdrop bounds, fraction setup and arithmetic through the shared slider',()=>{
 const keys=['getComputedStyle','window','document','Element','Node','HTMLInputElement','innerWidth','innerHeight'],saved=Object.fromEntries(keys.map(key=>[key,globalThis[key]]));
 let hits=0;
 const handlers=new Map(),doc=new EventTarget();
 class Element{
  isConnected=true;dataset={};children=[];style={cssText:'baseline',cursor:'',setProperty(name,value){this[name]=value;},getPropertyPriority(){return '';}};
  closest(){return null;}contains(other){return other===this||this.children.includes(other);}hasPointerCapture(){return false;}
  getBoundingClientRect(){return {left:100,top:80,right:250,width:150,height:80};}
  append(child){this.children.push(child);child.isConnected=true;}remove(){this.isConnected=false;}
 }
 const backdrop=new Element(),heading=new Element(),root=new Element(),records=[];
 Object.assign(doc,{hidden:false,body:new Element(),documentElement:{classList:{add(){},remove(){}},setAttribute(){},removeAttribute(){}},elementFromPoint:()=>{hits++;return backdrop;},createElement:()=>new Element()});
 Object.assign(globalThis,{document:doc,Element,Node:Element,HTMLInputElement:class extends Element{},innerWidth:800,innerHeight:600,window:{addEventListener(type,fn){const list=handlers.get(type)??[];list.push(fn);handlers.set(type,list);},removeEventListener(type,fn){handlers.set(type,(handlers.get(type)??[]).filter(f=>f!==fn));}}});
 const send=(type,extra={})=>{const e={type,target:backdrop,pointerId:1,pointerType:'mouse',button:0,buttons:1,clientX:150,clientY:100,preventDefault(){},stopImmediatePropagation(){this.stopped=true;},...extra};for(const fn of handlers.get(type)??[]){fn(e);if(e.stopped)break;}if(!e.stopped&&type==='pointerdown'&&e.target===heading)heading.onpointerdown?.(e);return e;};
 try{
  installValueDrag();const dispose=windowDrag(root,heading,before=>records.push(before));
  const key=(key,extra={})=>{send('keydown',{key,...extra});send('keyup',{key,...extra});};
  send('pointerdown',{target:heading});
  const beforeMove=hits;
  send('pointermove',{clientX:190,clientY:120,buttons:1});
  assert.equal(hits,beforeMove,'free movement skips hit testing under the window');
  assert.equal(getSpatialValueDrag(),undefined);
  send('wheel',{deltaY:-1});assert.equal(root.style.left,'140px');
  send('keydown',{key:'Shift',shiftKey:true});
  assert.equal(getSpatialValueDrag().adapter.actual(),140);
  const beforeAdjust=hits;
  send('pointermove',{clientX:210,clientY:140,buttons:1});
  assert.equal(hits,beforeAdjust,'the position slider already owns the pointer');
  send('pointerup',{target:heading,buttons:0});
  assert.equal(root.style.left,'140px');assert.equal(root.style.top,'100px');
  send('wheel',{deltaY:-1});assert.equal(root.style.left,'650px');
  key('Escape',{shiftKey:true});assert.equal(getSpatialValueDrag(),undefined);send('keyup',{key:'Shift'});assert.deepEqual(records,[]);
  const click=button=>{send('pointerdown',{button,buttons:[1,4,2,8,16][button]});send('pointerup',{button,buttons:0});};
  send('pointerdown',{target:heading,shiftKey:true});send('pointerup',{target:heading,buttons:0});
  const wheel=deltaY=>send('wheel',{deltaY});
  assert.ok(getSpatialValueDrag());wheel(-1);assert.equal(root.style.left,'650px');
  key('ArrowUp');wheel(1);assert.equal(root.style.top,'0px');assert.equal(root.style.left,'650px');
  click(3);key('4');click(0);key('2');
  assert.equal(root.style.top,'260px');assert.ok(getSpatialValueDrag(),'grid clicks do not place the window');
  click(2);assert.equal(Number.parseFloat(root.style.top),390);
  click(0);assert.equal(Number.parseFloat(root.style.top),260);
  click(4);click(2);assert.equal(Number.parseFloat(root.style.top),520,'MB5 selects multiplication');
  click(4);click(1);assert.equal(Number.parseFloat(root.style.top),0,'MB3 reflects within the configured bounds');
  key('ArrowLeft');wheel(1);assert.equal(root.style.left,'0px');assert.equal(root.style.top,'0px');
  root.style.cssText='changed';key('Enter');assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(records,['baseline']);
  send('pointerdown',{target:heading,shiftKey:true});send('pointerup',{target:heading,buttons:0});click(3);click(3);key('Escape');assert.ok(getSpatialValueDrag(),'Escape first closes grid setup');key('Escape');assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(records,['baseline']);
  send('pointerdown',{target:heading,shiftKey:true});send('pointerup',{target:heading,buttons:0});key('ArrowUp');send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});assert.ok(getSpatialValueDrag(),'clicking the title adjusts without placing');key('Enter');assert.equal(getSpatialValueDrag(),undefined);
  send('pointerdown',{target:heading});send('pointerup',{target:heading,buttons:0});
  send('pointermove',{clientX:180,clientY:120,buttons:0});root.style.cssText='moved';
  send('pointerout',{relatedTarget:backdrop,buttons:0});assert.equal(getSpatialValueDrag(),undefined);
  send('pointerout',{relatedTarget:null,buttons:0});assert.equal(getSpatialValueDrag(),undefined);
  const placed=root.style.left;send('pointermove',{clientX:300,buttons:0});assert.equal(root.style.left,placed);assert.deepEqual(records,['baseline','changed']);
  // Actual wheel events use the nearest visible sibling intersecting the travel lane.
  const obstacle=(left,top,width,height)=>Object.assign(new Element(),{getBoundingClientRect:()=>({left,top,width,height})});
  globalThis.getComputedStyle=()=>({});
  doc.querySelectorAll=()=>[root,obstacle(0,90,60,10),obstacle(470,140,20,20),obstacle(300,160,10,10),obstacle(350,0,10,45),obstacle(390,360,10,10)];
  send('pointerdown',{target:heading,shiftKey:true});send('pointerup',{target:heading,buttons:0});
  wheel(1);assert.equal(root.style.left,'60px');
  wheel(-1);assert.equal(root.style.left,'320px');
  key('ArrowUp');wheel(1);assert.equal(root.style.top,'45px');
  wheel(-1);assert.equal(root.style.top,'280px');
  key('Escape');delete doc.querySelectorAll;
  // Ctrl on a title child locks movement, even when the sweep ends on another window.
  const peer=obstacle(400,80,150,80),caption=new Element(),eventsByType={};
  heading.parentElement=root;caption.parentElement=heading;heading.append(caption);
  for(const item of [root,peer])Object.assign(item,{getClientRects:()=>[1],setAttribute(){},removeAttribute(){},getAttribute:()=>null});
  root.addEventListener=(type,fn)=>eventsByType[type]=fn;
  const stopResize=windowResize(root,()=>{}),stopPeer=windowDrag(peer,new Element());
  doc.elementFromPoint=()=>peer;
  eventsByType.pointermove({target:caption,buttons:0,clientX:150,clientY:100});
  key('Control',{ctrlKey:true});
  send('pointermove',{target:peer,clientX:401,clientY:81,buttons:0});
  key('Control',{ctrlKey:true});
  assert.equal(getSpatialValueDrag()?.adapter.actual(),100);
  wheel(-1);assert.equal(root.style.left,'350px');assert.equal(peer.style.left,'650px');
  key('Escape');assert.equal(getSpatialValueDrag(),undefined);
  send('pointerdown',{target:caption,ctrlKey:true});send('pointerup',{target:caption,buttons:0});
  send('pointermove',{target:peer,clientX:440,clientY:120,buttons:0});key('Control',{ctrlKey:true});
  wheel(1);assert.equal(root.style.left,'0px');assert.equal(peer.style.left,'300px');key('Escape');
  stopResize();stopPeer();doc.elementFromPoint=()=>backdrop;
  dispose();
  // The same wheel and axis keys now operate on dimensions during resize.
  const frame=new Element(),events={},savedSizes=[];
  globalThis.getComputedStyle=()=>({minWidth:'40px',minHeight:'30px'});
  Object.assign(frame,{addEventListener:(type,fn)=>events[type]=fn,getAttribute:()=>null,setAttribute(){},removeAttribute(){}});
  const stop=windowResize(frame,before=>savedSizes.push(before));
  events.pointerdown({button:0,target:frame,clientX:249,clientY:159,preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(getSpatialValueDrag(),undefined);send('keydown',{key:'Shift',shiftKey:true});
  assert.equal(getSpatialValueDrag().adapter.read().value,150);
  wheel(-1);assert.equal(frame.style.width,'800px');
  key('ArrowUp',{shiftKey:true});wheel(1);assert.equal(frame.style.height,'30px');
  send('pointermove',{clientX:240,clientY:120});assert.equal(frame.style.width,'800px');
  frame.style.cssText='resized';send('keyup',{key:'Shift'});
  assert.equal(getSpatialValueDrag(),undefined);assert.deepEqual(savedSizes,['baseline']);
  stop();
  // Ordinary numeric fields use the same persistent fractional steps.
  const field=new Element();let value=32;doc.elementFromPoint=()=>field;
  field.closest=selector=>selector==='[data-value-drag]'?field:null;
  const release=registerValueDrag(field,{read:()=>({value,min:0,max:100,step:1}),actual:()=>value,bounds:()=>({min:0,max:100}),subdivide:n=>{value=n;return true;},input:n=>{value=n;},commit:n=>{value=n;},cancel:()=>{}});
  send('pointermove',{target:field});key('Control',{ctrlKey:true});key('Pause');key('6');send('pointerdown',{target:field});send('pointerup',{target:field,buttons:0});key('2');
  assert.ok(Math.abs(value-100/3)<1e-8);
  const fieldClick=button=>{send('pointerdown',{target:field,button,buttons:[1,4,2,8,16][button]});send('pointerup',{target:field,button,buttons:0});};
  // Both press orders, including compatibility events, suppress solo actions.
  for(const [first,second] of [[3,4],[4,3]]){
    const mask=first===3?8:16,other=second===3?8:16;
    send('pointerdown',{target:field,button:first,buttons:mask});
    send('mousedown',{target:field,button:first,buttons:mask});
    send('mousedown',{target:field,button:second,buttons:24});
    send('mouseup',{target:field,button:first,buttons:other});
    assert.equal(sliderMetric(field,value,0,100).text,'2/6');
    send('pointerup',{target:field,button:second,buttons:0});
    send('mouseup',{target:field,button:second,buttons:0});
    assert.equal(sliderMetric(field,value,0,100).text,'2/6','chord preserves grid instead of running MB4 or MB5');
  }
  fieldClick(2);assert.equal(value,50);fieldClick(0);assert.ok(Math.abs(value-100/3)<1e-8);fieldClick(0);assert.ok(Math.abs(value-100/6)<1e-8);
  key('ArrowRight');assert.ok(Math.abs(value-100/3)<1e-8);
  assert.equal(sliderMetric(field,value,0,100).text,'2/6');
  key('Control',{ctrlKey:true}); // Release the full-range reference.
  key('Shift',{shiftKey:true}); // Freeze the two latest values: 1/6 and 2/6.
  key('Pause');key('2');fieldClick(0);
  assert.equal(value,25,'confirming the division count applies the first step in the recent range');
  key('2');assert.ok(Math.abs(value-100/3)<1e-8);
  fieldClick(1);assert.ok(Math.abs(value-100/6)<1e-8,'MB3 reflects within the recent range');
  key('Shift',{shiftKey:true});key('Control',{ctrlKey:true});
  key('Pause');key('6');key('0');fieldClick(0);key('2');key('2');
  assert.ok(Math.abs(value-110/3)<1e-8);
  assert.equal(sliderMetric(field,value,0,100).text,'22/60');
  const other=new Element();assert.equal(sliderMetric(other,50,20,80),undefined);key('Insert');assert.equal(sliderMetric(other,50,20,80).text,'1/2');key('Insert');assert.equal(sliderMetric(other,50,20,80),undefined);
  // A fresh numeric owner uses the default multiplier and a frozen baseline.
  const locked=new Element();let n=10;doc.elementFromPoint=()=>locked;
  locked.closest=selector=>selector==='[data-value-drag]'?locked:null;
  const disposeLocked=registerValueDrag(locked,{read:()=>({value:n,min:0,max:100,step:1}),actual:()=>n,input:v=>{n=v;},commit:v=>{n=v;},cancel:()=>{}});
  send('pointermove',{target:locked});key('.');
  const lockedClick=button=>{send('pointerdown',{target:locked,button,buttons:[1,4,2,8,16][button]});send('pointerup',{target:locked,button,buttons:0});};
  lockedClick(4);lockedClick(2);assert.equal(n,20);
  lockedClick(2);assert.equal(n,30);
  lockedClick(0);assert.equal(n,25,'locked division subtracts half the frozen baseline');
  lockedClick(0);assert.equal(n,20);
  key('.');lockedClick(2);assert.equal(n,40);
  n=10;send('keydown',{key:'.'});lockedClick(2);send('keyup',{key:'.'});assert.equal(n,10);
  lockedClick(2);assert.equal(n,20);lockedClick(2);assert.equal(n,30);lockedClick(0);assert.equal(n,20);
  key('.');n=10;send('keydown',{key:'.'});lockedClick(0);send('keyup',{key:'.'});assert.equal(n,10);
  lockedClick(0);assert.equal(n,5);lockedClick(2);assert.equal(n,10);lockedClick(2);assert.equal(n,15);
  disposeLocked();
  const toggleGridView=(first=3,target=field)=>{const second=first===3?1:3,bit=first===3?8:4;send('pointerdown',{target:target,button:first,buttons:bit});send('mousedown',{target:target,button:second,buttons:12});send('mouseup',{target:target,button:first,buttons:12-bit});send('pointerup',{target:target,button:second,buttons:0});};
  // A quantized adapter must advance from its last applied grid index, not
  // repeatedly snap back to the same slightly rounded value.
  const rounded=new Element();let q=0;doc.elementFromPoint=()=>rounded;
  rounded.closest=selector=>selector==='[data-value-drag]'?rounded:null;
  const disposeRounded=registerValueDrag(rounded,{read:()=>({value:q,min:0,max:4}),actual:()=>q,bounds:()=>({min:0,max:4}),subdivide:v=>{q=v===0?0:v-.0003;return true;},input:v=>{q=v;},commit:()=>{q=Math.round(q*100)/100-.0004;},cancel:()=>{}});
  send('pointermove',{target:rounded});
  const roundedClick=button=>{send('pointerdown',{target:rounded,button,buttons:[1,4,2,8,16][button]});send('pointerup',{target:rounded,button,buttons:0});};
  roundedClick(3);roundedClick(3);key('4');roundedClick(0);assert.equal(q,0);roundedClick(2);assert.equal(q,.9996);
  roundedClick(2);assert.equal(q,1.9996);roundedClick(2);assert.equal(q,2.9996);
  roundedClick(0);assert.equal(q,1.9996);assert.equal(sliderMetric(rounded,q,0,4),undefined,'MB4 starts in numeric view');toggleGridView(3,rounded);assert.equal(sliderMetric(rounded,q,0,4).text,'2/4');
  q=0;roundedClick(3);key('6');roundedClick(0);roundedClick(2);assert.equal(sliderMetric(rounded,q,0,4),undefined,'new MB4 setup resets to numeric view');toggleGridView(3,rounded);assert.equal(sliderMetric(rounded,q,0,4).text,'1/6');
  roundedClick(2);assert.equal(sliderMetric(rounded,q,0,4).text,'2/6');
  roundedClick(0);assert.equal(sliderMetric(rounded,q,0,4).text,'1/6');
  disposeRounded();
  value=60;doc.elementFromPoint=()=>field;send('pointermove',{target:field});
  fieldClick(3);assert.equal(value,60,'first MB4 inherits the latest confirmed count without changing value');fieldClick(0);assert.equal(value,50,'inherited six-part grid steps immediately');fieldClick(2);assert.equal(value,60);fieldClick(2);assert.equal(value,70);assert.equal(sliderMetric(field,value,0,100),undefined);toggleGridView();assert.equal(sliderMetric(field,value,0,100).text,'7/6');
  value=60;doc.elementFromPoint=()=>field;send('pointermove',{target:field});
  fieldClick(3);key('3');fieldClick(0);assert.equal(value,60);fieldClick(2);assert.equal(value,80);fieldClick(0);assert.equal(value,60);fieldClick(0);assert.equal(value,40);

  assert.equal(sliderMetric(field,value,0,100),undefined);assert.equal(value,40);
  toggleGridView();assert.equal(sliderMetric(field,value,0,100).text,'2/3');
  fieldClick(2);assert.equal(value,60);toggleGridView(1);assert.equal(sliderMetric(field,value,0,100),undefined);
  value=60;send('pointerdown',{target:field,button:3,buttons:8,ctrlKey:true});send('pointerup',{target:field,button:3,buttons:0,ctrlKey:true});
  key('3');fieldClick(0);assert.equal(value,60);fieldClick(2);assert.ok(Math.abs(value-(60+100/3))<1e-8);
  // Reconfigure from 99: the numeric boundary must not turn a whole numerator into 6.06.
  value=99;fieldClick(3);key('6');fieldClick(0);
  assert.equal(sliderMetric(field,value,0,100),undefined);toggleGridView();
  assert.equal(sliderMetric(field,value,0,100).text,'6/6');
  fieldClick(2);assert.equal(value,100);
  fieldClick(2);assert.equal(value,100);
  fieldClick(0);assert.equal(value,99);assert.equal(sliderMetric(field,value,0,100).text,'6/6');
  key('1');assert.equal(value,16.5);assert.equal(sliderMetric(field,value,0,100).text,'1/6');
  fieldClick(2);assert.equal(value,33);assert.equal(sliderMetric(field,value,0,100).text,'2/6');
  toggleGridView();fieldClick(2);assert.equal(value,49.5);
  toggleGridView();assert.equal(sliderMetric(field,value,0,100).text,'3/6');
  key('Shift',{shiftKey:true}); // Lock the last two values, 33 and 49.5.
  fieldClick(3);key('3');fieldClick(0);
  assert.equal(value,49.5);
  fieldClick(2);assert.equal(value,49.5,'MB4 respects locked maximum');
  fieldClick(0);assert.ok(Math.abs(value-44)<1e-8,'MB4 subdivides the locked interval');
  fieldClick(0);assert.ok(Math.abs(value-38.5)<1e-8);
  fieldClick(0);fieldClick(0);assert.ok(Math.abs(value-33)<1e-8,'MB4 respects locked minimum');
  // Ctrl's full-range reference must not turn a subsequent Shift into
  // an unlock. Shift explicitly selects the two most recent grid values.
  const nested=new Element();let nestedValue=100;doc.elementFromPoint=()=>nested;
  nested.closest=selector=>selector==='[data-value-drag]'?nested:null;
  const disposeNested=registerValueDrag(nested,{read:()=>({value:nestedValue,min:0,max:200}),actual:()=>nestedValue,bounds:()=>({min:0,max:200}),subdivide:v=>{nestedValue=v;return true;},input:v=>{nestedValue=v;},commit:v=>{nestedValue=v;},cancel:()=>{}});
  send('pointermove',{target:nested});
  const nestedClick=(button,extra={})=>{send('pointerdown',{target:nested,button,buttons:[1,4,2,8,16][button],...extra});send('pointerup',{target:nested,button,buttons:0,...extra});};
  nestedClick(3); // Reuse the remembered three-part grid based on 100.
  nestedClick(0);nestedClick(0);nestedClick(2);
  assert.ok(Math.abs(nestedValue-200/3)<1e-8);
  key('Control',{ctrlKey:true});
  send('keydown',{key:'Shift',shiftKey:true});
  nestedClick(3,{shiftKey:true});
  send('keyup',{key:'Shift'});
  key('3');nestedClick(0);
  assert.ok(Math.abs(nestedValue-200/3)<1e-8);
  nestedClick(2);assert.ok(Math.abs(nestedValue-200/3)<1e-8);
  nestedClick(0);assert.ok(Math.abs(nestedValue-500/9)<1e-8,'one third of the 33.333 interval');
  nestedClick(0);assert.ok(Math.abs(nestedValue-400/9)<1e-8);
  nestedClick(0);nestedClick(0);assert.ok(Math.abs(nestedValue-100/3)<1e-8);
  nestedClick(2);assert.ok(Math.abs(nestedValue-400/9)<1e-8);
  disposeNested();
  // Closing a panel destroys its DOM nodes, but not confirmed arithmetic.
  const storageDescriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),stored=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)}});
  try{
   let persisted=100;let activeField;
   const mountField=id=>{const el=new Element();el.id=id;el.tagName='INPUT';el.closest=selector=>selector==='[data-value-drag]'?el:null;
    const unmount=registerValueDrag(el,{preferenceLabel:id,read:()=>({value:persisted,min:0,max:200}),actual:()=>persisted,bounds:()=>({min:0,max:200}),subdivide:v=>{persisted=v;return true;},input:v=>{persisted=v;},commit:v=>{persisted=v;},cancel:()=>{}});
    activeField=el;doc.elementFromPoint=()=>el;send('pointermove',{target:el});return ()=>{unmount();el.isConnected=false;};};
   const clickPersisted=button=>{send('pointerdown',{target:activeField,button,buttons:[1,4,2,8,16][button]});send('pointerup',{target:activeField,button,buttons:0});};
   let unmount=mountField('persisted-fraction');
   clickPersisted(3);clickPersisted(3);key('3');clickPersisted(0);
   clickPersisted(0);clickPersisted(0);clickPersisted(2);
   key('Shift',{shiftKey:true});clickPersisted(3);key('3');clickPersisted(0);clickPersisted(0);
   assert.ok(Math.abs(persisted-500/9)<1e-8);
   toggleGridView(3,activeField);assert.equal(sliderMetric(activeField,persisted,0,200).text,'2/3');
   clickPersisted(3);key('9');send('blur'); // Unconfirmed denominator is discarded.
   unmount();unmount=mountField('persisted-fraction');
   assert.equal(sliderMetric(activeField,persisted,0,200).text,'2/3');
   clickPersisted(0);assert.ok(Math.abs(persisted-400/9)<1e-8);
   clickPersisted(0);clickPersisted(0);assert.ok(Math.abs(persisted-100/3)<1e-8);
   clickPersisted(2);assert.ok(Math.abs(persisted-400/9)<1e-8);
   unmount();
   persisted=10;unmount=mountField('persisted-multiply');clickPersisted(4);clickPersisted(2);assert.equal(persisted,20);
   unmount();unmount=mountField('persisted-multiply');clickPersisted(2);assert.equal(persisted,40);
   unmount();unmount=mountField('different-slider');clickPersisted(2);assert.equal(persisted,41,'operator belongs only to its slider');unmount();
  }finally{if(storageDescriptor)Object.defineProperty(globalThis,'localStorage',storageDescriptor);else delete globalThis.localStorage;}
  release();
 }finally{getSpatialValueDrag()?.finish(true);for(const [key,value] of Object.entries(saved)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});

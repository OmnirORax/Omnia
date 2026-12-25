import test from 'node:test';import assert from 'node:assert/strict';
import {bindOperationValueControl} from '../src/ui/operationValueControl.ts';
import {installValueDrag,registerValueDrag,scaleActiveValueDrag,defaultValueIncrement} from '../src/ui/valueDrag.ts';
import {registerWindow} from '../src/ui/windowDismissal.ts';

test('a value box slides first; Alt+Shift toggles free value configuration; Shift cycles amount editing and resumes with accepted value, bounds and snap',async()=>{
 const names=['window','document','Element','Node','HTMLInputElement'],saved=Object.fromEntries(names.map(k=>[k,globalThis[k]]));
 const handlers=new Map(),doc=new EventTarget();doc.pointerLockElement=null;doc.hidden=false;doc.documentElement={classList:{add(){},remove(){}}};doc.exitPointerLock=()=>{doc.pointerLockElement=null;doc.dispatchEvent(new Event('pointerlockchange'));};
 class Element{isConnected=true;dataset={};style={};children=[];type='button';ownerDocument=doc;capture=false;value='12';
  closest(selector){return selector==='[data-value-drag]'&&this.dataset.valueDrag!==undefined?this:null;}contains(n){return n===this||this.children.some(c=>c.contains(n));}append(n){this.children.push(n);n.parent=this;}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}focus(){doc.activeElement=this;}getBoundingClientRect(){return {left:100,top:100,width:80,height:24};}hasPointerCapture(){return this.capture;}releasePointerCapture(){this.capture=false;}requestPointerLock(){doc.pointerLockElement=this;doc.dispatchEvent(new Event('pointerlockchange'));}}
 doc.body=new Element();doc.createElement=()=>new Element();
 Object.assign(globalThis,{Element,Node:Element,HTMLInputElement:Element,document:doc,window:{addEventListener(type,fn){const list=handlers.get(type)??[];list.push(fn);handlers.set(type,list);},removeEventListener(){}}});
 try{
  let amountNumber; installValueDrag(async()=>({mountOperationMathDial:(_host,parameter)=>{amountNumber=parameter;return()=>parameter.restore();}}));const box=new Element(),previews=[],writes=[];let authored=12,number,manual=20,arithmetic;
  const dispose=bindOperationValueControl(box,{label:'Size',min:6,max:72,integer:true,step:1,read:()=>authored,preview:n=>previews.push(n),commit:n=>{authored=n;writes.push(n);},feedback:message=>assert.fail(message),loadDial:async()=>({mountOperationMathDial:(host,parameter,done)=>{number=parameter;const unregister=registerWindow(host,()=>{},1,true,()=>{parameter.commit(manual,arithmetic);parameter.setLimit('max',30);parameter.setSnap(2);queueMicrotask(done);});return()=>{unregister();parameter.restore();};}})});
  const send=(type,extra={})=>{const event={type,target:box,button:0,buttons:1,pointerType:'mouse',pointerId:1,clientX:120,clientY:110,movementX:0,movementY:0,detail:1,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};for(const fn of handlers.get(type)??[]){fn(event);if(event.stopped)break;}return event;};
  send('pointerdown');assert.equal(doc.pointerLockElement,box);assert.equal(doc.body.children.length,0,'first click starts sliding without opening configuration');
  send('pointerup',{buttons:0});send('mousemove',{buttons:0,movementX:18});assert.equal(previews.at(-1),14);assert.equal(authored,12);
  send('keydown',{key:'Shift',altKey:true});await Promise.resolve();assert.equal(doc.pointerLockElement,null);assert.equal(doc.body.children.length,1);assert.equal(box.dataset.mathActive,'','the actual source box identifies the configured DOF');assert.equal(number.value,14);
  send('keydown',{key:'Shift',altKey:true,repeat:true});assert.equal(doc.pointerLockElement,null);
  const panel=doc.body.children[0];assert.equal(send('pointerdown',{target:panel}).prevented,undefined,'configuration can receive ordinary clicks');
  const scaler=new Element();panel.append(scaler);let scale=1;const stopScale=registerValueDrag(scaler,{read:()=>({value:scale,min:.1,max:4,step:.1,pixelsPerStep:6}),input:n=>scale=n,commit:n=>scale=n,cancel:n=>scale=n});send('pointerdown',{target:scaler});send('pointerup',{target:scaler,buttons:0});send('mousemove',{target:scaler,movementX:6,buttons:0});send('pointerdown',{target:scaler});assert.equal(scale,1.1);assert.equal(doc.pointerLockElement,null);assert.equal(doc.body.children.length,1,'nested dial controls return to the paused outer operation');stopScale();
  send('pointermove',{target:panel,clientX:500,clientY:350,buttons:0});assert.equal(previews.at(-1),14,'free pointer movement cannot slide the value');
  send('keydown',{key:'Shift',altKey:true});await Promise.resolve();assert.equal(doc.pointerLockElement,box);assert.equal(doc.body.children.length,0);assert.equal(box.dataset.mathActive,'','resuming adjustment retains the shared active indicator');assert.equal(authored,12);assert.equal(previews.at(-1),20);
  send('mousemove',{clientX:500,clientY:350,buttons:0});assert.equal(previews.at(-1),20,'resume rebases without a jump');
  send('mousemove',{clientX:500,clientY:350,movementX:9,buttons:0});assert.equal(previews.at(-1),22,'new snap is used');
  send('mousemove',{clientX:500,clientY:350,movementX:1000,buttons:0});assert.equal(previews.at(-1),30,'new maximum is used');
  send('pointerdown');assert.deepEqual(writes,[30]);assert.equal(doc.pointerLockElement,null);
  manual=24;send('pointerdown');send('pointerup',{buttons:0});send('keydown',{key:'Shift',altKey:true});await Promise.resolve();const editor=doc.body.children[0];send('keydown',{key:'Enter',target:editor});send('keyup',{key:'Enter',target:editor});await Promise.resolve();assert.equal(doc.pointerLockElement,box,'Enter accepts configuration and resumes sliding');assert.equal(previews.at(-1),24);assert.equal(authored,30);send('keydown',{key:'Enter'});assert.deepEqual(writes,[30,24],'Enter while sliding applies the final value');send('keyup',{key:'Enter'});
  send('pointerdown');send('pointerup',{buttons:0});send('mousemove',{movementX:9,buttons:0});send('keydown',{key:'Escape'});assert.equal(authored,24);assert.equal(doc.pointerLockElement,null);assert.equal(previews.at(-1),undefined);
  manual=12;arithmetic={mode:'halving',base:1,anchor:24,count:1,value:12};send('pointerdown');send('pointerup',{buttons:0});send('keydown',{key:'Shift',altKey:true});await Promise.resolve();send('keydown',{key:'Shift',altKey:true});await Promise.resolve();send('mousemove',{movementX:9,buttons:0});assert.equal(previews.at(-1),6,'halving advances its exponent instead of reverting to +1');send('pointerdown');assert.deepEqual(writes,[30,24,6]);
  send('pointerdown');send('pointerup',{buttons:0});send('mousemove',{movementX:-9,buttons:0});assert.equal(previews.at(-1),12,'a later click retains the accepted arithmetic rule');send('keydown',{key:'Shift',altKey:true});await Promise.resolve();assert.equal(number.configuration.mode,'halving');assert.equal(number.configuration.count,1,'opening configuration preserves the current arithmetic count');send('keydown',{key:'Shift',altKey:true});await Promise.resolve();send('keydown',{key:'Escape'});assert.equal(authored,6);
  send('pointerdown');send('pointerup',{buttons:0});send('keydown',{key:'Shift',altKey:true});await Promise.resolve();const nested=new Element();doc.body.children[0].append(nested);let nestedCancelled=false;const stopNested=registerValueDrag(nested,{read:()=>({value:1,step:1}),input(){},commit(){},cancel(){nestedCancelled=true;}});send('pointerdown',{target:nested});dispose();stopNested();assert.equal(nestedCancelled,true,'owner disposal also cancels an active nested dial adjustment');assert.equal(doc.body.children.length,0);assert.equal(box.dataset.mathActive,undefined,'disposing an active dial clears its source indicator');assert.equal(doc.pointerLockElement,null);assert.equal(previews.at(-1),undefined);number.commit(28);assert.deepEqual(writes,[30,24,6],'closing the owner cancels both modes and stale callbacks');
  const modifierBox=new Element();let value=8;
  const stopModifier=registerValueDrag(modifierBox,{read:()=>({value,min:1,max:100,step:1,pixelsPerStep:9}),input:n=>{value=n;},commit:n=>{value=n;},cancel:n=>{value=n;}});
  doc.elementFromPoint=()=>modifierBox;
  send('pointermove',{target:modifierBox});send('keydown',{key:'Control',ctrlKey:true});send('keyup',{key:'Control'});
  assert.equal(doc.pointerLockElement,modifierBox);assert.equal(modifierBox.dataset.mathActive,'');
  send('mousemove',{target:modifierBox,movementX:18});assert.equal(value,32);
  send('mousemove',{target:modifierBox,movementX:-9});assert.equal(value,16);
  scaleActiveValueDrag(.5);assert.equal(value,8);
  send('pointerdown',{target:modifierBox});assert.equal(doc.pointerLockElement,null);
  send('pointermove',{target:modifierBox,clientX:500});assert.equal(value,8,'moving unlocked does not edit the selected value');
  assert.equal(scaleActiveValueDrag(2),false,'plain confirmation exits multiplication mode');
  send('keydown',{key:'Control',ctrlKey:true});send('keyup',{key:'Control'});
  send('keydown',{key:'Alt',altKey:true});send('keyup',{key:'Alt'});assert.equal(doc.pointerLockElement,null);
  scaleActiveValueDrag(2);assert.equal(value,16,'Alt retains mouse buttons without pointer lock');
  send('keydown',{key:'Control',ctrlKey:true});send('keyup',{key:'Control'});assert.equal(doc.pointerLockElement,modifierBox);
  send('mousemove',{target:modifierBox,movementX:18});assert.equal(value,18);
  send('mousemove',{target:modifierBox,movementX:-9});assert.equal(value,17);
  send('pointerdown',{target:modifierBox});assert.equal(doc.pointerLockElement,null);
  send('pointerdown',{target:modifierBox});assert.equal(scaleActiveValueDrag(2),false,'left click exits Alt latch');
  send('pointerdown',{target:modifierBox});assert.equal(doc.pointerLockElement,modifierBox);assert.equal(modifierBox.dataset.valueDragSelected,undefined,'plain click resets modifier mode even on the same slider');
  send('pointerup',{target:modifierBox,buttons:0});send('mousemove',{target:modifierBox,movementX:9});assert.equal(value,18);

  send('keydown',{key:'Enter'});send('keyup',{key:'Enter'});assert.equal(doc.pointerLockElement,null);assert.equal(modifierBox.dataset.mathActive,undefined);
  stopModifier();
  const lockedBox=new Element(),history=[];let lockedValue=12;
  const locked=bindOperationValueControl(lockedBox,{label:'Size',min:0,max:100,step:1,integer:true,read:()=>lockedValue,preview(){},commit:n=>{history.push(lockedValue);lockedValue=n;},feedback:message=>assert.fail(message),loadDial:async()=>assert.fail('no dial')});
  doc.elementFromPoint=()=>lockedBox;
  send('pointerdown',{target:lockedBox});send('pointerup',{target:lockedBox,buttons:0});send('mousemove',{target:lockedBox,movementX:18});
  send('keydown',{key:'Alt',altKey:true});send('keyup',{key:'Alt'});locked.sync();
  assert.equal(lockedValue,14);assert.equal(doc.pointerLockElement,null);assert.equal(lockedBox.dataset.mathActive,'');
  assert.equal(scaleActiveValueDrag(2),true);locked.sync();assert.equal(lockedValue,15);
  assert.equal(scaleActiveValueDrag(2),true);locked.sync();assert.equal(lockedValue,16);
  send('keydown',{key:'ArrowLeft',target:lockedBox});locked.sync();assert.equal(lockedValue,15);
  send('pointerdown',{target:lockedBox});assert.equal(scaleActiveValueDrag(2),false);assert.equal(lockedBox.dataset.mathActive,undefined);
  assert.deepEqual(history,[12,14,15,16],'every locked edit uses the authored history path without redundant exit commits');
  lockedValue=history.pop();locked.sync();assert.equal(lockedBox.value,'16','normal undo after exit restores the previous locked edit');
  locked();
  const amountBox=new Element();let amountValue=10;
  const stopAmount=registerValueDrag(amountBox,{read:()=>({value:amountValue,min:0,max:100,step:1,pixelsPerStep:9}),input:n=>{amountValue=n;},commit:n=>{amountValue=n;},cancel:n=>{amountValue=n;}});
  send('pointerdown',{target:amountBox});send('pointerup',{target:amountBox,buttons:0});
  send('keydown',{key:'Shift'});assert.equal(doc.pointerLockElement,amountBox);assert.equal(doc.body.children.length,1,'first Shift shows amount readout without releasing lock');
  send('keydown',{key:'3'});assert.match(doc.body.children[0].textContent,/3$/);assert.equal(amountValue,10);
  send('keydown',{key:'Shift'});await Promise.resolve();assert.equal(doc.pointerLockElement,null);assert.equal(amountNumber.value,3);assert.equal(doc.body.children.length,1,'second Shift removes the amount slider readout');
  const amountPanel=doc.body.children[0];
  for(const type of ['pointerdown','mousedown','pointermove','pointerup','mouseup','click','dragstart','pointercancel','lostpointercapture']){
   const event=send(type,{target:amountPanel,buttons:0,movementX:90});
   assert.equal(event.prevented,undefined,`free math dial owns ${type}`);
   assert.equal(event.stopped,undefined);
  }
  assert.equal(scaleActiveValueDrag(2),false,'free math dial does not retain slider side-button adjustment');
  assert.equal(amountValue,10);assert.equal(doc.pointerLockElement,null);
  amountNumber.preview(4);assert.equal(doc.body.children.length,1,'dial preview must not reactivate the amount readout');send('keydown',{key:'Shift'});assert.equal(doc.pointerLockElement,amountBox);assert.equal(doc.body.children.length,1);
  send('keydown',{key:'Enter'});send('keyup',{key:'Enter'});assert.equal(doc.pointerLockElement,amountBox);assert.equal(doc.body.children.length,0);
  send('mousemove',{target:amountBox,movementX:9});assert.equal(amountValue,14,'accepted increment applies to original slider');
  send('keydown',{key:'Escape'});assert.equal(amountValue,10);stopAmount();
 }finally{for(const [key,value]of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
});

test('default increment uses one percent of actual maximum, not scrub coordinates',()=>{
 for(const [max,expected] of [[1,.01],[10,.1],[100,1],[250,2.5],[1000,10]])assert.equal(defaultValueIncrement({value:0,max}),expected);
 assert.equal(defaultValueIncrement({value:0,max:20,incrementMaximum:250}),2.5);
 assert.equal(defaultValueIncrement({value:0}),1);
});

test('Home setting accepts 4/3 as one expression and confirms its exact notation',()=>{
 const names=['window','document','Element','Node','HTMLInputElement','ResizeObserver','innerWidth','innerHeight'],saved=Object.fromEntries(names.map(k=>[k,globalThis[k]]));
 const handlers=new Map(),doc=new EventTarget();doc.pointerLockElement=null;doc.hidden=false;doc.documentElement={classList:{add(){},remove(){}}};doc.exitPointerLock=()=>{doc.pointerLockElement=null;doc.dispatchEvent(new Event('pointerlockchange'));};
 const style=()=>({cursor:'',cssText:'',setProperty(name,value){this[name]=value;},getPropertyPriority(){return '';}});
 class Element{isConnected=true;dataset={};style=style();children=[];type='button';ownerDocument=doc;value='10';className='';closest(selector){return selector==='[data-value-drag]'&&this.dataset.valueDrag!==undefined?this:null;}contains(node){return node===this||this.children.some(child=>child.contains(node));}append(node){this.children.push(node);node.parent=this;}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);}focus(){doc.activeElement=this;}getBoundingClientRect(){return {left:100,top:100,right:180,bottom:124,width:80,height:24};}hasPointerCapture(){return false;}releasePointerCapture(){}requestPointerLock(){doc.pointerLockElement=this;doc.dispatchEvent(new Event('pointerlockchange'));}setAttribute(){}toggleAttribute(){}getPropertyPriority(){return '';}}
 doc.body=new Element();const created=[];doc.createElement=()=>{const element=new Element();created.push(element);return element;};
 Object.assign(globalThis,{Element,Node:Element,HTMLInputElement:Element,document:doc,innerWidth:1000,innerHeight:800,ResizeObserver:class{observe(){}disconnect(){}},window:{addEventListener(type,fn){const list=handlers.get(type)??[];list.push(fn);handlers.set(type,list);},removeEventListener(){}}});
 try{
  installValueDrag(async()=>({mountOperationMathDial:()=>()=>{}}));
  let value=3;const box=new Element(),commits=[];doc.elementFromPoint=()=>box;
  const dispose=bindOperationValueControl(box,{label:'Value',min:0,max:100,step:1,read:()=>value,preview(){},commit:next=>{value=next;commits.push(next);},feedback:message=>assert.fail(message),loadDial:async()=>({mountOperationMathDial:()=>()=>{}})});
  const send=(type,extra={})=>{const event={type,target:box,button:0,buttons:1,pointerType:'mouse',pointerId:1,clientX:120,clientY:110,movementX:0,movementY:0,detail:0,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};for(const fn of handlers.get(type)??[]){fn(event);if(event.stopped)break;}return event;};
  send('pointermove');send('pointerdown',{button:3});send('pointerup',{button:3,buttons:0});send('keydown',{key:'Home'});
  const setting=created.find(element=>element.type==='text');assert.ok(setting,'Home opened the multiplier setting');
  assert.equal(doc.activeElement,setting,'the opened setting owns keyboard input');
  const press=(key,extra={})=>{
   const event=send('keydown',{target:doc.activeElement,key,...extra});
   send('keyup',{target:doc.activeElement,key,...extra});
   assert.ok(event.prevented,key);
  };
  const shifted=(key,code)=>{
   send('keydown',{target:doc.activeElement,key:'Shift',shiftKey:true});
   press(key,{code,shiftKey:true});
   send('keyup',{target:doc.activeElement,key:'Shift'});
  };
  press('4');
  assert.equal(setting.value,'4');
  shifted('/','Digit7');
  assert.equal(setting.value,'4/');
  send('pointermove');
  assert.doesNotMatch(box.style.cursor,/4%2F3/);
  press('3');
  assert.equal(setting.value,'4/3');
  assert.doesNotMatch(box.style.cursor,/4%2F3/);
  press('Enter');
  assert.match(box.style.cursor,/4%2F3/);
  shifted('(','Digit8');
  press('4');press('/');press('3');shifted(')','Digit9');
  assert.equal(setting.value,'(4/3)');
  press('Escape');
  assert.equal(setting.value,'4/3');
  assert.match(box.style.cursor,/4%2F3/,'cursor retains the original expression notation');
  send('pointerdown',{button:2});send('pointerup',{button:2,buttons:0});
  assert.equal(value,4);assert.deepEqual(commits,[4],'the accepted 4/3 multiplier is applied without decimal rounding');
  dispose();
 }finally{for(const [key,value]of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
});

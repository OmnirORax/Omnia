import test from 'node:test';import assert from 'node:assert/strict';
import {bindOperationValueControl} from '../src/ui/operationValueControl.ts';
import {installValueDrag,defaultValueIncrement,setValueDragShortcutTarget,sliderMetric} from '../src/ui/valueDrag.ts';
import {MB4_DENOMINATOR_KEY} from '../src/ui/fractionGridPreference.ts';

test('default increment uses one percent of actual maximum, not scrub coordinates',()=>{
 for(const [max,expected] of [[1,.01],[10,.1],[100,1],[250,2.5],[1000,10]])assert.equal(defaultValueIncrement({value:0,max}),expected);
 assert.equal(defaultValueIncrement({value:0,max:20,incrementMaximum:250}),2.5);
 assert.equal(defaultValueIncrement({value:0}),1);
});

test('MB4+MB5 setting accepts 4/3 as one expression and confirms its exact notation',async()=>{
 const storageDescriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),storage=new Map([[MB4_DENOMINATOR_KEY,'6']]);
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)}});
 const names=['window','document','Element','Node','HTMLInputElement','ResizeObserver','innerWidth','innerHeight'],saved=Object.fromEntries(names.map(k=>[k,globalThis[k]]));
 const handlers=new Map(),doc=new EventTarget();doc.pointerLockElement=null;doc.hidden=false;doc.documentElement={classList:{add(){},remove(){}}};doc.exitPointerLock=()=>{doc.pointerLockElement=null;doc.dispatchEvent(new Event('pointerlockchange'));};
 const style=()=>({cursor:'',cssText:'',setProperty(name,value){this[name]=value;},getPropertyPriority(){return '';}});
 class Element{isConnected=true;dataset={};style=style();children=[];type='button';ownerDocument=doc;value='10';className='';closest(selector){return selector==='[data-value-drag]'&&this.dataset.valueDrag!==undefined?this:null;}contains(node){return node===this||this.children.some(child=>child.contains(node));}append(node){this.children.push(node);node.parent=this;}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);}focus(){doc.activeElement=this;}getBoundingClientRect(){return {left:100,top:100,right:180,bottom:124,width:80,height:24};}hasPointerCapture(){return false;}releasePointerCapture(){}requestPointerLock(){doc.pointerLockElement=this;doc.dispatchEvent(new Event('pointerlockchange'));}click(){return this.onclick?.();}setAttribute(){}toggleAttribute(){}getPropertyPriority(){return '';}}
 doc.body=new Element();const created=[];doc.createElement=()=>{const element=new Element();created.push(element);return element;};
 Object.assign(globalThis,{Element,Node:Element,HTMLInputElement:Element,document:doc,innerWidth:1000,innerHeight:800,ResizeObserver:class{observe(){}disconnect(){}},window:{addEventListener(type,fn){const list=handlers.get(type)??[];list.push(fn);handlers.set(type,list);},removeEventListener(){}}});
 try{
  let dialNumber;
  const loadDial=async()=>({mountOperationMathDial(_host,number){dialNumber=number;return()=>{dialNumber=undefined;};}});
  installValueDrag(loadDial,event=>!!event.ctrlKey&&!!event.altKey&&!event.shiftKey&&!event.metaKey);
  let value=3;const box=new Element(),commits=[];doc.elementFromPoint=()=>box;
  const dispose=bindOperationValueControl(box,{label:'Value',min:0,max:100,step:1,read:()=>value,preview(){},commit:next=>{value=next;commits.push(next);},feedback:message=>assert.fail(message),loadDial});
  const send=(type,extra={})=>{const event={type,target:box,button:0,buttons:1,pointerType:'mouse',pointerId:1,clientX:120,clientY:110,movementX:0,movementY:0,detail:0,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};for(const fn of handlers.get(type)??[]){fn(event);if(event.stopped)break;}return event;};
  send('pointermove');send('pointerdown',{button:4,buttons:16});send('pointerup',{button:4,buttons:0});
  send('keydown',{key:'Home'});assert.equal(created.length,0,'Home no longer opens snap settings');
  send('pointerdown',{button:3,buttons:8});send('mousedown',{button:3,buttons:8});
  send('mousedown',{button:4,buttons:24});assert.equal(created.length,0,'chord waits for release');
  send('mouseup',{button:3,buttons:16});assert.equal(created.length,0,'first release does not open settings');
  send('pointerup',{button:4,buttons:0});send('mouseup',{button:4,buttons:0});
  const setting=created.find(element=>element.type==='text');assert.ok(setting,'MB4+MB5 opened the multiplier setting');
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
  press('Shift');
  await Promise.resolve();
  assert.equal(dialNumber.value,4/3,'a standalone Shift opens the dial with the exact confirmed factor');
  press('Shift');
  assert.equal(dialNumber,undefined,'Shift closes the dial and returns to the setting');
  assert.deepEqual(commits,[],'editing the factor does not write to the source slider');
  send('pointerdown',{button:2});send('pointerup',{button:2,buttons:0});
  assert.equal(value,4);assert.deepEqual(commits,[4],'the accepted 4/3 multiplier is applied without decimal rounding');
  value=60;
  const click=button=>{send('pointerdown',{button,buttons:[1,4,2,8,16][button]});send('pointerup',{button,buttons:0});};
  click(3);assert.equal(created.some(element=>element.className==='axis-coordinate'&&element.isConnected),false,'first MB4 activates the saved grid without setup');
  click(3);assert.equal(created.findLast(element=>element.className==='axis-coordinate')?.textContent,'6','second MB4 opens setup with the saved default');click(0);
  assert.equal(value,60);
  send('pointerdown',{button:3,buttons:8});send('mousedown',{button:4,buttons:24});send('mouseup',{button:3,buttons:16});send('pointerup',{button:4,buttons:0});
  press('2');press('Enter');
  click(0);assert.equal(value,40,'fraction snap moves two numerators left');
  click(2);assert.equal(value,60,'fraction snap moves two numerators right');
  click(3);send('keydown',{key:'8'});send('keyup',{key:'8'});send('keydown',{key:'Escape'});
  assert.equal(storage.get(MB4_DENOMINATOR_KEY),'6','canceling does not replace the saved default');
  click(3);send('keydown',{key:'9'});send('keyup',{key:'9'});const pending=created.findLast(element=>element.className==='axis-coordinate');
  click(3);assert.equal(pending.isConnected,false,'MB4 again cancels its pending setup');
  assert.equal(storage.get(MB4_DENOMINATOR_KEY),'6','MB4 cancellation preserves the remembered denominator');
  assert.equal(value,60,'MB4 cancellation does not adjust the slider');

  click(3);send('keydown',{key:'8'});send('keyup',{key:'8'});click(0);
  assert.equal(storage.get(MB4_DENOMINATOR_KEY),'8','confirming a new MB4 count replaces the saved default');
  assert.equal(value,60,'left confirmation does not step');
  click(3);click(2);assert.equal(value,75,'right confirmation uses the remembered denominator and two-numerator snap');
  click(0);assert.equal(value,60,'the next normal step reverses the confirmation step');
  click(3);send('keydown',{key:'6'});send('keyup',{key:'6'});
  click(2);assert.equal(value,80,'right confirmation also applies a newly typed denominator');
  assert.equal(storage.get(MB4_DENOMINATOR_KEY),'6','right confirmation persists the newly typed count');

  // Exercise the actual MB4+MB5 popup across different owners, in both modes.
  let otherValue=10,hover=box;
  const other=new Element(),disposeOther=bindOperationValueControl(other,{label:'Other',min:0,max:100,step:.1,read:()=>otherValue,preview(){},commit:n=>{otherValue=n;},feedback:message=>assert.fail(message),loadDial});
  doc.elementFromPoint=()=>hover;
  const settingFor=target=>{
   hover=target;send('pointermove',{target});
   send('pointerdown',{target,button:3,buttons:8});send('mousedown',{target,button:4,buttons:24});send('mouseup',{target,button:3,buttons:16});send('pointerup',{target,button:4,buttons:0});
   return created.findLast(element=>element.type==='text'&&element.isConnected);
  };
  const setAmount=text=>{for(const char of text)press(char);press('Enter');};
  const popup1=settingFor(box);assert.equal(popup1.value,'2');
  setAmount('0.1');
  const popup2=settingFor(other);assert.equal(popup2.value,'1','another slider starts with its own increment default');
  setAmount('1');
  assert.equal(settingFor(box).value,'0.1','returning to the first field restores its confirmed increment');
  send('pointerdown',{target:other,button:4,buttons:16});send('pointerup',{target:other,button:4,buttons:0});
  assert.equal(settingFor(other).value,'2','another slider starts with its own multiplier default');
  setAmount('1.5');
  assert.equal(settingFor(box).value,'0.1','the other field does not change the first field’s selected operator');
  send('pointerdown',{target:box,button:4,buttons:16});send('pointerup',{target:box,button:4,buttons:0});
  assert.equal(settingFor(box).value,'4/3','the first field retains its exact multiplier');
  // The G projection uses the same real operation-number adapter, but
  // captures the pointer even over another numeric field.
  let transparency=0,transparencyCommits=0;
  const panel=new Element(),shortcut=new Element();
  const options={preferenceId:'test:global-transparency',label:'Transparency %',min:0,max:100,step:1,integer:false,read:()=>transparency,preview(){},commit:n=>{transparency=n;transparencyCommits++;},feedback:message=>assert.fail(message),loadDial};
  let disposePanel=bindOperationValueControl(panel,options);
  const disposeShortcut=bindOperationValueControl(shortcut,options);
  hover=panel;send('pointermove',{target:panel});
  const routedClick=(target,button)=>{send('pointerdown',{target,button,buttons:[1,4,2,8,16][button]});send('pointerup',{target,button,buttons:0});};
  // Set a six-part grid on the actual slider, then continue it via G.
  routedClick(panel,3);routedClick(panel,3);send('keydown',{key:'6'});send('keyup',{key:'6'});routedClick(panel,0);
  routedClick(panel,2);assert.ok(Math.abs(transparency-100/6)<1e-8);
  hover=other;send('pointermove',{target:other});
  setValueDragShortcutTarget(shortcut,{x:120,y:110});
  routedClick(other,2);assert.ok(Math.abs(transparency-100/3)<1e-8);assert.equal(otherValue,10);
  routedClick(other,3);send('keydown',{key:'4'});send('keyup',{key:'4'});routedClick(other,0);
  routedClick(other,0);assert.ok(Math.abs(transparency-25)<1e-8);
  setValueDragShortcutTarget();
  hover=panel;send('pointermove',{target:panel});routedClick(panel,2);assert.ok(Math.abs(transparency-100/3)<1e-8,'the panel continues the shortcut grid');
  disposePanel();panel.isConnected=false;
  setValueDragShortcutTarget(shortcut,{x:120,y:110});
  hover=other;send('pointermove',{target:other});
  send('pointerdown',{target:other,button:0,buttons:1});
  const beforeRelease=transparencyCommits;
  setValueDragShortcutTarget();
  assert.equal(transparencyCommits,beforeRelease+1,'releasing the prefix commits the held edit exactly once');
  send('pointerup',{target:other,button:0,buttons:0});
  assert.equal(transparencyCommits,beforeRelease+1);
  assert.ok(Math.abs(transparency-25)<1e-8);
  const reopened=new Element();disposePanel=bindOperationValueControl(reopened,options);
  hover=reopened;send('pointermove',{target:reopened});routedClick(reopened,2);
  assert.ok(Math.abs(transparency-100/3)<1e-8,'reopening the panel preserves shared grid state');
  // Remote clicks use the last actual field and its existing fractions.
  const background=new Element();hover=background;send('pointermove',{target:background});
  const remoteClick=button=>{const event=send('pointerdown',{target:background,button,buttons:[1,4,2][button],ctrlKey:true,altKey:true});send('pointerup',{target:background,button,buttons:0,ctrlKey:true,altKey:true});return event;};
  assert.ok(remoteClick(2).prevented);assert.ok(Math.abs(transparency-125/3)<1e-8);
  assert.ok(remoteClick(0).prevented);assert.ok(Math.abs(transparency-100/3)<1e-8);
  const unrelated=send('pointerdown',{target:background,button:0,ctrlKey:true});
  assert.equal(unrelated.prevented,undefined,'the assigned Ctrl gesture is not stolen');
  send('pointerup',{target:background,buttons:0,ctrlKey:true});
  send('pointerdown',{target:background,button:2,buttons:2,ctrlKey:true,altKey:true});
  const beforeRemoteRelease=transparencyCommits;
  send('keyup',{key:'Alt',target:background,ctrlKey:true});
  assert.equal(transparencyCommits,beforeRemoteRelease+1,'releasing the modifier commits and stops repeating');
  send('pointerup',{target:background,button:2,buttons:0,ctrlKey:true});
  assert.equal(transparencyCommits,beforeRemoteRelease+1);
  assert.ok(send('contextmenu',{target:background,button:2}).prevented);
  disposePanel();reopened.isConnected=false;
  doc.querySelectorAll=()=>[shortcut,other];
  remoteClick(0);assert.ok(Math.abs(transparency-100/3)<1e-8,'an existing alias replaces a disposed projection');
  disposeShortcut();shortcut.isConnected=false;
  doc.querySelectorAll=()=>[other];
  const missing=remoteClick(2);assert.equal(missing.prevented,undefined,'unavailable fields never fall back to another slider');
  assert.equal(otherValue,10);
  const returned=new Element(),disposeReturned=bindOperationValueControl(returned,options);
  doc.querySelectorAll=()=>[returned,other];
  remoteClick(2);assert.ok(Math.abs(transparency-125/3)<1e-8,'recreated field is identified by its stable owner');
  disposeReturned();
  // A chord and panel share the retained operation-number configuration as
  // well as the valueDrag grid/operator state, even across panel disposal.
  const ownerA=new Element(),ownerB=new Element(),sharedOptions={...options,preferenceId:'test:shared-retained',shareRetained:true};
  const disposeA=bindOperationValueControl(ownerA,sharedOptions),disposeB=bindOperationValueControl(ownerB,sharedOptions);
  await ownerA.click();assert.ok(dialNumber.setLimit('max',80));await Promise.resolve();
  disposeA();ownerA.isConnected=false;
  await ownerB.click();assert.equal(dialNumber.max,80,'the shortcut inherits the actual slider dial bounds');
  assert.ok(dialNumber.setLimit('max',60));await Promise.resolve();disposeB();
  const ownerC=new Element(),disposeC=bindOperationValueControl(ownerC,sharedOptions);
  await ownerC.click();assert.equal(dialNumber.max,60,'the reopened slider inherits the shortcut bounds');
  disposeC();
  // Pressing Ctrl while already over the range must not also toggle frozen bounds.
  const range=new Element(),manual=new Element();
  let selected=10;
  const releaseManual=bindOperationValueControl(manual,{label:'Manual',range,min:0,max:100,step:1,read:()=>selected,preview(){},commit:n=>{selected=n;},feedback:message=>assert.fail(message),loadDial});
  const track=releaseManual.element;
  track.querySelector=()=>manual;
  manual.closest=selector=>selector==='.value-range-box'?track:selector==='[data-value-drag]'?manual:null;
  hover=manual;send('pointermove',{target:manual});
  const control=type=>send(type,{key:'Control',ctrlKey:type==='keydown',target:manual});
  const position=(cancel=false)=>{
   control('keydown');
   send('pointerdown',{target:manual,ctrlKey:true,clientX:116});
   send('pointermove',{target:manual,ctrlKey:true,clientX:128});
   send(cancel?'pointercancel':'pointerup',{target:manual,ctrlKey:true,buttons:0,clientX:132});
   control('keyup');
  };
  routedClick(manual,4);
  position();assert.equal(selected,40);
  routedClick(manual,2);assert.equal(selected,80,'double the selected value, not the distance from maximum');
  routedClick(manual,0);assert.equal(selected,40);
  control('keydown');control('keyup');
  position();routedClick(manual,2);assert.equal(selected,70,'explicitly frozen upper reference survives placement');
  position(true);assert.equal(selected,70);
  routedClick(manual,0);assert.equal(selected,40,'cancel preserves reference math');
  control('keydown');control('keyup');
  routedClick(manual,0);assert.equal(selected,20);
  position();position(true);
  send('keydown',{target:manual,key:'Shift',shiftKey:true});send('keyup',{target:manual,key:'Shift'});
  send('wheel',{target:manual,deltaY:1});
  assert.equal(selected,20,'recent range uses the committed starting value and ignores cancelled samples');
  send('wheel',{target:manual,deltaY:-1});
  assert.equal(selected,40);
  releaseManual();
  disposeOther();
  dispose();
 }finally{if(storageDescriptor)Object.defineProperty(globalThis,'localStorage',storageDescriptor);else delete globalThis.localStorage;for(const [key,value]of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
});


import test from 'node:test';import assert from 'node:assert/strict';
import {emptyWorld} from '../src/core/model.ts';

// Exercise the actual form/window disposer and lazy-mount race without a browser renderer.
test('closing appearance disposes its body-mounted dial and a late import cannot reopen it',async()=>{
 const names=['document','window','HTMLInputElement','HTMLSelectElement','cancelAnimationFrame'],saved=Object.fromEntries(names.map(n=>[n,globalThis[n]]));
 class Node{children=[];style={};dataset={};attributes={};isConnected=true;listeners=new Map();type='';value='';
  constructor(tag){this.tag=tag;}append(...nodes){for(const node of nodes){if(typeof node==='string'){this.children.push(node);continue;}if(node.parent)node.parent.children=node.parent.children.filter(n=>n!==node);this.children.push(node);node.parent=this;}}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}setAttribute(k,v){this.attributes[k]=v;}addEventListener(k,fn){this.listeners.set(k,fn);}focus(){}closest(){return null;}getBoundingClientRect(){return {left:100,top:100,width:60,height:20};}checkValidity(){return true;}}
 class Input extends Node{}class Select extends Node{get options(){return this.children;}}
 const body=new Node('body'),document={body,createElement:tag=>tag==='input'?new Input(tag):tag==='select'?new Select(tag):new Node(tag),addEventListener(){}};
 Object.assign(globalThis,{document,window:{addEventListener(){}},HTMLInputElement:Input,HTMLSelectElement:Select,cancelAnimationFrame(){}});
 try{
  const {paintForm}=await import('../src/ui/visualControls.ts');const world=emptyWorld(),previews=[],writes=[],errors=[];let resolveLoad,mounted=0,unmounted=0,parameter;
  const mountOperationMathDial=(_host,number)=>{mounted++;parameter=number;return()=>{unmounted++;number.restore();};};
  const make=(load,fields=['fontSize'],rangeValues=false)=>paintForm('text',[],()=>world,edit=>{writes.push(1);edit(world);},e=>errors.push(e),p=>previews.push(p),load,fields,rangeValues);
  const click=form=>{const input=form.root.children.flatMap(n=>n.children).find(n=>n.attributes['aria-label']==='Font size');return input.onclick({detail:1,clientX:120,clientY:110});};
  const pending=make(()=>new Promise(resolve=>resolveLoad=resolve)),opening=click(pending);assert.equal(body.children.length,1);pending.dispose();pending.dispose();assert.equal(body.children.length,0);resolveLoad({mountOperationMathDial});await opening;assert.equal(mounted,0);
  const active=make(async()=>({mountOperationMathDial}));await click(active);assert.equal(mounted,1);parameter.preview(24);assert.deepEqual(previews.at(-1),{fontSize:24});active.dispose();assert.equal(unmounted,1);assert.equal(body.children.length,0);assert.equal(previews.at(-1),undefined);
  parameter.commit(30);assert.deepEqual(writes,[],'callbacks from a disposed dial cannot change the hidden form');
  const again=make(async()=>({mountOperationMathDial}));await click(again);assert.equal(mounted,2);parameter.commit(18);assert.equal(world.appearance.text.fontSize,18);await Promise.resolve();assert.equal(body.children.length,0);again.dispose();
  const first=make(async()=>({mountOperationMathDial})),second=make(async()=>({mountOperationMathDial}));await click(first);await click(second);first.dispose();assert.equal(body.children.length,1,'disposing the previous owner cannot close the new owner’s dial');second.dispose();assert.equal(body.children.length,0);assert.deepEqual(errors,[]);
  // Pilot: only the document value box gains a range projection. The same dial
  // still owns preview, cancel and commit; model synchronization restores it.
  const pilot=make(async()=>({mountOperationMathDial}),['fontSize','documentFontSize']);
  const [normalRow,docRow]=pilot.root.children;
  assert.ok(normalRow.children.some(n=>n instanceof Input));
  const wrapper=docRow.children.find(n=>n.className==='value-range-box'),[docInput,indicator]=wrapper.children,fill=indicator.children[0];
  assert.equal(docInput.type,'button');assert.equal(indicator.attributes['aria-hidden'],'true');assert.equal(indicator.dataset.uiPaintOwner,undefined,'range fill participates in ordinary paint discovery');
  assert.equal(fill.style.transform,`scaleX(${7/66})`);
  await docInput.onclick({detail:1,clientX:120,clientY:110});
  parameter.preview(39);assert.equal(fill.style.transform,'scaleX(0.5)');assert.equal(docInput.value,'39');assert.equal(world.appearance.text.documentFontSize,undefined);
  parameter.restore();assert.equal(fill.style.transform,`scaleX(${7/66})`);
  parameter.commit(72);await Promise.resolve();assert.equal(fill.style.transform,'scaleX(1)');assert.equal(world.appearance.text.documentFontSize,72);assert.equal(world.appearance.text.fontSize,18);
  const {syncLiveForms}=await import('../src/ui/formState.ts');
  world.appearance.text.documentFontSize=6;syncLiveForms(true);assert.equal(fill.style.transform,'scaleX(0)');assert.equal(docInput.value,'6');
  pilot.dispose();assert.equal(body.children.length,0);assert.deepEqual(errors,[]);
  // A tab opts in once; each bounded numeric property supplies its own bounds and step.
  const textTab=make(async()=>({mountOperationMathDial}),['fontSize','documentFontSize','embolden'],true);
  const boxes=textTab.root.children.map(row=>row.children.find(n=>n.className==='value-range-box'));
  assert.equal(boxes.length,3);assert.ok(boxes.every(box=>box?.children[0].type==='button'));
  const [boldBox]=boxes;const boldInput=boldBox.children[0],boldFill=boldBox.children[1].children[0];
  assert.equal(boldInput.attributes['aria-label'],'Bold strength');assert.equal(boldFill.style.transform,'scaleX(0)');
  await boldInput.onclick({detail:1,clientX:120,clientY:110});
  parameter.preview(2.5);assert.equal(boldInput.value,'2.5');assert.equal(boldFill.style.transform,'scaleX(0.25)');assert.deepEqual(previews.at(-1),{embolden:2.5});
  assert.equal(world.appearance.text.embolden,undefined);
  parameter.commit(2.5);await Promise.resolve();assert.equal(world.appearance.text.embolden,2.5);assert.equal(boldInput.value,'2.5');
  world.appearance.text.embolden=7.5;syncLiveForms(true);assert.equal(boldInput.value,'7.5');assert.equal(boldFill.style.transform,'scaleX(0.75)');
  textTab.dispose();assert.equal(body.children.length,0);assert.deepEqual(errors,[]);
  const {sceneSlider}=await import('../src/scene/sceneSlider.ts');
  const boxSubscriptions=[],boxSync=[],boxBody=new Node('div'),samples=[];let scalar=10,upper=20;
  const makeBox=sceneSlider(boxBody,boxSubscriptions,run=>run(),boxSync,()=>{},()=>false,{feedback:e=>errors.push(e),loadDial:async()=>({mountOperationMathDial})});
  const box=makeBox('Probe',0,()=>upper,()=>scalar,n=>{scalar=n;},{format:n=>n+'%',preview:n=>samples.push(n)});
  const boxInput=box.valueBox.children[0];assert.equal(boxInput.type,'button');assert.equal(boxInput.value,'10%');
  box.selectEndpoint(1);assert.equal(scalar,20);assert.equal(boxInput.value,'20%');
  upper=40;boxSync[0]();assert.equal(box.valueBox.children[1].children[0].style.transform,'scaleX(0.5)');
  box.selectEndpoint(0);assert.equal(scalar,0);assert.equal(boxInput.value,'0%');
  boxInput.disabled=true;box.selectEndpoint(1);assert.equal(scalar,0);
  for(const stop of boxSubscriptions)stop();
  // Ripple width uses the same parameter owner and preserves fractional values
  // through preview, cancellation and confirmation without touching its sibling.
  const {RIPPLE_CONTROLS,normalizeRipples}=await import('../src/scene/rippleSettings.ts');
  const width=RIPPLE_CONTROLS.find(c=>c.key==='width');
  let ripples=normalizeRipples(undefined),ripplePreview;
  const rippleWidth=makeBox(width.label,width.min,width.max,()=>ripples.click.width,n=>{ripples=normalizeRipples({...ripples,click:{...ripples.click,width:n}});},{step:width.step,preview:n=>{ripplePreview=n;}});
  const rippleInput=rippleWidth.valueBox.children[0];
  await rippleInput.onclick({detail:1,clientX:120,clientY:110});
  parameter.preview(.3);assert.equal(rippleInput.value,'0.3');assert.equal(ripplePreview,.3);assert.equal(ripples.click.width,24);
  rippleWidth.cancelValueEdit();assert.equal(ripplePreview,undefined);assert.equal(rippleInput.value,'24');
  await rippleInput.onclick({detail:1,clientX:120,clientY:110});
  parameter.commit(.1);await Promise.resolve();assert.equal(ripples.click.width,.1);assert.equal(ripples.movement.width,17);assert.equal(rippleInput.value,'0.1');
  for(const stop of boxSubscriptions)stop();
 }finally{for(const [key,value]of Object.entries(saved))if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
});

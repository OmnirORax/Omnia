import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const script=readFileSync(new URL('../native/quest-probe/app/src/main/assets/controller-mouse.js',import.meta.url),'utf8');
test('host disables only automatic web soft keyboard while preserving the original field hint',()=>{
 class Element {
  constructor(inputmode=null){this.mode=inputmode;this.disabled=false;this.readOnly=false;}
  closest(){return this;}
  get inputMode(){return this.mode??'';}
  getAttribute(){return this.mode;}
  setAttribute(_name,value){this.mode=value;}
  removeAttribute(){this.mode=null;}
  contains(other){return other===this;}
 }
 class HTMLInputElement extends Element{type='text';}
 class HTMLTextAreaElement extends Element{}
 const listeners=new Map(),add=(type,fn)=>{const list=listeners.get(type)??[];list.push(fn);listeners.set(type,list);};
 const initial=new HTMLInputElement('email'),document={documentElement:{dataset:{}},activeElement:null,addEventListener:add};
 const window={addEventListener:add};runInNewContext(script,{Element,Node:Element,HTMLInputElement,HTMLTextAreaElement,document,window});
 const emit=(type,event)=>{for(const fn of listeners.get(type)??[])fn(event);};
 emit('pointerdown',{button:0,target:initial});assert.equal(initial.inputMode,'none');
 const text=new HTMLTextAreaElement();emit('focusin',{target:text});assert.equal(initial.inputMode,'email');assert.equal(text.inputMode,'none');
 emit('focusout',{target:text,relatedTarget:null});assert.equal(text.inputMode,'');
 const numeric=new HTMLInputElement('decimal');emit('pointerdown',{button:0,target:numeric});assert.equal(numeric.inputMode,'decimal');
});

test('stick dictation keeps the live editor and leaves middle-click unchanged elsewhere',()=>{
 const listeners=new Map(),add=(type,fn)=>{const list=listeners.get(type)??[];list.push(fn);listeners.set(type,list);};
 const emit=(type,event)=>{for(const fn of listeners.get(type)??[])fn(event);};
 const events=[],insertions=[];
 let target;
 class Element {
  isConnected=true;disabled=false;readOnly=false;
  get inputMode(){return '';}
  closest(selector){return selector==='input,textarea,[contenteditable]'&&this instanceof HTMLInputElement?this:null;}
  contains(other){return other===this;}
  focus(){document.activeElement=this;}
  dispatchEvent(event){events.push(event.type);return true;}
  getAttribute(){return null;}
  setAttribute(){}
  removeAttribute(){}
 }
 class HTMLInputElement extends Element{type='text';}
 class HTMLTextAreaElement extends Element{}
 class MouseEvent{constructor(type){this.type=type;}}
 const document={documentElement:{dataset:{}},activeElement:null,addEventListener:add,
  elementFromPoint:()=>target,execCommand:(command,_ui,text)=>{insertions.push([command,text,document.activeElement]);return true;}};
 const window={addEventListener:add};
 runInNewContext(script,{Element,Node:Element,HTMLInputElement,HTMLTextAreaElement,document,window,PointerEvent:MouseEvent,MouseEvent,innerWidth:100,innerHeight:100});
 const bridge=window.__omniumQuestMouse;
 const edge=(down,enabled=true)=>bridge.edge('r',1,1,down,.5,.5,.5,false,false,false,false,enabled);
 const field=new HTMLInputElement();target=field;
 edge(true);const id=edge(false);
 assert.match(id,/^voice-/);assert.equal(document.activeElement,field);assert.deepEqual(events,[]);
 assert.equal(bridge.finishVoice(id,'spoken words'),true);
 assert.deepEqual(insertions,[['insertText','spoken words',field]]);
 edge(true);const stale=edge(false);
 emit('focusout',{target:field,relatedTarget:null});document.activeElement=null;
 assert.equal(bridge.finishVoice(stale,'do not insert'),false);
 target=new Element();edge(true);edge(false);
 assert.deepEqual(events,['pointerdown','mousedown','pointerup','mouseup','auxclick']);
 events.length=0;target=field;edge(true,false);edge(false,false);
 assert.deepEqual(events,['pointerdown','mousedown','pointerup','mouseup','auxclick']);
 events.length=0;target=new HTMLInputElement();target.type='password';
 edge(true);assert.equal(edge(false),undefined);
 assert.deepEqual(events,['pointerdown','mousedown','pointerup','mouseup','auxclick']);

 // Grip-first chord and trigger-first chord are both consumed only on an editor.
 const grip=(down)=>bridge.edge('r',2,2,down,.5,.5,.5,false,false,false,false,true);
 target=field;events.length=0;
 grip(true);assert.deepEqual(events,[]);
 assert.equal(bridge.keyboardChord('r',.5,.5,.5,true),true);grip(false);
 assert.deepEqual(events,[]);assert.equal(document.activeElement,field);
 assert.equal(bridge.keyboardChord('r',.5,.5,.5,false),true);grip(true);grip(false);
 assert.deepEqual(events,[]);
 // Ordinary right click on a text field still works without a chord.
 grip(true);grip(false);
 assert.deepEqual(events,['pointerdown','mousedown','contextmenu','pointerup','mouseup','auxclick']);
 events.length=0;target=new Element();
 assert.equal(bridge.keyboardChord('r',.5,.5,.5,true),false);
 grip(true);assert.deepEqual(events,['pointerdown','mousedown','contextmenu']);grip(false);
});

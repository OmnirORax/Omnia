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

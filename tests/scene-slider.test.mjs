import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneSlider} from '../src/scene/sceneSlider.ts';
class Element{
 attrs=new Map();children=[];value='';
 append(...children){this.children.push(...children);}
 setAttribute(key,value){this.attrs.set(key,value);}
 getAttribute(key){return this.attrs.get(key)??null;}
 hasAttribute(key){return this.attrs.has(key);}
 removeAttribute(key){this.attrs.delete(key);}
 get valueAsNumber(){return Number(this.value);}
}
test('live slider number has one temporary native paint owner across the drag',()=>{
 const old=globalThis.document;globalThis.document={createElement:()=>new Element()};
 try{
  const subscriptions=[],syncs=[],body=new Element(),previews=[];let current=0;
  const make=sceneSlider(body,subscriptions,run=>run(),syncs,()=>{},()=>false);
  const row=make('Spread',0,100,()=>current,n=>{current=n;},{previewInterval:0,preview:n=>previews.push(n)});
  const [,input,output]=row.children;syncs[0]();
  assert.equal(output.hasAttribute('data-ui-paint-owner'),false);
  for(const n of [10,20,30]){input.value=String(n);input.oninput();assert.equal(output.hasAttribute('data-ui-paint-owner'),true);assert.equal(output.value,String(n));}
  input.onchange();assert.equal(current,30);assert.equal(output.hasAttribute('data-ui-paint-owner'),false);assert.deepEqual(previews,[10,20,30,undefined]);
  input.value='40';input.oninput();input.onblur();assert.equal(output.hasAttribute('data-ui-paint-owner'),false);assert.equal(output.value,'30');assert.equal(current,30);
 }finally{globalThis.document=old;}
});

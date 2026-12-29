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
  const row=make('Spread',0,100,()=>current,n=>{current=n;},{preview:n=>previews.push(n)});
  const [,input,output]=row.children;syncs[0]();
  assert.equal(output.hasAttribute('data-ui-paint-owner'),false);
  for(const n of [10,20,30]){input.value=String(n);input.oninput();assert.equal(output.hasAttribute('data-ui-paint-owner'),true);assert.equal(output.value,String(n));}
  input.onchange();assert.equal(current,30);assert.equal(output.hasAttribute('data-ui-paint-owner'),false);assert.deepEqual(previews,[10,20,30,undefined]);
  input.value='40';input.oninput();input.onblur();assert.equal(output.hasAttribute('data-ui-paint-owner'),false);assert.equal(output.value,'30');assert.equal(current,30);
 }finally{globalThis.document=old;}
});


test('opt-in preview throttle coalesces latest value and cancels pending work on commit',t=>{
 const old=globalThis.document;globalThis.document={createElement:()=>new Element()};
 let now=0,sequence=0;const tasks=new Map();
 t.mock.method(performance,'now',()=>now);
 t.mock.method(globalThis,'setTimeout',(fn,delay)=>{tasks.set(++sequence,{fn,delay});return sequence;});
 t.mock.method(globalThis,'clearTimeout',id=>tasks.delete(id));
 try{
  const previews=[],subscriptions=[],syncs=[];let current=0;
  const make=sceneSlider(new Element(),subscriptions,run=>run(),syncs,()=>{},()=>false);
  const row=make('Fill intensity',0,200,()=>current,n=>{current=n;},{previewInterval:16,preview:n=>previews.push(n)});
  const [,input,output]=row.children;syncs[0]();
  const sample=n=>{input.value=String(n);input.oninput();assert.equal(output.value,String(n));};
  sample(10);now=2;sample(20);now=4;sample(30);
  assert.deepEqual(previews,[10]);assert.equal(tasks.size,1);
  const [id,task]=[...tasks][0];assert.equal(task.delay,14);now=16;tasks.delete(id);task.fn();
  assert.deepEqual(previews,[10,30]);
  now=18;sample(40);assert.equal(tasks.size,1);input.onchange();
  assert.equal(current,40);assert.equal(tasks.size,0);assert.deepEqual(previews,[10,30,undefined]);
  now=20;sample(50);assert.equal(previews.at(-1),50);now=21;sample(60);row.cancelValueEdit();assert.equal(tasks.size,0);assert.equal(current,40);
 }finally{globalThis.document=old;}
});

test('committing the representative value still resolves mixed carrier values',()=>{
 const old=globalThis.document;globalThis.document={createElement:()=>new Element()};
 try{
  let commits=0,mixed=true;
  const make=sceneSlider(new Element(),[],run=>run(),[],()=>{},()=>false);
  const row=make('Saturation %',0,200,()=>100,()=>{commits++;mixed=false;},{mixed:()=>mixed});
  const [,input]=row.children;input.value='100';input.onchange();
  assert.equal(commits,1);input.onchange();assert.equal(commits,1);
 }finally{globalThis.document=old;}
});

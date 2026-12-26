import test from 'node:test';
import assert from 'node:assert/strict';
import {sliderIncrementPreference} from '../src/ui/sliderIncrementPreference.ts';
test('confirmed increments persist independently across control recreation',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}});
 try{
  const root=id=>({id,isConnected:true,tagName:'INPUT',getAttribute:()=>null,parentElement:null});
  const a=root('a'),b=root('b'),p=sliderIncrementPreference(()=> 'Amount');
  p.save(a,0.25,'1/4');p.save(b,3);
  assert.deepEqual(p.read(a),{value:.25,expression:'1/4'});
  const next=sliderIncrementPreference(()=> 'Amount');
  assert.equal(next.read(root('a')).value,.25);assert.equal(next.read(root('b')).value,3);
  assert.equal(next.read(root('c')),undefined);next.save(root('a'),NaN);assert.equal(next.read(root('a')).value,.25);
 }finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}
});

test('increment and multiplier are independent for labelled fields, including reused nodes',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}});
 try{
  const owner=label=>({label,isConnected:true,tagName:'INPUT',getAttribute:()=>null,parentElement:null});
  const contour=owner('Contour'),other=owner('Other');
  const labelFor=root=>root.label;
  const increments=sliderIncrementPreference(labelFor),multipliers=sliderIncrementPreference(labelFor,'multiply');
  increments.save(contour,.1);
  assert.equal(increments.read(other),undefined);
  increments.save(other,1);
  assert.equal(increments.read(contour).value,.1);
  multipliers.save(contour,.1);
  assert.equal(multipliers.read(other),undefined);
  multipliers.save(other,1);
  assert.equal(multipliers.read(contour).value,.1);
  const reopened=owner('Contour');
  assert.equal(increments.read(reopened).value,.1);
  assert.equal(multipliers.read(reopened).value,.1);
  reopened.label='Other';
  assert.equal(increments.read(reopened).value,1);
  assert.equal(multipliers.read(reopened).value,1);
  reopened.label='Contour';reopened.isConnected=true;
  assert.equal(increments.read(reopened).value,.1);
  reopened.isConnected=false;
  increments.save(reopened,.2);
  assert.equal(increments.read(owner('Contour')).value,.2);
 }finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}
});

test('labelled window preferences survive reopening in a different window order',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}});
 try{
  const owner=(title,index)=>{const body={tagName:'BODY',children:[]},host={tagName:'DIV',isConnected:true,parentElement:body,children:[],getAttribute:()=>null};body.children[index]=host;const window={tagName:'SECTION',isConnected:true,parentElement:host,children:[],getAttribute:k=>k==='role'?'dialog':k==='aria-label'?title:null};host.children.push(window);const field={tagName:'INPUT',isConnected:true,parentElement:window,getAttribute:()=>null};window.children.push(field);return field;};
  const prefs=sliderIncrementPreference(()=> 'Contour');prefs.save(owner('Appearance',0),.1);
  assert.equal(sliderIncrementPreference(()=> 'Contour').read(owner('Appearance',2)).value,.1);
  assert.equal(prefs.read(owner('Other',2)),undefined);
 }finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}
});

test('explicitly aliased slider projections share increments and reload them across sessions',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),data=new Map();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}});
 try{
  const owner=(id,alias)=>({id,alias,isConnected:true,tagName:'INPUT',getAttribute:()=>null,parentElement:null});
  const panel=owner('panel','global-transparency'),shortcut=owner('shortcut','global-transparency'),other=owner('other');
  const prefs=()=>sliderIncrementPreference(()=> 'Transparency %','increment',root=>root.alias);
  const a=prefs();
  a.save(panel,.1);
  assert.equal(a.read(shortcut).value,.1);
  a.save(shortcut,2);
  assert.equal(a.read(panel).value,2);
  assert.equal(a.read(other),undefined);
  assert.equal(prefs().read(owner('new-panel','global-transparency')).value,2);
 }finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}
});

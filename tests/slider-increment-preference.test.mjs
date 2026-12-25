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

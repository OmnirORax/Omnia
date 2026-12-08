import test from 'node:test';
import assert from 'node:assert/strict';
import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
import {createStore} from '../src/core/store.ts';
import {captureAutoColorPreset,applyAutoColorPreset,matchingAutoColorPreset} from '../src/scene/autoColorPresets.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION} from '../src/properties/uiEmission.ts';
import {DEFAULT_UI_EMISSION_V4} from '../src/properties/uiEmissionV4.ts';

for(const mode of ['image','image-v2','image-v4'])test(mode+' preset selection is derived from undo, redo and branch state',()=>{
 const journal=createActionHistory(),saved=new Map(),storage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},store=createStore(storage,journal);
 const change=(value)=>store.change(w=>{
  const delta=mode==='image'?{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:value}}:
   mode==='image-v4'?{uiEmissionV4:{...DEFAULT_UI_EMISSION_V4,enabled:true,saturation:value}}:{absolutePixelSaturation:value};
  configureImageColorRule(w,undefined,delta,true);
 });
 change(.5);const a=captureAutoColorPreset(store.world,undefined,mode,'A');
 change(.8);const b=captureAutoColorPreset(store.world,undefined,mode,'B');
 const match=()=>matchingAutoColorPreset(store.world,undefined,mode,[a,b]);
 assert.equal(match(),'B');
 store.change(w=>applyAutoColorPreset(w,undefined,mode,a));assert.equal(match(),'A');
 assert.equal(journal.travel('undo'),1);assert.equal(match(),'B');
 assert.equal(journal.travel('redo'),1);assert.equal(match(),'A');
 const id=journal.branches.create('Experiment');change(.6);assert.equal(match(),'');
 journal.branches.switchTo(null);assert.equal(match(),'A');
 journal.branches.switchTo(id);assert.equal(match(),'');
});

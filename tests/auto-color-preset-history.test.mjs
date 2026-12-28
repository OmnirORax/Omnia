import test from 'node:test';
import assert from 'node:assert/strict';
import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
import {createStore} from '../src/core/store.ts';
import {captureAutoColorPreset,applyAutoColorPreset,matchingAutoColorPreset} from '../src/scene/autoColorPresets.ts';
import {configureImageColorRule} from '../src/scene/autoColors.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW} from '../src/properties/uiEmission.ts';

for(const mode of ['image'])test(mode+' preset selection is derived from undo, redo and branch state',()=>{
 const journal=createActionHistory(),saved=new Map(),storage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)},store=createStore(storage,journal);
 const change=(value)=>store.change(w=>{
  const delta={uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:value}};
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

test('applying an older preset restores its name and clears optional settings of the previous preset',()=>{
 const store=createStore({getItem:()=>null,setItem(){}});
 store.change(w=>configureImageColorRule(w,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:.6}},true));
 const saved=captureAutoColorPreset(store.world,undefined,'image','Original');
 const legacy={...saved,settings:{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:.6}},paint:{}};
 store.change(w=>configureImageColorRule(w,undefined,{uiEmission:{...DEFAULT_UI_EMISSION,enabled:true,saturation:1.2,nearTextRadius:7,glow:{...DEFAULT_AC_GLOW,stops:5}},motifMapping:true,motifChannels:['background']},true));
 assert.equal(matchingAutoColorPreset(store.world,undefined,'image',[legacy]),'');
 store.change(w=>applyAutoColorPreset(w,undefined,'image',legacy));
 assert.equal(matchingAutoColorPreset(store.world,undefined,'image',[legacy]),'Original');
 const settings=store.world.appearance.imageColors.default.imageV2;
 assert.equal(settings.uiEmission.nearTextRadius,undefined);
 assert.equal(settings.uiEmission.glow.stops,DEFAULT_AC_GLOW.stops);
 assert.equal(settings.motifMapping,true);
 assert.deepEqual(settings.motifChannels,['background']);
});

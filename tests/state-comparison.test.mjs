import test from 'node:test';
import assert from 'node:assert/strict';
import {createStateComparison} from '../src/composer/runtime/ui/stateComparison.ts';
import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
import {createTransientStore} from '../src/composer/runtime/ui/transientStore.ts';
import {createStore} from '../src/core/store.ts';

test('one capture compares several state owners without modifying their committed states',()=>{
 const comparison=createStateComparison(),a=createTransientStore({saturation:1,spread:20}),b=createTransientStore({weight:400});
 for(const [id,store]of [['a',a],['b',b]])comparison.register(id,{read:store.getCommittedSnapshot,show:store.setPreview,clear:store.clearPreview});
 comparison.capture();a.set({saturation:2,spread:50});b.set({weight:700});
 comparison.toggle();assert.equal(comparison.mode,'before');
 assert.deepEqual(a.getSnapshot(),{saturation:1,spread:20});assert.deepEqual(b.getSnapshot(),{weight:400});
 assert.deepEqual(a.getCommittedSnapshot(),{saturation:2,spread:50});assert.deepEqual(b.getCommittedSnapshot(),{weight:700});
 a.set({saturation:1.5,spread:60});assert.equal(a.getSnapshot().saturation,1);
 comparison.toggle();assert.equal(comparison.mode,'after');assert.deepEqual(a.getSnapshot(),{saturation:1.5,spread:60});assert.equal(b.getSnapshot().weight,700);
 comparison.toggle();assert.equal(a.getSnapshot().saturation,1);
 comparison.clear();assert.equal(comparison.mode,'none');assert.equal(a.getSnapshot().saturation,1.5);
});

test('comparison never calls history writes or consumes undo or redo',()=>{
 const history=createActionHistory(),store=createTransientStore({value:1});let writes=0;
 history.register('owner',{read:store.getCommittedSnapshot,write:next=>{writes++;store.set(next);},comparison:{read:store.getCommittedSnapshot,show:store.setPreview,clear:store.clearPreview}});
 history.comparison.capture();const before=store.getCommittedSnapshot();store.set({value:2});history.record('owner',before,store.getCommittedSnapshot(),['settings'],[]);
 const undo=history.candidates('undo').length;
 history.comparison.toggle();history.comparison.toggle();
 assert.equal(writes,0);assert.equal(history.candidates('undo').length,undo);
 assert.equal(history.travel('undo'),1);assert.equal(store.getSnapshot().value,1);
 assert.equal(history.travel('redo'),1);assert.equal(store.getSnapshot().value,2);
});

test('baseline is cloned once and failed previews clear previously shown owners',()=>{
 const comparison=createStateComparison(),value={x:1};let shown=false,cleared=false;
 comparison.register('first',{read:()=>value,show:next=>{shown=next.x===1;},clear:()=>{cleared=true;}});
 comparison.register('broken',{read:()=>null,show:()=>{throw Error('preview failed');},clear:()=>{}});
 comparison.capture();value.x=9;
 assert.throws(()=>comparison.toggle(),/preview failed/);assert.ok(shown&&cleared);assert.equal(comparison.mode,'after');
});

test('undefined is a valid captured value; unregister restores the editable state',()=>{
 const comparison=createStateComparison(),store=createTransientStore(undefined);
 const unregister=comparison.register('owner',{read:store.getCommittedSnapshot,show:store.setPreview,clear:store.clearPreview});
 comparison.capture();store.set({value:3});comparison.toggle();assert.equal(store.getSnapshot(),undefined);
 unregister();assert.equal(comparison.mode,'none');assert.deepEqual(store.getSnapshot(),{value:3});
});

test('workspace comparison is presentation-only: no persistence, history or committed subscription changes',()=>{
 const history=createActionHistory(),saved=new Map(),storage={getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};
 const store=createStore(storage,history);let writes=0,previews=0;
 store.subscribe(()=>writes++);store.subscribePresentation(()=>previews++);
 const original=store.world.settings.latticeScale;
 history.comparison.capture();store.change(world=>{world.settings.latticeScale=2;});
 const committed=store.world,savedAfter=[...saved],undoCount=history.candidates('undo').length;
 history.comparison.toggle();
 assert.equal(store.presentationWorld.settings.latticeScale,original);
 assert.equal(store.world,committed);assert.deepEqual([...saved],savedAfter);assert.equal(writes,1);assert.equal(previews,1);
 history.comparison.toggle();
 assert.equal(store.presentationWorld,committed);assert.deepEqual([...saved],savedAfter);
 assert.equal(writes,1);assert.equal(previews,2);assert.equal(history.candidates('undo').length,undoCount);
 assert.equal(history.travel('undo'),1);assert.equal(store.world.settings.latticeScale,original);
 assert.equal(history.travel('redo'),1);assert.equal(store.world.settings.latticeScale,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createActionHistory} from '../src/composer/runtime/ui/actionHistory.ts';
import {createStore} from '../src/core/store.ts';
const memory=()=>{const saved=new Map();return {saved,getItem:key=>saved.get(key)??null,setItem:(key,value)=>saved.set(key,value)};};
const setup=()=>{const journal=createActionHistory(),storage=memory(),store=createStore(storage,journal);journal.branches.attachStorage(storage);return {journal,storage,store,branches:journal.branches};};
test('named editable workspace branches isolate Main and compose disjoint changes',()=>{
 const {journal,store,branches,storage}=setup();
 const initial=store.world;
 store.change(w=>{w.settings.latticeScale=3;});
 const savedMain=store.mainWorld,mainBytes=storage.getItem('omnium.v2.world.2'),mainUndo=journal.candidates('undo').length;
 const a=branches.create('Scale');store.change(w=>{w.settings.latticeScale=5;});
 assert.equal(store.world.settings.latticeScale,5);assert.equal(store.mainWorld,savedMain);assert.equal(storage.getItem('omnium.v2.world.2'),mainBytes);
 assert.equal(journal.candidates('undo').length,1);assert.equal(journal.travel('undo'),1);assert.equal(store.world.settings.latticeScale,3);assert.equal(journal.travel('redo'),1);
 branches.switchTo(null);assert.equal(store.world.settings.latticeScale,3);assert.equal(journal.candidates('undo').length,mainUndo);
 const b=branches.create('Names');store.change(w=>{w.settings.names='all';});
 branches.switchTo(a);assert.equal(store.world.settings.latticeScale,5);assert.equal(store.world.settings.names,initial.settings.names);
 branches.merge(a);assert.equal(branches.active,null);assert.equal(store.mainWorld.settings.latticeScale,5);
 branches.switchTo(b);assert.equal(store.world.settings.latticeScale,5);assert.equal(store.world.settings.names,'all');
 branches.merge(b);assert.equal(store.mainWorld.settings.latticeScale,5);assert.equal(store.mainWorld.settings.names,'all');
 assert.equal(journal.travel('undo'),1);assert.equal(store.world.settings.names,initial.settings.names);assert.equal(store.world.settings.latticeScale,5);
 assert.equal(journal.travel('redo'),1);assert.equal(store.world.settings.names,'all');
 assert.equal(branches.list.length,2);
});
test('overlapping deltas require explicit overwrite and saved choices remain reusable',()=>{
 const {store,branches}=setup();
 const a=branches.create('A');store.change(w=>{w.settings.latticeScale=2;});branches.switchTo(null);
 store.change(w=>{w.settings.latticeScale=3;});
 branches.switchTo(a);assert.equal(store.world.settings.latticeScale,2);assert.equal(branches.conflicts().length,1);
 assert.throws(()=>branches.merge(),/overlapping/);assert.equal(store.mainWorld.settings.latticeScale,3);
 branches.merge(a,true);assert.equal(store.mainWorld.settings.latticeScale,2);
 store.change(w=>{w.settings.latticeScale=4;});branches.switchTo(a);assert.equal(store.world.settings.latticeScale,2);
 branches.switchTo(null);assert.equal(store.world.settings.latticeScale,4);
});
test('stored patches restore without loading an entire saved world',()=>{
 const {storage,store,branches}=setup();
 const a=branches.create('Persistent');store.change(w=>{w.settings.latticeScale=7;});branches.flush();branches.switchTo(null);
 const next=createActionHistory(),reopened=createStore(storage,next);next.branches.attachStorage(storage);
 assert.equal(next.branches.list[0].name,'Persistent');assert.equal(reopened.world.settings.latticeScale,1);
 next.branches.switchTo(a);assert.equal(reopened.world.settings.latticeScale,7);assert.equal(reopened.mainWorld.settings.latticeScale,1);
 next.branches.switchTo(null);
});
test('missing targets cannot be recreated by replaying a leaf delta',()=>{
 const journal=createActionHistory();let value={nodes:{a:{color:'red'}}};
 const read=()=>value,write=v=>{value=v;};
 journal.register('sample',{read,write,branch:{read,write,validate:()=>{}}});
 const b=journal.branches.create();value={nodes:{a:{color:'blue'}}};journal.branches.switchTo(null);
 value={nodes:{}};assert.throws(()=>journal.branches.switchTo(b),/target is no longer available/);assert.deepEqual(value,{nodes:{}});
});
test('Main storage and Main subscribers are not changed by checkout, branch editing or comparison',()=>{
 const {store,branches,journal,storage}=setup();let saves=0;store.subscribeMain(()=>saves++);
 store.change(w=>{w.settings.latticeScale=2;});const bytes=storage.getItem('omnium.v2.world.2');
 const a=branches.create();store.change(w=>{w.settings.latticeScale=3;});journal.comparison.capture();journal.comparison.toggle();journal.comparison.clear();
 branches.switchTo(null);assert.equal(saves,1);assert.equal(storage.getItem('omnium.v2.world.2'),bytes);
 branches.switchTo(a);branches.merge();assert.equal(saves,2);assert.equal(store.mainWorld.settings.latticeScale,3);
});

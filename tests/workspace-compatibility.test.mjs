import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/core/store.ts';
import {checkDirection} from '../scripts/workspace-compatibility/round-trip.mjs';
import {workspaceFixtures} from './fixtures/workspace-compatibility.mjs';

const fixtures=[workspaceFixtures[0]];
const origin={createStore,fixtures};

test('a native world round-trips with JSON object order ignored',()=>{
 const receiver={createStore(storage){
  const store=createStore(storage);
  return {...store,world:Object.fromEntries(Object.entries(store.world).reverse())};
 }};
 assert.deepEqual(checkDirection(origin,receiver),{fixtures:['authored-appearance'],reasons:[]});
});

test('a browser storage recovery message counts as a rejected load',()=>{
 const receiver={createStore(storage){
  return {...createStore(storage),message:'The original save is preserved; saving is paused.'};
 }};
 assert.deepEqual(checkDirection(origin,receiver).reasons,[{
  kind:'load_rejected',stage:'load',fixture:'authored-appearance',
  message:'The original save is preserved; saving is paused.',
 }]);
});

test('a receiver silently dropping a saved field is reported at its JSON pointer',()=>{
 const receiver={createStore(storage){
  const store=createStore(storage),world=structuredClone(store.world);
  delete world.nodes[0].textAppearance.glow;
  return {...store,world};
 }};
 assert.deepEqual(checkDirection(origin,receiver).reasons,[{
  kind:'data_loss',stage:'load',fixture:'authored-appearance',path:'/nodes/0/textAppearance/glow',
 }]);
});

test('a receiver changing a present value only on save is reported',()=>{
 const receiver={createStore(storage){
  const store=createStore(storage);
  return {...store,replace(world){
   const next=structuredClone(world);
   next.nodes[0].textAppearance.glow=1;
   store.replace(next);
  }};
 }};
 assert.deepEqual(checkDirection(origin,receiver).reasons,[{
  kind:'transformation',stage:'save',fixture:'authored-appearance',path:'/nodes/0/textAppearance/glow',
 }]);
});

test('a save to a slot unreadable by the producer fails even when the stale original remains',()=>{
 const receiver={createStore(storage){
  return createStore({
   getItem:key=>storage.getItem(key),
   setItem:(key,text)=>storage.setItem('new-slot:'+key,text),
  });
 }};
 const [failure]=checkDirection(origin,receiver).reasons;
 assert.equal(failure.kind,'load_rejected');
 assert.equal(failure.stage,'reload');
});

test('a fixture failing in its own producer is a fixture error',()=>{
 const broken={createStore,fixtures:[{id:'empty-edit',edit(){}}]};
 assert.deepEqual(checkDirection(broken,origin).reasons,[{
  kind:'fixture_error',stage:'produce',fixture:'empty-edit',message:'The fixture did not produce a save.',
 }]);
});

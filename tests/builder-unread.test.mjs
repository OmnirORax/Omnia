import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuilderUnread} from '../src/text/builderUnread.ts';

test('open document pulses only its chat icon until viewed or closed',()=>{
 const state=createBuilderUnread(),icon=[],paint=active=>icon.push(active);
 let renders=0;
 state.subscribe(()=>renders++);
 state.complete('a',false,paint);
 state.complete('a',false,paint);
 state.open('b');
 assert.deepEqual(icon,[true]);assert.equal(state.has('a'),false);assert.equal(renders,0);
 state.open('a');state.close('a');
 assert.deepEqual(icon,[true,false]);assert.equal(state.has('a'),false);
 state.complete('a',false,paint);state.close('a');
 assert.deepEqual(icon,[true,false,true,false]);assert.ok(state.has('a'));assert.equal(renders,1);
 state.open('a');assert.ok(!state.has('a'));assert.equal(renders,2);
});
test('deferred close retains only the node pulse, with independent acknowledgment and workspace reset',()=>{
 const state=createBuilderUnread(),icon=[];
 state.complete('a',false);state.close('a');
 state.complete('b',true,v=>icon.push(v));
 assert.deepEqual(icon,[]);
 state.complete('c',false,v=>icon.push(v));
 state.open('b');
 assert.ok(state.has('a'));assert.deepEqual(icon,[true]);
 state.clear();assert.deepEqual(icon,[true,false]);assert.ok(!state.has('a'));
});

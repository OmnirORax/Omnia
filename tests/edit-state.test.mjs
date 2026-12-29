import test from 'node:test';
import assert from 'node:assert/strict';
import {editState} from '../src/core/editState.ts';
test('only accessed fields detach and read-only fields retain their identity',()=>{
 const before={settings:{scale:1},nodes:[{name:'a'}],assets:[{data:'large'}]};
 const next=editState(before,w=>{w.settings.scale=2;assert.equal(w.nodes[0].name,'a');});
 assert.equal(next.nodes,before.nodes);assert.equal(next.assets,before.assets);assert.notEqual(next.settings,before.settings);
 assert.equal(before.settings.scale,1);assert.equal(next.settings.scale,2);
 assert.equal(editState(before,w=>{w.settings.scale=1;}),before);
});
test('existing mutable callback semantics: array mutation, assignment, delete, clone',()=>{
 const before={nodes:[{name:'a'}],settings:{scale:1}};
 const next=editState(before,w=>{w.nodes.push({name:'b'});w.settings={scale:2};delete w.settings;w.extra=structuredClone(w.nodes);});
 assert.deepEqual(next,{nodes:[{name:'a'},{name:'b'}],extra:[{name:'a'},{name:'b'}]});
 assert.deepEqual(before,{nodes:[{name:'a'}],settings:{scale:1}});
 assert.throws(()=>editState(before,w=>{w.nodes[0].name='changed';throw Error('abort');}),/abort/);
 assert.equal(before.nodes[0].name,'a');
});

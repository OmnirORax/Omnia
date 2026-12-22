import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeQuestPointer} from '../src/ui/questPointer.ts';
test('trusted Quest ray retains its event identity and coordinates, with mouse semantics',()=>{
 const event={isTrusted:true,pointerType:'pen',clientX:42,clientY:19,buttons:1,pointerId:7};normalizeQuestPointer(event);
 assert.deepEqual(event,{isTrusted:true,pointerType:'mouse',clientX:42,clientY:19,buttons:1,pointerId:7});
 const synthetic={isTrusted:false,pointerType:'touch'};normalizeQuestPointer(synthetic);assert.equal(synthetic.pointerType,'touch');
});

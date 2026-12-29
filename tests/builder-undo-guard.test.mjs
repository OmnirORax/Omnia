import test from 'node:test';
import assert from 'node:assert/strict';
import {guardBuilderHistoryKeymap} from '../src/text/builderUndoGuard.ts';

test('document Undo/Redo shortcuts are consumed only while Builder is generating',()=>{
 let generating=true,undoCalls=0,redoCalls=0;
 const view={};
 const bindings=guardBuilderHistoryKeymap([
  {key:'Mod-z',run:()=>{undoCalls++;return true;}},
  {key:'Mod-Shift-z',run:()=>{redoCalls++;return true;}}
 ],()=>generating);
 assert.equal(bindings[0].run(view),true);
 assert.equal(bindings[1].run(view),true);
 assert.equal(undoCalls,0);
 assert.equal(redoCalls,0);
 generating=false;
 assert.equal(bindings[0].run(view),true);
 assert.equal(bindings[1].run(view),true);
 assert.equal(undoCalls,1);
 assert.equal(redoCalls,1);
});

test('shift variants are also blocked during Builder generation',()=>{
 let generating=true,calls=0;
 const [binding]=guardBuilderHistoryKeymap([{key:'Mod-z',run:()=>true,shift:()=>{calls++;return true;}}],()=>generating);
 assert.equal(binding.shift({}),true);
 assert.equal(calls,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createImageColorApplication} from '../scene/applyImageColors.ts';
import {createIdleTextWork,TEXT_QUIET_MS} from '../text/idleTextWork.ts';

test('retired node recoloring has no surviving text-write behavior',()=>{
 const writes=[],world={},origin={born:1,at:[0,0,0]},combo={node:'#123456',nodeGlow:'#abcdef'};
 const apply=createImageColorApplication((...args)=>writes.push(args));
 apply(world,combo);apply(world,combo,origin);
 assert.deepEqual(writes,[[world,'nodeDefaults',[],{color:combo.node,glowColor:combo.nodeGlow}],[world,'nodes',[origin],{color:combo.node,glowColor:combo.nodeGlow}]]);
});

test('retired quiet scheduler gates held input and cancels pending work',async()=>{
 const before=globalThis.window;globalThis.window=new EventTarget();let calls=0;
 const work=createIdleTextWork(()=>calls++),wait=()=>new Promise(resolve=>setTimeout(resolve,TEXT_QUIET_MS+45));
 const pointer=type=>Object.assign(new Event(type),{pointerId:1});
 try{
  window.dispatchEvent(pointer('pointerdown'));work.request();await wait();assert.equal(calls,0);
  window.dispatchEvent(pointer('pointerup'));await wait();assert.equal(calls,1);
  work.request();work.cancel();await wait();assert.equal(calls,1);
 }finally{work.dispose();globalThis.window=before;}
});

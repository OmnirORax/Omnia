import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnoseCache} from '../scripts/cache-diagnostics.mjs';

test('diagnostics isolate each change and record provider usage without live calls',async()=>{
 const api={provider:'api'};
 for(const scenario of ['repeat','delta','snapshot','effort','breakpoint']){
  const calls=[];
  const result=await diagnoseCache(api,'gpt-6.2-sol','medium',scenario,undefined,async(...args)=>{
   calls.push(args);args[7]({input:2000,cached:calls.length===1?0:1024,output:4,cacheWrite:0});
  });
  assert.equal(result.rows[1].fresh,976);
  assert.equal(result.rows[1].cached,1024);
  assert.ok(result.rows[1].cost>0);
  assert.equal(calls[0][8],256);
  if(scenario==='snapshot')assert.notEqual(calls[0][2][0].content,calls[1][2][0].content);
  else assert.deepEqual(calls[0][2][0],calls[1][2][0]);
  assert.equal(calls[1][2].length,scenario==='delta'?3:2);
  assert.equal(calls[1][5],scenario==='effort'?'low':'medium');
  assert.equal(calls[1][10],scenario==='breakpoint'?'marked':undefined);
 }
 const unsupported=await diagnoseCache({},'gpt-6.2-sol','medium','breakpoint',undefined,()=>assert.fail());
 assert.ok(unsupported.unsupported);
 const failure=await diagnoseCache(api,'gpt-6.2-sol',undefined,'repeat',undefined,()=>{throw Error('private');});
 assert.equal(failure.rows.length,1);
 assert.equal(failure.rows[0].status,'Failed');
});

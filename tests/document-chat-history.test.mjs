import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localConversation,removeAccountConversations} from '../scripts/document-chat-history.mjs';
import {withLocalStore} from '../scripts/chatgpt-local.mjs';

const profile={clientId:'client',subject:'subject',accessToken:'synthetic-secret'};
const other={...profile,subject:'other'};
const doc=[123,0,1,2],second=[124,0,1,2];

test('completed context survives reopening, stays isolated, and clears through document sync without accepting stale results',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnium-context-'));
 const run=(index,account,document,fn)=>withLocalStore(directory,()=>fn(localConversation(directory,index,account,document)));
 try{
  // Existing credential stores have no conversation files.
  await run(0,profile,doc,async chat=>{
   const first=await chat.input('remember blue');
   assert.deepEqual(first,{revision:'empty',input:[{role:'user',content:'remember blue'}],omitted:0});
   await chat.accept(first.revision,'remember blue','I will.');
  });
  const expected=[{role:'user',content:'remember blue'},{role:'assistant',content:'I will.'},{role:'user',content:'what color?'}];
  let pending;
  await run(0,profile,doc,async chat=>{
   pending=await chat.input('what color?');
   assert.deepEqual(pending.input,expected);
   // A streamed result without acceptance never becomes context.
  });
  await run(0,profile,doc,async chat=>assert.deepEqual((await chat.input('what color?')).input,expected));
  for(const [index,account,document] of [[0,profile,second],[1,profile,doc],[0,other,doc]])await run(index,account,document,async chat=>{
   assert.deepEqual((await chat.input('what color?')).input,[{role:'user',content:'what color?'}]);
  });
  await run(0,profile,doc,async chat=>{
   await chat.sync([]);
   await assert.rejects(chat.accept(pending.revision,'what color?','blue'),/changed in another editor/);
   assert.deepEqual((await chat.input('what color?')).input,[{role:'user',content:'what color?'}]);
  });
  await run(1,profile,doc,async chat=>{
   const first=await chat.input('different account');
   await chat.accept(first.revision,'different account','separate');
  });
  await withLocalStore(directory,()=>removeAccountConversations(directory,0,profile));
  await run(0,profile,doc,async chat=>assert.equal((await chat.input('fresh')).revision,'empty'));
  await run(1,profile,doc,async chat=>assert.equal((await chat.input('fresh')).input.length,3));
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('history preserves the full transcript while bounding inference input',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnium-context-limit-'));
 try{
  const chat=localConversation(directory,0,profile,doc);
  const a='a'.repeat(180000),b='b'.repeat(180000),c='c'.repeat(180000);
  let current=await chat.input(a);await chat.accept(current.revision,a,a);
  current=await chat.input(b);await chat.accept(current.revision,b,b);
  current=await chat.input(c);await chat.accept(current.revision,c,c);
  const next=await chat.input('next');
  assert.equal(next.input.length,7);
  assert.ok(next.omitted>0);
  assert.ok(a.endsWith(next.input[0].content));
  assert.ok(next.input[0].content.length<a.length);
  assert.equal(next.input[2].content,b);
  assert.equal(next.input[4].content,c);
  assert.equal((await chat.inspect()).turns.length,6);
  const large=[{role:'user',content:'x'.repeat(400000)},...Array.from({length:220},()=>({role:'assistant',content:'y'}))];
  await chat.sync(large);
  assert.deepEqual((await chat.inspect()).turns,large);
  assert.equal((await chat.input('next')).input.length,222);
  assert.ok(Buffer.byteLength(JSON.stringify(next.input))<=1000000);
  assert.throws(()=>localConversation(directory,0,profile,['../bad',0,0,0]),/identity/);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('regeneration replaces context without retaining alternate branches',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnium-context-regenerate-'));
 try{
  const chat=localConversation(directory,0,profile,doc);
  await chat.sync([{role:'user',content:'old'},{role:'assistant',content:'old reply'}]);
  const next=await chat.input('edited',0);
  await chat.accept(next.revision,'edited','new reply',0);
  assert.deepEqual((await chat.inspect()).turns,[{role:'user',content:'edited'},{role:'assistant',content:'new reply'}]);
  assert.equal(chat.switchBranch,undefined);
  assert.equal(chat.reset,undefined);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('model budget reserves output space and preserves the newest context',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnium-model-budget-'));
 try{
  const chat=localConversation(directory,0,profile,doc);
  await chat.sync([{role:'user',content:'a'.repeat(30000)},{role:'assistant',content:'recent'}]);
  const small=await chat.input('next',undefined,8192),large=await chat.input('next',undefined,65536);
  assert.equal(small.context.budget,6144);
  assert.ok(small.context.used<=small.context.budget);
  assert.ok(small.omitted>0);assert.equal(large.omitted,0);
  assert.equal(small.input.at(-2).content,'recent');
  await assert.rejects(chat.input('x'.repeat(7000),undefined,8192),/input budget/);
  assert.equal((await chat.inspect()).turns[0].content.length,30000);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('linked snapshots and changes stay ordered around chat turns and count against the budget',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnium-linked-context-'));
 try{
  const chat=localConversation(directory,0,profile,doc),base=[{after:0,content:'source snapshot'}];
  const first=await chat.input('first',undefined,8192,base);
  await chat.accept(first.revision,'first','answer');
  const next=await chat.input('second',undefined,8192,[...base,{after:2,content:'source change'}]);
  assert.deepEqual(next.input.slice(0,2),first.input);
  assert.deepEqual(next.input.map(t=>t.content),['source snapshot','first','answer','source change','second']);
  await assert.rejects(chat.input('next',undefined,8192,[{after:0,content:'x'.repeat(7000)}]),/Connected context exceeds/);
  const regen=await chat.input('regenerated',0,8192,[...base,{after:2,content:'source change'}]);
  assert.deepEqual(regen.input.map(t=>t.content),['source snapshot','source change','regenerated']);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('explicit cache marks preserve the stable prefix and do not mark deltas or the current prompt',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnium-cache-'));
 try{
  const chat=localConversation(directory,0,profile,doc);
  const base=[{after:0,content:'first snapshot',cacheTtl:'30m'},{after:0,content:'second snapshot',cacheTtl:'12h'}];
  const first=await chat.input('first',undefined,8192,base,0,'marked');
  assert.deepEqual(first.input.slice(0,2),base.map(m=>({role:'user',content:[{type:'input_text',text:m.content,prompt_cache_breakpoint:{mode:'explicit',ttl:m.cacheTtl}}]})));
  await chat.accept(first.revision,'first','answer');
  const next=await chat.input('second',undefined,8192,[...base,{after:2,content:'source change'}],0,'marked');
  assert.deepEqual(next.input.slice(0,3),first.input);
  assert.deepEqual(next.input.slice(3).map(m=>m.content),['answer','source change','second']);
  await assert.rejects(chat.input('next',undefined,8192,base),/Invalid connected context/);
  await assert.rejects(chat.input('next',undefined,8192,base,0,'off'),/Invalid connected context/);
  await assert.rejects(chat.input('next',undefined,8192,[{after:0,content:'source',cacheTtl:'forever'}],0,'marked'),/Invalid connected context/);
 }finally{await rm(directory,{recursive:true,force:true});}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {usageLedger,prefixTracker} from '../scripts/chat-usage-ledger.mjs';
import {previewApiCost} from '../scripts/openai-api-models.mjs';
import {removeAccountConversations} from '../scripts/document-chat-history.mjs';

test('local aggregate survives reopen, distinguishes node and account, and retains missing usage',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'omnium-usage-'));
 const profile={clientId:'api',subject:'synthetic',provider:'api'},doc=[1,2,3,4],other=[2,2,3,4];
 try{
  const first=await usageLedger(folder,0,profile);
  first.record(doc,{input:100,output:20,cached:40,reasoning:5},.005);
  first.record(doc,undefined,undefined);
  first.record(other,{input:10,output:2},undefined);
  first.record(undefined,{input:20,output:4},.001);
  await first.save();
  const next=await usageLedger(folder,0,profile),{account,node}=next.summary(doc);
  assert.equal(account.requests,4);assert.equal(node.requests,2);
  assert.equal(node.missingUsage,1);assert.equal(node.unknownCosts,1);
  assert.equal(account.tokens.input,130);assert.equal(account.reported.cached,1);
  assert.equal(account.knownCost,.006);
  assert.equal((await usageLedger(folder,1,profile)).summary(doc).account.requests,0);
  await removeAccountConversations(folder,0,profile);
  assert.equal((await usageLedger(folder,0,profile)).summary(doc).account.requests,0);
 }finally{await rm(folder,{recursive:true,force:true});}
});

test('prefix comparison detects append, changed snapshot and separately changed settings',()=>{
 const tracker=prefixTracker(),doc=[1,2,3,4],message=content=>({role:'user',content});
 const base=[message('source'),message('first')],settings=['model','medium'];
 assert.deepEqual(tracker.compare('a',doc,settings,base),{available:false});
 tracker.remember('a',doc,settings,base);
 assert.equal(tracker.compare('a',doc,settings,[...base,message('delta')]).matching,2);
 assert.equal(tracker.compare('a',doc,settings,[message('new source'),base[1]]).matching,0);
 assert.equal(tracker.compare('a',doc,['model','low'],base).settingsChanged,true);
 assert.equal(tracker.compare('b',doc,settings,base).available,false);
 tracker.remove('a');assert.equal(tracker.compare('a',doc,settings,base).available,false);
});

test('preview distinguishes fresh, hypothetical cached, explicit write and output cap',()=>{
 const quote=previewApiCost('gpt-6.2-sol',100000,1000,'marked',true);
 assert.equal(quote.uncachedInput,.2);
 assert.equal(quote.cachedInput,.01);
 assert.equal(quote.possibleWriteInput,.5);
 assert.equal(quote.outputAtLimit,.01);
 assert.equal(quote.explicitLimit,true);
 assert.equal(previewApiCost('gpt-6.2-sol',100000,undefined,'off',false).cachedInput,undefined);
 assert.equal(previewApiCost('unknown',100,100),undefined);
});

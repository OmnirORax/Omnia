import test from 'node:test';
import assert from 'node:assert/strict';
import {chatFailure,modelCatalog} from '../scripts/local-chatgpt-transport.mjs';

test('local chat reports sanitized inference diagnostics and stage',()=>{
 const message='Inference did not complete successfully. (HTTP 200; Content-Type=missing; event=error; error code=subscription_sharing_usage_limit_exceeded).';
 assert.equal(chatFailure(Error(message),'inference'),'ChatGPT inference: '+message);
 assert.match(chatFailure(Error('Unsupported reasoning effort for this model.'),'inference'),/Unsupported reasoning effort/);
 assert.match(chatFailure(Error('OpenAI request failed (HTTP 401).'),'authorization'),/HTTP 401/);
 assert.match(chatFailure(new DOMException('secret','TimeoutError'),'inference'),/timed out/);
 assert.doesNotMatch(chatFailure(Error('secret credential path'),'credential store'),/secret/);
 assert.doesNotMatch(chatFailure(new SyntaxError('secret token'),'request'),/secret/);
 assert.match(chatFailure(Error('fetch failed',{cause:{code:'ECONNRESET'}}),'inference'),/ECONNRESET/);
});

test('selected account catalog is reused for consecutive messages',async()=>{
 let calls=0;
 const catalog=modelCatalog(async()=>{calls++;return [{slug:'model-a'}];});
 const account={subject:'a'},other={subject:'b'};
 await catalog.refresh(account);
 assert.equal(catalog.allows(account,'model-a'),true);
 assert.equal(catalog.allows(account,'model-a'),true);
 assert.equal(catalog.allows(other,'model-a'),false);
 assert.equal(catalog.allows(account,'unknown'),false);
 assert.equal(calls,1);
});

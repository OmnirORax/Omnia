import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateApiCost,validOutputLimit,supportsCacheBreakpoints} from '../scripts/openai-api-models.mjs';
import {listModels,infer} from '../scripts/chatgpt-local.mjs';

test('API model discovery uses the API catalog shape and exposes supported Instant',async()=>{
 const profile={provider:'api',apiKey:'sk-synthetic-key'};
 const models=await listModels(profile,async(url,request)=>{
  assert.equal(url,'https://api.openai.com/v1/models');assert.equal(request.headers.authorization,'Bearer '+profile.apiKey);
  return Response.json({data:[{id:'chat-latest'},{id:'gpt-6.2-sol'},{id:'image-only'}]});
 });
 assert.deepEqual(models.map(m=>m.slug),['gpt-6.2-sol','chat-latest']);
});
test('standard cost accounts for cache writes, reads, reasoning included in output, and long requests',()=>{
 const usage={input:12000,cached:4000,cacheWrite:7000,cacheWrite30m:3000,cacheWrite12h:4000,output:1000,reasoning:500};
 assert.ok(Math.abs(estimateApiCost('gpt-6.2-sol',usage)-.0399)<1e-10);
 assert.equal(estimateApiCost('gpt-6.2-sol',{...usage,cacheWrite30m:undefined}),undefined);
 const large={input:300000,cached:200000,cacheWrite:0,output:1000};
 assert.ok(Math.abs(estimateApiCost('gpt-6.2-sol',large)-.455)<1e-10);
 assert.equal(estimateApiCost('chat-latest',{input:100,cached:0,output:10}),.0008);
 assert.equal(validOutputLimit(16),true);assert.equal(validOutputLimit(15),false);
});
test('API cap is sent only on paid requests and truncated text retains usage',async()=>{
 const profile={provider:'api',apiKey:'sk-synthetic-key'};let usage,limited=false;
 const text=await infer(profile,'gpt-6.2-sol','hello',()=>{},async(url,req)=>{
  assert.equal(req.headers.authorization,'Bearer '+profile.apiKey);
  const body=JSON.parse(req.body);assert.equal(body.max_output_tokens,64);assert.equal(body.service_tier,'default');assert.equal(body.store,false);
  const events=[{type:'response.output_text.delta',delta:'partial'},{type:'response.incomplete',response:{incomplete_details:{reason:'max_output_tokens'},usage:{input_tokens:100,output_tokens:64,input_tokens_details:{cached_tokens:0,cache_write_tokens:0}}}}];
  return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
 },'low',undefined,u=>{usage=u;},64,()=>{limited=true;});
 assert.equal(text,'partial');assert.equal(usage.output,64);assert.equal(limited,true);
 await assert.rejects(infer({scopes:['chatgpt.tokens.use.direct']},'gpt-6.2-sol','hi',()=>{},()=>assert.fail(),undefined,undefined,undefined,64),/Invalid API output limit/);
});

test('explicit cache mode is scoped to eligible API models and preserves selected input boundaries',async()=>{
 const profile={provider:'api',apiKey:'sk-synthetic-key'};
 const marked=[{role:'user',content:[{type:'input_text',text:'stable source',prompt_cache_breakpoint:{mode:'explicit',ttl:'12h'}}]},{role:'user',content:'question'}];
 assert.equal(supportsCacheBreakpoints('gpt-6.2-sol'),true);
 assert.equal(supportsCacheBreakpoints('chat-latest'),false);
 for(const mode of [undefined,'marked','off']){
  const input=mode==='marked'?marked:[{role:'user',content:'question'}];
  await infer(profile,'gpt-6.2-sol',input,()=>{},async(url,req)=>{
   const body=JSON.parse(req.body);
   assert.deepEqual(body.input,input);
   assert.deepEqual(body.prompt_cache_options,mode?{mode:'explicit'}:undefined);
   return new Response('data: {"type":"response.completed"}\n\n',{headers:{'content-type':'text/event-stream'}});
  },undefined,undefined,undefined,undefined,undefined,mode);
 }
 await assert.rejects(infer(profile,'chat-latest',marked,()=>{},()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,'marked'),/Unsupported prompt cache mode/);
 await assert.rejects(infer({scopes:['chatgpt.tokens.use.direct']},'gpt-6.2-sol',marked,()=>{},()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,'marked'),/Unsupported prompt cache mode/);
});

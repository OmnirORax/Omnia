import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {mkdtemp,readFile,stat,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {authorization,readCallback,verifyIdentity,credentials,accessProfile,signOut,listModels,infer,generateImage,streamText,promptForInference,withLocalStore} from '../scripts/chatgpt-local.mjs';

const plan='chatgpt.tokens.use.direct',now=1700000000;
const profile={clientId:'oaiapp_test',accessToken:'synthetic',refreshToken:'old',idToken:'id',scopes:[plan],expiresAt:0,subject:'subject'};
test('workspace function calling searches validated node metadata and continues to a final response',async()=>{
 const api={provider:'api',apiKey:'sk-synthetic-key'},workspaceNodes=[{label:'Blue portal',position:[1,2,3],origin:{born:10,at:[1,2,3]}},{label:'Red sphere',position:[4,5,6],origin:{born:11,at:[4,5,6]}}];let calls=0,secondInput;const statuses=[];
 const result=await infer(api,'gpt-6.2-sol','find the blue portal',()=>{},async(_url,req)=>{
  const body=JSON.parse(req.body);calls++;
  if(calls===1){assert.equal(body.tool_choice,'auto');assert.equal(body.tools[0].type,'function');assert.equal(body.tools[0].name,'search_workspace_nodes');assert.equal(body.tools[0].strict,true);
   return events(['data: '+JSON.stringify({type:'response.completed',response:{output:[{type:'function_call',name:'search_workspace_nodes',call_id:'call-1',arguments:JSON.stringify({query:'blue',limit:5})}]}})+'\n\n']);
  }
  secondInput=body.input;return events(['data: '+JSON.stringify({type:'response.output_text.delta',delta:'Found Blue portal.'})+'\n\n','data: '+JSON.stringify({type:'response.completed',response:{output:[]}})+'\n\n']);
 },undefined,undefined,undefined,undefined,undefined,undefined,{workspaceTools:true,workspaceNodes,onToolStatus:status=>statuses.push(status)});
 assert.equal(calls,2);assert.equal(result,'Found Blue portal.');assert.deepEqual(statuses,[{name:'search_workspace_nodes',status:'running'},{name:'search_workspace_nodes',status:'completed'}]);
 const output=secondInput.find(item=>item.type==='function_call_output');assert.equal(output.call_id,'call-1');
 const parsed=JSON.parse(output.output);assert.equal(parsed.totalMatches,1);assert.equal(parsed.matches[0].label,'Blue portal');
 await assert.rejects(infer(api,'unknown-model','x',()=>{},async()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,undefined,{workspaceTools:true,workspaceNodes}),/unavailable for this account or model/);
});

test('reasoning summaries are opt-in, API-only and streamed separately from answer text',async()=>{
 const api={provider:'api',apiKey:'sk-synthetic-key'};let payload,summary='';
 const result=await infer(api,'gpt-6.2-sol','hi',()=>{},async(_url,req)=>{
  payload=JSON.parse(req.body);
  return events(['data: '+JSON.stringify({type:'response.reasoning_summary_text.delta',delta:'Checking the constraints. '})+'\n\n','data: '+JSON.stringify({type:'response.output_text.delta',delta:'Done.'})+'\n\n','data: '+JSON.stringify({type:'response.completed'})+'\n\n']);
 },undefined,undefined,undefined,undefined,undefined,undefined,{reasoningSummary:true,onReasoningSummary:delta=>summary+=delta});
 assert.deepEqual(payload.reasoning,{summary:'auto'});assert.equal(result,'Done.');assert.equal(summary,'Checking the constraints. ');
 await assert.rejects(infer({scopes:[plan]},'gpt-6.2-sol','hi',()=>{},()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,undefined,{reasoningSummary:true}),/unavailable for this account or model/);
});

test('image generation uses the paid API key, bounded settings and returns WebP data',async()=>{
 const api={provider:'api',apiKey:'sk-synthetic-key'};let request;
 const result=await generateImage(api,'A clean blue geometric flower',{size:'1024x1024',quality:'medium'},async(url,options)=>{
  request={url,headers:options.headers,body:JSON.parse(options.body)};
  return Response.json({model:'gpt-image-2.6-flare',data:[{b64_json:'UklGRg=='}]});
 });
 assert.equal(request.url,'https://api.openai.com/v1/images/generations');
 assert.equal(request.headers.authorization,'Bearer '+api.apiKey);
 assert.deepEqual(request.body,{model:'gpt-image-2.6-flare',prompt:'A clean blue geometric flower',n:1,size:'1024x1024',quality:'medium',output_format:'webp',output_compression:80});
 assert.equal(result.dataUrl,'data:image/webp;base64,UklGRg==');
 await assert.rejects(generateImage(profile,'make an image'),/paid API account/);
 await assert.rejects(generateImage(api,'x'.repeat(4001)),/4,000 characters/);
});

test('registration uses PKCE and accepts only its own issued callback',()=>{
 const attempt=authorization({hostId:'urn:uuid:test',redirectUri:'http://127.0.0.1:1024/auth/callback'});
 const params=attempt.url.searchParams;
 assert.equal(params.get('client_id'),'dynamic_agent_client');
 assert.equal(params.get('agent_name_hint'),'Omnia');
 assert.equal(params.get('code_challenge'),createHash('sha256').update(attempt.verifier).digest('base64url'));
 assert.equal(params.get('redirect_uri'),attempt.redirectUri);
 const cb=new URL(attempt.redirectUri);
 cb.search=new URLSearchParams({state:attempt.state,code:'code',client_id:'oaiapp_test'});
 assert.deepEqual(readCallback(cb,attempt),{code:'code',clientId:'oaiapp_test'});
 cb.searchParams.set('state','wrong');assert.throws(()=>readCallback(cb,attempt),/state/);
 const again=authorization({hostId:'urn:uuid:test',redirectUri:attempt.redirectUri,profile});
 assert.equal(again.url.searchParams.has('agent_name_hint'),false);
 cb.search=new URLSearchParams({state:again.state,code:'code',client_id:'other'});assert.throws(()=>readCallback(cb,again),/registration/);
});
test('ID token verifies signature, nonce, issuer, audience and expiration',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...publicKey.export({format:'jwk'}),kid:'test',alg:'RS256'};
 const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const token=overrides=>{
  const data=encode({alg:'RS256',kid:'test'})+'.'+encode({iss:'https://auth.openai.com',aud:'oaiapp_test',sub:'subject',nonce:'nonce',iat:now,exp:now+60,...overrides});
  return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url');
 };
 assert.equal(verifyIdentity(token({}),[jwk],profile.clientId,'nonce',now).subject,'subject');
 for(const change of [{nonce:'wrong'},{iss:'wrong'},{aud:'wrong'},{exp:now-1},{azp:'other'},{iat:now+100}])assert.throws(()=>verifyIdentity(token(change),[jwk],profile.clientId,'nonce',now),/claims/);
 const parts=token({}).split('.');parts[1]=encode({sub:'forged'});assert.throws(()=>verifyIdentity(parts.join('.'),[jwk],profile.clientId,'nonce',now),/signature/);
});
test('refresh persists rotating credentials before use and respects plan permission',async()=>{
 let saved;
 const result=await accessProfile(profile,async value=>{saved=value;},async(url,request)=>{
  assert.equal(request.body.get('client_id'),'oaiapp_test');
  assert.equal(request.body.get('refresh_token'),'old');
  assert.equal(request.body.has('scope'),false);
  return Response.json({access_token:'new',refresh_token:'rotated',token_type:'Bearer',expires_in:3600});
 });
 assert.equal(result.refreshToken,'rotated');assert.deepEqual(saved,result);
 assert.equal(credentials({access_token:'test',token_type:'Bearer',expires_in:1},undefined).scopes.length,0);
 await assert.rejects(accessProfile({...profile,scopes:[]},()=>{},()=>assert.fail()),/permission/);
});
test('model picker uses visible models in provider order; inference uses required stateless request',async()=>{
 const models=await listModels(profile,async()=>Response.json({models:[{slug:'a',display_name:'A',visibility:'list'},{slug:'b',display_name:'B',visibility:'hidden'}]}));
 assert.deepEqual(models,[{slug:'a',name:'A'}]);
 let delta='';
 const output=await infer(profile,'a','hi',s=>{delta+=s;},async(url,req)=>{
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(req.headers.authorization,'Bearer synthetic');
  assert.deepEqual(JSON.parse(req.body),{model:'a',input:[{role:'user',content:'hi'}],store:false,stream:true});
  return events(['data: {"type":"response.output_text.delta","delta":"he','llo"}\r\n\r\n','data: {"type":"response.completed"}\n\n']);
 });
 assert.equal(output,'hello');assert.equal(delta,output);
});
function events(chunks){return new Response(new ReadableStream({start(c){for(const chunk of chunks)c.enqueue(new TextEncoder().encode(chunk));c.close();}}),{headers:{'content-type':'text/event-stream'}});}
test('partial and failed streams are never successful',async()=>{
 await assert.rejects(streamText(events(['data: {"type":"response.output_text.delta","delta":"partial"}\n\n'])),/before completion/);
 await assert.rejects(streamText(events(['data: {"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}\n\n'])),/Manage usage/);
});
test('synthetic local profiles and host persist separately with owner-only file and exclusive lock',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'omnia-chatgpt-test-'));let host;
 try{
  await withLocalStore(directory,async(state,save)=>{
   host=state.hostId;state.profiles.push(profile);await save();
   await assert.rejects(withLocalStore(directory,()=>assert.fail()),/active/);
  });
  await withLocalStore(directory,async state=>{assert.equal(state.hostId,host);assert.deepEqual(state.profiles,[profile]);});
  assert.equal(JSON.parse(await readFile(join(directory,'connections.json'),'utf8')).version,1);
  if(process.platform!=='win32')assert.equal((await stat(join(directory,'connections.json'))).mode&0o777,0o600);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('sign out clears credentials while retaining registration even when revocation fails',async()=>{
 let saved;
 const result=await signOut(profile,value=>{saved=value;},async()=>{throw Error('offline');});
 assert.equal(result,false);assert.equal(saved.clientId,profile.clientId);assert.equal(saved.subject,profile.subject);
 assert.equal('accessToken' in saved,false);assert.equal('refreshToken' in saved,false);
});


test('non-SSE success exposes bounded safe diagnostics instead of claiming completion',async()=>{
 const result=Response.json({detail:'Bearer secret-token and private prompt'}, {headers:{'x-request-id':'req_test123'}});
 await assert.rejects(streamText(result),error=>{
  assert.match(error.message,/HTTP 200; Content-Type=application\/json; request ID=req_test123; body=JSON detail/);
  assert.doesNotMatch(error.message,/secret-token|private prompt/);return true;
 });
 const wrongType=new Response('data: {"type":"response.completed"}\n\n',{headers:{'content-type':'text/plain'}});
 await assert.rejects(streamText(wrongType),/Content-Type=text\/plain; body=SSE-like/);
});
test('structured errors retain status and known codes without raw body or arbitrary header content',async()=>{
 const result=Response.json({error:{code:'subscription_sharing_usage_limit_exceeded',message:'private token'}},{status:429,headers:{'x-request-id':'arbitrary private header'}});
 await assert.rejects(streamText(result),error=>{
  assert.match(error.message,/HTTP 429; Content-Type=application\/json; body=JSON error; error code=subscription_sharing_usage_limit_exceeded/);
  assert.match(error.message,/Manage usage/);assert.doesNotMatch(error.message,/private/);return true;
 });
 await assert.rejects(streamText(new Response('<html>private content</html>',{status:503,headers:{'content-type':'text/html'}})),/HTTP 503; Content-Type=text\/html; body=HTML\/XML-like/);
 await assert.rejects(streamText(events(['data: {broken private JSON}\n\n'])),error=>{assert.match(error.message,/Invalid inference event JSON/);assert.doesNotMatch(error.message,/private/);return true;});
});
test('failed inference stays in the CLI for an explicit new model and prompt, without automatic retry',async()=>{
 const questions=['','first','/model','2','second','/quit'];const seen=[],messages=[];
 await promptForInference([{slug:'a',name:'A'},{slug:'b',name:'B'}],async()=>questions.shift(),async(model,prompt)=>{
  seen.push([model.slug,prompt]);if(seen.length===1)throw Error('HTTP 200 unexpected stream');return 'ok';
 },{log:message=>messages.push(message),write:()=>{},report:message=>messages.push(message)});
 assert.deepEqual(seen,[['a','first'],['b','second']]);assert.equal(questions.length,0);
 assert.ok(messages.some(message=>message.includes('Connection kept')));
 assert.ok(messages.some(message=>message.includes('Completed.')));
 await promptForInference([{slug:'a',name:'A'}],async()=>'q',()=>assert.fail('must not infer'),{log:()=>{}});
});

test('valid SSE is accepted when the provider omits Content-Type, including split first chunks',async()=>{
 const bytes=new TextEncoder().encode('data: {"type":"response.completed"}\n\n');
 const body=new ReadableStream({start(controller){controller.enqueue(bytes.slice(0,2));controller.enqueue(bytes.slice(2,7));controller.enqueue(bytes.slice(7));controller.close();}});
 const response=new Response(body);
 assert.equal(await streamText(response),'');
});
test('missing Content-Type with a JSON body still reports structured diagnostics',async()=>{
 const response=new Response(new TextEncoder().encode('{"detail":"private payload"}'));
 assert.equal(response.headers.has('content-type'),false);
 await assert.rejects(streamText(response),error=>{
  assert.match(error.message,/Content-Type=missing; body=JSON detail/);
  assert.doesNotMatch(error.message,/private payload/);return true;
 });
});

test('nested SSE errors report bounded messages without exposing credentials or prompt',async()=>{
 const item={type:'error',error:{code:'subscription_sharing_usage_unavailable',message:'Request rejected: Bearer abc123 user@example.com private prompt https://example.com/secret'}};
 await assert.rejects(streamText(events(['data: '+JSON.stringify(item)+'\n\n']),()=>{},['private prompt']),error=>{
  assert.match(error.message,/error code=subscription_sharing_usage_unavailable; message=Request rejected/);
  assert.match(error.message,/Manage usage/);
  assert.doesNotMatch(error.message,/abc123|user@example.com|private prompt|example.com/);return true;
 });
});
test('top-level SSE error message is surfaced when no code is supplied',async()=>{
 await assert.rejects(streamText(events(['data: {"type":"error","message":"Unsupported request parameter"}\n\n'])),/error code=none; message=Unsupported request parameter/);
});

 test('explicit thinking effort is transmitted without changing subscription request',async()=>{
 const questions=['','1','hi','/quit'];
 await promptForInference([{slug:'gpt-6.2-sol',name:'Sol'}],async()=>questions.shift(),async(model,prompt,delta,effort)=>{
 assert.equal(effort,'low');
 return infer(profile,model.slug,prompt,delta,async(url,req)=>{
 assert.deepEqual(JSON.parse(req.body).reasoning,{effort:'low'});
 return events(['data: {"type":"response.output_text.delta","delta":"ok"}\n\n','data: {"type":"response.completed"}\n\n']);
 },effort);
 },{log:()=>{},write:()=>{}});
 assert.equal(questions.length,0);
 await assert.rejects(infer(profile,'gpt-6.2-sol','hi',()=>{},()=>assert.fail(),'none'),/Unsupported reasoning/);
 });

test('continuous conversation retains successful turns, resets explicitly, and excludes failed turns',async()=>{
 const questions=['','first','failed','follow','/new','fresh','/quit'];
 const seen=[];
 await promptForInference([{slug:'a',name:'A'}],async()=>questions.shift(),async(model,prompt,delta,effort,input)=>{
  seen.push(input);
  if(prompt==='failed')throw Error('offline');
  return 'answer '+prompt;
 },{log:()=>{},write:()=>{},report:()=>{}});
 assert.deepEqual(seen[2],[{role:'user',content:'first'},{role:'assistant',content:'answer first'},{role:'user',content:'follow'}]);
 assert.deepEqual(seen[3],[{role:'user',content:'fresh'}]);
 assert.equal(questions.length,0);
 await infer(profile,'a',seen[2],()=>{},async(url,req)=>{
  assert.deepEqual(JSON.parse(req.body).input,seen[2]);
  assert.equal(JSON.parse(req.body).store,false);
  return events(['data: {"type":"response.completed"}\n\n']);
 });
});

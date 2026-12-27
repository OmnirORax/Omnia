import test from 'node:test';
import assert from 'node:assert/strict';
import {chatFailure,modelCatalog,connectionSnapshot,changeConnection,saveSelection} from '../scripts/local-chatgpt-transport.mjs';

test('local chat reports sanitized inference diagnostics and stage',()=>{
 const message='Inference did not complete successfully. (HTTP 200; Content-Type=missing; event=error; error code=subscription_sharing_usage_limit_exceeded).';
 assert.equal(chatFailure(Error(message),'inference'),'ChatGPT inference: '+message);
 assert.match(chatFailure(Error('Unsupported reasoning effort for this model.'),'inference'),/Unsupported reasoning effort/);
 assert.match(chatFailure(Error('OpenAI request failed (HTTP 401).'),'authorization'),/HTTP 401/);
 assert.match(chatFailure(new DOMException('secret','TimeoutError'),'inference'),/timed out/);
 assert.doesNotMatch(chatFailure(Error('secret credential path'),'credential store'),/secret/);
 assert.doesNotMatch(chatFailure(new SyntaxError('secret token'),'request'),/secret/);
 assert.match(chatFailure(Error('fetch failed',{cause:{code:'ECONNRESET'}}),'inference'),/ECONNRESET/);
 assert.match(chatFailure(Object.assign(new Error('spawn EACCES at C:\\private\\codex.exe'),{code:'EACCES'}),'Codex inference'),/Unexpected runtime failure \(Error \[EACCES\]\)\. Details:/);
 assert.doesNotMatch(chatFailure(Object.assign(new Error('ACCESS_TOKEN=secret-token'),{code:'EACCES'}),'Codex inference'),/secret-token/);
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

test('native connections persist safe metadata and selection without exposing credentials or shifting account indices',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {withLocalStore}=await import('../scripts/chatgpt-local.mjs');
 const directory=await mkdtemp(join(tmpdir(),'omnium-native-chat-'));
 const profile={clientId:'client',subject:'subject',email:'account@example.test',accessToken:'private-token',refreshToken:'private-refresh',scopes:['chatgpt.tokens.use.direct']};
 const catalog=modelCatalog(async()=>[{slug:'gpt-6.2-sol'}]);
 await catalog.refresh(profile);
 try{
  await withLocalStore(directory,async(state,save)=>{
   assert.deepEqual(connectionSnapshot(state),{accounts:[],selection:null});
   const deps={login:async(_state,previous,register)=>{if(!previous)await register(profile.clientId);return profile;}};
   const added=await changeConnection(state,save,{action:'add'},undefined,deps);
   assert.equal(added.selected,0);assert.equal(added.accounts[0].connected,true);
   assert.doesNotMatch(JSON.stringify(added),/private-token|private-refresh/);
   assert.equal(await saveSelection(state,save,{account:0,model:'unknown',effort:''},catalog),false);
   assert.equal(await saveSelection(state,save,{account:0,model:'gpt-6.2-sol',effort:'high'},catalog),true);
  });
  await withLocalStore(directory,async(state,save)=>{
   assert.deepEqual(connectionSnapshot(state).selection,{account:0,model:'gpt-6.2-sol',effort:'high'});
   const removed=await changeConnection(state,save,{action:'remove',account:0},undefined,{logout:async(p,clear)=>{assert.equal(p.refreshToken,'private-refresh');await clear();return true;}});
   assert.deepEqual(removed,{accounts:[],selection:null,revoked:true});
   const added=await changeConnection(state,save,{action:'add'},undefined,{login:async()=>profile});
   assert.equal(added.selected,1);
   assert.equal(await changeConnection(state,save,{action:'reconnect',account:0}),null);
  });
  await withLocalStore(directory,async(state)=>{
   assert.deepEqual(state.profiles[0],{});
   assert.equal(connectionSnapshot(state).accounts[0].index,1);
  });
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('workspace tool node metadata is bounded and normalized before inference',async()=>{
 const {workspaceNodeInputs}=await import('../scripts/local-chatgpt-transport.mjs');
 const nodes=[{label:'Portal',position:[1,2,3],origin:{born:5,at:[1,2,3]}}];
 assert.deepEqual(workspaceNodeInputs(nodes),nodes);
 assert.throws(()=>workspaceNodeInputs([{label:'bad',position:[Infinity,0,0],origin:{born:1,at:[0,0,0]}}]),/Invalid workspace tool context/);
 assert.throws(()=>workspaceNodeInputs(Array(4001).fill(nodes[0])),/Invalid workspace tool context/);
});

test('reasoning summaries are opt-in and forwarded only to supported paid API models',async()=>{
 const {infer}=await import('../scripts/chatgpt-local.mjs');const api={provider:'api',apiKey:'sk-test'};let seen;
 await infer(api,'gpt-6.2-sol','summarize reasoning',()=>{},async(_url,request)=>{
  seen=JSON.parse(request.body);return new Response('data: '+JSON.stringify({type:'response.completed'})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 },undefined,undefined,undefined,undefined,undefined,undefined,{reasoningSummary:true});
 assert.deepEqual(seen.reasoning,{summary:'auto'});
 await assert.rejects(infer(api,'unknown-model','x',()=>{},async()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,undefined,{reasoningSummary:true}),/unavailable for this account or model/);
});

test('web search is opt-in and passed only to eligible paid API inference',async()=>{
 const {infer}=await import('../scripts/chatgpt-local.mjs');
 const api={provider:'api',apiKey:'sk-synthetic-key'},subscription={scopes:['chatgpt.tokens.use.direct']};
 let body,citations=[];
 await infer(api,'gpt-6.2-sol','find recent facts',()=>{},async(_url,request)=>{
  body=JSON.parse(request.body);
  return new Response('data: '+JSON.stringify({type:'response.output_text.done',text:'Here are facts.',annotations:[{type:'url_citation',url:'https://example.com/fact',title:'Fact source'}]})+'\n\ndata: '+JSON.stringify({type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1,input_tokens_details:{cached_tokens:0}}}})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 },undefined,undefined,undefined,undefined,undefined,undefined,{webSearch:true,onCitations:value=>citations.push(...value)});
 assert.deepEqual(citations,[{url:'https://example.com/fact',title:'Fact source'}]);
 assert.deepEqual(body.tools,[{type:'web_search',search_context_size:'medium'}]);
 assert.equal(body.tool_choice,'auto');
 await assert.rejects(infer(api,'chat-latest','find recent facts',()=>{},async()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,undefined,{webSearch:true}),/Web search is unavailable/);
 await assert.rejects(infer(subscription,'gpt-6.2-sol','hello',()=>{},async()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,undefined,{webSearch:true}),/Web search is unavailable/);
});

test('document file inputs validate supported Office and PDF data URLs',async()=>{
 const {fileInputs}=await import('../scripts/local-chatgpt-transport.mjs');
 const pdf='data:application/pdf;base64,JVBERi0xLjQ=';
 assert.deepEqual(fileInputs([{name:'brief.pdf',data:pdf}]),[{type:'input_file',filename:'brief.pdf',file_data:pdf,detail:'auto'}]);
 const docx='data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,YQ==';
 assert.equal(fileInputs([{name:'brief.docx',data:docx}])[0].type,'input_file');
 assert.equal(fileInputs([{name:'sheet.tsv',data:'data:text/tsv;base64,YQ=='}])[0].type,'input_file');
 assert.throws(()=>fileInputs([{name:'bad.exe',data:pdf}]),/Invalid document attachment/);
 assert.throws(()=>fileInputs([{name:'brief.pdf',data:'https://example.com/brief.pdf'}]),/Invalid document attachment/);
 assert.throws(()=>fileInputs([{name:'brief.pdf',data:'data:text/plain;base64,YQ=='}]),/Invalid document attachment/);
});

test('image attachment input validates data URLs and rejects remote URLs',async()=>{
 const {imageInputs}=await import('../scripts/local-chatgpt-transport.mjs');
 assert.deepEqual(imageInputs(['data:image/png;base64,YQ==']),[{type:'input_image',image_url:'data:image/png;base64,YQ==',detail:'auto'}]);
 assert.throws(()=>imageInputs(['https://example.com/image.png']),/Invalid image attachment/);
});

test('API connection remains local, distinct from OAuth and removable without revoking OAuth',async()=>{
 const state={profiles:[{clientId:'oauth',subject:'sub',accessToken:'token',scopes:['chatgpt.tokens.use.direct']}]};
 const key='sk-test-synthetic-123456789';
 const snapshot=await changeConnection(state,async()=>{}, {action:'add-api',key},undefined,{validateApi:async p=>{assert.equal(p.apiKey,key);return [{slug:'chat-latest'}];}});
 assert.equal(snapshot.selected,1);
 assert.deepEqual(snapshot.accounts.map(a=>a.provider),['subscription','api']);
 assert.ok(!JSON.stringify(snapshot).includes(key));
 const catalog=modelCatalog(async()=>[{slug:'chat-latest'}]);await catalog.refresh(state.profiles[1]);
 assert.equal(await saveSelection(state,async()=>{},{account:1,model:'chat-latest',effort:''},catalog),true);
 assert.equal(await changeConnection(state,async()=>{},{action:'reconnect',account:1},undefined,{login:()=>assert.fail()}),null);
 await changeConnection(state,async()=>{},{action:'remove',account:1},undefined,{logout:()=>assert.fail()});
 assert.deepEqual(state.profiles[1],{});assert.equal(state.profiles[0].accessToken,'token');
 assert.equal(state.selection,undefined);
});

test('API profile and selection round trip through local credential store',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {withLocalStore}=await import('../scripts/chatgpt-local.mjs');
 const folder=await mkdtemp(join(tmpdir(),'omnium-api-'));
 try{
  await withLocalStore(folder,async(state,save)=>{
   await changeConnection(state,save,{action:'add-api',key:'sk-test-synthetic-123456789'},undefined,{validateApi:async()=>[{slug:'chat-latest'}]});
   const catalog=modelCatalog(async()=>[{slug:'chat-latest'}]);await catalog.refresh(state.profiles[0]);
   assert.equal(await saveSelection(state,save,{account:0,model:'chat-latest',effort:''},catalog),true);
  });
  await withLocalStore(folder,async state=>{
   assert.equal(state.profiles[0].provider,'api');assert.equal(state.selection.model,'chat-latest');
   assert.doesNotMatch(JSON.stringify(connectionSnapshot(state)),/sk-test/);
  });
 }finally{await rm(folder,{recursive:true,force:true});}
});

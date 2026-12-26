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

test('image attachment input validates data URLs and rejects remote URLs',async()=>{
 const {imageInputs}=await import('../scripts/local-chatgpt-transport.mjs');
 assert.deepEqual(imageInputs(['data:image/png;base64,YQ==']),[{type:'input_image',image_url:'data:image/png;base64,YQ==',detail:'auto'}]);
 assert.throws(()=>imageInputs(['https://example.com/image.png']),/Invalid image attachment/);
});

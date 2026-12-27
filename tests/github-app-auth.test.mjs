import test from 'node:test';
import assert from 'node:assert/strict';
import {githubDeviceFlow,githubAuthStatus,activeGithub,githubApi,githubWriteApi,githubRepositories,githubCredentialVault} from '../scripts/github-app-auth.mjs';
const clientId='Iv1_testclient',access='ghu_'+ 'a'.repeat(36),refresh='ghr_'+ 'b'.repeat(36);
const tokens={access_token:access,refresh_token:refresh,expires_in:28800,refresh_token_expires_in:15897600};
const device={device_code:'server_only_code',user_code:'TEST-CODE',expires_in:900,interval:5};
test('GitHub App device flow exposes only user code, respects polling interval and slow-down, and identifies the account',async()=>{
 let now=1000,polls=0;const delays=[],requests=[];
 const flow=githubDeviceFlow({now:()=>now,sleep:async ms=>{delays.push(ms);now+=ms;},fetcher:async(url,options)=>{
  requests.push({url,body:options.body?.toString(),headers:options.headers});
  if(url.endsWith('/device/code'))return Response.json(device);
  if(url.endsWith('/oauth/access_token'))return Response.json(++polls===1?{error:'authorization_pending'}:polls===2?{error:'slow_down'}:tokens);
  assert.equal(url,'https://api.github.com/user');assert.equal(options.headers.authorization,'Bearer '+access);return Response.json({login:'owner'});
 }});
 const start=await flow.start(clientId);assert.equal(start.userCode,'TEST-CODE');assert.equal(start.verificationUri,'https://github.com/login/device');assert.ok(!JSON.stringify(start).includes(device.device_code));
 const c=await flow.finish(start.id);assert.equal(c.login,'owner');assert.equal(c.accessToken,access);assert.deepEqual(delays,[5000,5000,10000]);assert.ok(requests[0].body.includes('scope=offline_access'));assert.ok(!requests.some(r=>r.body?.includes('client_secret')));
 const status=githubAuthStatus({githubApp:c});assert.equal(status.connected,true);assert.ok(!JSON.stringify(status).includes(access));assert.ok(!JSON.stringify(status).includes(refresh));await assert.rejects(flow.finish(start.id),/expired/);
});
test('GitHub device flow rejects cancelled or invalid credentials and does not poll after cancellation',async()=>{
 const flow=githubDeviceFlow({sleep:async()=>{},fetcher:async(url)=>Response.json(url.endsWith('/device/code')?device:{error:'access_denied'})});
 const challenge=await flow.start(clientId);await assert.rejects(flow.finish(challenge.id),/cancelled or expired/);
 await assert.rejects(flow.start(''),/Client ID/);
 const invalid=githubDeviceFlow({sleep:async()=>{},fetcher:async(url)=>Response.json(url.endsWith('/device/code')?device:{access_token:'gho_'+ 'a'.repeat(36)})});
 const attempt=await invalid.start(clientId);await assert.rejects(invalid.finish(attempt.id),/expiring user access tokens/);
});
test('refresh rotates local credentials without client secret and keeps repository connection identity',async()=>{
 const now=100000,state={githubApp:{login:'owner',connection:'binding',clientId,accessToken:access,refreshToken:refresh,expiresAt:now,refreshExpiresAt:now+100000}},newAccess='ghu_'+ 'c'.repeat(36),newRefresh='ghr_'+ 'd'.repeat(36);let saves=0;
 const c=await activeGithub(state,async()=>saves++,undefined,async(url,options)=>{assert.equal(url,'https://github.com/login/oauth/access_token');assert.equal(options.body.get('refresh_token'),refresh);assert.equal(options.body.has('client_secret'),false);return Response.json({...tokens,access_token:newAccess,refresh_token:newRefresh});},now,githubCredentialVault({windows:false}));
 assert.equal(c.accessToken,newAccess);assert.equal(c.refreshToken,newRefresh);assert.equal(c.connection,'binding');assert.equal(saves,1);
 assert.equal(await activeGithub(state,async()=>assert.fail(),undefined,()=>assert.fail(),now,githubCredentialVault({windows:false})),c);
});
test('repository discovery lists only authorized installation repositories; REST uses fixed origin and user token',async()=>{
 const calls=[];const get=githubApi(access,async(url,options)=>{calls.push(url);assert.equal(options.redirect,'error');assert.equal(options.headers.authorization,'Bearer '+access);return Response.json(url.includes('/9/repositories')?{repositories:[{full_name:'owner/project',private:true}]}:{installations:[{id:9}]});});
 assert.deepEqual(await githubRepositories(get),{repositories:['owner/project'],truncated:false});assert.equal(calls.length,2);assert.throws(()=>get('https://other.invalid/repos/x'),/Invalid GitHub API path/);
});

test('Windows credential vault persists metadata and sealed tokens only, and reuses a single decoded value',async()=>{
 const {githubCredentialVault,storeGithubCredential,forgetGithubCredential}=await import('../scripts/github-app-auth.mjs');
 let saved,encrypted,decrypts=0;
 const storage=githubCredentialVault({windows:true,seal:async value=>{encrypted=value;return 'opaque-sealed';},unseal:async value=>{assert.equal(value,'opaque-sealed');decrypts++;return encrypted;}});
 const state={},c={login:'owner',connection:'binding',clientId,accessToken:access,refreshToken:refresh,expiresAt:999999,refreshExpiresAt:999999};
 const save=async()=>{saved=JSON.stringify(state);};
 await storeGithubCredential(state,save,c,storage);
 assert.ok(!saved.includes(access)&&!saved.includes(refresh));assert.equal(state.githubApp.sealed,'opaque-sealed');
 assert.equal((await activeGithub(state,save,undefined,()=>assert.fail(),0,storage)).accessToken,access);assert.equal(decrypts,0);
 storage.forget();assert.equal((await activeGithub(state,save,undefined,()=>assert.fail(),0,storage)).refreshToken,refresh);assert.equal(decrypts,1);
 await forgetGithubCredential(state,save,storage);assert.equal(githubAuthStatus(state).connected,false);assert.equal(state.githubApp,undefined);
});

test('GitHub write API is restricted to scoped repository paths and explicit write methods',async()=>{
 const calls=[],write=githubWriteApi(access,async(url,options)=>{calls.push({url,options});return Response.json({ok:true});});
 await write('/repos/owner/project/git/refs','POST',{ref:'refs/heads/omnia/ai-test',sha:'a'.repeat(40)});
 assert.equal(calls[0].options.method,'POST');
 assert.equal(JSON.parse(calls[0].options.body).ref,'refs/heads/omnia/ai-test');
 assert.throws(()=>write('https://evil.example/repos/owner/project','POST',{}),/Invalid GitHub write request/);
 assert.throws(()=>write('/repos/owner/project/contents/file','DELETE',{}),/Invalid GitHub write request/);
 assert.throws(()=>write('/user','POST',{}),/Invalid GitHub write request/);
});

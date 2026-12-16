import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request as httpRequest} from 'node:http';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import {build} from 'esbuild';
import {enableHistoricalDraft,enableAutomaticHistoricalDraft,localDraftTransport,localDraftPlugin} from '../scripts/local-draft-transport.mjs';
import {createLocalDraftActions} from '../scripts/local-draft-actions.ts';

const jwt='test.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.signature';
const revision='a'.repeat(40),groupId='11100000-0000-0000-0000-000000000001';
const world={format:'omnium-world',version:2,nodes:[]};
const signIn={method:'POST',headers:{'x-omnium-draft-intent':'local'}};
async function listen(t,options){
 const handler=localDraftTransport({revision,binding:{get:()=>groupId,bind(){}},...options});
 const server=createServer((req,res)=>void handler(req,res,()=>res.writeHead(404).end()));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const origin='http://127.0.0.1:'+server.address().port;
 const request=(path,init={})=>fetch(origin+path,{
  ...init,headers:{'sec-fetch-site':'same-origin',origin,...init.headers},
 });
 return {origin,request};
}

test('loopback transport forwards the existing Access application and draft protocol only after explicit sign-in',async t=>{
 let logins=0;
 const forwarded=[];
 const {origin,request}=await listen(t,{login:async()=>{logins++;return jwt;},async fetcher(url,init){
  forwarded.push([url,init.method,init.headers,init.redirect,init.body?await new Response(Readable.toWeb(init.body)).arrayBuffer():null]);
  return new Response(new Uint8Array([9,8,7]),{headers:{'content-type':'image/png','set-cookie':'upstream=secret','x-extra':'private'}});
 }});
 assert.equal((await request('/api/draft')).status,401);
 assert.equal((await request('/api/draft/sign-in',{method:'POST',headers:{origin:'https://another.example'}})).status,403);
 assert.equal((await request('/api/draft/sign-in',{method:'POST',headers:{'sec-fetch-site':'cross-site'}})).status,403);
 const wrongHost=await new Promise((resolve,reject)=>{
  const req=httpRequest(origin+'/api/draft/sign-in',{method:'POST',headers:{host:'another.example:80',origin,'sec-fetch-site':'same-origin'}},
   response=>{response.resume();resolve(response.statusCode);});
  req.on('error',reject);req.end();
 });
 assert.equal(wrongHost,403);
 assert.equal(logins,0);
 assert.equal((await request('/api/draft/sign-in',signIn)).status,204);
 assert.equal((await request('/api/draft/sign-in',signIn)).status,204);
 assert.equal(logins,1);
 assert.equal((await request('/api/draft?url=https://another.example')).status,400);
 assert.equal((await request('/api/draft',{method:'POST'})).status,405);
 const digest='sha256:'+'1'.repeat(64),bytes=new Uint8Array([1,2,3]);
 const received=await request('/api/draft?asset='+encodeURIComponent(digest)+'&name=test.png',{method:'PUT',body:bytes,
  headers:{'content-type':'image/png',cookie:'local=secret',authorization:'Bearer local-only','x-omnium-access':'forged'}});
 const [url,method,headers,redirect,body]=forwarded[0];
 assert.equal(url,'https://omnium.nexus/api/draft?asset='+encodeURIComponent(digest)+'&name=test.png');
 assert.equal(method,'PUT');
 assert.deepEqual(headers,{'cf-access-token':jwt,origin:'https://omnium.nexus','content-type':'image/png'});
 assert.equal(redirect,'manual');
 assert.deepEqual(new Uint8Array(body),bytes);
 assert.deepEqual(new Uint8Array(await received.arrayBuffer()),new Uint8Array([9,8,7]));
 assert.equal(received.headers.get('set-cookie'),null);
 assert.equal(received.headers.get('x-extra'),null);
});
test('an Access redirect is contained and a conflict is never automatically replayed',async t=>{
 const renewals=[];let calls=0;
 const {request}=await listen(t,{login:async renew=>{renewals.push(renew);return jwt;},async fetcher(_url,init){
  calls++;
  if(calls===1)return new Response('untrusted error',{status:302,headers:{location:'https://another.example/'}});
  if(JSON.parse(init.body).operation==='read')return Response.json({data:{groupId,revision:7,producingCommit:revision,snapshot:{world},assets:[]}});
  return Response.json({error:'Draft changed in another session.'},{status:409});
 }});
 await request('/api/draft/sign-in',signIn);
 const expired=await request('/api/draft');
 assert.equal(expired.status,401);
 assert.equal(expired.headers.get('location'),null);
 assert.equal((await request('/api/draft')).status,401);
 assert.equal(calls,1);
 await request('/api/draft/sign-in',signIn);
 assert.equal((await request('/api/draft')).status,200);
 assert.equal((await request('/api/draft',{method:'PUT',body:JSON.stringify({version:1,revision:7,world})})).status,409);
 assert.deepEqual(renewals,[false,true]);
 assert.equal(calls,3);
});

test('native local controls sign in only on demand and submit only an explicit Push',async()=>{
 const events=[];
 const actions=createLocalDraftActions({
  async load(choice){events.push(choice);},async save(){events.push('push');},
 },(busy,error)=>events.push(error??busy),async(path,init)=>{
  assert.equal(path,'/api/draft/sign-in');
  assert.equal(init.method,'POST');
  events.push('sign-in');
  return new Response(null,{status:204});
 });
 assert.deepEqual(events,[]);
 await actions.run('remote');
 assert.deepEqual(events,[true,'sign-in','remote',false]);
 await actions.run('local');
 assert.deepEqual(events.slice(4),[true,'sign-in','local','push',false]);
 assert.equal(actions.busy(),false);
});

test('historical adapter enables only the known native draft lifecycle and preserves the World data owner',async()=>{
 const gate="if(location.hostname==='omnium.nexus'||location.hostname==='omnia-web-bae.pages.dev'||location.hostname.endsWith('.omnia-web-bae.pages.dev')){";
 const source=[
  '// Builds share one draft; production retains its published starting state.',gate,
  ' const sync=createDraftSync({read:()=>store.world});',' store.subscribe(sync.changed);',
  " indicator.onclick=()=>{const choice='local';void sync.load(choice);};",
  " window.addEventListener('online',()=>{if(sync.phase==='Failed')void sync.load();});",
  " document.addEventListener('visibilitychange',()=>{if(document.hidden)void sync.save();});",
  ' void sync.load();','}','restoreWorkspaceSession();',
 ].join('\n');
 const adapted=enableHistoricalDraft(source);
 assert.match(adapted,/read:\(\)=>store.world/);
 assert.match(adapted,/localActions.run\(choice\)/);
 assert.match(adapted,/restoreWorkspaceSession\(\);$/);
 assert.doesNotMatch(adapted,/subscribe\(sync|visibilitychange|sync.load\(\);/);
 assert.equal(enableHistoricalDraft(source.replace('store.subscribe(sync.changed);','other();')),undefined);
 assert.equal(enableHistoricalDraft(readFileSync(new URL('../src/main.ts',import.meta.url),'utf8')),undefined);
 const plugin=localDraftPlugin({historical:true}),name=plugin.resolveId('virtual:omnium-local-draft-actions');
 assert.match(plugin.transform('historical helper','/test/scripts/local-draft-actions.ts'),/from 'virtual:omnium-local-draft-actions'/);
 assert.match(plugin.load(name),/x-omnium-draft-intent/);
 const module=await import('data:text/javascript,'+encodeURIComponent(plugin.load(name)));
 assert.equal(typeof module.createLocalDraftActions,'function');
 await build({stdin:{contents:adapted,loader:'ts'},bundle:true,external:['virtual:omnium-local-draft-actions'],write:false});
});

test('automatic startup uses only a cached Access session, then allows revision-pinned saves',async t=>{
 let prompts=0,cached=0,writes=0;
 const {request}=await listen(t,{login:async()=>{prompts++;return jwt;},cachedLogin:async()=>{cached++;return jwt;},
  async fetcher(_url,init){
   const input=JSON.parse(init.body);
   if(input.operation==='read')return Response.json({data:{groupId,revision:7,producingCommit:revision,snapshot:{world},assets:[]}});
   assert.equal(input.operation,'save');assert.equal(input.expectedRevision,7);writes++;
   return Response.json({data:{groupId,revision:8,producingCommit:revision}});
  }});
 assert.equal((await request('/api/draft/sign-in',{method:'POST',headers:{'x-omnium-draft-intent':'auto'}})).status,204);
 assert.equal((await request('/api/draft')).status,200);
 assert.equal((await request('/api/draft',{method:'PUT',body:JSON.stringify({version:1,revision:7,world})})).status,200);
 assert.equal(cached,1);assert.equal(prompts,0);assert.equal(writes,1);
});
test('automatic startup without a cached session stays local without a browser login',async t=>{
 let prompts=0;
 const {request}=await listen(t,{login:async()=>{prompts++;return jwt;},cachedLogin:async()=>null,
  fetcher:async()=>assert.fail('No authenticated cloud request expected')});
 assert.equal((await request('/api/draft/sign-in',{method:'POST',headers:{'x-omnium-draft-intent':'auto'}})).status,401);
 assert.equal((await request('/api/draft')).status,401);assert.equal(prompts,0);
});

test('the automatic historical adapter keeps native state owners and group-scopes its sync marker',async()=>{
 const original=[
  '// Builds share one draft; production retains its published starting state.',
  "if(location.hostname==='omnium.nexus'||location.hostname==='omnia-web-bae.pages.dev'||location.hostname.endsWith('.omnia-web-bae.pages.dev')){",
  " const api=createDraftClient(),indicator=document.createElement('button');",
  " let issue='',hasLocal=true;",
  " const sync=createDraftSync({",
  "  read:()=>store.mainWorld,hasLocal,autoLoad:location.hostname.endsWith('.omnia-web-bae.pages.dev'),",
  "  load:()=>api.load(),save:(world,revision)=>api.save(world,revision),",
  "  marker:()=>JSON.parse(localStorage.getItem('omnium.shared-draft.base.1')),",
  "  remember:value=>localStorage.setItem('omnium.shared-draft.base.1',JSON.stringify(value)),",
  "  replace:async world=>{await api.restore(world);selection.clear();store.replace(world);refresh();},",
  "  status:()=>renderDraftDetails(),",
  " });",
  " saveSharedDraft=sync.save;",
  " store.subscribeMain(sync.changed);",
  " function renderDraftDetails(){}",
  " indicator.onclick=()=>renderDraftDetails();",
  " void sync.load();",
  "}",
 ].join('\n');
 const adapted=enableAutomaticHistoricalDraft(original);
 assert.ok(adapted);assert.match(adapted,/autoLoad:true/);
 assert.match(adapted,/launcherDraftMarkers\(localStorage,api.group\)/);
 assert.match(adapted,/markers.beforeReplace\(\);selection.clear\(\);store.replace\(world\)/);
 assert.match(adapted,/store.subscribeMain\(sync.changed\)/);
 assert.match(adapted,/localActions.start\(\)/);
 assert.doesNotMatch(adapted,/omnium.shared-draft.base.1/);
 assert.equal(enableAutomaticHistoricalDraft(original.replace('store.subscribeMain(sync.changed);','other();')),undefined);
 await build({stdin:{contents:adapted,loader:'ts'},bundle:true,external:['virtual:omnium-local-draft-actions','/src/cloud/sync.ts'],write:false});
});

import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {crc32,deflateSync} from 'node:zlib';
import {withDisposablePostgres} from './disposable-postgres.mjs';
import {sql} from './deploy-cloud.mjs';
import {copyWorkspaceImages} from './migrate-workspace-images.mjs';
import {imageIdentity} from '../src/scene/imageIdentity.ts';
import {workspaceAssetStorage} from '../src/backend/workspaceAssetStorage.ts';
import {localDraftTransport} from './local-draft-transport.mjs';
import {losslessDraftWorld} from './classified-draft-relay.mjs';
import {sharedDraftBinding} from './workspace-version-launcher.mjs';
import {createStore} from '../src/core/store.ts';
import {createHostedDraftClient,draftMarkers} from '../src/cloud/hostedDraft.ts';
import {createDraftSync} from '../src/cloud/sync.ts';
import {onRequest as hostedDraft} from '../functions/api/draft.ts';
import {draftServer} from '../src/cloud/server.ts';
import {emptyWorld} from '../src/core/model.ts';

const subject='00000000-0000-0000-0000-000000000001', outsider='00000000-0000-0000-0000-000000000002';
const jwtSecret='disposable-workspace-image-jwt-test-key-only';
const token=(role,sub)=>{
 const base=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')+'.'+
  Buffer.from(JSON.stringify({role,...(sub?{sub}:{})})).toString('base64url');
 return base+'.'+createHmac('sha256',jwtSecret).update(base).digest('base64url');
};
const env={url:'http://disposable.test',key:token('service_role'),ownerEmail:'owner@example.test'};
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
function png(red){
 const int=n=>{const out=Buffer.alloc(4);out.writeUInt32BE(n);return out;};
 const chunk=(type,data)=>{const bytes=Buffer.concat([Buffer.from(type),data]);return Buffer.concat([int(data.length),bytes,int(crc32(bytes))]);};
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
  chunk('IHDR',Buffer.concat([int(1),int(1),Buffer.from([8,6,0,0,0])])),
  chunk('IDAT',deflateSync(Buffer.from([0,red,0,0,255]))),chunk('IEND',Buffer.alloc(0))]);
}
const current=png(10),recovery=png(20),staged=png(30),next=png(40);
const [currentId,recoveryId,stagedId,nextId]=await Promise.all([current,recovery,staged,next].map(imageIdentity));
const world=id=>({format:'omnium-world',version:3,nodes:[],...(id?{scene:{image:id}}:{})});

await withDisposablePostgres('image-storage',async(execute,{name,docker})=>{
 const storageName=name+'-storage',restName=name+'-rest',started=[];
 const scalar=query=>execute('\\pset format unaligned\n\\pset tuples_only on\n'+query).trim();
 const run=(container,image,vars)=>{
  docker(['run','-d','--rm','--network','container:'+name,'--name',container,
   ...Object.entries(vars).flatMap(([key,value])=>['-e',key+'='+value]),image]);
  started.push(container);
 };
 const connection='postgres://postgres@127.0.0.1:5432/postgres';
 try{
  execute(`create schema auth;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
      nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
   $$;
   insert into auth.users values(${q(subject)}),(${q(outsider)});`);
  run(storageName,'supabase/storage-api:v1.32.0',{
   DATABASE_URL:connection,DB_INSTALL_ROLES:'true',PGRST_JWT_SECRET:jwtSecret,
   STORAGE_BACKEND:'file',FILE_STORAGE_BACKEND_PATH:'/tmp/files',REGION:'local',GLOBAL_S3_BUCKET:'local',
   ENABLE_IMAGE_TRANSFORMATION:'false',
  });
  // The attached services share only the database container's loopback. No
  // service uses host networking, supplies a published port or contacts a live project.
  const inside=`
   const request=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
   fetch(request.url,{method:request.method,headers:request.headers,
    ...(request.body===null?{}:{body:Buffer.from(request.body,'base64')}),signal:AbortSignal.timeout(10000)})
    .then(async response=>console.log(JSON.stringify({status:response.status,headers:[...response.headers],
      body:Buffer.from(await response.arrayBuffer()).toString('base64')})))
    .catch(error=>{console.error(error.message);process.exitCode=1;});
  `;
  const send=(url,init={})=>{
   const output=docker(['exec','-i',storageName,'node','-e',inside],JSON.stringify({
    url,method:init.method,headers:init.headers,body:init.body==null?null:Buffer.from(init.body).toString('base64'),
   }));
   const reply=JSON.parse(output);
   return new Response(reply.body?Buffer.from(reply.body,'base64'):null,{status:reply.status,headers:reply.headers});
  };
  async function ready(url,container){
   for(let attempt=0;attempt<30;attempt++){
    try { if(send(url).ok)return; } catch {}
    await new Promise(resolve=>setTimeout(resolve,300));
   }
   throw Error('Disposable service did not start: '+docker(['logs',container]));
  }
  await ready('http://127.0.0.1:5000/status',storageName);
  execute(`grant usage on schema auth to authenticated,anon,service_role;
   grant execute on function auth.uid() to authenticated,anon,service_role;
   grant all on storage.objects,storage.buckets to service_role;
   grant select,insert on storage.objects to authenticated;
  `+sql);
  run(restName,'postgrest/postgrest:v12.2.12',{
   PGRST_DB_URI:connection,PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:jwtSecret,
  });
  await ready('http://127.0.0.1:3000/',restName);
  const fetcher=async(path,init={})=>{
   const url=new URL(path);
   assert.equal(url.origin,env.url);
   const services={'rest':'3000','storage':'5000'};
   const [,service,version,...parts]=url.pathname.split('/');
   assert.equal(version,'v1');
   assert.ok(services[service]);
   return send(`http://127.0.0.1:${services[service]}/${parts.join('/')}${url.search}`,init);
  };
  const assets=workspaceAssetStorage(env,fetcher);
  const rpc=async(name,body,key=env.key)=>{
   const response=await fetcher(env.url+'/rest/v1/rpc/'+name,{
    method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(body),
   });
   const text=await response.text();
   return {status:response.status,data:text?JSON.parse(text):null};
  };
  const ok=async(...args)=>{
   const answer=await rpc(...args);
   assert.ok(answer.status>=200&&answer.status<300,JSON.stringify(answer));
   return answer.data;
  };
  const owner=token('authenticated',subject),unrelated=token('authenticated',outsider);
  const account=await ok('create_workspace',{p_name:'Owner',p_request_id:crypto.randomUUID()},owner);
  const second=await ok('create_workspace',{p_name:'Unrelated',p_request_id:crypto.randomUUID()},unrelated);
  execute(`insert into public.omnium_account_workspaces(workspace_id,revision,snapshot,previous_snapshot,request_id)
   values(null,17,${q(JSON.stringify({world:world(currentId)}))},${q(JSON.stringify({world:world(recoveryId)}))},gen_random_uuid());`);
  async function legacy(bytes,id,name){
   await ok('omnium_put_draft_asset',{asset_id:id,asset_name:name,asset_type:'image/png',asset_data:bytes.toString('base64'),asset_size:bytes.length});
  }
  // Old Edge/Storage contracts stay usable after the schema is applied.
  await legacy(current,currentId,'current.png');
  await legacy(recovery,recoveryId,'recovery.png');
  await legacy(staged,stagedId,'staged.png');
  const reserve={p_id:crypto.randomUUID(),p_workspace_id:account.id,p_name:'existing.png',p_media_type:'image/png',p_byte_size:current.length};
  const old=await ok('reserve_asset',reserve,owner);
  assert.equal(old.object_key,account.id+'/'+old.id);
  assert.ok((await workspaceAssetStorage({...env,key:owner},fetcher).upload(old,current)).ok);
  await ok('complete_asset',{p_id:old.id,p_actor:subject,p_byte_size:current.length,p_media_type:'image/png'});
  assert.equal(await ok('shared_asset_catalog',{p_ids:[currentId]}),null);
  assert.equal((await rpc('activate_shared_asset_storage',{})).status,403);
  assert.throws(()=>execute('select public.activate_shared_asset_storage();'),/not fully verified/);
  execute(`update public.omnium_draft_assets set data=${q(next.toString('base64'))} where id=${q(currentId)};`);
  await assert.rejects(copyWorkspaceImages(env,fetcher),/SHA-256/);
  execute(`update public.omnium_draft_assets set data=${q(current.toString('base64'))} where id=${q(currentId)};`);

  // Resume a copy that uploaded the object but never finalized the reservation.
  const interrupted=await ok('reserve_shared_asset',{p_content_id:currentId,p_name:'current.png',p_media_type:'image/png',p_byte_size:current.length,p_copy:true});
  assert.ok((await assets.upload(interrupted,current)).ok);
  const summary=await copyWorkspaceImages(env,fetcher);
  assert.deepEqual(summary,{shared:3,account:1,historicalDuplicates:0});
  assert.deepEqual(await copyWorkspaceImages(env,fetcher),summary);
  assert.equal(await ok('shared_asset_catalog',{p_ids:[currentId]}),null);
  assert.equal(scalar('select public.activate_shared_asset_storage();'),'t');
  assert.equal(scalar('select public.activate_shared_asset_storage();'),'f');
  assert.equal(scalar("select to_regclass('public.omnium_draft_assets') is null;"),'t');

  const catalog=await ok('shared_asset_catalog',{p_ids:[currentId,recoveryId,stagedId]});
  assert.equal(catalog.length,3);
  assert.equal(catalog.find(item=>item.id===currentId).object_key,interrupted.object_key);
  for(const [id,bytes,name] of [[currentId,current,'current.png'],[recoveryId,recovery,'recovery.png'],[stagedId,staged,'staged.png']]){
   const item=catalog.find(image=>image.id===id);
   assert.equal(item.name,name);
   const response=await assets.download(item);
   assert.ok(response.ok);
   assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  }
  assert.equal(scalar("select revision from public.omnium_account_workspaces where workspace_id is null;"),'17');
  assert.equal((await rpc('shared_asset_catalog',{p_ids:[currentId]},owner)).status,403);
  assert.equal((await rpc('begin_asset_delete',{p_id:interrupted.id},owner)).status,403);
  assert.equal((await workspaceAssetStorage({...env,key:owner},fetcher).download(interrupted)).ok,false);
  assert.equal((await workspaceAssetStorage({...env,key:unrelated},fetcher).download(old)).ok,false);
  assert.deepEqual(Buffer.from(await (await workspaceAssetStorage({...env,key:owner},fetcher).download(old)).arrayBuffer()),current);
  const reuse=await ok('reserve_content_asset',{...reserve,p_id:crypto.randomUUID(),p_content_id:currentId},owner);
  assert.equal(reuse.id,old.id);
  assert.equal(reuse.state,'ready');
  assert.equal((await rpc('reserve_content_asset',{...reserve,p_content_id:currentId},unrelated)).status,403);
  const privateNext=await ok('reserve_content_asset',{...reserve,p_id:crypto.randomUUID(),p_workspace_id:second.id,p_content_id:currentId},unrelated);
  assert.notEqual(privateNext.object_key,old.object_key);

  // The old finalizer cannot complete a new unverified digest reservation.
  assert.ok((await workspaceAssetStorage({...env,key:unrelated},fetcher).upload(privateNext,current)).ok);
  const finalization={p_id:privateNext.id,p_actor:outsider,p_byte_size:current.length,p_media_type:'image/png'};
  assert.equal((await rpc('complete_asset',finalization)).status,409);
  assert.equal((await rpc('complete_content_asset',{...finalization,p_content_id:recoveryId})).status,409);
  assert.equal((await ok('complete_content_asset',{...finalization,p_content_id:currentId})).state,'ready');
  const accountSave=(expected,version,assetId)=>rpc('save_account_workspace',{
   p_workspace:account.id,p_actor:subject,p_expected:expected,p_request:crypto.randomUUID(),
   p_snapshot:{format:'omnium-v2-private-workspace',version:1,world:{...world(currentId),version},images:[{sceneId:currentId,assetId}]},
  });
  assert.equal((await accountSave(0,2,old.id)).data.revision,1);
  assert.equal((await accountSave(1,3,old.id)).data.revision,2);
  assert.equal((await accountSave(2,3,privateNext.id)).status,400);
  assert.equal((await rpc('begin_asset_delete',{p_id:old.id},owner)).status,409);

  // Storage activation does not change the snapshot revision or its recovery.
  // Deletion protects both snapshots and only removes bytes after the second save.
  await ok('shared_asset_catalog',{p_ids:[stagedId],p_renew:true});
  const save=(expected,id,deleted_images=[])=>ok('save_draft_with_asset_cleanup',{expected,snapshot:world(id),deleted_images});
  assert.deepEqual(await save(16,stagedId,[currentId]),{revision:null,cleanup:[]});
  const first=await save(17,stagedId,[currentId,recoveryId]);
  assert.equal(first.revision,18);
  assert.ok(first.cleanup.some(item=>item.object_key===catalog.find(image=>image.id===recoveryId).object_key));
  assert.ok(!first.cleanup.some(item=>item.object_key===interrupted.object_key));
  await ok('complete_shared_asset_cleanup',{p_ids:first.cleanup.map(asset=>asset.id)});
  assert.equal((await ok('shared_asset_cleanup',{})).length,first.cleanup.length);
  await assets.remove(first.cleanup.map(item=>item.object_key));
  await ok('complete_shared_asset_cleanup',{p_ids:first.cleanup.map(asset=>asset.id)});
  const last=await save(18,stagedId);
  assert.equal(last.revision,19);
  assert.deepEqual(last.cleanup.map(item=>item.object_key),[interrupted.object_key]);
  await assets.remove(last.cleanup.map(item=>item.object_key));
  await ok('complete_shared_asset_cleanup',{p_ids:last.cleanup.map(asset=>asset.id)});
  assert.equal((await assets.download(interrupted)).ok,false);
  assert.ok((await assets.download(old)).ok);

  // Snapshot-compatible or incompatible World data uses the same content key.
  const reserved=await ok('reserve_shared_asset',{p_content_id:nextId,p_name:'next',p_media_type:'image/png',p_byte_size:next.length});
  const again=await ok('reserve_shared_asset',{p_content_id:nextId,p_name:'duplicate',p_media_type:'image/png',p_byte_size:next.length});
  assert.equal(reserved.id,again.id);
  assert.ok((await assets.upload(reserved,next)).ok);
  assert.equal((await assets.upload(reserved,next)).ok,false);
  await ok('complete_content_asset',{p_id:reserved.id,p_actor:null,p_byte_size:next.length,p_media_type:'image/png',p_content_id:nextId});
  assert.equal((await save(19,nextId)).revision,20);
  assert.equal((await ok('shared_asset_catalog',{p_ids:[nextId]}))[0].object_key,reserved.object_key);
  execute(`insert into public.assets(id,name,media_type,byte_size,content_id)
   select gen_random_uuid(),'quota-fixture','image/png',1,'sha256:'||lpad(to_hex(i),64,'0')
   from generate_series(1,100) i;`);
  assert.match((await rpc('reserve_shared_asset',{p_content_id:currentId,p_name:'current',p_media_type:'image/png',p_byte_size:current.length})).data.message,/library is full/);
  execute("update public.assets set staged_at=now()-interval '31 minutes' where name='quota-fixture';");
  const expired=await ok('shared_asset_cleanup',{});
  assert.equal(expired.length,100);
  await ok('complete_shared_asset_cleanup',{p_ids:expired.map(item=>item.id)});
  assert.equal((await ok('reserve_shared_asset',{p_content_id:currentId,p_name:'current',p_media_type:'image/png',p_byte_size:current.length})).state,'pending');
  const producer='a'.repeat(40);
  const groupSave=(group,expected,id,deleted=[])=>ok('save_workspace_group',{
   p_workspace:null,p_actor:null,p_group:group,p_expected:expected,p_request:crypto.randomUUID(),
   p_snapshot:{world:world(id)},p_commit:producer,p_observed_commit:group?producer:null,p_deleted_images:deleted,
  });
  const groupA=(await groupSave(null,0,nextId)).metadata.groupId;
  const groupB=(await groupSave(null,0,nextId)).metadata.groupId;
  assert.notEqual(groupA,groupB);
  assert.equal((await ok('shared_asset_catalog',{p_ids:[nextId]}))[0].object_key,reserved.object_key);
  assert.deepEqual((await save(20,null,[nextId])).cleanup,[]);
  assert.deepEqual((await save(21,null)).cleanup,[]);
  assert.deepEqual((await groupSave(groupA,1,null)).cleanup,[]);
  assert.deepEqual((await groupSave(groupA,2,null)).cleanup,[]);
  assert.deepEqual((await groupSave(groupB,1,null)).cleanup,[]);
  assert.ok((await assets.download(reserved)).ok);
  const released=await groupSave(groupB,2,null);
  assert.deepEqual(released.cleanup.map(item=>item.object_key),[reserved.object_key]);
  await assets.remove(released.cleanup.map(item=>item.object_key));
  await ok('complete_shared_asset_cleanup',{p_ids:released.cleanup.map(item=>item.id)});
  assert.equal((await assets.download(reserved)).ok,false);
  console.log('Disposable Supabase Storage, PostgREST and PostgreSQL passed migration readback, retries, endpoint compatibility, authorization, deduplication and recovery protection.');

  // Exercise the HTTP loopback -> Pages -> Access-verified Edge path against
  // this same disposable draft and bucket. The only Access identity is synthetic.
  const issuer='https://omnia-web-bae-pages.cloudflareaccess.com',audience='5'.repeat(64),kid='disposable-draft-access';
  const signing=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
   publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk={...await crypto.subtle.exportKey('jwk',signing.publicKey),kid};
  const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims=part({alg:'RS256',kid})+'.'+part({iss:issuer,aud:[audience],email:env.ownerEmail,exp:Math.floor(Date.now()/1000)+300});
  const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',signing.privateKey,new TextEncoder().encode(claims));
  const assertion=claims+'.'+Buffer.from(signature).toString('base64url');
  const originalFetch=globalThis.fetch;
  const originalStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const initialRevision='a'.repeat(40),compatible='b'.repeat(40),incompatible='c'.repeat(40),unknown='d'.repeat(40);
  let registry={groups:{[initialRevision]:{},[incompatible]:{},[unknown]:{}}};
  const getBinding=revision=>sharedDraftBinding(revision===compatible?initialRevision:revision,()=>registry,value=>{registry=value;});
  let lostOperation,localServer;
  const close=()=>localServer&&new Promise(resolve=>localServer.close(resolve));
  async function launch(revision){
   await close();
   const middleware=localDraftTransport({revision,binding:getBinding(revision),verifyWorld:world=>losslessDraftWorld(createStore,world),
    login:async()=>assertion,cachedLogin:async()=>assertion,async fetcher(url,init){
     assert.equal(new URL(url).origin,'https://omnium.nexus');
     assert.equal(init.redirect,'manual');
     assert.equal(init.headers['cf-access-token'],assertion);
     assert.ok(init.method!=='PUT'||new URL(url).search,'The relay must never send a legacy snapshot write.');
     const result=await hostedDraft({request:new Request(url,{...init,headers:{...init.headers,'cf-access-jwt-assertion':assertion}})});
     if(init.method==='POST'&&JSON.parse(init.body).operation===lostOperation){
      lostOperation=undefined;
      assert.ok(result.ok);
      await result.body.cancel();
      throw Error('Disposable interrupted reply');
     }
     return result;
    }});
   localServer=createServer((req,res)=>void middleware(req,res,()=>res.writeHead(404).end()));
   await new Promise(resolve=>localServer.listen(0,'127.0.0.1',resolve));
   const origin='http://127.0.0.1:'+localServer.address().port;
   return (path,init={})=>originalFetch(origin+path,{
    ...init,headers:{origin,'sec-fetch-site':'same-origin',...init.headers},
   });
  }
  const exact={
   async known(){return true;},
   async compare(a,b){
    if(a===b||[a,b].includes(initialRevision)&&[a,b].includes(compatible))return 'compatible';
    return [a,b].includes(unknown)?'indeterminate':'incompatible';
   },
  };
  const draft='/api/draft';
  const signIn=(request,intent)=>request(draft+'/sign-in',{method:'POST',headers:{'x-omnium-draft-intent':intent}});
  const push=(request,revision,world)=>request(draft,{method:'PUT',body:JSON.stringify({version:1,revision,world}),
   headers:{'content-type':'application/json'}});
  const memory=()=>{
   const data=new Map();
   return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
  };
  const build=source=>({generation:2,source,sourceDirty:false});
  try{
   globalThis.fetch=async(url,init={})=>{
    if(url.startsWith('/api/draft')){
     return hostedDraft({request:new Request('https://omnium.nexus'+url,{
      ...init,headers:{...init.headers,origin:'https://omnium.nexus','cf-access-jwt-assertion':assertion},
     })});
    }
    const target=new URL(url);
    if(url==='https://omnium.nexus/')return new Response(null,{status:302,headers:{location:issuer+'/cdn-cgi/access/login/omnium?kid='+audience}});
    if(url===issuer+'/cdn-cgi/access/certs')return Response.json({keys:[jwk]});
    if(target.origin==='https://tqjjcabekjjmmspttbli.supabase.co'&&target.pathname==='/functions/v1/site-draft')
     return draftServer(new Request(env.url+target.pathname+target.search,{...init,duplex:'half'}),{...env,compatibility:exact});
    return fetcher(url,init);
   };
   // Start with just the real legacy slot, keeping its current and recovery data.
   execute("delete from public.omnium_account_workspaces where workspace_id is null and group_id is not null;");
   const starter=emptyWorld();starter.version=3;delete starter.scene.image;
   const transforming=structuredClone(starter);transforming.settings.glowDetailProtection=true;
   const legacySave=(expected,snapshot)=>ok('save_draft_with_asset_cleanup',{expected,snapshot,deleted_images:[]});
   assert.equal((await legacySave(22,transforming)).revision,23);
   let request=await launch(initialRevision);
   assert.equal((await request(draft)).status,401);
   assert.equal((await signIn(request,'local')).status,204);
   assert.equal((await request(draft)).status,409);
   assert.equal((await signIn(request,'remote')).status,204);
   assert.equal((await request(draft)).status,412);
   assert.equal(getBinding(initialRevision).get(),undefined);
   assert.equal((await ok('read_workspace_groups',{p_workspace:null,p_actor:null})).length,1);
   assert.equal((await legacySave(23,starter)).revision,24);
   const legacyQuery="select to_jsonb(d) from public.omnium_site_draft d;";
   const legacyBefore=scalar(legacyQuery);
   lostOperation='adopt';
   assert.equal((await request(draft)).status,502);
   assert.equal(getBinding(initialRevision).get(),undefined);
   const adopted=await(await request(draft)).json();
   assert.equal(adopted.revision,1);
   assert.deepEqual(adopted.world,starter);
   const firstGroup=getBinding(initialRevision).get();
   assert.ok(firstGroup);
   assert.equal((await ok('read_workspace_groups',{p_workspace:null,p_actor:null})).length,2);

   request=await launch(compatible);
   assert.equal((await signIn(request,'local')).status,204);
   assert.equal((await(await request(draft)).json()).revision,1);
   assert.equal(getBinding(compatible).get(),firstGroup);
   const imagePath=draft+'?asset='+encodeURIComponent(nextId);
   assert.equal((await request(imagePath+'&name=localhost.png',{method:'PUT',body:next,headers:{'content-type':'image/png'}})).status,200);
   const local=structuredClone(starter);local.scene.image=nextId;
   lostOperation='save';
   assert.equal((await push(request,1,local)).status,502);
   assert.equal((await signIn(request,'local')).status,204);
   assert.equal((await(await request(draft)).json()).revision,2);
   assert.deepEqual(await(await push(request,2,local)).json(),{revision:2,groupId:firstGroup});
   assert.equal((await push(request,1,starter)).status,409);
   assert.deepEqual(Buffer.from(await(await request(imagePath)).arrayBuffer()),next);

   // A hosted production load keeps the published world. The preview then
   // automatically opens the same group and saves an edit through its normal timer.
   const productionStorage=memory(),productionHost=createHostedDraftClient(productionStorage,undefined,build(initialRevision));
   const published=structuredClone(starter);
   let productionPhase;
   const production=createDraftSync({read:()=>published,hasLocal:true,autoLoad:false,
    load:choice=>productionHost.load(choice),replace:async()=>assert.fail('Production replaced its starting world.'),
    save:()=>assert.fail('Production saved during startup.'),marker:()=>null,remember:()=>{},status:phase=>{productionPhase=phase;},
   });
   try{await production.load();assert.equal(productionPhase,'Published');}
   finally{production.dispose();}
   assert.equal(productionHost.group(),firstGroup);

   const previewStorage=memory(),previewHost=createHostedDraftClient(previewStorage,undefined,build(initialRevision));
   Object.defineProperty(globalThis,'localStorage',{configurable:true,value:previewStorage});
   const markers=draftMarkers(previewStorage,previewHost.group);
   let previewWorld=structuredClone(starter);
   let finishAutosave,failAutosave;
   const autosaved=new Promise((resolve,reject)=>{finishAutosave=resolve;failAutosave=reject;});
   let editing=false;
   const preview=createDraftSync({read:()=>previewWorld,hasLocal:false,autoLoad:true,
    load:choice=>previewHost.load(choice),replace:async world=>{markers.beforeReplace();previewWorld=world;},
    save:(world,revision)=>previewHost.save(world,revision),
    marker:markers.current,remember:markers.remember,status(phase,error){
     if(editing&&phase==='Saved')finishAutosave();
     if(editing&&(phase==='Conflict'||phase==='Failed'))failAutosave(Error(error));
    },
   });
   try{
    await preview.load();
    assert.deepEqual(previewWorld,local);
    assert.equal(previewHost.group(),firstGroup);
    assert.equal(markers.current().revision,2);
    assert.deepEqual(Buffer.from(await(await fetch(imagePath)).arrayBuffer()),next);
    previewWorld=structuredClone(previewWorld);
    previewWorld.scene.vfx.pulseAmount=.42;
    editing=true;
    preview.changed();
    const timer=setTimeout(()=>failAutosave(Error('Hosted autosave timed out.')),10000);
    try{await autosaved;}finally{clearTimeout(timer);}
    assert.equal(markers.current().revision,3);
   }finally{preview.dispose();}

   request=await launch(compatible);
   assert.equal((await signIn(request,'remote')).status,204);
   const afterHosted=await(await request(draft)).json();
   assert.equal(afterHosted.revision,3);
   assert.equal(afterHosted.groupId,firstGroup);
   assert.deepEqual(afterHosted.world,previewWorld);
   await assert.rejects(createHostedDraftClient(memory(),undefined,build(incompatible)).load(),/no compatible Shared Draft/i);

   request=await launch(incompatible);
   assert.equal((await signIn(request,'remote')).status,204);
   assert.equal((await request(draft)).status,404);
   assert.equal((await signIn(request,'auto')).status,204);
   const freshGroup=await(await request(draft)).json();assert.equal(freshGroup.revision,0);assert.equal(freshGroup.uninitialized,true);
   assert.deepEqual(await(await request(draft+'?reuse=1',{method:'PUT',body:JSON.stringify([nextId])})).json(),{ids:[nextId]});
   lostOperation='create';
   assert.equal((await push(request,0,local)).status,502);
   assert.equal(getBinding(incompatible).get(),undefined);
   assert.equal((await signIn(request,'local')).status,204);
   assert.equal((await(await request(draft)).json()).revision,1);
   assert.equal((await(await push(request,1,local)).json()).revision,1);
   assert.notEqual(getBinding(incompatible).get(),firstGroup);
   // Another machine with no local registry binding resolves the same server group.
   const bound=getBinding(incompatible).get();registry.groups[incompatible]={};
   request=await launch(incompatible);
   assert.equal((await signIn(request,'auto')).status,204);
   assert.equal((await(await request(draft)).json()).groupId,bound);
   assert.equal(getBinding(incompatible).get(),bound);
   const separateHost=createHostedDraftClient(previewStorage,undefined,build(incompatible));
   assert.deepEqual((await separateHost.load()).world,local);
   assert.equal(separateHost.group(),getBinding(incompatible).get());
   assert.equal(draftMarkers(previewStorage,separateHost.group).current(),null);

   request=await launch(unknown);
   assert.equal((await signIn(request,'local')).status,204);
   assert.equal((await request(draft)).status,412);
   assert.equal((await push(request,0,starter)).status,409);
   assert.equal(getBinding(unknown).get(),undefined);
   const snapshots=await ok('read_workspace_groups',{p_workspace:null,p_actor:null});
   assert.equal(snapshots.length,3);
   assert.equal(snapshots.find(row=>row.groupId===firstGroup).revision,3);
   assert.equal((await rpc('create_shared_draft_group',{p_request:crypto.randomUUID(),p_commit:unknown,
    p_world:starter,p_catalog:[]})).status,409);
   assert.equal(scalar(legacyQuery),legacyBefore);
   console.log('Localhost → hosted autosave → localhost, production startup, incompatible isolation, group markers and unclassified recovery passed.');
  }finally{
   globalThis.fetch=originalFetch;
   if(originalStorage)Object.defineProperty(globalThis,'localStorage',originalStorage);else delete globalThis.localStorage;
   await close();
  }
 }finally{
  for(const container of started.reverse())docker(['rm','-fv',container]);
 }
});

import test from 'node:test';import assert from 'node:assert/strict';
import {deployAccountFunctions} from '../scripts/deploy-account-functions.mjs';
import {emptyWorld,addStructure} from '../src/core/model.ts';
import {checkedWorld} from '../src/core/transfer.ts';
const id='existing-site-draft',digest='a'.repeat(64),base={slug:'site-draft',id,status:'ACTIVE',version:10,verify_jwt:false,import_map:false,ezbr_sha256:'b'.repeat(64)},updated={...base,version:11,ezbr_sha256:digest};
const token='synthetic-deployment-token';
const blocked='Access session could not be verified. Reload this preview and retry.';
function mockDeployment({before=base,after=updated,receipt=updated,ownerConfigured=true,anonymous=401,downloadSource=source=>source,downloadStatus=200}={}){
 const calls=[];let source,reads=0;
 const fetcher=async(url,options)=>{
  calls.push({url,method:options.method??'GET'});
  if(url.endsWith('/functions/v1/site-draft')){assert.equal(options.headers,undefined);assert.equal(options.body,undefined);return Response.json({error:blocked},{status:anonymous});}
  assert.equal(options.headers.Authorization,'Bearer '+token);
  if(url.endsWith('/secrets'))return Response.json(ownerConfigured?[{name:'OMNIUM_SHARED_DRAFT_OWNER_EMAIL'}]:[]);
  if(url.endsWith('/functions/site-draft/body')){
   assert.equal(options.headers.Accept,'multipart/form-data');
   if(downloadStatus!==200)return new Response('',{status:downloadStatus});
   const form=new FormData();form.append('metadata',JSON.stringify({entrypoint_path:'file:///src/index.ts'}));
   form.append('file',new File([downloadSource(source)],'/src/index.ts',{type:'application/typescript'}));
   return new Response(form);
  }
  if(url.endsWith('/functions/site-draft'))return Response.json(reads++===0?before:after);
  const name=new URL(url).searchParams.get('slug');
  assert.equal(options.method,'POST');
  const metadata=JSON.parse(options.body.get('metadata'));
  assert.equal(metadata.verify_jwt,false);assert.equal(metadata.name,name);
  const files=options.body.getAll('file');
  if(name==='site-draft'){
   assert.deepEqual(metadata,{name,entrypoint_path:'index.ts',verify_jwt:false});
   assert.deepEqual(files.map(f=>f.name),['index.ts']);
   source=await files[0].text();
   return Response.json(receipt);
  }
  assert.equal(metadata.import_map_path,'deno.json');
  assert.deepEqual(files.map(f=>f.name),['index.ts','deno.json']);
  return Response.json({status:'ACTIVE',version:1});
 };
 return {fetcher,calls,get source(){return source;}};
}
test('deployment plan includes all canonical functions and makes no network requests',async()=>{
 const result=await deployAccountFunctions({token,mode:'plan',fetcher:()=>{throw Error('Plan must not use the network.');}});
 assert.deepEqual(result.functions.map(item=>item.name),['backend','account-workspace','site-draft']);
 assert.ok(result.functions.every(item=>item.bytes>0));
});
test('exact site-draft upload bundle matches canonical validation and rejects unauthenticated requests',async()=>{
 const mock=mockDeployment();
 const result=await deployAccountFunctions({token,mode:'apply',fetcher:mock.fetcher});
 assert.deepEqual(result.deployed.map(item=>item.name),['backend','account-workspace','site-draft']);
 assert.equal(result.deployed.at(-1).source_readback,'matched');assert.equal(result.deployed.at(-1).version,11);assert.equal(result.deployed.at(-1).ezbr_sha256,digest);assert.equal(result.deployed.at(-1).anonymous,'rejected');
 assert.equal(mock.calls[0].method,'GET');assert.match(mock.calls[0].url,/functions\/site-draft$/);
 assert.equal(mock.calls.at(-1).method,'GET');assert.match(mock.calls.at(-1).url,/functions\/v1\/site-draft$/);
 const original=globalThis.Deno,network=globalThis.fetch;let handler;
 try{
  globalThis.Deno={serve:fn=>{handler=fn;},env:{get:()=>''}};
  globalThis.fetch=()=>{throw Error('The anonymous handler must never reach storage or network.');};
  const {validateDraftWorld}=await import('data:text/javascript;base64,'+Buffer.from(mock.source).toString('base64'));
  const world=emptyWorld();world.appearance.text={color:'#ff000d',glow:2,glowSpread:12,glowColor:'#00ffff',fontSize:24,fontName:'Example font'};
  const node=addStructure(world,[0,0,0],1);node.textAppearance={glow:1.5,glowSpread:20};
  world.appearance.imageColors={default:{enabled:true,manual:[],imageV2:{}}};
  const legacy=structuredClone(world);legacy.appearance.text.palette={mode:'text',colors:['#aabbcc'],pixelGlowMode:'field',obsolete:true};
  for(const valid of [emptyWorld(),world,legacy])assert.deepEqual(validateDraftWorld(structuredClone(valid)),checkedWorld(structuredClone(valid)));
  assert.equal(validateDraftWorld(structuredClone(legacy)).appearance.text.palette.version,2);
  for(const mutate of [
   w=>{w.appearance.text.glow=2.1;},w=>{w.appearance.text.glowSpread=21;},
   w=>{w.appearance.text.fontSize=100;},w=>{w.appearance.text.fontSize=-1;},
   w=>{w.appearance.text.fontName='';},
   w=>{w.appearance.text.palette={version:2,mode:'text',colors:['invalid']};},
   w=>{w.appearance.imageColors.default.manual=['invalid'];},
   w=>{w.appearance.imageColors.default.imageV2={glowTechnique:'invalid'};},
  ]){
   const bad=structuredClone(world);mutate(bad);
   assert.throws(()=>checkedWorld(structuredClone(bad)),/Invalid/);
   assert.throws(()=>validateDraftWorld(structuredClone(bad)),/Invalid/);
  }
  for(const method of ['GET','PUT','POST']){
   const response=await handler(new Request('https://example.test',{method,...(method==='PUT'?{body:JSON.stringify({version:1,revision:1,world})}:{})}));
   assert.equal(response.status,401);assert.equal((await response.json()).error,blocked);
  }
 }finally{if(original===undefined)delete globalThis.Deno;else globalThis.Deno=original;globalThis.fetch=network;}
});
test('deployment stops before writes if existing Access authorization differs',async()=>{
 const mock=mockDeployment({before:{...base,verify_jwt:true}});
 await assert.rejects(deployAccountFunctions({token,mode:'apply',fetcher:mock.fetcher}),/Unexpected site-draft configuration/);
 assert.equal(mock.calls.length,1);assert.equal(mock.calls[0].method,'GET');
});
test('deployment rejects a mismatched active bundle or anonymous access',async()=>{
 const mismatch=mockDeployment({after:{...updated,ezbr_sha256:'c'.repeat(64)}});
 await assert.rejects(deployAccountFunctions({token,mode:'apply',fetcher:mismatch.fetcher}),/readback/);
 const publicEndpoint=mockDeployment({anonymous:200});
 await assert.rejects(deployAccountFunctions({token,mode:'apply',fetcher:publicEndpoint.fetcher}),/reject anonymous access/);
});
test('hosted verify mode compiles all three functions without applying deployments',async()=>{
 const mock=mockDeployment();
 const result=await deployAccountFunctions({token,mode:'verify',fetcher:mock.fetcher});
 assert.deepEqual(result.deployed.map(item=>[item.name,item.verified]),[['backend',true],['account-workspace',true],['site-draft',true]]);
 assert.ok(mock.calls.filter(call=>call.method==='POST').every(call=>new URL(call.url).searchParams.get('bundleOnly')==='1'));
 assert.equal(mock.calls.filter(call=>call.method==='GET').length,1);
});

test('deployment rejects stale or unavailable hosted source even when version metadata matches',async()=>{
 for(const options of [{downloadSource:source=>source.replace('fontSize','obsoleteFontSize')},{downloadStatus:403}]){
  const mock=mockDeployment(options);
  await assert.rejects(deployAccountFunctions({token,mode:'apply',fetcher:mock.fetcher}),/source (differs|readback unavailable)/);
  assert.ok(!mock.calls.some(call=>call.url.endsWith('/functions/v1/site-draft')));
 }
});

test('unchanged deployment version is accepted only with the same checksum, exact source and authorization',async()=>{
 const options={receipt:base,after:base};
 const mock=mockDeployment(options);
 const result=await deployAccountFunctions({token,mode:'apply',fetcher:mock.fetcher});
 assert.equal(result.deployed.at(-1).version,base.version);
 assert.equal(result.deployed.at(-1).source_readback,'matched');
 assert.equal(result.deployed.at(-1).anonymous,'rejected');
 for(const [changes,expected] of [
  [{receipt:{...base,ezbr_sha256:digest},after:{...base,ezbr_sha256:digest}},/unchanged version with changed bundle checksum/],
  [{downloadSource:source=>source+'\\n// stale'},/source differs/],
  [{after:{...base,verify_jwt:true}},/active.verify_jwt/],
  [{anonymous:200},/reject anonymous access/],
  [{receipt:{...base,version:9},after:{...base,version:9}},/receipt.version invalid or decreased/],
  [{after:{...base,version:11}},/active.version differs from receipt/],
 ]){
  await assert.rejects(deployAccountFunctions({token,mode:'apply',fetcher:mockDeployment({...options,...changes}).fetcher}),expected);
 }
});

test('production function deployment stops before writes without a configured Shared Draft owner',async()=>{
 const mock=mockDeployment({ownerConfigured:false});
 await assert.rejects(deployAccountFunctions({token,mode:'apply',fetcher:mock.fetcher}),/OMNIUM_SHARED_DRAFT_OWNER_EMAIL/);
 assert.ok(mock.calls.every(call=>call.method==='GET'));
});

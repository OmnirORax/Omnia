import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceCompatibility} from '../src/backend/workspaceCompatibility.ts';
import {workspaceGroupsServer,WorkspaceGroupFailure} from '../src/backend/workspaceGroupsServer.ts';
import {accountWorkspaceServer} from '../src/backend/workspaceServer.ts';
import {emptyWorld} from '../src/core/model.ts';

const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40);
const group='11000000-0000-0000-0000-000000000001',requestId='22000000-0000-0000-0000-000000000002';
const scope={workspace:null,actor:null},world=emptyWorld();
const prefix='workspace-compat/v1/'+'3'.repeat(32)+'/';
const settings={prefix,compatible:'Workspace compatible',incompatible:'Workspace incompatible (separate group)'};
const trusted={state:'success',creator:{login:'github-actions[bot]'},description:settings.compatible,target_url:'https://github.com/OmnirORax/Omnia/actions/runs/99'};

test('only CI evidence from the exact commit pair and checker is accepted',async()=>{
 const calls=[];
 const verifier=workspaceCompatibility(settings,async url=>{
  calls.push(url);
  if(url.endsWith('/actions/runs/99'))return Response.json({head_sha:b,path:'.github/workflows/workspace-compatibility.yml',conclusion:'success'});
  if(url.includes('/commits/'+b+'/'))return Response.json([{...trusted,context:prefix+a}]);
  return Response.json([{...trusted,context:'workspace-compat/v1/'+'4'.repeat(32)+'/'+b}]);
 });
 assert.equal(await verifier.compare(a,b),'compatible');
 assert.equal(await verifier.compare(b,a),'compatible');
 assert.equal(calls.filter(url=>url.includes('/actions/runs/')).length,1);
 assert.equal(await verifier.compare(b,c),'indeterminate');
 assert.equal(await verifier.compare(a,c),'indeterminate');
 assert.equal(await verifier.compare(c,c),'compatible');
 const forged=workspaceCompatibility(settings,async url=>url.includes('/actions/runs/')
  ?Response.json({head_sha:b,path:'.github/workflows/other.yml',conclusion:'success'})
  :Response.json([{...trusted,context:prefix+a}]));
 assert.equal(await forged.compare(a,b),'indeterminate');
});

function fixture(){
 let state={groupId:group,revision:7,producingCommit:a,previousProducingCommit:c};
 const calls=[],checks=[],removed=[];
 const deps={
  compatibility:{
   async known(){return true;},
   async compare(from,to){checks.push([from,to]);return from===to||from===a&&to===b?'compatible':from===c&&to===a?'incompatible':'indeterminate';},
  },
  async rpc(name,input){
   calls.push([name,input]);
   if(name==='save_workspace_group')return {metadata:state,cleanup:[{id:'one',object_key:'shared/image'}]};
   return input.p_revision===undefined?state:{...state,snapshot:{world}};
  },
  async cleanup(assets){removed.push(...assets);},
 };
 return {deps,calls,checks,removed,setWriter(value){state={...state,producingCommit:value,revision:state.revision+1};}};
}
const fails=status=>error=>error instanceof WorkspaceGroupFailure&&error.status===status;

test('a cloud group read pins the authoritative writer and revision after verification',async()=>{
 const f=fixture();
 assert.deepEqual((await workspaceGroupsServer({operation:'read',groupId:group,readerCommit:b},scope,f.deps)).snapshot.world,world);
 assert.deepEqual(f.calls[1][1],{p_workspace:null,p_actor:null,p_group:group,p_revision:7,p_commit:a,p_recovery:false});
 await assert.rejects(workspaceGroupsServer({operation:'read',groupId:group,readerCommit:a,recovery:true},scope,f.deps),fails(409));
 assert.deepEqual(f.checks.at(-1),[c,a]);
 f.setWriter(c);
 const before=f.calls.length;
 await assert.rejects(workspaceGroupsServer({operation:'read',groupId:group,readerCommit:b},scope,f.deps),fails(412));
 assert.equal(f.calls.length,before+1);
 assert.deepEqual(f.checks.at(-1),[c,b]);
});

test('classified writes pin the observed commit, and seed sends only the verified source identity',async()=>{
 const f=fixture();
 await workspaceGroupsServer({operation:'save',groupId:group,requestId,producingCommit:b,expectedCommit:a,expectedRevision:7,world},scope,f.deps);
 assert.deepEqual(f.calls[0][1],{p_workspace:null,p_actor:null,p_group:group,p_expected:7,p_request:requestId,
  p_snapshot:{world},p_commit:b,p_observed_commit:a,p_seed:null,p_deleted_images:[]});
 assert.equal(f.removed.length,1);
 const seed={operation:'seed',sourceGroupId:group,sourceRevision:7,sourceCommit:a,requestId,readerCommit:b};
 await workspaceGroupsServer(seed,scope,f.deps);
 assert.equal(f.calls.at(-1)[1].p_snapshot,null);
 assert.deepEqual(f.calls.at(-1)[1].p_seed,{groupId:group,revision:7,producingCommit:a});
 await assert.rejects(workspaceGroupsServer({...seed,sourceRevision:6},scope,f.deps),fails(409));
 await assert.rejects(workspaceGroupsServer({...seed,sourceGroupId:null},scope,f.deps),fails(400));
 await assert.rejects(workspaceGroupsServer({operation:'create',groupId:group,producingCommit:a,requestId,world},scope,f.deps),fails(400));
});

test('account group metadata binds the actor to verified Auth and preserves viewer restrictions',async()=>{
 const env={url:'https://api.example',key:'server-only',origins:['https://omnium.nexus']};
 let calls=0;
 const fetcher=async(url,init)=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:requestId});
  if(url.includes('workspace_members?'))return Response.json([{role:'viewer'}]);
  assert.ok(url.endsWith('/rpc/read_workspace_groups'));
  assert.deepEqual(JSON.parse(init.body),{p_workspace:group,p_actor:requestId});
  calls++;return Response.json([{groupId:null,revision:4,producingCommit:null}]);
 };
 const request=operation=>new Request('https://api.example/',{method:'POST',
  headers:{origin:'https://omnium.nexus',authorization:'Bearer test'},body:JSON.stringify({operation,workspaceId:group,actor:group})});
 assert.equal((await accountWorkspaceServer(request('list'),env,fetcher)).status,200);
 assert.equal((await accountWorkspaceServer(request('create'),env,fetcher)).status,403);
 assert.equal(calls,1);
});

test('on-demand evidence accepts only a successful workflow explicitly naming the exact requested pair',async()=>{
 const run={head_sha:c,event:'workflow_dispatch',path:'.github/workflows/workspace-compatibility.yml',conclusion:'success',display_title:'Workspace compatibility '+a+' -> '+b};
 const compare=metadata=>workspaceCompatibility(settings,async url=>{
  if(url.endsWith('/actions/runs/99'))return Response.json(metadata);
  return Response.json(url.includes('/commits/'+b+'/')?[{...trusted,context:prefix+a}]:[]);
 }).compare(a,b);
 assert.equal(await compare(run),'compatible');
 assert.equal(await compare({...run,display_title:'Workspace compatibility '+c+' -> '+b}),'indeterminate');
 assert.equal(await compare({...run,event:'push'}),'indeterminate');
 assert.equal(await compare({...run,head_sha:b,display_title:'wrong pair'}),'indeterminate');
 assert.equal(await compare({...run,conclusion:'failure'}),'indeterminate');
 assert.equal(await compare({...run,path:'.github/workflows/other.yml'}),'indeterminate');
});

test('only an explicitly enabled owner verifier queues a missing exact pair once and waits for trusted evidence',async()=>{
 let dispatches=0,complete=false;
 const fetcher=async(url,init)=>{
  if(url.endsWith('/actions/runs/99'))return Response.json({head_sha:c,event:'workflow_dispatch',display_title:'Workspace compatibility '+a+' -> '+b,path:'.github/workflows/workspace-compatibility.yml',conclusion:'success'});
  if(url.includes('/statuses?'))return Response.json(complete&&url.includes('/commits/'+b+'/')?[{...trusted,context:prefix+a}]:[]);
  if(url.includes('/runs?'))return Response.json({workflow_runs:[]});
  if(url.includes('/git/commits/'))return Response.json({sha:url.split('/').at(-1)});
  if(url.endsWith('/dispatches')){dispatches++;assert.equal(init.method,'POST');assert.deepEqual(JSON.parse(init.body),{ref:'master',inputs:{previous:a,candidate:b}});return new Response(null,{status:204});}
  assert.fail('Unexpected compatibility request '+url);
 };
 const verifier=workspaceCompatibility({...settings,token:'synthetic',requestMissing:true},fetcher);
 assert.deepEqual(await Promise.all([verifier.compare(b,a),verifier.compare(a,b)]),['pending','pending']);
 assert.equal(dispatches,1);
 assert.equal(await verifier.compare(a,b),'pending');assert.equal(dispatches,1);
 assert.equal(await workspaceCompatibility({...settings,token:'synthetic'},fetcher).compare(a,b),'indeterminate');
 assert.equal(dispatches,1);
 complete=true;
 assert.equal(await verifier.compare(a,b),'compatible');
 assert.equal(dispatches,1);
});
test('a different device can resolve the exact producing revision without checking unrelated groups',async()=>{
 const rows=[{groupId:group,revision:7,producingCommit:a},{groupId:'33000000-0000-0000-0000-000000000003',revision:4,producingCommit:c}];
 const deps={rpc:async()=>rows,compatibility:{async compare(){assert.fail('Unrelated compatibility checks are unnecessary when the producer is exact');}}};
 assert.equal((await workspaceGroupsServer({operation:'resolve',readerCommit:a},scope,deps)).group.groupId,group);
});
test('pending compatibility cannot authorize reading or creating a group',async()=>{
 const f=fixture();f.deps.compatibility.compare=async()=> 'pending';
 await assert.rejects(workspaceGroupsServer({operation:'read',groupId:group,readerCommit:b},scope,f.deps),fails(425));
 assert.equal(f.calls.length,1);
 const rows=[{groupId:group,revision:7,producingCommit:a}];
 await assert.rejects(workspaceGroupsServer({operation:'resolve',readerCommit:b},scope,{...f.deps,rpc:async()=>rows}),fails(425));
});

test('classified storage preserves historical fields without applying the deployed validator',async()=>{
 const f=fixture(),historical=structuredClone(world);
 // This actual former setting is stripped by the current World validator.
 historical.settings.glowDetailProtection=true;
 const {checkedWorld}=await import('../src/core/transfer.ts');
 assert.equal(checkedWorld(structuredClone(historical)).settings.glowDetailProtection,undefined);
 await workspaceGroupsServer({operation:'save',groupId:group,requestId,producingCommit:b,expectedCommit:a,expectedRevision:7,world:historical},scope,f.deps);
 assert.deepEqual(f.calls[0][1].p_snapshot.world,historical);
 await assert.rejects(workspaceGroupsServer({operation:'save',groupId:group,requestId,producingCommit:b,expectedCommit:a,expectedRevision:7,world:{...historical,nodes:[null]}},scope,f.deps),fails(400));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostedDraftClient,draftMarkers} from '../src/cloud/hostedDraft.ts';
import {createDraftSync,signature} from '../src/cloud/sync.ts';
import {emptyWorld} from '../src/core/model.ts';

const revision='a'.repeat(40),otherRevision='b'.repeat(40);
const groupA='10000000-0000-0000-0000-000000000001',groupB='10000000-0000-0000-0000-000000000002';
const build=(source=revision,sourceDirty=false)=>({generation:2,source,sourceDirty});
const memory=()=>{
 const values=new Map();
 return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
};
const group=(id,world,producer=revision)=>({groupId:id,revision:7,producingCommit:producer,snapshot:{world},assets:[]});

test('hosted drafts use the exact clean build and require an explicit lossless adoption',async()=>{
 const storage=memory(),world=emptyWorld(),calls=[];
 let adoptedGroup=false,legacy=structuredClone(world);legacy.settings.glowDetailProtection=true;
 const request=async(query,method,input)=>{
  assert.equal(query,'');assert.equal(method,'POST');
  calls.push(input);
  let data;
  if(input.operation==='resolve')data=adoptedGroup?{group:{groupId:groupA},catalog:[{groupId:groupA,producingCommit:revision}],hasLegacy:true}:{group:null,catalog:[],hasLegacy:true};
  if(input.operation==='unclassified')data={revision:23,snapshot:{world:legacy}};
  if(input.operation==='adopt'){adoptedGroup=true;data={groupId:groupA,revision:7,producingCommit:revision};}
  if(input.operation==='read')data=group(groupA,world);
  return Response.json({data});
 };
 const dirty=createHostedDraftClient(storage,request,build(revision,true));
 await assert.rejects(dirty.load(),/provenance/);
 assert.equal(calls.length,0);
 const client=createHostedDraftClient(storage,request,build());
 await assert.rejects(client.load(),/Pull first/);
 await assert.rejects(client.load('remote'),/lossless/);
 assert.ok(!calls.some(call=>call.operation==='adopt'));
 legacy=world;
 assert.deepEqual((await client.load('remote')).world,world);
 assert.equal(client.group(),groupA);
 const adopted=calls.find(call=>call.operation==='adopt');
 assert.equal(adopted.producingCommit,revision);
 assert.equal(adopted.sourceRevision,23);
 assert.equal(calls.at(-1).readerCommit,revision);
 storage.setItem('omnium.shared-draft.group.1.'+revision,groupB);
 const refreshed=createHostedDraftClient(storage,request,build());
 await refreshed.load();
 assert.equal(calls.at(-2).operation,'resolve');
 assert.equal(calls.at(-1).groupId,groupA);
});

test('the active World marker cannot arm another group at the same revision',async()=>{
 const storage=memory();
 let id=groupA,local=emptyWorld(),phase,writes=0;
 const remote=structuredClone(local);remote.settings.latticeScale=3;
 const markers=draftMarkers(storage,()=>id);
 markers.remember({revision:7,signature:await signature(local)});
 local.settings.latticeScale=2;
 id=groupB;
 assert.equal(markers.current(),null);
 const sync=createDraftSync({read:()=>local,hasLocal:true,autoLoad:true,
  load:async()=>({revision:7,world:remote}),
  replace:async world=>{markers.beforeReplace();local=world;},save:async()=>++writes,
  marker:markers.current,remember:markers.remember,cleanCopy:markers.cleanCopy,status:value=>{phase=value;},
 });
 try{
  await sync.load();
  assert.equal(phase,'Conflict');
  await sync.save();
  assert.equal(writes,0);
  assert.equal(local.settings.latticeScale,2);
  await sync.load('remote');
  assert.equal(markers.current().revision,7);
  id=groupA;
  assert.equal(markers.current(),null);
 }finally{sync.dispose();}
});

test('a different hosted build resolves its own binding from classified metadata',async()=>{
 const storage=memory(),world=emptyWorld(),requests=[];
 const request=async(_query,_method,input)=>{
  requests.push(input);
  const target=input.readerCommit===revision?groupA:groupB;
  return Response.json({data:input.operation==='resolve'?{group:{groupId:target},catalog:[],hasLegacy:false}:group(target,world)});
 };
 await createHostedDraftClient(storage,request,build()).load();
 await createHostedDraftClient(storage,request,build(otherRevision)).load();
 assert.deepEqual(requests.map(input=>input.operation),['resolve','read','resolve','read']);
 assert.equal(requests[3].groupId,groupB);
});

test('a foreign producing revision must preserve the actual snapshot before the local binding is recorded',async()=>{
 const storage=memory(),historical=emptyWorld();historical.settings.glowDetailProtection=true;
 const request=async(_query,_method,input)=>Response.json({data:input.operation==='resolve'
  ?{group:{groupId:groupA},catalog:[],hasLegacy:false}
  :group(groupA,historical,otherRevision)});
 const client=createHostedDraftClient(storage,request,build(revision));
 await assert.rejects(client.load(),/actual Shared Draft without changing/);
 assert.equal(client.group(),undefined);
 assert.equal(storage.getItem('omnium.shared-draft.group.1.'+revision),null);
});

test('a clean copy from another group automatically opens the server-resolved group',async()=>{
 const storage=memory();let id=groupA,local=emptyWorld(),phase,writes=0;
 const remote=structuredClone(local);remote.settings.latticeScale=3;
 const markers=draftMarkers(storage,()=>id);
 markers.remember({revision:7,signature:await signature(local)});id=groupB;
 assert.equal(markers.current(),null);
 const sync=createDraftSync({read:()=>local,hasLocal:true,autoLoad:true,
  load:async()=>({revision:7,world:remote}),
  replace:async world=>{markers.beforeReplace();local=world;},save:async()=>++writes,
  marker:markers.current,remember:markers.remember,cleanCopy:markers.cleanCopy,status:value=>{phase=value;},
 });
 try{await sync.load();assert.equal(phase,'Saved');assert.deepEqual(local,remote);assert.equal(writes,0);assert.equal(markers.current().revision,7);}finally{sync.dispose();}
});

import {WORLD_BYTES} from '../core/transfer.ts';
import {IMAGE_ID} from '../scene/imageIdentity.ts';
import {privateSnapshot,UUID} from './workspaceSnapshot.ts';
import {GIT_COMMIT,type WorkspaceCompatibility} from './workspaceCompatibility.ts';

type Scope = {workspace:string;actor:string}|{workspace:null;actor:null};
type Metadata = {groupId:string|null;revision:number;producingCommit:string|null;previousProducingCommit:string|null};
type Cleanup = {id:string;object_key:string}[];
type Dependencies = {
 rpc:(name:string,body:Record<string,unknown>)=>Promise<unknown>;
 compatibility:WorkspaceCompatibility;
 cleanup?:(assets:Cleanup)=>Promise<void>;
 unclassified?:()=>Promise<unknown>;
};

export class WorkspaceGroupFailure extends Error {
 readonly status:number;
 constructor(status:number,message:string){super(message);this.status=status;}
}

const invalid=(message='Invalid workspace group request.'):never=>{throw new WorkspaceGroupFailure(400,message);};
const conflict=():never=>{throw new WorkspaceGroupFailure(409,'Workspace group changed. Refresh its metadata before retrying.');};
const id=(value:unknown):string=>typeof value==='string'&&UUID.test(value)?value:invalid();
const commit=(value:unknown):string=>typeof value==='string'&&GIT_COMMIT.test(value)?value:invalid('Expected a full producing Git commit.');
const revision=(value:unknown):number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:invalid();
// Classified saves belong to their producing revision, not the current
// deployment's schema. Preserve the payload verbatim. The editor validates
// its own World; the shared storage RPC enforces size, image references,
// optimistic revisions and scope under its existing lock.
function classifiedSharedWorld(value:unknown){
 const record=(item:unknown):item is Record<string,unknown>=>!!item&&typeof item==='object'&&!Array.isArray(item);
 if(!record(value)||value.format!=='omnium-world'||(value.version!==2&&value.version!==3)
  ||!Array.isArray(value.nodes)||value.nodes.some(node=>!record(node))
  ||value.scene!==undefined&&!record(value.scene))return invalid('Invalid classified workspace envelope.');
 if(new TextEncoder().encode(JSON.stringify(value)).length>WORLD_BYTES)return invalid('Workspace structure exceeds 4 MB.');
 return value;
}
function imageDeletions(value:unknown,shared:boolean):string[]{
 const deleted=value??[];
 if(!Array.isArray(deleted)||deleted.length>1000||deleted.some(item=>typeof item!=='string'||!IMAGE_ID.test(item))
  ||(!shared&&deleted.length))throw new WorkspaceGroupFailure(400,'Invalid image deletions.');
 return [...new Set<string>(deleted)];
}
const metadata=(value:unknown)=>{
 const state=value as Metadata;
 if(!state||!state.groupId||!state.producingCommit)throw new WorkspaceGroupFailure(404,'Classified workspace group unavailable.');
 return state;
};

export function workspaceGroupDatabaseFailure(value:unknown){
 const code=(value as {code?:string}|null)?.code;
 if(code==='23505')return new WorkspaceGroupFailure(409,'Workspace group changed. Refresh its metadata before retrying.');
 if(code==='42501')return new WorkspaceGroupFailure(403,'Workspace access is required.');
 if(code==='P0002')return new WorkspaceGroupFailure(404,'Workspace group unavailable.');
 if(code==='22023'||code==='P0001'||code==='22P02')return new WorkspaceGroupFailure(400,'The snapshot or its image references are invalid.');
 return new WorkspaceGroupFailure(503,'Workspace group storage is unavailable.');
}

export async function workspaceGroupsServer(input:Record<string,unknown>,scope:Scope,deps:Dependencies){
 const args={p_workspace:scope.workspace,p_actor:scope.actor};
 const get=(groupId:string)=>deps.rpc('read_workspace_groups',{...args,p_group:groupId}).then(metadata);
 const requireCompatible=async(producer:string,reader:string)=>{
  const outcome=await deps.compatibility.compare(producer,reader);
  if(outcome==='incompatible')throw new WorkspaceGroupFailure(409,'These exact commits require separate workspace groups.');
  if(outcome==='pending')throw new WorkspaceGroupFailure(425,'Checking compatibility for these exact revisions. Local work is preserved.');
  if(outcome!=='compatible')throw new WorkspaceGroupFailure(412,'Compatibility evidence for these exact commits is unavailable.');
 };

 if(input.operation==='list')return deps.rpc('read_workspace_groups',args);

 if(input.operation==='resolve'&&scope.workspace===null){
  const reader=commit(input.readerCommit),listed=await deps.rpc('read_workspace_groups',args) as Metadata[];
  const groups=listed.filter(item=>item.groupId!==null).map(metadata);
  const catalog=groups.map(({groupId,producingCommit})=>({groupId,producingCommit}));
  const exact=groups.filter(item=>item.producingCommit===reader);
  if(exact.length===1)return {group:exact[0],catalog,hasLegacy:listed.some(item=>item.groupId===null)};
  if(exact.length>1)throw new WorkspaceGroupFailure(409,'More than one Shared Draft group has this exact producing commit. Resolve the binding before syncing.');
  const outcomes=new Map<string,Awaited<ReturnType<WorkspaceCompatibility['compare']>>>();
  const producers=[...new Set(groups.map(item=>item.producingCommit!))];
  for(let offset=0;offset<producers.length;offset+=4){
   await Promise.all(producers.slice(offset,offset+4).map(async producer=>{
    outcomes.set(producer,await deps.compatibility.compare(producer,reader));
   }));
  }
  if([...outcomes.values()].includes('indeterminate'))
   throw new WorkspaceGroupFailure(412,'Compatibility evidence for these exact commits is unavailable.');
  if([...outcomes.values()].includes('pending'))throw new WorkspaceGroupFailure(425,'Checking compatibility for these exact revisions. Local work is preserved.');
  const candidates=groups.filter(item=>outcomes.get(item.producingCommit!)==='compatible');
  if(candidates.length>1)throw new WorkspaceGroupFailure(409,'More than one compatible Shared Draft group exists. Resolve the binding before syncing.');
  return {group:candidates[0]??null,catalog,hasLegacy:listed.some(item=>item.groupId===null)};
 }

 if(input.operation==='unclassified'&&scope.workspace===null&&deps.unclassified)return deps.unclassified();

 if((input.operation==='adopt'||input.operation==='create')&&scope.workspace===null&&Object.hasOwn(input,'catalog')){
  if(input.groupId!==undefined||input.operation==='adopt'&&input.deletedImages!==undefined||!Array.isArray(input.catalog))invalid();
  const catalog=(input.catalog as Record<string,unknown>[]).map(row=>({groupId:id(row?.groupId),producingCommit:commit(row?.producingCommit)}));
  const p_commit=commit(input.producingCommit),p_request=id(input.requestId);
  const p_source_revision=input.operation==='adopt'?revision(input.sourceRevision):null;
  classifiedSharedWorld(input.world);
  if(!await deps.compatibility.known(p_commit))throw new WorkspaceGroupFailure(412,'The producing commit could not be verified.');
  const saved=await deps.rpc('create_shared_draft_group',{
   p_request,p_commit,p_world:input.world,p_catalog:catalog,p_source_revision,
   p_deleted_images:imageDeletions(input.deletedImages,true),
  }) as {metadata:Metadata;cleanup:Cleanup};
  if(saved.cleanup.length&&deps.cleanup)await deps.cleanup(saved.cleanup).catch(()=>{});
  return saved.metadata;
 }

 if(input.operation==='read'){
  const groupId=id(input.groupId),reader=commit(input.readerCommit);
  if(input.recovery!==undefined&&typeof input.recovery!=='boolean')invalid();
  const recovery=input.recovery===true,state=await get(groupId);
  const producer=recovery?state.previousProducingCommit:state.producingCommit;
  if(!producer)throw new WorkspaceGroupFailure(404,'Recovery snapshot unavailable.');
  await requireCompatible(producer,reader);
  return deps.rpc('read_workspace_groups',{...args,p_group:groupId,p_revision:state.revision,p_commit:producer,p_recovery:recovery});
 }

 if(!['create','save','seed'].includes(String(input.operation)))invalid();
 const producing=commit(input.operation==='seed'?input.readerCommit:input.producingCommit),requestId=id(input.requestId);
 let group:string|null=null,observed:string|null=null,expected=0,seed:null|Record<string,unknown>=null;
 let snapshot:unknown=null;
 if(input.operation==='save'){
  group=id(input.groupId);observed=commit(input.expectedCommit);expected=revision(input.expectedRevision);
  // SQL checks the same revision and writer together under the scope lock.
  await requireCompatible(observed,producing);
 }else{
  if(input.groupId!==undefined)invalid('Cloud group IDs are assigned by the server.');
  if(!await deps.compatibility.known(producing))throw new WorkspaceGroupFailure(412,'The producing commit could not be verified.');
 }
 if(input.operation==='seed'){
  if(input.snapshot!==undefined||input.deletedImages!==undefined)invalid();
  const source=id(input.sourceGroupId),sourceRevision=revision(input.sourceRevision),sourceCommit=commit(input.sourceCommit);
  const state=await get(source);
  if(state.revision!==sourceRevision||state.producingCommit!==sourceCommit)conflict();
  await requireCompatible(sourceCommit,producing);
  seed={groupId:source,revision:sourceRevision,producingCommit:sourceCommit};
 }else{
  snapshot=scope.workspace===null?{world:classifiedSharedWorld(input.world)}:privateSnapshot(input.snapshot);
 }
 const saved=await deps.rpc('save_workspace_group',{
  ...args,p_group:group,p_expected:expected,p_request:requestId,p_snapshot:snapshot,
  p_commit:producing,p_observed_commit:observed,p_seed:seed,p_deleted_images:imageDeletions(input.deletedImages,scope.workspace===null),
 }) as {metadata:Metadata;cleanup:Cleanup};
 if(saved.cleanup.length&&deps.cleanup)await deps.cleanup(saved.cleanup).catch(()=>{});
 return saved.metadata;
}

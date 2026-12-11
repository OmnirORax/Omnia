import {checkedWorld} from '../core/transfer.ts';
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
  if(outcome!=='compatible')throw new WorkspaceGroupFailure(412,'Compatibility evidence for these exact commits is unavailable.');
 };

 if(input.operation==='list')return deps.rpc('read_workspace_groups',args);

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
  snapshot=scope.workspace===null?{world:checkedWorld(input.world)}:privateSnapshot(input.snapshot);
 }
 const deleted=input.deletedImages??[];
 if(!Array.isArray(deleted)||deleted.length>1000||deleted.some(item=>typeof item!=='string'||!IMAGE_ID.test(item))
  ||(scope.workspace!==null&&deleted.length))throw new WorkspaceGroupFailure(400,'Invalid image deletions.');
 const saved=await deps.rpc('save_workspace_group',{
  ...args,p_group:group,p_expected:expected,p_request:requestId,p_snapshot:snapshot,
  p_commit:producing,p_observed_commit:observed,p_seed:seed,p_deleted_images:[...new Set(deleted)],
 }) as {metadata:Metadata;cleanup:Cleanup};
 if(saved.cleanup.length&&deps.cleanup)await deps.cleanup(saved.cleanup).catch(()=>{});
 return saved.metadata;
}

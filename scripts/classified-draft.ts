import type {World} from '../src/core/model.ts';

export class DraftRelayError extends Error {
 readonly status:number;
 constructor(status:number,message:string){super(message);this.status=status;}
}
const conflict=()=>new DraftRelayError(409,'Shared Draft changed. Choose Push or Pull again.');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const sha=/^[a-f0-9]{40}$/;
const version=(value:number)=>Number.isSafeInteger(value)&&value>=0;
const emptyWorld:World={format:'omnium-world',version:2,nodes:[]};

// A retry of the same captured revision and payload keeps the same idempotency key.
async function requestId(operation:object){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(operation)));
 const hex=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
 return hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32);
}

type Store=(storage:Pick<Storage,'getItem'|'setItem'>)=>{replace:(world:unknown)=>void;world:unknown;message:string};
export function losslessDraftWorld(createStore:Store,world:unknown,equal:(left:unknown,right:unknown)=>boolean){
 try{
  const values=new Map<string,string>();
  let written:{key:string;value:string}|undefined,read:typeof written;
  const storage:Pick<Storage,'getItem'|'setItem'>={
   getItem:key=>{const value=values.get(key)??null;if(value!==null)read={key,value};return value;},
   setItem:(key,value)=>{values.set(key,value);written={key,value};},
  };
  const store=createStore(storage);
  store.replace(structuredClone(world));
  read=undefined;
  const loaded=createStore(storage);
  return !store.message&&!loaded.message&&!!written&&equal(written,read)
   &&equal(JSON.parse(written.value),world)&&equal(JSON.parse(JSON.stringify(loaded.world)),world);
 }catch{return false;}
}

type Binding={get:()=>string|undefined;bind:(group:string)=>void};
// The server resolves the group on every new session. Keep only the binding
// needed for optimistic reads/writes within that session.
export function createDraftBinding():Binding{
 let current:string|undefined;
 return {get:()=>current,bind(group){
  if(!uuid.test(group)||current!==undefined&&current!==group)throw Error('Invalid or changed Shared Draft session binding.');
  current=group;
 }};
}
type Catalog={groupId:string;producingCommit:string}[];
type Asset={id:string;name:string;type:string};
type Metadata={groupId:string;revision:number;producingCommit:string};
type Observed={group:string;revision:number;producer:string}|{revision:0;catalog:Catalog;group?:undefined;producer?:undefined};
type DraftInput={version:1;revision:number;world:World;deletedImages?:string[]};
type Create={operation:'create';producingCommit:string;catalog:Catalog;world:World;deletedImages:string[]};
type Save={operation:'save';groupId:string;expectedRevision:number;expectedCommit:string;producingCommit:string;world:World;deletedImages:string[]};
export type DraftChoice='local'|'remote';
export type DraftIntent=DraftChoice|'auto';
export function createClassifiedDraft({revision,binding=createDraftBinding(),verifyWorld,classified}:{
 revision:string;binding?:Binding;verifyWorld?:(world:World)=>boolean|Promise<boolean>;
 classified:(input:object)=>Promise<unknown>;
}){
 let observed:Observed|undefined,busy=false,interrupted:{command:Omit<Save,'world'>|Omit<Create,'world'>;content:string;id:string}|undefined;
 const run=async<T>(operation:()=>Promise<T>)=>{
  if(!sha.test(revision))throw new DraftRelayError(409,'This build does not have verified commit provenance.');
  if(busy)throw new DraftRelayError(409,'A Shared Draft transfer is already in progress.');
  busy=true;
  try{return await operation();}finally{busy=false;}
 };
 const bind=(group:string)=>{
  try{binding.bind(group);}
  catch{throw new DraftRelayError(409,'This Shared Draft group could not be bound. The existing binding was preserved.');}
 };
 const read=async(group:string)=>{
  const data=await classified({operation:'read',groupId:group,readerCommit:revision}) as Metadata&{snapshot:{world:World};assets:Asset[]};
  if(data?.groupId!==group||!sha.test(data.producingCommit)||!version(data.revision)
    ||!data.snapshot?.world||!Array.isArray(data.assets))
   throw new DraftRelayError(502,'Invalid classified Shared Draft response.');
  // Fixture compatibility is necessary but cannot prove every real snapshot.
  // Check the actual foreign revision's data before binding or replacing it.
  if(data.producingCommit!==revision&&(!verifyWorld||!await verifyWorld(data.snapshot.world)))
   throw new DraftRelayError(412,'This revision cannot load the actual Shared Draft without changing its saved data. Local work is preserved.');
  bind(group);
  observed={group,revision:data.revision,producer:data.producingCommit};
  return {version:1 as const,revision:data.revision,world:data.snapshot.world,assets:data.assets,assetReuse:true,groupId:group};
 };
 const checkGroup=(data:Metadata)=>{
  if(!uuid.test(data?.groupId)||!version(data?.revision)||data.producingCommit!==revision)
   throw new DraftRelayError(502,'Invalid Shared Draft group creation response.');
  return data.groupId;
 };

 return {
  reset(){
   if(busy)throw new DraftRelayError(409,'A Shared Draft transfer is already in progress.');
   observed=undefined;
  },
  load:(intent?:DraftIntent)=>run(async()=>{
   observed=undefined;
   const group=binding.get();
   if(group)return read(group);

   const resolution=await classified({operation:'resolve',readerCommit:revision}) as {group:Metadata|null;catalog:Catalog;hasLegacy:boolean};
   if(!Array.isArray(resolution?.catalog)||typeof resolution.hasLegacy!=='boolean')
    throw new DraftRelayError(502,'Invalid Shared Draft group metadata.');
   if(resolution.group){
    if(!uuid.test(resolution.group.groupId))throw new DraftRelayError(502,'Invalid Shared Draft group identity.');
    return read(resolution.group.groupId);
   }
   if(!resolution.catalog.length&&resolution.hasLegacy){
    if(intent!=='remote')throw new DraftRelayError(409,'Pull first to verify and adopt the existing Shared Draft.');
    const source=await classified({operation:'unclassified'}) as {revision:number;snapshot:{world:World}};
    const world=source?.snapshot?.world;
    if(!version(source?.revision)||!world||!await verifyWorld?.(world))
     throw new DraftRelayError(412,'This revision could not verify a lossless copy of the unclassified Shared Draft.');
    const operation={operation:'adopt',producingCommit:revision,sourceRevision:source.revision,world,catalog:resolution.catalog};
    const adopted=await classified({...operation,requestId:await requestId(operation)}) as Metadata;
    return read(checkGroup(adopted));
   }
   if(intent!=='local'&&intent!=='auto')throw new DraftRelayError(404,'There is no compatible Shared Draft for this workspace. Push to start its cloud group.');
   observed={revision:0,catalog:resolution.catalog};
   return {version:1 as const,revision:0,world:emptyWorld,assets:[],assetReuse:true,groupId:undefined,uninitialized:true};
  }),
  save:(input:DraftInput)=>run(async()=>{
   if(input?.version!==1||!version(input.revision)||!input.world)
    throw new DraftRelayError(400,'Start an explicit Push before saving the Shared Draft.');
   if(!observed||observed.revision!==input.revision||observed.group!==binding.get())throw conflict();
   const deletedImages=input.deletedImages??[];
   const content=await requestId({world:input.world,deletedImages});
   const previous=interrupted,prior=previous?.command;
   const retry=previous&&prior&&previous.content===content&&observed.producer===revision&&(
    prior.operation==='save'?prior.groupId===observed.group&&prior.expectedRevision+1===observed.revision
     :observed.revision===1
   );
   const operation:Save|Create=retry?{...prior,world:input.world}:'catalog' in observed
    ?{operation:'create',producingCommit:revision,world:input.world,catalog:observed.catalog,deletedImages}
    :{operation:'save',groupId:observed.group,expectedRevision:observed.revision,expectedCommit:observed.producer,
      producingCommit:revision,world:input.world,deletedImages};
   const id=retry?previous.id:await requestId(operation);
   let saved:Metadata;
   try{saved=await classified({...operation,requestId:id}) as Metadata;}
   catch(error){
    // Historical editors start a retry with a fresh GET. If the preceding
    // write committed, carry its original request ID through that new read.
    const {world:_,...command}=operation;
    interrupted=error instanceof Error&&'status' in error&&typeof error.status==='number'&&error.status<500?undefined:{command,content,id};
    throw error;
   }
   interrupted=undefined;
   const group=checkGroup(saved);
   if(observed.group&&group!==observed.group)throw new DraftRelayError(502,'Shared Draft save returned a different group.');
   bind(group);
   observed={group,revision:saved.revision,producer:saved.producingCommit};
   return {revision:saved.revision,groupId:group};
  }),
 };
}

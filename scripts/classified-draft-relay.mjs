import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

export class DraftRelayError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
const conflict=()=>new DraftRelayError(409,'Shared Draft changed. Choose Push or Pull again.');
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const sha=/^[a-f0-9]{40}$/;
const version=value=>Number.isSafeInteger(value)&&value>=0;
const emptyWorld={format:'omnium-world',version:2,nodes:[]};

// A retry of the same captured revision and payload keeps the same idempotency key.
function requestId(operation){
 const hex=createHash('sha256').update(JSON.stringify(operation)).digest('hex');
 return hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32);
}

export function losslessDraftWorld(createStore,world){
 try{
  const values=new Map();
  let written,read;
  const storage={
   getItem:key=>{const value=values.get(key)??null;if(value!==null)read={key,value};return value;},
   setItem:(key,value)=>{values.set(key,value);written={key,value};},
  };
  const store=createStore(storage);
  store.replace(structuredClone(world));
  read=undefined;
  const loaded=createStore(storage);
  return !store.message&&!loaded.message&&!!written&&isDeepStrictEqual(written,read)
   &&isDeepStrictEqual(JSON.parse(written.value),world)&&isDeepStrictEqual(JSON.parse(JSON.stringify(loaded.world)),world);
 }catch{return false;}
}

export function classifiedDraftRelay({revision,binding,verifyWorld,classified}){
 let observed,intent,busy=false,interrupted;
 const supported=typeof revision==='string'&&sha.test(revision)&&typeof binding?.get==='function'&&typeof binding?.bind==='function';
 const requireLauncher=()=>{
  if(!supported)throw new DraftRelayError(409,'Open this revision in the workspace launcher to sync Shared Draft.');
 };
 const run=async operation=>{
  requireLauncher();
  if(busy)throw new DraftRelayError(409,'A Shared Draft transfer is already in progress.');
  busy=true;
  try{return await operation();}finally{busy=false;}
 };
 const bind=group=>{
  try{binding.bind(group);}
  catch{throw new DraftRelayError(409,'This Shared Draft group could not be bound. The existing binding was preserved.');}
 };
 const read=async group=>{
  const data=await classified({operation:'read',groupId:group,readerCommit:revision});
  if(data?.groupId!==group||!sha.test(data.producingCommit)||!version(data.revision)
    ||!data.snapshot?.world||!Array.isArray(data.assets))
   throw new DraftRelayError(502,'Invalid classified Shared Draft response.');
  bind(group);
  observed={group,revision:data.revision,producer:data.producingCommit};
  return {version:1,revision:data.revision,world:data.snapshot.world,assets:data.assets,assetReuse:true};
 };
 const checkGroup=data=>{
  if(!uuid.test(data?.groupId)||!version(data?.revision)||data.producingCommit!==revision)
   throw new DraftRelayError(502,'Invalid Shared Draft group creation response.');
  return data.groupId;
 };

 return {
  requireLauncher,
  begin(choice){
   if(busy)throw new DraftRelayError(409,'A Shared Draft transfer is already in progress.');
   if(choice!=='local'&&choice!=='remote')throw new DraftRelayError(400,'Choose Push or Pull to start a Shared Draft transfer.');
   intent=choice;observed=undefined;
  },
  pushing:()=>intent==='local',
  load:()=>run(async()=>{
   observed=undefined;
   const group=binding.get();
   if(group)return read(group);

   const resolution=await classified({operation:'resolve',readerCommit:revision});
   if(!Array.isArray(resolution?.catalog)||typeof resolution.hasLegacy!=='boolean')
    throw new DraftRelayError(502,'Invalid Shared Draft group metadata.');
   if(resolution.group){
    if(!uuid.test(resolution.group.groupId))throw new DraftRelayError(502,'Invalid Shared Draft group identity.');
    return read(resolution.group.groupId);
   }
   if(!resolution.catalog.length&&resolution.hasLegacy){
    if(intent!=='remote')throw new DraftRelayError(409,'Pull first to verify and adopt the existing Shared Draft.');
    const source=await classified({operation:'unclassified'});
    const world=source?.snapshot?.world;
    if(!version(source?.revision)||!world||!await verifyWorld?.(world))
     throw new DraftRelayError(412,'This revision could not verify a lossless copy of the unclassified Shared Draft.');
    const operation={operation:'adopt',producingCommit:revision,sourceRevision:source.revision,world,catalog:resolution.catalog};
    const adopted=await classified({...operation,requestId:requestId(operation)});
    return read(checkGroup(adopted));
   }
   if(intent!=='local')throw new DraftRelayError(404,'There is no compatible Shared Draft for this workspace. Push to start its cloud group.');
   observed={revision:0,catalog:resolution.catalog};
   return {version:1,revision:0,world:emptyWorld,assets:[],assetReuse:true};
  }),
  save:input=>run(async()=>{
   if(intent!=='local'||input?.version!==1||!version(input.revision)||!input.world)
    throw new DraftRelayError(400,'Start an explicit Push before saving the Shared Draft.');
   if(!observed||observed.revision!==input.revision||observed.group!==binding.get())throw conflict();
   const deletedImages=input.deletedImages??[];
   const content=requestId({world:input.world,deletedImages});
   const prior=interrupted?.command;
   const retry=interrupted?.content===content&&observed.producer===revision&&(
    prior.operation==='save'?prior.groupId===observed.group&&prior.expectedRevision+1===observed.revision
     :observed.revision===1
   );
   const operation=retry?{...prior,world:input.world}:observed.group
    ?{operation:'save',groupId:observed.group,expectedRevision:observed.revision,expectedCommit:observed.producer,
      producingCommit:revision,world:input.world,deletedImages}
    :{operation:'create',producingCommit:revision,world:input.world,catalog:observed.catalog,deletedImages};
   const id=retry?interrupted.id:requestId(operation);
   let saved;
   try{saved=await classified({...operation,requestId:id});}
   catch(error){
    // Historical editors start a retry with a fresh GET. If the preceding
    // write committed, carry its original request ID through that new read.
    const {world:_,...command}=operation;
    interrupted=error instanceof DraftRelayError&&error.status<500?undefined:{command,content,id};
    throw error;
   }
   interrupted=undefined;
   const group=checkGroup(saved);
   if(observed.group&&group!==observed.group)throw new DraftRelayError(502,'Shared Draft save returned a different group.');
   bind(group);
   observed={group,revision:saved.revision,producer:saved.producingCommit};
   return {revision:saved.revision};
  }),
 };
}

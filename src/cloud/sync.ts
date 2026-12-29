import type {World} from '../core/model.ts';
import {DraftConflictError,REVISION_CONFLICT} from './errors.ts';
import type {DraftChoice} from '../../scripts/classified-draft.ts';
export type Draft={revision:number;world:World;uninitialized?:boolean};
export type DraftPhase='Loading'|'Saving'|'Saved'|'Failed'|'Conflict'|'Published'|'Local';
export type Marker={revision:number;signature:string};
export const signature=async(world:World)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(world,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value)))),n=>n.toString(16).padStart(2,'0')).join('');
/** One in-flight save, optimistic revisions, and local recovery instead of blind overwrites. */
export function createDraftSync(host:{read:()=>World;replace:(world:World)=>Promise<void>;load:(choice?:DraftChoice)=>Promise<Draft>;save:(world:World,revision:number)=>Promise<number>;marker:()=>Marker|null;cleanCopy?:(hash:string)=>boolean;remember:(marker:Marker)=>void;hasLocal:boolean;autoLoad:boolean;autoCreate?:()=>boolean;canSave?:()=>boolean;status:(phase:DraftPhase,error?:string)=>void}){
 let fresh=!host.hasLocal,phase:DraftPhase='Loading',revision=0,ready=false,applying=false,busy=false,dirty=false,closed=false,timer:ReturnType<typeof setTimeout>|undefined,retryUntil=0;
 const status=(next:DraftPhase,error?:string)=>{phase=next;host.status(next,error);};
 const remember=async(world:World)=>host.remember({revision,signature:await signature(world)});
 const cancel=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined;};
 // Missing exact-pair evidence can be queued by the owner-only backend.
 // Reuse the single timer and re-enter normal conflict-safe loading.
 function retryCompatibility(error:unknown){
  if(!host.autoLoad||closed||!(error instanceof Error)||!('status' in error)||error.status!==425)return;
  retryUntil||=Date.now()+10*60_000;
  if(Date.now()>=retryUntil)return;
  cancel();timer=setTimeout(()=>{timer=undefined;void load();},15000);
 }
 function changed(){
  if(applying||closed)return;fresh=false;dirty=true;
  if(phase==='Published'){status('Conflict','You edited the published workspace. Pull replaces local work with the shared draft; Push replaces the shared draft with local work.');return;}
  if(ready&&!busy&&timer===undefined){status('Saving');timer=setTimeout(()=>{timer=undefined;void save();},1500);}
 }
 async function save(){
  if(!ready||busy||!dirty||closed)return;cancel();busy=true;dirty=false;status('Saving');const world=host.read();
  try{if(host.canSave&&!host.canSave())throw Error('Local workspace recovery is required before cloud saving.');revision=await host.save(world,revision);retryUntil=0;await remember(world);if(!closed)status('Saved');}
  catch(error){dirty=true;ready=false;const classifiedConflict=error instanceof Error&&'status' in error&&error.status===409;const conflict=error instanceof DraftConflictError||classifiedConflict||(error instanceof Error&&error.message==='Conflict');status(conflict?'Conflict':'Failed',conflict&&!classifiedConflict?REVISION_CONFLICT:error instanceof Error?error.message:String(error));retryCompatibility(error);}
  finally{busy=false;if(dirty&&ready)changed();}
 }
 async function load(choice?:'remote'|'local'){
  if(busy||closed)return;cancel();if(choice)retryUntil=0;busy=true;ready=false;status('Loading');const before=host.read();
  try{
   const remote=await host.load(choice),localHash=await signature(before),remoteHash=await signature(remote.world),marker=host.marker();revision=remote.revision;
   if(closed)return;
   retryUntil=0;
   if(host.read()!==before){status('Conflict','Local work changed while the shared draft was loading. Finish editing, then choose Pull or Push.');return;}
   if(choice==='local'){fresh=false;ready=true;dirty=true;}
   else if(remote.uninitialized&&host.autoLoad&&host.autoCreate){
    if(host.canSave&&!host.canSave())throw Error('Local workspace recovery is required before creating a cloud save.');
    ready=true;dirty=dirty||host.autoCreate();fresh=false;
    if(!dirty)status('Local','No cloud save yet. The first edit will create it.');
   }
   else if(choice==='remote'||localHash===remoteHash||(host.autoLoad&&(fresh||marker?.signature===localHash||host.cleanCopy?.(localHash)))){
    if(localHash!==remoteHash){applying=true;try{await host.replace(remote.world);}finally{applying=false;}}
    await remember(host.read());fresh=false;dirty=false;ready=true;status('Saved');
   }else if(marker?.revision===revision&&host.autoLoad){ready=true;dirty=true;}
   else if(host.autoLoad)status('Conflict',marker?'Local work and the shared draft have both changed. Pull replaces local work; Push replaces the shared draft.':'Local work differs from the shared draft, with no saved sync point. Pull replaces local work; Push replaces the shared draft.');
   else status('Published','This page keeps the published workspace. Pull replaces local work with the shared draft; Push replaces the shared draft with local work.');
  }catch(error){status('Failed',error instanceof Error?error.message:String(error));if(!choice)retryCompatibility(error);}
  finally{busy=false;if(ready&&dirty)changed();}
 }
 return{changed,load,save,dispose(){closed=true;cancel();},get phase(){return phase;}};
}

type DraftStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const markerKey='omnium.shared-draft.base.2';
/** One active marker follows the local World. A revision number alone is never
 * enough to resume autosave after another group has supplied that World. */
export function draftMarkers(storage:DraftStorage,group:()=>string|undefined){
 const read=()=>{
  try{return JSON.parse(storage.getItem(markerKey)??'null');}
  catch{return null;}
 };
 return {
  current():Marker|null{
   const id=group(),marker=read();
   return id&&marker?.groupId===id&&Number.isSafeInteger(marker.revision)&&typeof marker.signature==='string'
    ?{revision:marker.revision,signature:marker.signature}:null;
  },
  // A clean copy of another group may be replaced, but its revision may
  // never authorize a write to this group.
  cleanCopy(hash:string){
   const marker=read();return typeof marker?.groupId==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(marker.groupId)&&Number.isSafeInteger(marker.revision)&&marker.signature===hash;
  },
  remember(marker:Marker){
   const id=group();
   if(id)storage.setItem(markerKey,JSON.stringify({...marker,groupId:id}));
  },
  beforeReplace(){
   if(read()?.groupId!==group())storage.removeItem(markerKey);
  },
 };
}

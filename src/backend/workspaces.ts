import type {SupabaseClient} from '@supabase/supabase-js';
import {accountRequest} from './request.ts';
import {privateSnapshot,type PrivateWorkspace,type PrivateSnapshot} from './workspaceSnapshot.ts';
import {checkedWorld,sceneReferences} from '../core/transfer.ts';
import {cloud} from './cloud.ts';
import type {WorkspaceImage} from '../core/workspaceImages.ts';
import {type PartsFile} from '../core/transferParts.ts';
import {IMAGE_ID} from '../scene/imageIdentity.ts';

export async function loadPrivateWorkspace(client:SupabaseClient,id:string):Promise<PrivateWorkspace|null>{
 const response=await client.from('omnium_account_workspaces').select('*').eq('workspace_id',id).maybeSingle();if(response.error)throw Error('Private workspace could not be loaded.');if(!response.data)return null;
 return {...response.data,snapshot:privateSnapshot(response.data.snapshot)};
}

export async function savePrivateWorkspace(
 client:SupabaseClient,id:string,backup:PartsFile,pictures:ReadonlyMap<string,WorkspaceImage>,
 expected:PrivateWorkspace|null,requestId:string,current:()=>boolean=()=>true,
):Promise<PrivateWorkspace>{
 if(!current())throw Error('Account changed.');
 const world=checkedWorld(backup.world),refs=[...sceneReferences(world)];
 let bytes=0;
 for(const sceneId of refs){
  const picture=pictures.get(sceneId);
  if(!picture||!IMAGE_ID.test(sceneId))throw Error('A scene image is missing or has an invalid identity.');
  bytes+=picture.size;
 }
 if(bytes>100*1024*1024)throw Error('Workspace images exceed 100 MiB.');
 // Validate structure and selection before reserving any objects.
 const candidate=privateSnapshot({
  format:'omnium-v2-private-workspace',version:1,world,
  images:refs.map(sceneId=>({sceneId,assetId:requestId})),
  ...(backup.parts!==undefined?{parts:backup.parts}:{}),
 });
 const previous=new Map(expected?.snapshot.images.map(image=>[image.sceneId,image.assetId]));
 const ids=refs.flatMap(sceneId=>previous.has(sceneId)?[previous.get(sceneId)!]:[]);
 const assets=new Map((ids.length?await cloud.assets(client,id,[...new Set(ids)]):[]).map(asset=>[asset.id,asset]));
 const images:PrivateSnapshot['images']=[];
 for(const sceneId of refs){
  if(!current())throw Error('Account changed.');
  const picture=pictures.get(sceneId)!;
  const old=assets.get(previous.get(sceneId)??'');
  const asset=old?.state==='ready'&&(!old.content_id||old.content_id===sceneId)
   ?old:await cloud.ensureImage(client,id,picture,sceneId,crypto.randomUUID(),current);
  images.push({sceneId,assetId:asset.id});
 }
 return accountRequest<PrivateWorkspace>(client,'account-workspace',{
  workspaceId:id,expectedVersion:expected?.revision??0,requestId,snapshot:{...candidate,images},
 },current);
}

export async function openPrivateWorkspace(client:SupabaseClient,id:string){
 const saved=await loadPrivateWorkspace(client,id);if(!saved)throw Error('This cloud workspace has no V2 backup yet.');
 const {snapshot}=saved,ids=[...new Set(snapshot.images.map(image=>image.assetId))];
 const assets=new Map((ids.length?await cloud.assets(client,id,ids):[]).map(asset=>[asset.id,asset]));
 const pictures=new Map<string,WorkspaceImage>();
 for(const image of snapshot.images){
  const asset=assets.get(image.assetId);
  if(!asset||asset.state!=='ready'||(asset.content_id&&IMAGE_ID.test(image.sceneId)&&asset.content_id!==image.sceneId))throw Error('A private scene image is missing.');
  pictures.set(image.sceneId,{name:asset.name,type:asset.media_type,size:asset.byte_size,read:()=>cloud.download(client,asset)});
 }
 const file:PartsFile={format:'omnium-v2-workspace',version:1,world:snapshot.world,scenes:[],...(snapshot.parts!==undefined?{parts:snapshot.parts}:{})};
 return {file,pictures};
}

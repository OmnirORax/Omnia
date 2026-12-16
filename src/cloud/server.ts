import {verifiedAccessIdentity} from './access.ts';
import {connectionFailure,storageFailure} from './errors.ts';
import {checkedWorld,decodeBytes,decodeScene,encodeBytes,type SceneFile,sceneReferences} from '../core/transfer.ts';
import {imageSignatureMatches,isImageType,MAX_ASSET_BYTES} from '../scene/contracts.ts';
import {IMAGE_ID,imageIdentity} from '../scene/imageIdentity.ts';
import {checkStoredImage,workspaceAssetStorage,type StorageAsset} from '../backend/workspaceAssetStorage.ts';
import {productionWorkspaceCompatibility,type WorkspaceCompatibility} from '../backend/workspaceCompatibility.ts';
import {WorkspaceGroupFailure,workspaceGroupDatabaseFailure,workspaceGroupsServer} from '../backend/workspaceGroupsServer.ts';
import type {World} from '../core/model.ts';
type Environment={url:string;key:string;ownerEmail?:string;compatibility?:WorkspaceCompatibility};
const defaultCompatibility=productionWorkspaceCompatibility();
type CleanupAsset=Pick<StorageAsset,'id'|'object_key'>;
type SharedAsset={id:string;name:string;type:string;object_key?:string};
let assetBusy=false;
export async function draftServer(request:Request,env:Environment){
 const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'cache-control':'no-store'}});
 const identity=await verifiedAccessIdentity(request.headers.get('x-omnium-access')??'',fetch,request.headers.get('x-omnium-origin')??undefined);
 if(!identity)return json({error:'Access session could not be verified. Reload this preview and retry.'},401);
 const owner=env.ownerEmail?.trim().toLowerCase();
 if(!owner||!/^\S+@\S+\.\S+$/.test(owner))return json({error:'Shared Draft owner authorization is not configured.'},503);
 if(identity.email?.toLowerCase()!==owner)return json({error:'Shared Draft is restricted to its owner.'},403);
 const db=async(path:string,method='GET',body?:unknown,grouped=false)=>{
  let response:Response;
  try{response=await fetch(`${env.url}/rest/v1/${path}`,{method,signal:AbortSignal.timeout(15000),headers:{apikey:env.key,authorization:`Bearer ${env.key}`,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}
  catch(error){throw Error(connectionFailure(error));}
  if(!response.ok){
   const error=await response.json().catch(()=>null);
   if(grouped)throw workspaceGroupDatabaseFailure(error);
   throw Error(storageFailure(response.status,error));
  }
  return response.status===204?null:response.json();
 };
 const rpc=(name:string,body:unknown)=>db('rpc/'+name,'POST',body);
 const catalog=(ids:string[],renew=false):Promise<SharedAsset[]|null>=>rpc('shared_asset_catalog',{p_ids:ids,p_renew:renew});
 const storage=workspaceAssetStorage(env);
 const throughCutover=async<T>(ids:string[],legacy:()=>Promise<T>,renew=false)=>{
  let images=await catalog(ids,renew);
  if(images!==null)return {images} as const;
  try{return {legacy:await legacy()} as const;}
  catch(error){
   // Activation may commit between checking the mode and reaching the legacy table.
   images=await catalog(ids,renew);
   if(images===null)throw error;
   return {images} as const;
  }
 };
 const cleanup=async (assets:CleanupAsset[])=>{
  if(!assets.length)return;
  await storage.remove(assets.map(asset=>asset.object_key));
  await rpc('complete_shared_asset_cleanup',{p_ids:assets.map(asset=>asset.id)});
 };
 const workspaceImages=async(world:World)=>{
  const references=[...sceneReferences(world)].filter(id=>IMAGE_ID.test(id));
  if(!references.length)return [];
  const result=await throughCutover(references,()=>db(`omnium_draft_assets?id=in.(${references.join(',')})&select=id,name,type`));
  const assets='legacy' in result?result.legacy:result.images;
  return assets.map(({id,name,type}:SharedAsset)=>({id,name,type}));
 };
 const readUnclassified=async()=>{
  const [state]=await db('omnium_account_workspaces?workspace_id=is.null&group_id=is.null&select=revision,snapshot');
  if(!state)throw new WorkspaceGroupFailure(404,'The unclassified Shared Draft is unavailable.');
  return state as {revision:number;snapshot:{world:World}};
 };
 let ownsAsset=false;
 try{
  const url=new URL(request.url),asset=url.searchParams.get('asset'),reuse=url.searchParams.has('reuse');
  if(asset&&!IMAGE_ID.test(asset))return json({error:'Invalid asset.'},400);
  if(asset){if(assetBusy)return json({error:'Another image transfer is running. Wait a moment and retry.'},429);assetBusy=true;ownsAsset=true;}
  if(request.method==='GET'){
   if(asset){
    const result=await throughCutover([asset],()=>db(`omnium_draft_assets?id=eq.${asset}&select=data,type`));
    if('legacy' in result){
     const [legacy]=result.legacy;
     return legacy?imageResponse(decodeBytes(legacy.data) as Uint8Array<ArrayBuffer>,legacy.type):json({error:'Image unavailable.'},404);
    }
    const image=result.images[0];
    if(!image?.object_key)return json({error:'Image unavailable.'},404);
    const object=await storage.download({object_key:image.object_key});
    if(!object.ok){await object.body?.cancel();return json({error:'Image unavailable.'},object.status===404?404:503);}
    return imageResponse(object.body,image.type);
   }
   const state=await readUnclassified().catch(error=>{
    if(error instanceof WorkspaceGroupFailure&&error.status===404)return null;
    throw error;
   });
   if(!state)return json({error:'Draft not initialized.'},503);
   const world=checkedWorld(state.snapshot.world);
   return json({version:1,revision:state.revision,world,assets:await workspaceImages(world),assetReuse:true});
  }
  const grouped=request.method==='POST'&&!asset&&!reuse;
  if(request.method!=='PUT'&&!grouped)return json({error:'Unsupported method.'},405);
  const type=request.headers.get('content-type')?.split(';')[0]??'',binary=!!asset&&isImageType(type);
  const limit=asset?(binary?MAX_ASSET_BYTES:14*1024*1024):reuse?8_000:4_100_000,reader=request.body?.getReader();if(!reader)return json({error:'Missing body.'},400);
  let buffer=new Uint8Array(Math.min(limit,65536)),size=0;
  for(;;){const next=await reader.read();if(next.done)break;if(size+next.value.length>limit){await reader.cancel();return json({error:'Draft exceeds size limit.'},413);}if(size+next.value.length>buffer.length){const grown=new Uint8Array(Math.min(limit,Math.max(size+next.value.length,buffer.length*2)));grown.set(buffer.subarray(0,size));buffer=grown;}buffer.set(next.value,size);size+=next.value.length;}
  const payload=binary?null:JSON.parse(new TextDecoder().decode(buffer.subarray(0,size)));
  if(grouped){
   const data=await workspaceGroupsServer(payload,{workspace:null,actor:null},{
    compatibility:env.compatibility??defaultCompatibility,
    rpc:(name,body)=>db('rpc/'+name,'POST',body,true),cleanup,unclassified:readUnclassified,
   });
   if(payload.operation==='read'){
    const snapshot=(data as {snapshot:{world:World}}).snapshot;
    return json({data:{...data as object,assets:await workspaceImages(snapshot.world)}});
   }
   return json({data});
  }
  if(asset){
   const bytes=binary?buffer.subarray(0,size):decodeScene(payload as SceneFile);
   if(binary&&(!isImageType(type)||!imageSignatureMatches(bytes,type)))return json({error:'Invalid workspace image bytes.'},400);
   const name=url.searchParams.get('name');
   if(binary&&(!name||name.length>120))return json({error:'Invalid image name.'},400);
   const file=binary?{id:asset,name:name!,type}:payload as SceneFile;
   const hash=await imageIdentity(bytes as Uint8Array<ArrayBuffer>);
   if(file.id!==asset||hash!==asset)return json({error:'Image identity mismatch.'},400);
   const result=await throughCutover([asset],()=>rpc('omnium_put_draft_asset',{
    asset_id:asset,asset_name:file.name,asset_type:file.type,asset_data:binary?encodeBytes(bytes):payload.data,asset_size:bytes.length,
   }),true);
   if('images' in result&&result.images?.length===0){
    await cleanup(await rpc('shared_asset_cleanup',{}));
    const reserved:StorageAsset=await rpc('reserve_shared_asset',{p_content_id:asset,p_name:file.name,p_media_type:file.type,p_byte_size:bytes.length});
    if(reserved.state==='pending'){
     const object=await storage.upload(reserved,bytes as Uint8Array<ArrayBuffer>);
     if(!object.ok){
      await object.body?.cancel();
      await checkStoredImage(await storage.download(reserved),reserved,asset);
     }else await object.body?.cancel();
     await rpc('complete_content_asset',{p_id:reserved.id,p_actor:null,p_byte_size:bytes.length,p_media_type:file.type,p_content_id:asset});
    }
   }
   return json({saved:true});
  }
  if(reuse){
   if(!Array.isArray(payload)||payload.length>100||payload.some(id=>typeof id!=='string'||!IMAGE_ID.test(id)))return json({error:'Invalid image identities.'},400);
   const assets=await catalog([...new Set<string>(payload)],true);
   return json({ids:assets?.map(image=>image.id)??[]});
  }
  if(payload.version!==1||!Number.isSafeInteger(payload.revision)||payload.revision<0)return json({error:'Unsupported draft format.'},400);
  const deleted=payload.deletedImages??[];
  if(!Array.isArray(deleted)||deleted.length>1000||deleted.some((id:unknown)=>typeof id!=='string'||!IMAGE_ID.test(id)))return json({error:'Invalid image deletions.'},400);
  const world=checkedWorld(payload.world),{revision,cleanup:removed}=await rpc('save_draft_with_asset_cleanup',{expected:payload.revision,snapshot:world,deleted_images:[...new Set(deleted)]});
  // The committed revision is authoritative. A failed cleanup stays queued for a later request.
  await cleanup(removed).catch(()=>{});
  return revision===null?json({error:'Draft changed in another session.'},409):json({revision});
 }catch(error){return json({error:error instanceof Error?error.message:'Draft unavailable.'},error instanceof WorkspaceGroupFailure?error.status:400);}
 finally{if(ownsAsset)assetBusy=false;}
}
function imageResponse(body: BodyInit|null,type:string){
 return new Response(body,{headers:{'content-type':type,'cache-control':'private, max-age=31536000, immutable'}});
}

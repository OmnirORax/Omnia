import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {decodeScene} from '../src/core/transfer.ts';
import {imageIdentity} from '../src/scene/imageIdentity.ts';
import {checkStoredImage,workspaceAssetStorage} from '../src/backend/workspaceAssetStorage.ts';

export async function copyWorkspaceImages(env,fetcher=fetch){
 const auth={apikey:env.key,authorization:`Bearer ${env.key}`};
 const storage=workspaceAssetStorage(env,fetcher);
 async function rest(path,body){
  const response=await fetcher(`${env.url}/rest/v1/${path}`,{
   method:body===undefined?'GET':'POST',
   headers:{...auth,'content-type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000),
  });
  if(!response.ok){await response.body?.cancel();throw Error(`Image migration request failed (HTTP ${response.status}).`);}
  return response.status===204?null:response.json();
 }
 async function* list(table,filter){
  let after;
  for(;;){
   const query=new URLSearchParams({...filter,order:'id.asc',limit:'100',...(after?{id:`gt.${after}`}:{})});
   const rows=await rest(table+'?'+query);
   if(!rows.length)return;
   for(const row of rows)yield row;
   after=rows.at(-1).id;
  }
 }
 let shared=0,account=0,historicalDuplicates=0;
 for await(const source of list('omnium_draft_assets',{select:'id,name,type,size'})){
  const [legacy]=await rest('omnium_draft_assets?'+new URLSearchParams({select:'id,name,type,size,data',id:`eq.${source.id}`}));
  if(!legacy||source.size!==legacy.size||source.type!==legacy.type||source.name!==legacy.name)
   throw Error('A legacy image changed during inventory. Rerun the copy.');
  const bytes=decodeScene(legacy);
  if(bytes.length!==legacy.size||await imageIdentity(bytes)!==legacy.id)
   throw Error('A legacy image has inconsistent size or SHA-256. Cutover is blocked.');
  const asset=await rest('rpc/reserve_shared_asset',{
   p_content_id:legacy.id,p_name:legacy.name,p_media_type:legacy.type,p_byte_size:legacy.size,p_copy:true,
  });
  if(asset.state==='pending'){
   const uploaded=await storage.upload(asset,bytes);
   await uploaded.body?.cancel();
   // An interrupted previous attempt may already have written the immutable
   // key. Readback below decides whether it can be finalized safely.
  }
  await checkStoredImage(await storage.download(asset),asset,legacy.id);
  if(asset.state==='pending')await rest('rpc/complete_content_asset',{
   p_id:asset.id,p_actor:null,p_byte_size:legacy.size,p_media_type:legacy.type,p_content_id:legacy.id,
  });
  shared++;
 }
 for await(const asset of list('assets',{workspace_id:'not.is.null',state:'eq.ready',select:'id,object_key,media_type,byte_size,content_id'})){
  const verified=await checkStoredImage(await storage.download(asset),asset,asset.content_id);
  if(!asset.content_id&&!await rest('rpc/index_account_asset_content',{p_id:asset.id,p_content_id:verified}))historicalDuplicates++;
  account++;
 }
 return {shared,account,historicalDuplicates};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.argv.length!==3||process.argv[2]!=='--copy')throw Error('Use --copy to verify and stage image bytes. Activation is a separate operation.');
  const value=process.env.OMNIUM_IMAGE_MIGRATION_URL,key=process.env.OMNIUM_IMAGE_MIGRATION_SERVICE_KEY;
  if(!value||!key)throw Error('Set the image migration URL and service key for the intended project.');
  const url=new URL(value);
  if((url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))
    ||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('Expected a project API origin.');
  console.log(JSON.stringify(await copyWorkspaceImages({url:url.origin,key})));
 }catch(error){console.error(error.message);process.exitCode=1;}
}

import {ASSET_BUCKET} from '../composer/supabase/functions/_shared/contracts.ts';
import {imageIdentity} from '../scene/imageIdentity.ts';
import {imageSignatureMatches,isImageType} from '../scene/contracts.ts';

export type StorageEnvironment = {url:string;key:string};
export type StorageAsset = {id:string;object_key:string;name:string;media_type:string;byte_size:number;
  state:'pending'|'ready'|'deleting';content_id:string|null};

export function workspaceAssetStorage(env: StorageEnvironment, fetcher: typeof fetch = fetch) {
  const root = `${env.url}/storage/v1/object`;
  const headers = {apikey:env.key,authorization:`Bearer ${env.key}`};
  const key = (asset:Pick<StorageAsset,'object_key'>) => asset.object_key.split('/').map(encodeURIComponent).join('/');
  return {
    download(asset:Pick<StorageAsset,'object_key'>) {
      return fetcher(`${root}/authenticated/${ASSET_BUCKET}/${key(asset)}`,{headers,signal:AbortSignal.timeout(30000)});
    },
    upload(asset:StorageAsset, bytes:Uint8Array<ArrayBuffer>) {
      return fetcher(`${root}/${ASSET_BUCKET}/${key(asset)}`,{
        method:'POST',headers:{...headers,'content-type':asset.media_type,'x-upsert':'false'},
        body:bytes,signal:AbortSignal.timeout(30000),
      });
    },
    async remove(keys:string[]) {
      const response = await fetcher(`${root}/${ASSET_BUCKET}`,{
        method:'DELETE',headers:{...headers,'content-type':'application/json'},
        body:JSON.stringify({prefixes:keys}),signal:AbortSignal.timeout(30000),
      });
      if(!response.ok)throw Error('Shared image cleanup is pending.');
      await response.body?.cancel();
    },
  };
}

export async function checkStoredImage(response:Response, asset:StorageAsset, contentId:string|null) {
  if(!response.ok)throw Error('Stored workspace image is unavailable.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==asset.byte_size || response.headers.get('content-type')?.split(';')[0]!==asset.media_type
    || !isImageType(asset.media_type) || !imageSignatureMatches(bytes,asset.media_type))
    throw Error('Stored workspace image size or type differs.');
  const verified=await imageIdentity(bytes);
  if(contentId!==null&&verified!==contentId)throw Error('Stored workspace image identity differs.');
  return verified;
}

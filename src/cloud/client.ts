import {checkedWorld,sceneReferences} from '../core/transfer.ts';
import type {World} from '../core/model.ts';
import {DEFAULT_BACKGROUND} from '../scene/defaultBackground.ts';
import {draftRequest} from './request.ts';
import type {createClassifiedDraft,DraftIntent} from '../../scripts/classified-draft.ts';
import {pendingImageDeletions,acknowledgeImageDeletions} from './imageDeletions.ts';
type Asset={id:string;name:string;type:string};
export function createDraftClient({snapshots,request=draftRequest}:{
 snapshots?:Pick<ReturnType<typeof createClassifiedDraft>,'load'|'save'>;request?:typeof draftRequest;
}={}){
 let known=new Set<string>(),assets:Asset[]=[],assetReuse=false;
 let groupId:string|undefined;
 return{
  group:()=>groupId,
  async load(choice?:DraftIntent){
   groupId=undefined;
   const value=snapshots?await snapshots.load(choice):await(await request()).json();
   if(value.version!==1||!Number.isSafeInteger(value.revision)||!Array.isArray(value.assets))throw Error('Unsupported shared draft.');
   const world=checkedWorld(value.world);
   groupId=typeof value.groupId==='string'?value.groupId:undefined;
   assets=value.assets;assetReuse=value.assetReuse===true;known=new Set(assets.map(asset=>asset.id));
   return{revision:value.revision,world,uninitialized:value.uninitialized===true};
  },
  async restore(world:World){
   const references=[...sceneReferences(world)].filter(id=>id!==DEFAULT_BACKGROUND.id);
   if(!references.length)return;
   const {listLocalScenes,prepareLocalScene,saveLocalScenes}=await import('../scene/library.ts');
   const local=new Set((await listLocalScenes()).map(asset=>asset.id));
   for(const id of references){
    if(local.has(id))continue;
    const asset=assets.find(asset=>asset.id===id);if(!asset)throw Error('Shared image is missing.');
    const response=await request(`?asset=${encodeURIComponent(id)}`),blob=await response.blob();
    const item=await prepareLocalScene(new File([blob],asset.name,{type:asset.type}),null);if(item.id!==id)throw Error('Shared image identity mismatch.');await saveLocalScenes([item]);
   }
  },
  async save(world:World,revision:number){
   const deleted=pendingImageDeletions();
   let references=[...sceneReferences(world)].filter(id=>!known.has(id));
   if(assetReuse&&references.length&&references.length<=100){
    const {ids}=await(await request('?reuse=1','PUT',references)).json();
    const reusable=new Set<string>(ids);
    references=references.filter(id=>!reusable.has(id));
   }
   if(references.length){const {listLocalScenes,localSceneBlob}=await import('../scene/library.ts');const metadata=new Map((await listLocalScenes()).map(asset=>[asset.id,asset]));
    for(const id of references){const asset=metadata.get(id);if(!asset)throw Error('A draft image is missing locally.');const blob=await localSceneBlob(id);await request(`?asset=${encodeURIComponent(id)}&name=${encodeURIComponent(asset.name)}`,'PUT',blob);}
   }
   const input={version:1 as const,revision,world:checkedWorld(world),deletedImages:deleted.map(item=>item.id)};
   const saved=snapshots?await snapshots.save(input):await(await request('','PUT',input)).json();
   if(typeof saved.groupId==='string')groupId=saved.groupId;
   acknowledgeImageDeletions(deleted);
   known=new Set(sceneReferences(world));return saved.revision as number;
  },
 };
}

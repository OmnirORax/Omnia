import {sceneReferences,encodeBytes,decodeScene,rebindScenes,type WorkspaceFile} from './transfer.ts';
import {IMAGE_ID} from '../scene/imageIdentity.ts';
import type {StoredScene} from '../scene/library.ts';

export type WorkspaceImage = {name:string;type:string;size:number;read:()=>Promise<Blob>};

export async function localWorkspaceImages(ids:ReadonlySet<string>):Promise<Map<string,WorkspaceImage>> {
 const {listLocalScenes,localSceneBlob}=await import('../scene/library.ts');
 const items=new Map((ids.size?await listLocalScenes():[]).map(item=>[item.id,item]));
 return new Map([...ids].map(id=>{
  const item=items.get(id);
  if(!item)throw Error('A scene image is missing. Restore or clear it before exporting.');
  return [id,{name:item.name,type:item.type,size:item.size,read:()=>localSceneBlob(id)}];
 }));
}

export async function withWorkspaceImages<T extends WorkspaceFile>(file:T):Promise<T>{
 return withBinaryWorkspaceImages(file,await localWorkspaceImages(sceneReferences(file.world)));
}

export async function withBinaryWorkspaceImages<T extends WorkspaceFile>(file:T,pictures:ReadonlyMap<string,WorkspaceImage>):Promise<T>{
 for(const id of sceneReferences(file.world)){
  const image=pictures.get(id);
  if(!image)throw Error('A scene image is missing.');
  const blob=await image.read();
  file.scenes.push({id,name:image.name,type:image.type,data:encodeBytes(new Uint8Array(await blob.arrayBuffer()))});
 }
 return file;
}

async function prepareImages(ids:Iterable<string>,load:(id:string)=>Promise<File>,verifyIdentity:boolean){
 const {prepareLocalScene}=await import('../scene/prepareImage.ts');
 const aliases=new Map<string,string>(),prepared=new Map<string,StoredScene>();
 let size=0;
 for(const id of ids){
  const item=await prepareLocalScene(await load(id),null);
  if(verifyIdentity&&IMAGE_ID.test(id)&&item.id!==id)throw Error('Workspace image identity differs.');
  if(!prepared.has(item.id)){
   size+=item.size;
   if(size>100*1024*1024)throw Error('Workspace images exceed 100 MiB.');
   prepared.set(item.id,item);
  }
  aliases.set(id,item.id);
 }
 return {aliases,prepared};
}

/** Historical JSON exports may use aliases that must be normalized on import. */
export async function prepareWorkspaceImages<T extends WorkspaceFile>(file:T){
 const images=new Map(file.scenes.map(image=>[image.id,image]));
 const {aliases,prepared}=await prepareImages(images.keys(),async id=>{
  const image=images.get(id)!;
  return new File([decodeScene(image) as Uint8Array<ArrayBuffer>],image.name,{type:image.type});
 },false);
 const scenes=new Map<string,WorkspaceFile['scenes'][number]>();
 for(const image of file.scenes){
  const id=aliases.get(image.id)!;
  if(!scenes.has(id))scenes.set(id,{...image,id,type:prepared.get(id)!.type});
 }
 return {file:{...file,world:rebindScenes(file.world,aliases),scenes:[...scenes.values()]},prepared:[...prepared.values()]};
}

/** Download only the selected cloud images, in their original binary form. */
export async function prepareBinaryWorkspaceImages<T extends WorkspaceFile>(file:T,pictures:ReadonlyMap<string,WorkspaceImage>){
 const ids=sceneReferences(file.world);
 if(ids.size>100)throw Error('Workspace images exceed 100 images.');
 const {aliases,prepared}=await prepareImages(ids,async id=>{
  const picture=pictures.get(id);
  if(!picture)throw Error('A scene image is missing.');
  return new File([await picture.read()],picture.name,{type:picture.type});
 },true);
 return {file:{...file,world:rebindScenes(file.world,aliases)},prepared:[...prepared.values()]};
}

export function preparedWorkspacePictures(prepared:readonly StoredScene[]):Map<string,WorkspaceImage>{
 return new Map(prepared.map(image=>[image.id,{name:image.name,type:image.type,size:image.size,read:async()=>image.blob}]));
}

import {sceneReferences,encodeBytes,type WorkspaceFile} from './transfer.ts';
/** Reuse the original image authority for file exports and private cloud saves. */
export async function withWorkspaceImages<T extends WorkspaceFile>(file:T):Promise<T>{
 return withBinaryWorkspaceImages(file,await localWorkspaceImages(sceneReferences(file.world)));
}
/** Imported backups may use legacy scene aliases. Normalize through the same
 * image validator/identity owner as native imports before reusing cloud bytes. */
export async function prepareWorkspaceImages<T extends WorkspaceFile>(file:T,retainPrepared=true){
 const {prepareLocalScene}=await import('../scene/prepareImage.ts');
 const {decodeScene,rebindScenes}=await import('./transfer.ts');
 const aliases=new Map<string,string>(),scenes=new Map<string,WorkspaceFile['scenes'][number]>(),prepared=new Map<string,import('../scene/library.ts').StoredScene>();
 for(const image of file.scenes){const stored=await prepareLocalScene(new File([decodeScene(image) as Uint8Array<ArrayBuffer>],image.name,{type:image.type}),null);aliases.set(image.id,stored.id);if(retainPrepared)prepared.set(stored.id,stored);if(!scenes.has(stored.id))scenes.set(stored.id,{...image,id:stored.id,type:stored.type});}
 return {file:{...file,world:rebindScenes(file.world,aliases),scenes:[...scenes.values()]},prepared:[...prepared.values()]};
}

export async function canonicalWorkspaceImages<T extends WorkspaceFile>(file:T):Promise<T>{return (await prepareWorkspaceImages(file,false)).file;}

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

/** Materialize only selected images from a binary source. The same validator
 * used by file imports handles old aliases and checks decoded dimensions. */
export async function prepareBinaryWorkspaceImages<T extends WorkspaceFile>(file:T,pictures:ReadonlyMap<string,WorkspaceImage>){
 const {prepareLocalScene}=await import('../scene/prepareImage.ts');
 const {rebindScenes}=await import('./transfer.ts');
 const {IMAGE_ID}=await import('../scene/imageIdentity.ts');
 const aliases=new Map<string,string>(),prepared=new Map<string,import('../scene/library.ts').StoredScene>();
 let size=0;
 const ids=sceneReferences(file.world);
 if(ids.size>100)throw Error('Workspace images exceed 100 images.');
 for(const id of ids){
  const picture=pictures.get(id);
  if(!picture)throw Error('A scene image is missing.');
  const item=await prepareLocalScene(new File([await picture.read()],picture.name,{type:picture.type}),null);
  if(IMAGE_ID.test(id)&&item.id!==id)throw Error('Workspace image identity differs.');
  if(!prepared.has(item.id))size+=item.size;
  if(size>100*1024*1024)throw Error('Workspace images exceed 100 MiB.');
  aliases.set(id,item.id);
  prepared.set(item.id,item);
 }
 return {file:{...file,world:rebindScenes(file.world,aliases)},prepared:[...prepared.values()]};
}

export function preparedWorkspacePictures(prepared:readonly import('../scene/library.ts').StoredScene[]):Map<string,WorkspaceImage>{
 return new Map(prepared.map(image=>[image.id,{name:image.name,type:image.type,size:image.size,read:async()=>image.blob}]));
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

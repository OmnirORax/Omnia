export type FileArtifactMetadata={id:string;name:string;mimeType?:string;size?:number};

export function parseFileArtifactTitle(title:string):FileArtifactMetadata|undefined{
 const prefix='omnium-file:';
 if(!title.startsWith(prefix))return;
 try{
  const value=JSON.parse(decodeURIComponent(title.slice(prefix.length))) as Partial<FileArtifactMetadata>;
  if(!value||typeof value!=='object'||typeof value.id!=='string'||!value.id||value.id.length>2048||
   typeof value.name!=='string'||!value.name||value.name.length>255||/[\\/\\0]/.test(value.name)||
   value.mimeType!==undefined&&(typeof value.mimeType!=='string'||! /^[a-z0-9!#$&^_.+-]+\\/[a-z0-9!#$&^_.+-]+$/i.test(value.mimeType))||
   value.size!==undefined&&(!Number.isSafeInteger(value.size)||value.size<0))return;
  return {id:value.id,name:value.name,...(value.mimeType?{mimeType:value.mimeType}:{}),...(value.size!==undefined?{size:value.size}:{})};
 }catch{return;}
}

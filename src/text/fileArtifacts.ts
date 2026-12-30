export type FileArtifactMetadata={id:string;name:string;kind?:'file'|'artifact';action?:boolean;mimeType?:string;size?:number};

export function parseFileArtifactTitle(title:string):FileArtifactMetadata|undefined{
 const prefix='omnium-file:';
 if(!title.startsWith(prefix))return;
 try{
  const value=JSON.parse(decodeURIComponent(title.slice(prefix.length))) as Partial<FileArtifactMetadata>;
  const mime=value?.mimeType;
  if(!value||typeof value!=='object'||typeof value.id!=='string'||!value.id||value.id.length>2048||
   typeof value.name!=='string'||!value.name||value.name.length>255||
   value.kind!==undefined&&value.kind!=='file'&&value.kind!=='artifact'||
   value.action!==undefined&&value.action!==true||
   value.name.includes('/')||value.name.includes(String.fromCharCode(92))||
   [...value.name].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127)||
   mime!==undefined&&(typeof mime!=='string'||mime.split('/').length!==2||mime.split('/').some(part=>!/^[a-z0-9!#$&^_.+-]+$/i.test(part)))||
   value.size!==undefined&&(!Number.isSafeInteger(value.size)||value.size<0))return;
  return {id:value.id,name:value.name,...(value.kind?{kind:value.kind}:{}),...(value.action?{action:true}:{}),...(mime?{mimeType:mime}:{}),...(value.size!==undefined?{size:value.size}:{})};
 }catch{return;}
}

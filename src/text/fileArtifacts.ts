export function safeResponseColor(value:unknown):value is string{
 return typeof value==='string'&&value.length<=100&&/^(?:#[0-9a-f]{3,8}|(?:rgba?|oklch|oklab|color)\([a-z0-9.%+\-\s,/]+\))$/i.test(value);
}
export type ResponseTextAppearance={color?:string;background?:string;badge?:true};
export function parseResponseTextAppearance(title:string):ResponseTextAppearance|undefined{
 if(!title.startsWith('omnium-style:')||title.length>1000)return;
 try{
  const v=JSON.parse(decodeURIComponent(title.slice('omnium-style:'.length)));
  if(!v||typeof v!=='object'||v.color!==undefined&&!safeResponseColor(v.color)||v.background!==undefined&&!safeResponseColor(v.background)||v.badge!==undefined&&v.badge!==true||!v.color&&!v.background)return;
  return {...(v.color?{color:v.color}:{}),...(v.background?{background:v.background}:{}),...(v.badge?{badge:true}:{})};
 }catch{return;}
}
export type FileArtifactMetadata={id:string;name:string;kind?:'file'|'artifact';presentation?:'inline'|'card';iconColor?:string;action?:boolean;mimeType?:string;size?:number};

export function parseFileArtifactTitle(title:string):FileArtifactMetadata|undefined{
 const prefix='omnium-file:';
 if(!title.startsWith(prefix))return;
 try{
  const value=JSON.parse(decodeURIComponent(title.slice(prefix.length))) as Partial<FileArtifactMetadata>;
  const mime=value?.mimeType;
  if(!value||typeof value!=='object'||typeof value.id!=='string'||!value.id||value.id.length>2048||
   typeof value.name!=='string'||!value.name||value.name.length>255||
   value.kind!==undefined&&value.kind!=='file'&&value.kind!=='artifact'||
   value.presentation!==undefined&&value.presentation!=='inline'&&value.presentation!=='card'||
   value.iconColor!==undefined&&!safeResponseColor(value.iconColor)||
   value.action!==undefined&&value.action!==true||
   value.name.includes('/')||value.name.includes(String.fromCharCode(92))||
   [...value.name].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127)||
   mime!==undefined&&(typeof mime!=='string'||mime.split('/').length!==2||mime.split('/').some(part=>!/^[a-z0-9!#$&^_.+-]+$/i.test(part)))||
   value.size!==undefined&&(!Number.isSafeInteger(value.size)||value.size<0))return;
  return {id:value.id,name:value.name,...(value.kind?{kind:value.kind}:{}),...(value.action?{action:true}:{}),...(value.presentation?{presentation:value.presentation}:{}),...(value.iconColor?{iconColor:value.iconColor}:{}),...(mime?{mimeType:mime}:{}),...(value.size!==undefined?{size:value.size}:{})};
 }catch{return;}
}

export function fileArtifactIcon(file:FileArtifactMetadata):{label:string;color:string}{
 const suffix=file.name.split('.').at(-1)?.toLowerCase();
 const type=suffix==='pdf'?{label:'PDF',color:'#f15b67'}:['xls','xlsx','csv','ods'].includes(suffix||'')?{label:'XLS',color:'#38ce85'}:['doc','docx','odt','rtf'].includes(suffix||'')?{label:'DOC',color:'#55a9ff'}:['ppt','pptx','odp'].includes(suffix||'')?{label:'PPT',color:'#f79a55'}:{label:'FILE',color:'#b8b8c5'};
 return {...type,color:file.iconColor||type.color};
}

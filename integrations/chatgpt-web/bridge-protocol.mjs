export const PORT_NAME='omnium-builder-v1';
export const MAX_TEXT=200_000;
const attachmentInfo=file=>{
 if(!file||typeof file.name!=='string'||!file.name||file.name.length>255||file.name.includes('/')||typeof file.data!=='string')return false;
 const match=/^data:([^;,]+)(?:;charset=[^;,]+)?;base64,([A-Za-z0-9+/]*={0,2})$/.exec(file.data);if(!match)return false;
 const encoded=match[2],size=encoded.length*3/4-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);
 const limit=match[1].startsWith('image/')?20*1024*1024:/\.csv$/i.test(file.name)?50*1024*1024:512*1024*1024;
 return size<=limit;
};
export const validAttachments=files=>Array.isArray(files)&&files.every(attachmentInfo);
export const isOmnium=url=>{try{return new URL(url).origin==='http://127.0.0.1:5174';}catch{return false;}};
export const isChatGPT=url=>{try{return new URL(url).origin==='https://chatgpt.com';}catch{return false;}};
export const validPrompt=text=>typeof text==='string'&&text.trim().length>0&&text.length<=MAX_TEXT;
export const isPairedSource=(sender,pair)=>Number.isInteger(sender?.tab?.id)&&sender.tab.id===pair.source&&isOmnium(sender.url)&&(!sender.origin||isOmnium(sender.origin));
export const isPairedResult=(sender,job,message)=>Boolean(job&&sender?.tab?.id===job.target&&isChatGPT(sender.url)&&message?.id===job.id&&['progress','complete','error'].includes(message.type));
export const SYNC_PORT_NAME='omnium-builder-sync-v1';
export const conversationPath=url=>{try{const u=new URL(url);return isChatGPT(url)&&(/^\/$/.test(u.pathname)||/\/c\/[^/]+\/?$/.test(u.pathname))?u.pathname:undefined;}catch{return undefined;}};
export const isSyncResult=(sender,binding,message)=>Boolean(binding&&sender?.tab?.id===binding.target&&conversationPath(sender.url)===binding.path&&message?.binding===binding.id&&typeof message.id==='string'&&['progress','complete','error'].includes(message.type));

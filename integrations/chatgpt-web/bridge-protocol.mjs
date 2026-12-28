export const PORT_NAME='omnium-builder-v1';
export const MAX_TEXT=200_000;
export const isOmnium=url=>{try{return new URL(url).origin==='http://127.0.0.1:5174';}catch{return false;}};
export const isChatGPT=url=>{try{return new URL(url).origin==='https://chatgpt.com';}catch{return false;}};
export const validPrompt=text=>typeof text==='string'&&text.trim().length>0&&text.length<=MAX_TEXT;
export const isPairedSource=(sender,pair)=>Number.isInteger(sender?.tab?.id)&&sender.tab.id===pair.source&&isOmnium(sender.url)&&(!sender.origin||isOmnium(sender.origin));
export const isPairedResult=(sender,job,message)=>Boolean(job&&sender?.tab?.id===job.target&&isChatGPT(sender.url)&&message?.id===job.id&&['progress','complete','error'].includes(message.type));
